import { test, expect } from '@playwright/test';
import { OmsSettings } from '../api/oms/omsConfig';
import { OmsOrderApiClient } from '../api/oms/omsOrderApiClient';
import {
  OmsAddress,
  OmsLineCancelRequest,
  OmsLineItem,
  OmsOrder,
  OmsOrderAction,
  OmsOrderActionResult,
  OmsRefundRequest,
  OmsSyncMissingOrderResult,
} from '../api/oms/omsOrderTypes';
import { SfccAddress, SfccOrder } from '../api/sfcc/sfccOrderTypes';
import { ComparisonTable } from '../utils/comparisonTable';
import { PlacedAddress, PlacedOrder, PlacedOrderLedger } from '../utils/placedOrderLedger';
import { TestObject } from '../dataObjects/testObject';
import { annotate, attachJson } from '../utils/reportUtils';
import { Constants, RandomUtils } from 'popsocket_base';

/** "Sync Missing Order" status once the OMS has the order (the first call answers `SYNCING`). */
const SYNC_STATUS_DONE = 'ALREADY_EXISTS';

/** Results the OMS gives when the step was already done; the flow carries on. */
const ALREADY_DONE = /already/i;
/** The OMS answered late; the action itself usually completes. */
const GRAPHQL_TIMEOUT = /Timeout on PerformOrderAction/i;

/** Line or order status after "refund_line_items", e.g. `refunded`, `CS_REFUNDED`. */
const REFUNDED = /refund/i;

/** Line status after "cancel_line_items", e.g. `cancelled`. */
const CANCELLED = /cancel/i;

/** OMS answer when the order's shipping line cannot be refunded. */
const SHIPPING_NOT_ALLOWED = /shipping refund is not allowed/i;

/** OMS audit once the order is acknowledged in SFCC; fulfillment needs it. */
const ACKNOWLEDGED = /platform order acknowledged/i;

/** What the OMS order should contain, built from the SFCC order (preferred) or the ledger. */
type OmsExpected = {
  source: 'SFCC' | 'ledger';
  email?: string;
  currency?: string;
  subTotal?: number;
  tax?: number;
  total?: number;
  shippingAddress?: ExpectedAddress;
  items?: { sku: string; name?: string; quantity: number; lineTotal?: number; bonus: boolean }[];
};

type ExpectedAddress = {
  firstName?: string;
  lastName?: string;
  address1?: string;
  address2?: string;
  city?: string;
  stateCode?: string;
  postalCode?: string;
  countryCode?: string;
  phone?: string;
};

/**
 * OMS steps after the order is in SFCC (and the SFCC order job ran). OMS `name` is the SFCC
 * order number; OMS `id` is the OMS's own id, used by the order actions.
 *
 * `processOrderInOms` (Postman "SFCC --- SCAPI --- OMS", OMS requests; changes data):
 *   sync missing order → split → create_in_nav → release_from_nav
 *
 * `cancelOrderInOms` ("cancel_order"; changes data) and `verifyOrderCancelledInOms` (read-only).
 * `cancelLineItemsInOms` ("cancel_line_items"; changes data) and `verifyLineItemsCancelledInOms`.
 * `fulfillOrderInOms` ("manual_fulfillment"; changes data) and `verifyOrderFulfilledInOms`.
 * `refundFullOrderInOms` / `refundPartialOrderInOms` ("refund_line_items"; changes data) and
 * `verifyOrderRefundedInOms`.
 *
 * `verifyOrderInOms` (read-only, "Get Order by Name"):
 *   1. Get the order        (one lookup; fails if the OMS does not have it)
 *   2. Verify the order against SFCC:
 *      order → status → customer → line items → shipping address → totals
 *
 * Checks go through a `ComparisonTable` ("SFCC vs OMS" attachment) and soft-assert,
 * so one run reports every mismatch.
 */
export class OmsOrderFlow {
  private readonly apiClient: OmsOrderApiClient;
  private readonly testObject: TestObject;
  /** OMS order id from "Sync Missing Order", reused by `cancelOrderInOms`. */
  private omsOrderId: number | undefined;

  constructor(apiClient: OmsOrderApiClient, testObject: TestObject) {
    this.apiClient = apiClient;
    this.testObject = testObject;
  }

  get isConfigured(): boolean {
    return OmsSettings.missing.length === 0;
  }

  /**
   * Pulls the order into the OMS and pushes it on to NAV, one mutation per step. The sync is
   * repeated until the OMS has the order (`ALREADY_EXISTS`); its `orderId` (the OMS id, not the
   * SFCC order number) goes to split, create_in_nav and release_from_nav, which must each return
   * `success: true`. Skipped on production.
   * @param orderNo - SFCC order number; defaults to the order this test placed
   * @param options.release - `false` stops after create_in_nav. The cancel spec uses it: once
   *   released, printable items go to PrintStation within a second and the OMS refuses
   *   `cancel_order` ("Order has already exported to PrintStation").
   */
  async processOrderInOms(orderNo?: string, options: { release?: boolean } = {}) {
    const name = orderNo ?? PlacedOrderLedger.fromTestObject(this.testObject).orderNo;
    const release = options.release ?? true;
    const title = release
      ? 'Sync, split, create in NAV and release'
      : 'Sync, split and create in NAV';
    await test.step(`OMS - ${title} order ${name}`, async () => {
      if (Constants.EnvironmentVariables.ENVIRONMENT?.toLowerCase() === 'production') return;
      if (!this.isConfigured) {
        annotate('OMS steps skipped', `Set ${OmsSettings.missing.join(', ')}`);
        return;
      }
      const omsId = await this.syncMissingOrder(name);
      await this.performOrderAction(name, omsId, 'split');
      await this.performOrderAction(name, omsId, 'create_in_nav');
      if (!release) return;
      await this.performOrderAction(
        name,
        omsId,
        'release_from_nav',
        await this.buildReleaseArguments(name),
      );
    });
  }

  /**
   * Cancels the whole order in the OMS (Postman "cancel_order"): `performOrderAction` with the
   * OMS order id (from the sync in `processOrderInOms`, or from "Get Order by Name").
   *
   * The OMS cancels in the background: the first call usually answers with the GraphQL error
   * "Timeout on PerformOrderAction.success" while the cancel goes on. So it is called twice: the
   * first call starts the cancel (an error there is recorded, not failed), and the second,
   * `OMS_CANCEL_RETRY_WAIT_MS` (3 s) later, must return `success: true` (or say the order is
   * already cancelled) with the cancellation message. Only the second response is reported.
   * It first waits for the "platform order acknowledged" audit: sent earlier, the OMS answers
   * "Failed to acknowledge … in platform, unable to cancel". Skipped on production.
   * @param orderNo - SFCC order number; defaults to the order this test placed
   */
  async cancelOrderInOms(orderNo?: string) {
    const name = orderNo ?? PlacedOrderLedger.fromTestObject(this.testObject).orderNo;
    await test.step(`OMS - Cancel order ${name}`, async () => {
      if (Constants.EnvironmentVariables.ENVIRONMENT?.toLowerCase() === 'production') return;
      if (!this.isConfigured) {
        annotate('OMS cancel skipped', `Set ${OmsSettings.missing.join(', ')}`);
        return;
      }
      const omsId = this.omsOrderId ?? Number((await this.getOrder(name)).id);
      await this.waitForPlatformAcknowledgement(name);
      const table = new ComparisonTable('OMS');
      try {
        // Starts the cancel; its answer (usually a GraphQL timeout) is not reported.
        await this.callCancelOrder(name, omsId, false);
        // The OMS needs a few seconds to finish the cancel started by the first call.
        await new Promise((resolve) => setTimeout(resolve, OmsSettings.cancelRetryWaitMs));
        const response = await this.callCancelOrder(name, omsId, true);
        table.note('Cancel response', response);

        const result = this.lastCancelResult;
        const message = result?.message ?? '';
        table.satisfies(
          'Cancel',
          'success',
          result?.success ?? response,
          'true (or "already cancelled")',
          result?.success === true || ALREADY_DONE.test(message),
        );
        expectSuccess(result, `cancel_order order ${name} (OMS id ${omsId})`);
        annotate('OMS cancel', `${name} (OMS id ${omsId}): ${response}`);
      } finally {
        await table.attach(`OMS order ${name} - cancel requests`);
      }
    });
  }

  /**
   * Partial cancel (OMS "cancel_line_items"): cancels `count` (default 1) paid lines picked at
   * random (`RandomUtils.randomChoice`), in one call with `line_items` = their OMS line item ids,
   * as the refund action takes them. At least one paid line must be left over, so the order needs
   * more paid lines than `count`. Without a usable `line_items` the OMS cancels the whole order,
   * which `verifyLineItemsCancelledInOms` then reports. It first waits for "platform order
   * acknowledged": sent earlier, the OMS answers "Failed to cancel line item(s): … (cancelled)" and
   * cancels nothing. Like "cancel_order" it may answer with a GraphQL timeout while it works; it
   * is then called once more after `OMS_CANCEL_RETRY_WAIT_MS` (3 s). If that one times out too,
   * the step passes with an annotation and `verifyLineItemsCancelledInOms` checks the result
   * (the OMS finishes the cancel in the background). Free lines (price fully discounted) are never
   * picked. Skipped on production.
   * @param orderNo - SFCC order number; defaults to the order this test placed
   * @param options.count - how many paid lines to cancel (default 1)
   * @returns what was cancelled, for `verifyLineItemsCancelledInOms` / `verifyOrderFulfilledInOms`
   */
  async cancelLineItemsInOms(
    orderNo?: string,
    options: { count?: number } = {},
  ): Promise<OmsLineCancelRequest | undefined> {
    const name = orderNo ?? PlacedOrderLedger.fromTestObject(this.testObject).orderNo;
    const count = options.count ?? 1;
    return test.step(`OMS - Partial cancel of ${count} line(s) of order ${name}`, async () => {
      if (!this.canChangeOrder('partial cancel')) return undefined;
      const omsOrder = await this.getOrder(name);
      const omsId = this.omsOrderId ?? Number(omsOrder.id);
      const lines = (omsOrder.lineItems ?? []).filter(
        (line) => (line.quantity ?? 0) > 0 && !CANCELLED.test(line.status ?? ''),
      );
      const paid = lines.filter(isPaidLine);
      expect(
        paid.length,
        `OMS order ${name} has ${count} paid line(s) to cancel and another paid line to keep`,
      ).toBeGreaterThan(count);
      // Random paid lines, so runs cover different products; the chosen lines are annotated so
      // a failure can be traced to them.
      const chosen = pickRandom(paid, count);
      annotate(
        'OMS partial cancel lines',
        chosen
          .map(
            (line) =>
              `${line.sku ?? ''} (line ${paid.indexOf(line) + 1} of ${paid.length} paid, OMS line id ${line.id})`,
          )
          .join('; '),
      );
      const cancel: OmsLineCancelRequest = {
        lineItemIds: chosen.map((line) => String(line.id)),
        skus: chosen.map((line) => line.sku ?? ''),
      };
      const args = { line_items: chosen.map((line) => Number(line.id)) };
      const skuList = cancel.skus.join(', ');
      // Sent before the OMS has acknowledged the order in SFCC, it fails with "Failed to cancel
      // line item(s)"; once acknowledged it goes through.
      await this.waitForPlatformAcknowledgement(name);

      await test.step(`OMS - cancel_line_items order ${name} (OMS id ${omsId}) - line(s) ${skuList}`, async () => {
        const tries: { at: string; result?: OmsOrderActionResult; error?: string }[] = [];
        const call = async () => {
          try {
            const result = await this.apiClient.performOrderAction(
              omsId,
              'cancel_line_items',
              args,
            );
            tries.push({ at: new Date().toISOString(), result });
            return result;
          } catch (error) {
            tries.push({ at: new Date().toISOString(), error: String(error) });
            return undefined;
          }
        };
        let result = await call();
        if (!result && /timeout/i.test(tries[tries.length - 1]?.error ?? '')) {
          // The cancel goes on in the background; the second call reports how it went.
          await new Promise((resolve) => setTimeout(resolve, OmsSettings.cancelRetryWaitMs));
          result = await call();
        }
        await attachJson(`OMS cancel_line_items ${name}`, { arguments: args, tries });
        const lastError = tries[tries.length - 1]?.error;
        if (lastError && GRAPHQL_TIMEOUT.test(lastError)) {
          // Both answers were late, but the OMS still cancels the lines (seen on staging within
          // seconds); verifyLineItemsCancelledInOms polls for the result.
          annotate(
            'OMS cancel_line_items',
            `${name}: line(s) ${skuList} - OMS response timed out; the next step checks the cancel`,
          );
          return;
        }
        expect(
          lastError,
          `cancel_line_items order ${name} answers without a GraphQL error`,
        ).toBeUndefined();
        expectSuccess(result, `cancel_line_items order ${name} (OMS id ${omsId})`);
        annotate(
          'OMS cancel_line_items',
          `${name}: line(s) ${skuList} (ids ${cancel.lineItemIds.join(', ')}) - ${result?.message ?? 'ok'}`,
        );
      });
      return cancel;
    });
  }

  /**
   * After `cancelLineItemsInOms`: "Get Order by Name" every 5 s, up to `OMS_CANCEL_TIMEOUT_MS`
   * (30 s), until the cancelled line has a "cancel…" status. The "OMS order <no> - partial
   * cancel" table checks that line, that every other paid line is not cancelled and that the
   * order itself is not cancelled; line statuses, order status and the newest audit are info.
   * @param cancel - what `cancelLineItemsInOms` returned
   */
  async verifyLineItemsCancelledInOms(cancel: OmsLineCancelRequest | undefined, orderNo?: string) {
    const name = orderNo ?? PlacedOrderLedger.fromTestObject(this.testObject).orderNo;
    await test.step(`OMS - Verify order ${name} is partly cancelled`, async () => {
      if (!cancel) {
        annotate('OMS partial cancel check skipped', 'No partial cancel was sent');
        return;
      }
      const cancelled = new Set(cancel.lineItemIds);
      const isCancelledLine = (line: OmsLineItem) => CANCELLED.test(line.status ?? '');
      let omsOrder: OmsOrder | null = null;
      await expect
        .poll(
          async () => {
            omsOrder = await this.apiClient.getOrderByName(name);
            const lines = omsOrder?.lineItems ?? [];
            return lines.filter((line) => cancelled.has(String(line.id))).every(isCancelledLine);
          },
          {
            message: `OMS order ${name} shows line ${cancel.skus.join(', ')} as cancelled`,
            timeout: OmsSettings.cancelTimeoutMs,
            intervals: [OmsSettings.syncPollIntervalMs],
          },
        )
        .toBe(true)
        .catch(() => {
          // Fall through: the table below shows what the OMS has and fails the check.
        });
      expect(omsOrder, `Order ${name} is present in the OMS`).not.toBeNull();
      const order = omsOrder as unknown as OmsOrder;
      await attachJson(`OMS order ${name} (after partial cancel)`, order);

      const table = new ComparisonTable('OMS');
      try {
        for (const line of order.lineItems ?? []) {
          const area = `Item ${line.sku} (id ${line.id})`;
          if (cancelled.has(String(line.id))) {
            table.satisfies(area, 'status', line.status, 'cancelled', isCancelledLine(line));
          } else if (isPaidLine(line)) {
            table.satisfies(area, 'status', line.status, 'not cancelled', !isCancelledLine(line));
          } else {
            table.info(area, 'status', line.status);
          }
        }
        table.satisfies(
          'Order',
          'orderStatus.cancelled',
          order.orderStatus?.cancelled,
          'not true (only a line is cancelled)',
          order.orderStatus?.cancelled !== true,
        );
        table.info('Order', 'orderStatus.status', order.orderStatus?.status);
        table.info('Order', 'OMS id', order.id);
        const latest = latestAudit(order);
        if (latest) {
          const action = latest.action ? ` - ${latest.action}` : '';
          table.info('Order', 'Latest audit', `${latest.status}${action}`);
        }
      } finally {
        await table.attach(`OMS order ${name} - partial cancel`);
      }
      annotate(
        'OMS partial cancel',
        `${name}: line ${cancel.skus.join(', ')}, order status ${order.orderStatus?.status ?? '-'}`,
      );
    });
  }

  /**
   * Ships the order in the OMS (Postman "manual_fulfillment"): `performOrderAction` with the
   * OMS order id and the tracking details (`OMS_FULFILLMENT_TRACKING_*`), `nav_buffer_id`, today as
   * `ship_date` and `line_item_qty` = OMS line item `id` → quantity, for every line that is not
   * cancelled (after a partial cancel only the remaining lines ship). Must return
   * `success: true`. Skipped on production.
   * @param orderNo - SFCC order number; defaults to the order this test placed
   */
  async fulfillOrderInOms(orderNo?: string) {
    const name = orderNo ?? PlacedOrderLedger.fromTestObject(this.testObject).orderNo;
    await test.step(`OMS - Fulfill order ${name}`, async () => {
      if (Constants.EnvironmentVariables.ENVIRONMENT?.toLowerCase() === 'production') return;
      if (!this.isConfigured) {
        annotate('OMS fulfillment skipped', `Set ${OmsSettings.missing.join(', ')}`);
        return;
      }
      const omsOrder = await this.getOrder(name);
      const omsId = this.omsOrderId ?? Number(omsOrder.id);
      const lines = shippableLines(omsOrder);
      expect(lines.length, `OMS order ${name} has line items to fulfill`).toBeGreaterThan(0);
      const cancelledLines = (omsOrder.lineItems ?? []).filter((line) =>
        CANCELLED.test(line.status ?? ''),
      );
      if (cancelledLines.length) {
        annotate(
          'OMS fulfillment lines',
          `${name}: ships ${lines.map((line) => line.sku).join(', ')}; leaves out cancelled ${cancelledLines.map((line) => line.sku).join(', ')}`,
        );
      }
      const args = {
        tracking_number: OmsSettings.fulfillmentTrackingNumber,
        tracking_company: OmsSettings.fulfillmentTrackingCompany,
        tracking_url: OmsSettings.fulfillmentTrackingUrl,
        nav_buffer_id: OmsSettings.navBufferId,
        ship_date: new Date().toISOString().slice(0, 10),
        line_item_qty: Object.fromEntries(lines.map((line) => [line.id, line.quantity])),
      };
      await this.waitForPlatformAcknowledgement(name);
      await test.step(`OMS - manual_fulfillment order ${name} (OMS id ${omsId})`, async () => {
        // Sent once, never retried. A GraphQL timeout is recorded; verifyOrderFulfilledInOms
        // then confirms the fulfillment.
        const result = await this.performActionOrTimeout(name, omsId, 'manual_fulfillment', args);
        if (!result) return;
        // Only `success: true`: after a failed try the OMS answers "Order Fulfillments already
        // exist for this order" although nothing was fulfilled.
        expect(
          result?.success,
          `manual_fulfillment order ${name} (OMS id ${omsId}) succeeds - OMS: ${result?.message ?? '-'}`,
        ).toBe(true);
        annotate('OMS manual_fulfillment', `${name}: ${result?.message ?? 'ok'}`);
      });
    });
  }

  /**
   * Waits until the OMS history shows "platform order acknowledged" (the OMS has acknowledged the
   * order in SFCC). A fulfillment sent before that fails with "Failed to acknowledge … in
   * platform" and cannot be retried. The OMS acknowledges on its own (seen right after
   * create_in_nav, or on a schedule), so this reads "Get Order by Name" every
   * `OMS_ACK_POLL_INTERVAL_MS` (30 s) up to `OMS_ACK_TIMEOUT_MS` (35 min).
   */
  private async waitForPlatformAcknowledgement(orderNo: string) {
    await test.step(`OMS - Wait for order ${orderNo} to be acknowledged in SFCC`, async () => {
      const started = Date.now();
      await expect
        .poll(
          async () => {
            const omsOrder = await this.apiClient.getOrderByName(orderNo);
            return (omsOrder?.orderAudits ?? []).some((audit) =>
              ACKNOWLEDGED.test(audit.status ?? ''),
            );
          },
          {
            message: `OMS order ${orderNo} has a "platform order acknowledged" audit`,
            timeout: OmsSettings.ackTimeoutMs,
            intervals: [OmsSettings.ackPollIntervalMs],
          },
        )
        .toBe(true);
      annotate(
        'OMS acknowledged',
        `${orderNo}: after ${Math.round((Date.now() - started) / 1000)} s`,
      );
    });
  }

  /**
   * After `fulfillOrderInOms`: "Get Order by Name" every `OMS_SYNC_POLL_INTERVAL_MS` (5 s), up to
   * `OMS_FULFILLMENT_TIMEOUT_MS` (60 s), until the OMS shows the order fulfilled
   * (`orderStatus.fulfilled` = true, `platformFulfillmentStatus` shipped/fulfilled, or every line
   * fulfilled). The result goes in an "OMS order <no> - fulfillment" table.
   * After a partial cancel, pass `options.cancelled` (what `cancelLineItemsInOms` returned): those
   * lines must still be cancelled, every other line shipped, and the order status may mention the
   * cancel but not a failure.
   */
  async verifyOrderFulfilledInOms(
    orderNo?: string,
    options: { cancelled?: OmsLineCancelRequest } = {},
  ) {
    const cancelledIds = new Set(options.cancelled?.lineItemIds ?? []);
    const name = orderNo ?? PlacedOrderLedger.fromTestObject(this.testObject).orderNo;
    await test.step(`OMS - Verify order ${name} is fulfilled`, async () => {
      if (!this.isConfigured) {
        annotate('OMS check skipped', `Set ${OmsSettings.missing.join(', ')}`);
        return;
      }
      let omsOrder: OmsOrder | null = null;
      await expect
        .poll(
          async () => {
            omsOrder = await this.apiClient.getOrderByName(name);
            return isFulfilled(omsOrder);
          },
          {
            message: `OMS order ${name} shows as fulfilled`,
            timeout: OmsSettings.fulfillmentTimeoutMs,
            intervals: [OmsSettings.syncPollIntervalMs],
          },
        )
        .toBe(true)
        .catch(() => {
          // Fall through: the table below shows what the OMS has and fails the check.
        });
      expect(omsOrder, `Order ${name} is present in the OMS`).not.toBeNull();
      const order = omsOrder as unknown as OmsOrder;
      await attachJson(`OMS order ${name} (after fulfillment)`, order);

      const table = new ComparisonTable('OMS');
      try {
        table.satisfies(
          'Fulfillment',
          'Order fulfilled',
          {
            fulfilled: order.orderStatus?.fulfilled,
            platformFulfillmentStatus: order.platformFulfillmentStatus,
          },
          'fulfilled = true or status shipped/fulfilled',
          isFulfilled(order),
        );
        if (cancelledIds.size) {
          table.satisfies(
            'Fulfillment',
            'orderStatus.status',
            order.orderStatus?.status,
            'not failed (some lines cancelled)',
            !/fail/i.test(order.orderStatus?.status ?? ''),
          );
          table.satisfies(
            'Fulfillment',
            'orderStatus.cancelled',
            order.orderStatus?.cancelled,
            'not true (only some lines cancelled)',
            order.orderStatus?.cancelled !== true,
          );
        } else {
          table.satisfies(
            'Fulfillment',
            'orderStatus.status',
            order.orderStatus?.status,
            'not cancelled / failed',
            !/cancel|fail/i.test(order.orderStatus?.status ?? ''),
          );
        }
        for (const line of order.lineItems ?? []) {
          if (cancelledIds.has(String(line.id))) {
            const area = `Item ${line.sku} (cancelled)`;
            table.satisfies(
              area,
              'status',
              line.status,
              'cancelled (not shipped)',
              CANCELLED.test(line.status ?? ''),
            );
            table.info(area, 'fulfillableQuantity', line.fulfillableQuantity);
            continue;
          }
          if ((line.quantity ?? 0) <= 0) continue;
          const area = `Item ${line.sku}`;
          table.equals(area, 'fulfillableQuantity', line.fulfillableQuantity ?? 0, 0);
          if (cancelledIds.size) {
            table.satisfies(
              area,
              'status',
              line.status,
              'not cancelled',
              !CANCELLED.test(line.status ?? ''),
            );
          } else {
            table.info(area, 'status', line.status);
          }
        }
        table.info('Fulfillment', 'OMS id', order.id);
        table.info('Fulfillment', 'orderStatus.fulfilled', order.orderStatus?.fulfilled);
        table.info('Fulfillment', 'platformFulfillmentStatus', order.platformFulfillmentStatus);
        const latest = latestAudit(order);
        if (latest) {
          const action = latest.action ? ` - ${latest.action}` : '';
          table.info('Fulfillment', 'Latest audit', `${latest.status}${action}`);
        }
      } finally {
        await table.attach(`OMS order ${name} - fulfillment`);
      }
      annotate(
        'OMS fulfillment',
        `${name}: ${order.orderStatus?.status ?? '-'} (fulfilled: ${order.orderStatus?.fulfilled ?? '-'}, platform: ${order.platformFulfillmentStatus ?? '-'})`,
      );
    });
  }

  /**
   * Full refund (OMS "refund_line_items", PDF case 1): every line item id of the order plus
   * `refund_shipping: true` (`OMS_REFUND_SHIPPING=false` leaves the shipping out). When the OMS
   * answers "Shipping refund is not allowed for this order", the lines are refunded without the
   * shipping and the report says so. The order should be fulfilled first. Skipped on production.
   * @param orderNo - SFCC order number; defaults to the order this test placed
   * @returns what was refunded, for `verifyOrderRefundedInOms` / `verifyOrderRefundedInSfcc`
   */
  async refundFullOrderInOms(orderNo?: string): Promise<OmsRefundRequest | undefined> {
    const name = orderNo ?? PlacedOrderLedger.fromTestObject(this.testObject).orderNo;
    return test.step(`OMS - Full refund of order ${name}`, async () => {
      if (!this.canChangeOrder('refund')) return undefined;
      const lines = refundableLines(await this.getOrder(name));
      return this.refundLineItems(
        name,
        'full',
        lines,
        OmsSettings.refundShippingOnFull,
        OmsSettings.refundReasonFull,
      );
    });
  }

  /**
   * Partial refund (OMS "refund_line_items", PDF case 2): only the first paid line item, for its
   * full quantity (the OMS has no partial quantity), and `refund_shipping: false`. The order
   * needs another line left over, so the partial spec orders two products. Cancelled lines are
   * left out, so after a partial cancel only a shipped line is refunded. Skipped on production.
   * @param orderNo - SFCC order number; defaults to the order this test placed
   * @returns what was refunded, for `verifyOrderRefundedInOms` / `verifyOrderRefundedInSfcc`
   */
  async refundPartialOrderInOms(orderNo?: string): Promise<OmsRefundRequest | undefined> {
    const name = orderNo ?? PlacedOrderLedger.fromTestObject(this.testObject).orderNo;
    return test.step(`OMS - Partial refund of order ${name}`, async () => {
      if (!this.canChangeOrder('refund')) return undefined;
      const lines = refundableLines(await this.getOrder(name));
      const paid = lines.filter(isPaidLine);
      expect(
        paid.length,
        `OMS order ${name} has a paid line to refund and another line to keep`,
      ).toBeGreaterThan(0);
      expect(lines.length, `OMS order ${name} has more than one line`).toBeGreaterThan(1);
      return this.refundLineItems(
        name,
        'partial',
        [paid[0]],
        false,
        OmsSettings.refundReasonPartial,
      );
    });
  }

  /**
   * After a refund: "Get Order by Name" every 5 s, up to `OMS_REFUND_TIMEOUT_MS` (60 s), until
   * every refunded line has a "refund…" status. The "OMS order <no> - <type> refund" table checks
   * the refunded lines, that the other lines are not refunded (partial), and that the order
   * history has a refund audit ("refunded by customer service", "sfcc line item refund
   * received"); the order status (e.g. "all line items rejected") is info.
   * @param refund - what `refundFullOrderInOms` / `refundPartialOrderInOms` returned
   */
  async verifyOrderRefundedInOms(refund: OmsRefundRequest | undefined, orderNo?: string) {
    const name = orderNo ?? PlacedOrderLedger.fromTestObject(this.testObject).orderNo;
    await test.step(`OMS - Verify order ${name} is refunded`, async () => {
      if (!refund) {
        annotate('OMS refund check skipped', 'No refund was sent');
        return;
      }
      let omsOrder: OmsOrder | null = null;
      const refunded = new Set(refund.lineItemIds);
      const isRefundedLine = (line: OmsLineItem) => REFUNDED.test(line.status ?? '');
      await expect
        .poll(
          async () => {
            omsOrder = await this.apiClient.getOrderByName(name);
            const lines = omsOrder?.lineItems ?? [];
            return lines.filter((line) => refunded.has(String(line.id))).every(isRefundedLine);
          },
          {
            message: `OMS order ${name} shows the refunded lines as refunded`,
            timeout: OmsSettings.refundTimeoutMs,
            intervals: [OmsSettings.syncPollIntervalMs],
          },
        )
        .toBe(true)
        .catch(() => {
          // Fall through: the table below shows what the OMS has and fails the check.
        });
      expect(omsOrder, `Order ${name} is present in the OMS`).not.toBeNull();
      const order = omsOrder as unknown as OmsOrder;
      await attachJson(`OMS order ${name} (after ${refund.type} refund)`, order);

      const table = new ComparisonTable('OMS');
      try {
        table.info('Refund', 'Type', refund.type);
        table.info('Refund', 'Refund shipping', refund.refundShipping);
        for (const line of order.lineItems ?? []) {
          const area = `Item ${line.sku} (id ${line.id})`;
          if (refunded.has(String(line.id))) {
            table.satisfies(area, 'status', line.status, 'refunded', isRefundedLine(line));
          } else if (CANCELLED.test(line.status ?? '')) {
            // Cancelled before shipping (partial cancel): nothing to refund.
            table.info(`${area} (cancelled)`, 'status', line.status);
          } else if ((line.quantity ?? 0) > 0) {
            table.satisfies(area, 'status', line.status, 'not refunded', !isRefundedLine(line));
          }
        }
        if (refund.shippingNote) {
          table.info('Refund', 'Shipping not refunded', refund.shippingNote);
        }
        // e.g. "refunded by customer service" → "sfcc line item refund received".
        const refundAudits = (order.orderAudits ?? [])
          .filter((audit) => REFUNDED.test(audit.status ?? ''))
          .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))
          .map((audit) => audit.status);
        table.satisfies(
          'Order',
          'Refund in order history',
          refundAudits,
          'a "refund…" audit',
          refundAudits.length > 0,
        );
        // After a full refund the OMS shows e.g. "all line items rejected".
        table.info('Order', 'orderStatus.status', order.orderStatus?.status);
        table.info('Order', 'OMS id', order.id);
        table.info('Order', 'platformFinancialStatus', order.platformFinancialStatus);
        const latest = latestAudit(order);
        if (latest) {
          const action = latest.action ? ` - ${latest.action}` : '';
          table.info('Order', 'Latest audit', `${latest.status}${action}`);
        }
      } finally {
        await table.attach(`OMS order ${name} - ${refund.type} refund`);
      }
      annotate(
        'OMS refund',
        `${name}: ${refund.type}, status ${order.orderStatus?.status ?? '-'}, financial ${order.platformFinancialStatus ?? '-'}`,
      );
    });
  }

  /** Sends "refund_line_items"; it must return `success: true`. */
  private async refundLineItems(
    orderNo: string,
    type: OmsRefundRequest['type'],
    lines: OmsLineItem[],
    refundShipping: boolean,
    reason: string,
  ): Promise<OmsRefundRequest> {
    const omsOrder = this.omsOrderId ? undefined : await this.getOrder(orderNo);
    const omsId = this.omsOrderId ?? Number(omsOrder?.id);
    const refund: OmsRefundRequest = {
      type,
      lineItemIds: lines.map((line) => String(line.id)),
      skus: lines.map((line) => line.sku ?? ''),
      refundShipping,
      reason,
    };
    const send = (shipping: boolean) =>
      test.step(`OMS - refund_line_items order ${orderNo} (OMS id ${omsId}) - lines ${refund.skus.join(', ')}, shipping: ${shipping}`, async () => {
        const args = {
          // The OMS wants positive integer ids.
          line_items: lines.map((line) => Number(line.id)),
          refund_reason: reason,
          refund_shipping: shipping,
        };
        const result = await this.apiClient.performOrderAction(omsId, 'refund_line_items', args);
        await attachJson(`OMS refund_line_items ${orderNo} (shipping: ${shipping})`, {
          arguments: args,
          result,
        });
        return result;
      });
    let result = await send(refundShipping);
    // The OMS refuses the shipping when the order's shipping line does not allow a refund; the
    // lines are then refunded on their own, and the report says the shipping was not refunded.
    if (
      refundShipping &&
      result?.success !== true &&
      SHIPPING_NOT_ALLOWED.test(result?.message ?? '')
    ) {
      refund.refundShipping = false;
      refund.shippingNote = result.message ?? '';
      annotate('OMS refund shipping', `${orderNo}: not refunded - OMS: ${refund.shippingNote}`);
      result = await send(false);
    }
    expectSuccess(result, `refund_line_items order ${orderNo} (OMS id ${omsId})`);
    annotate(
      'OMS refund_line_items',
      `${orderNo}: ${type}, lines ${refund.skus.join(', ')}, shipping ${refund.refundShipping} - ${result.message ?? 'ok'}`,
    );
    return refund;
  }

  /** Production guard and settings check shared by the steps that change an order. */
  private canChangeOrder(what: string): boolean {
    if (Constants.EnvironmentVariables.ENVIRONMENT?.toLowerCase() === 'production') return false;
    if (!this.isConfigured) {
      annotate(`OMS ${what} skipped`, `Set ${OmsSettings.missing.join(', ')}`);
      return false;
    }
    return true;
  }

  /** Result of the latest "cancel_order" call that answered without a GraphQL error. */
  private lastCancelResult: OmsOrderActionResult | undefined;

  /**
   * One "cancel_order" call. A GraphQL error (e.g. the first call's timeout) is returned as text
   * instead of thrown, so the caller decides whether it fails the test. Only the reported call
   * (the second) gets its own step and JSON attachment.
   * @param report - false for the first call, which only starts the cancel
   * @returns a one-line summary of the response for the report
   */
  private async callCancelOrder(orderNo: string, omsId: number, report: boolean): Promise<string> {
    const call = async () => {
      const at = new Date().toISOString();
      let body: Record<string, unknown>;
      let summary: string;
      try {
        const result = await this.apiClient.performOrderAction(omsId, 'cancel_order');
        this.lastCancelResult = result;
        body = { at, result };
        summary = `success: ${result?.success}${result?.message ? `, message: ${result.message}` : ''}`;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.lastCancelResult = undefined;
        body = { at, error: message };
        summary = `error: ${message.replace(/^OMS [^:]+: /, '')}`;
      }
      if (report) await attachJson(`OMS cancel_order ${orderNo}`, body);
      return summary;
    };
    if (!report) return call();
    return test.step(`OMS - cancel_order order ${orderNo} (OMS id ${omsId})`, call);
  }

  /**
   * After `cancelOrderInOms`: "Get Order by Name" every `OMS_SYNC_POLL_INTERVAL_MS` (5 s), up to
   * `OMS_CANCEL_TIMEOUT_MS` (30 s), until the OMS shows the order cancelled
   * (`orderStatus.cancelled` = true or a status containing "cancel"). The result goes in an
   * "OMS order <no> - cancellation" table.
   */
  async verifyOrderCancelledInOms(orderNo?: string) {
    const name = orderNo ?? PlacedOrderLedger.fromTestObject(this.testObject).orderNo;
    await test.step(`OMS - Verify order ${name} is cancelled`, async () => {
      if (!this.isConfigured) {
        annotate('OMS check skipped', `Set ${OmsSettings.missing.join(', ')}`);
        return;
      }
      let omsOrder: OmsOrder | null = null;
      await expect
        .poll(
          async () => {
            omsOrder = await this.apiClient.getOrderByName(name);
            return isCancelled(omsOrder);
          },
          {
            message: `OMS order ${name} shows as cancelled`,
            timeout: OmsSettings.cancelTimeoutMs,
            intervals: [OmsSettings.syncPollIntervalMs],
          },
        )
        .toBe(true)
        .catch(() => {
          // Fall through: the table below shows what the OMS has and fails the check.
        });
      expect(omsOrder, `Order ${name} is present in the OMS`).not.toBeNull();
      const order = omsOrder as unknown as OmsOrder;
      await attachJson(`OMS order ${name} (after cancel)`, order);

      const table = new ComparisonTable('OMS');
      const status = order.orderStatus?.status ?? '';
      table.equals('Cancel', 'orderStatus.cancelled', order.orderStatus?.cancelled, true);
      table.satisfies(
        'Cancel',
        'orderStatus.status',
        status,
        'contains "cancel"',
        /cancel/i.test(status),
      );
      table.info('Cancel', 'OMS id', order.id);
      table.info('Cancel', 'platformCancelled', order.platformCancelled);
      const latest = [...(order.orderAudits ?? [])].sort((a, b) =>
        (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
      )[0];
      if (latest) {
        const action = latest.action ? ` - ${latest.action}` : '';
        table.info('Cancel', 'Latest audit', `${latest.status}${action}`);
      }
      await table.attach(`OMS order ${name} - cancellation`);
      annotate(
        'OMS cancel',
        `${name}: ${status || '-'} (cancelled: ${order.orderStatus?.cancelled ?? '-'})`,
      );
    });
  }

  /**
   * Calls "Sync Missing Order" (`orderName` = SFCC order number) every `OMS_SYNC_POLL_INTERVAL_MS`
   * (5 s) until `syncStatus` is `ALREADY_EXISTS`. The first call usually answers `SYNCING`; once
   * the OMS has the order it answers `ALREADY_EXISTS` with the OMS `orderId`.
   * @returns the OMS order id, which split / create_in_nav / release_from_nav take
   */
  private async syncMissingOrder(orderNo: string): Promise<number> {
    return test.step(`OMS - Sync missing order ${orderNo}`, async () => {
      const statuses: string[] = [];
      let result: OmsSyncMissingOrderResult | undefined;
      await expect
        .poll(
          async () => {
            result = await this.apiClient.syncMissingOrder(orderNo);
            statuses.push(result?.syncStatus ?? '-');
            return result?.syncStatus;
          },
          {
            message: `OMS syncStatus of ${orderNo} reaches ${SYNC_STATUS_DONE}`,
            timeout: OmsSettings.syncTimeoutMs,
            // The first call starts the sync (SYNCING); the OMS needs 5-10 s, so the second call
            // waits 10 s and normally gets ALREADY_EXISTS. Later calls are a 5 s fallback.
            intervals: [OmsSettings.syncFirstWaitMs, OmsSettings.syncPollIntervalMs],
          },
        )
        .toBe(SYNC_STATUS_DONE);
      await attachJson(`OMS sync missing order ${orderNo}`, { statuses, result });

      expect(result?.success, `Sync missing order ${orderNo} succeeds`).toBe(true);
      expect(result?.orderName, 'Sync orderName = SFCC order number').toBe(orderNo);
      expect(result?.orderId, 'Sync returns the OMS orderId').toBeTruthy();
      annotate('OMS sync', `${orderNo}: ${statuses.join(' → ')} (OMS id ${result?.orderId})`);
      this.omsOrderId = Number(result?.orderId);
      return this.omsOrderId;
    });
  }

  /**
   * `release_from_nav` arguments, as in the Postman request: one `assembly_orders` entry per OMS
   * line item. `order_line_number` is the line's `lineItemDetail.orderLineNumber` (`10000`, ...),
   * not the sku: the OMS answers "could not find line item" for a sku. `printableattribute` is
   * `true` for `productionType` = `print` unless `OMS_RELEASE_PRINTABLE` is set. A finished-goods order
   * (`OMS_RELEASE_FINISHED_GOODS=true`) sends an empty list instead.
   */
  private async buildReleaseArguments(orderNo: string): Promise<Record<string, unknown>> {
    const args = { nav_buffer_id: OmsSettings.navBufferId, assembly_orders: [] as unknown[] };
    if (OmsSettings.releaseFinishedGoods) return args;

    const omsOrder = await this.getOrder(orderNo);
    const today = new Date().toISOString().slice(0, 10);
    const lines = (omsOrder.lineItems ?? []).filter((line) => (line.quantity ?? 0) > 0);
    const missing = lines.filter((line) => !line.lineItemDetail?.orderLineNumber);
    expect(
      missing.map((line) => line.sku),
      `OMS order ${orderNo}: every line has lineItemDetail.orderLineNumber`,
    ).toEqual([]);
    args.assembly_orders = lines.map((line) => ({
      order_line_number: line.lineItemDetail?.orderLineNumber,
      quantity: line.quantity,
      lot_number: OmsSettings.releaseLotNumber,
      requested_completion_date: `${today}T00:00:00Z`,
      printableattribute:
        OmsSettings.releasePrintable ?? line.lineItemDetail?.productionType === 'print',
    }));
    expect(
      args.assembly_orders.length,
      `OMS order ${orderNo} has line items to release`,
    ).toBeGreaterThan(0);
    return args;
  }

  private async performOrderAction(
    orderNo: string,
    omsId: number,
    action: OmsOrderAction,
    args?: Record<string, unknown>,
  ) {
    await test.step(`OMS - ${action} order ${orderNo} (OMS id ${omsId})`, async () => {
      const result = await this.performActionOrTimeout(orderNo, omsId, action, args);
      if (!result) return;
      expectSuccess(result, `${action} order ${orderNo} (OMS id ${omsId})`);
      annotate(`OMS ${action}`, `${orderNo}: ${result.message ?? 'ok'}`);
    });
  }

  /**
   * Sends one `performOrderAction` and attaches the call. The OMS often answers the GraphQL error
   * "Timeout on PerformOrderAction.success" while the action carries on and completes (seen for
   * split and manual_fulfillment on staging). That error is recorded and `undefined` returned, so
   * the next step (the following action, or the fulfilled / refunded check) confirms the result.
   * Any other error is thrown.
   */
  private async performActionOrTimeout(
    orderNo: string,
    omsId: number,
    action: OmsOrderAction,
    args?: Record<string, unknown>,
  ): Promise<OmsOrderActionResult | undefined> {
    try {
      const result = await this.apiClient.performOrderAction(omsId, action, args);
      await attachJson(`OMS ${action} ${orderNo}`, { arguments: args, result });
      return result;
    } catch (error) {
      const message = String(error);
      if (!GRAPHQL_TIMEOUT.test(message)) throw error;
      await attachJson(`OMS ${action} ${orderNo}`, { arguments: args, error: message });
      annotate(
        `OMS ${action}`,
        `${orderNo}: OMS response timed out; the action carries on in the OMS and the next step checks it`,
      );
      return undefined;
    }
  }

  /**
   * @param sfccOrder - the order as SFCC has it (from `verifyOrderInSfcc`); expected values come
   *   from it when given, otherwise from what the test recorded
   * @param placedOrder - ledger entry (or `{ orderNo }`) of an earlier run; defaults to the order
   *   this test placed
   */
  async verifyOrderInOms(sfccOrder?: SfccOrder, placedOrder?: PlacedOrder) {
    const order = placedOrder ?? PlacedOrderLedger.fromTestObject(this.testObject);
    await test.step(`OMS - Verify order ${order.orderNo}`, async () => {
      if (!this.isConfigured) {
        annotate('OMS check skipped', `Set ${OmsSettings.missing.join(', ')}`);
        return;
      }
      const omsOrder = await this.getOrder(order.orderNo);
      await attachJson(`OMS order ${order.orderNo}`, omsOrder);

      const expected = sfccOrder ? fromSfccOrder(sfccOrder) : fromPlacedOrder(order);
      const table = new ComparisonTable('OMS');
      try {
        await this.verifyOrderDetails(omsOrder, order.orderNo, table);
        await this.verifyOrderStatus(omsOrder, table);
        await this.verifyCustomer(omsOrder, expected, table);
        await this.verifyLineItems(omsOrder, expected, table);
        await this.verifyShippingAddress(omsOrder, expected, table);
        await this.verifyTotals(omsOrder, expected, table);
      } finally {
        await table.attach(`OMS order ${order.orderNo} - ${expected.source} vs OMS`);
      }
      annotate(
        'OMS status',
        `${order.orderNo}: ${omsOrder.orderStatus?.status ?? '-'} (OMS id ${omsOrder.id})`,
      );
    });
  }

  // ---------- 1. Get the order ----------

  /**
   * One lookup, no waiting: fails at once when the OMS does not have the order, so a sync
   * problem shows up in the report instead of being waited out.
   */
  private async getOrder(orderNo: string): Promise<OmsOrder> {
    return test.step(`OMS - Get order ${orderNo}`, async () => {
      const omsOrder = await this.apiClient.getOrderByName(orderNo);
      expect(omsOrder, `Order ${orderNo} is present in the OMS`).not.toBeNull();
      return omsOrder as OmsOrder;
    });
  }

  // ---------- 2. Verify ----------

  /** OMS `name` and `platformId` both hold the SFCC order number. */
  private async verifyOrderDetails(omsOrder: OmsOrder, orderNo: string, table: ComparisonTable) {
    await test.step('OMS - Verify order number and platform', () => {
      table.equals('Order', 'name (SFCC order number)', omsOrder.name, orderNo);
      table.equals('Order', 'platformId', omsOrder.platformId, orderNo);
      table.info('Order', 'OMS id', omsOrder.id);
    });
  }

  private async verifyOrderStatus(omsOrder: OmsOrder, table: ComparisonTable) {
    await test.step('OMS - Verify order status', () => {
      table.satisfies(
        'Status',
        'platformCancelled',
        omsOrder.platformCancelled,
        'false',
        omsOrder.platformCancelled !== true,
      );
      table.satisfies(
        'Status',
        'orderStatus.cancelled',
        omsOrder.orderStatus?.cancelled,
        'not true',
        omsOrder.orderStatus?.cancelled !== true,
      );
      // e.g. "failed to release from nav": a step of processOrderInOms did not go through.
      const status = omsOrder.orderStatus?.status ?? '';
      table.satisfies(
        'Status',
        'orderStatus.status',
        status,
        'not "failed …"',
        !/fail/i.test(status),
      );
      table.info('Status', 'navExported', omsOrder.orderStatus?.navExported);
      // Newest audit by `createdAt` (not relying on the order the OMS lists them in).
      const latest = [...(omsOrder.orderAudits ?? [])].sort((a, b) =>
        (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
      )[0];
      if (latest) {
        // `action` holds the OMS reason, e.g. "could not find line item for {...}".
        const subStatus = latest.subStatus ? ` (${latest.subStatus})` : '';
        const action = latest.action ? ` - ${latest.action}` : '';
        table.info('Status', 'Latest audit', `${latest.status}${subStatus}${action}`);
      }
    });
  }

  private async verifyCustomer(omsOrder: OmsOrder, expected: OmsExpected, table: ComparisonTable) {
    await test.step('OMS - Verify customer email and currency', () => {
      if (expected.email) {
        table.equals(
          'Customer',
          'email',
          omsOrder.email?.toLowerCase(),
          expected.email.toLowerCase(),
        );
      }
      if (expected.currency) {
        table.equals('Customer', 'currency', omsOrder.currency, expected.currency);
      }
    });
  }

  /**
   * Every SFCC product line (matched by product id = OMS `sku`) must be in the OMS with the same
   * quantity and name; paid lines must have the same price after discounts. Lines with the same
   * sku are added up, because the OMS can split a line. OMS lines SFCC does not have fail.
   */
  private async verifyLineItems(omsOrder: OmsOrder, expected: OmsExpected, table: ComparisonTable) {
    await test.step('OMS - Verify line items, quantities and prices', () => {
      const lines = omsOrder.lineItems ?? [];
      const items = expected.items ?? [];
      if (!items.length) {
        table.satisfies('Line items', 'Line items', lines.length, '> 0', lines.length > 0);
        return noExpectedData('line items');
      }

      for (const item of items) {
        const area = `Item ${item.sku}${item.bonus ? ' (bonus)' : ''}`;
        const matches = lines.filter((line) => line.sku === item.sku);
        table.satisfies(area, 'In OMS', matches.length, '>= 1 line', matches.length > 0);
        if (!matches.length) continue;

        table.info(
          area,
          'orderLineNumber',
          matches.map((line) => line.lineItemDetail?.orderLineNumber ?? '-').join(', '),
        );
        const quantity = matches.reduce((sum, line) => sum + (line.quantity ?? 0), 0);
        table.equals(area, 'quantity', quantity, item.quantity);
        if (item.name) {
          const omsName = matches[0].name ?? matches[0].title ?? '';
          table.satisfies(
            area,
            'name',
            omsName,
            `matches "${item.name}"`,
            namesMatch(omsName, item.name),
          );
        }
        if (!item.bonus && item.lineTotal !== undefined) {
          const omsLineTotal = matches.reduce(
            (sum, line) =>
              sum + (line.price ?? 0) * (line.quantity ?? 0) - (line.totalDiscount ?? 0),
            0,
          );
          table.closeTo(area, 'price x quantity - totalDiscount', omsLineTotal, item.lineTotal);
        }
      }

      const expectedSkus = new Set(items.map((item) => item.sku));
      // The ledger has no bonus items, so free lines are only flagged when comparing with SFCC.
      const extra = lines
        .filter((line) => !expectedSkus.has(line.sku))
        .filter((line) => expected.source === 'SFCC' || isPaidLine(line))
        .map((line) => line.sku);
      table.satisfies(
        'Line items',
        `Lines not in ${expected.source}`,
        extra,
        '(none)',
        !extra.length,
      );
    });
  }

  private async verifyShippingAddress(
    omsOrder: OmsOrder,
    expected: OmsExpected,
    table: ComparisonTable,
  ) {
    await test.step('OMS - Verify shipping address', () => {
      const actual: OmsAddress = omsOrder.shippingAddress ?? {};
      const address = expected.shippingAddress;
      if (!address) {
        table.satisfies(
          'Shipping',
          'shippingAddress',
          omsOrder.shippingAddress ? 'present' : 'missing',
          'present',
          !!omsOrder.shippingAddress,
        );
        return noExpectedData('shipping address');
      }

      const text = (value?: string) => value?.trim() ?? '';
      const pairs: [string, string | undefined, string | undefined][] = [
        ['firstName', actual.firstName, address.firstName],
        ['lastName', actual.lastName, address.lastName],
        ['address1', actual.address1, address.address1],
        ['address2', actual.address2, address.address2],
        ['city', actual.city, address.city],
      ];
      for (const [field, omsValue, expectedValue] of pairs) {
        if (expectedValue) table.equals('Shipping', field, text(omsValue), text(expectedValue));
      }
      if (address.stateCode) {
        table.equals(
          'Shipping',
          'provinceCode (state)',
          text(actual.provinceCode).toUpperCase(),
          address.stateCode.toUpperCase(),
        );
      }
      if (address.countryCode) {
        table.equals(
          'Shipping',
          'countryCode',
          text(actual.countryCode).toUpperCase(),
          address.countryCode.toUpperCase(),
        );
      }
      if (address.postalCode) {
        // Either side may hold ZIP+4, so the 5-digit ZIP is compared.
        table.equals(
          'Shipping',
          'zip',
          text(actual.zip).slice(0, 5),
          address.postalCode.slice(0, 5),
        );
      }
      if (address.phone) {
        table.equals('Shipping', 'phone', digits(actual.phone), digits(address.phone));
      }
    });
  }

  /** OMS subtotal / tax / total against SFCC product subtotal / tax total / order total. */
  private async verifyTotals(omsOrder: OmsOrder, expected: OmsExpected, table: ComparisonTable) {
    await test.step('OMS - Verify order totals', () => {
      if (expected.subTotal === undefined && expected.total === undefined) {
        table.info('Totals', 'totalPrice', omsOrder.totalPrice);
        return noExpectedData('order totals');
      }
      if (expected.subTotal !== undefined) {
        table.closeTo('Totals', 'subtotalPrice', omsOrder.subtotalPrice, expected.subTotal);
      }
      if (expected.tax !== undefined) {
        table.closeTo('Totals', 'totalTax', omsOrder.totalTax, expected.tax);
      }
      if (expected.total !== undefined) {
        table.closeTo('Totals', 'totalPrice', omsOrder.totalPrice, expected.total);
      }
    });
  }
}

// ---------- expected values ----------

/** SFCC → OMS field mapping. */
function fromSfccOrder(sfccOrder: SfccOrder): OmsExpected {
  return {
    source: 'SFCC',
    email: sfccOrder.customerInfo?.email,
    currency: sfccOrder.currency,
    subTotal: sfccOrder.productSubTotal,
    tax: sfccOrder.taxTotal,
    total: sfccOrder.orderTotal,
    shippingAddress: fromSfccAddress(sfccOrder.shipments?.[0]?.shippingAddress),
    items: (sfccOrder.productItems ?? []).map((item) => ({
      sku: item.productId,
      name: item.productName?.trim(),
      quantity: item.quantity,
      lineTotal: item.priceAfterItemDiscount ?? item.price,
      bonus: !!item.bonusProductLineItem,
    })),
  };
}

function fromSfccAddress(address: SfccAddress | undefined): ExpectedAddress | undefined {
  if (!address) return undefined;
  return { ...address };
}

/** Used when the SFCC order is not available: what the test recorded at checkout. */
function fromPlacedOrder(order: PlacedOrder): OmsExpected {
  const address: PlacedAddress | undefined = order.shippingAddress;
  return {
    source: 'ledger',
    email: order.email,
    currency: order.currency,
    subTotal: order.totals?.subTotal,
    tax: order.totals?.tax,
    total: order.totals?.grandTotal,
    shippingAddress: address ? { ...address } : undefined,
    items: order.products?.map((product) => ({
      sku: product.pid,
      name: product.name,
      quantity: product.quantity,
      lineTotal: product.unitPrice === undefined ? undefined : product.unitPrice * product.quantity,
      bonus: false,
    })),
  };
}

// ---------- helpers ----------

/** The OMS marks a cancelled order with `orderStatus.cancelled` and/or a "cancel…" status. */
function isCancelled(omsOrder: OmsOrder | null): boolean {
  if (!omsOrder) return false;
  return (
    omsOrder.orderStatus?.cancelled === true || /cancel/i.test(omsOrder.orderStatus?.status ?? '')
  );
}

/**
 * The OMS marks a shipped order with `orderStatus.fulfilled`, a shipped/fulfilled
 * `platformFulfillmentStatus`, or nothing left to fulfil on any line.
 */
function isFulfilled(omsOrder: OmsOrder | null): boolean {
  if (!omsOrder) return false;
  if (omsOrder.orderStatus?.fulfilled === true) return true;
  if (/^(shipped|fulfilled)$/i.test(omsOrder.platformFulfillmentStatus ?? '')) return true;
  const lines = shippableLines(omsOrder);
  return lines.length > 0 && lines.every((line) => (line.fulfillableQuantity ?? 1) === 0);
}

/**
 * A line the shopper pays for. Free items (the "Mystery Adhesive PopGrip" bonus, gift-with-purchase
 * items) carry a price in the OMS with an equal `totalDiscount`, so the price alone is not enough.
 */
function isPaidLine(line: OmsLineItem): boolean {
  return (line.price ?? 0) * (line.quantity ?? 0) - (line.totalDiscount ?? 0) > 0;
}

/** Lines to ship: ordered (quantity > 0) and not cancelled (a partial cancel leaves those out). */
function shippableLines(omsOrder: OmsOrder): OmsLineItem[] {
  return (omsOrder.lineItems ?? []).filter(
    (line) => (line.quantity ?? 0) > 0 && !CANCELLED.test(line.status ?? ''),
  );
}

/** `count` different items from `list`, each picked with `RandomUtils.randomChoice`. */
function pickRandom<T>(list: T[], count: number): T[] {
  const left = [...list];
  const picked: T[] = [];
  while (picked.length < count && left.length) {
    const item = RandomUtils.randomChoice(left);
    picked.push(item);
    left.splice(left.indexOf(item), 1);
  }
  return picked;
}

/**
 * Lines that can be refunded: ordered (quantity > 0), not refunded already and not cancelled (a
 * line cancelled before shipping was never charged or shipped, so there is nothing to refund).
 */
function refundableLines(omsOrder: OmsOrder): OmsLineItem[] {
  return (omsOrder.lineItems ?? []).filter(
    (line) =>
      (line.quantity ?? 0) > 0 &&
      !REFUNDED.test(line.status ?? '') &&
      !CANCELLED.test(line.status ?? ''),
  );
}

function latestAudit(omsOrder: OmsOrder) {
  return [...(omsOrder.orderAudits ?? [])].sort((a, b) =>
    (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
  )[0];
}

/** Passes on `success: true`, or when the OMS says the step was already done. */
function expectSuccess(result: OmsOrderActionResult | null | undefined, step: string) {
  const message = result?.message ?? '';
  expect(
    result?.success === true || ALREADY_DONE.test(message),
    `${step} succeeds${message ? ` - OMS: ${message}` : ''}`,
  ).toBe(true);
}

/**
 * Case- and whitespace-insensitive; also passes when one name contains the other.
 * SFCC names use an em dash ("White — MagSafe …") where the OMS has a hyphen, so dashes are equal.
 */
function namesMatch(omsName: string, expectedName: string): boolean {
  const normalize = (name: string) =>
    name
      .toLowerCase()
      .replace(/[‐-―−]/g, '-')
      .replace(/\s+/g, ' ')
      .trim();
  const oms = normalize(omsName);
  const expected = normalize(expectedName);
  return !!oms && (oms === expected || oms.includes(expected) || expected.includes(oms));
}

function digits(value: string | undefined): string {
  return (value ?? '').replace(/\D/g, '');
}

function noExpectedData(what: string) {
  annotate('OMS check skipped', `No expected ${what} for this order`);
}
