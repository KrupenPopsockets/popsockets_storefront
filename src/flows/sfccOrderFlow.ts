import { test, expect } from '@playwright/test';
import { TestObject } from '../dataObjects/testObject';
import { SfccAuthClient } from '../api/sfcc/sfccAuthClient';
import { SfccOrderApiClient } from '../api/sfcc/sfccOrderApiClient';
import { SfccJobApiClient } from '../api/sfcc/sfccJobApiClient';
import { SfccJobExecution } from '../api/sfcc/sfccJobTypes';
import { SfccSettings } from '../api/sfcc/sfccConfig';
import { SfccAddress, SfccOrder } from '../api/sfcc/sfccOrderTypes';
import { OmsLineCancelRequest, OmsRefundRequest } from '../api/oms/omsOrderTypes';
import { ComparisonTable } from '../utils/comparisonTable';
import { PlacedAddress, PlacedOrder, PlacedOrderLedger } from '../utils/placedOrderLedger';
import { annotate, attachJson, SYNC_POLL_INTERVALS } from '../utils/reportUtils';
import { Constants } from 'popsocket_base';

/** Order statuses that mean the order was not placed or no longer stands. */
const INVALID_ORDER_STATUSES = ['created', 'failed', 'cancelled', 'replaced'];

/** Refund statuses, events and attribute names, e.g. `REFUNDED`, `REFUND`, `c_Adyen_refund...`. */
const REFUND = /refund/i;

/**
 * Verifies an order in SFCC through SCAPI (read-only). The steps follow the "SFCC SCAPI"
 * Postman collection:
 *
 *   1. Get access token   (Account Manager, client credentials)
 *   2. Get order          (SCAPI checkout/orders/v1)
 *   3. Verify the order against what the checkout placed:
 *      status → customer → products → shipping → billing address → totals → payment
 *
 * `runOrderJob` then runs the SFCC job that hands the order on (Postman "Job Execution" and
 * "Job Execution Status"), before the OMS steps.
 *
 * Every check goes through a `ComparisonTable`: it soft-asserts (one run reports every
 * mismatch) and adds a row to the "expected vs SFCC" table attached to the report, next to
 * the expected order and the raw SFCC order JSON.
 */
export class SfccOrderFlow {
  private readonly authClient: SfccAuthClient;
  private readonly orderClient: SfccOrderApiClient;
  private readonly jobClient: SfccJobApiClient;
  private readonly testObject: TestObject;
  private accessToken = '';
  private accessTokenExpiresAt = 0;

  constructor(
    authClient: SfccAuthClient,
    orderClient: SfccOrderApiClient,
    jobClient: SfccJobApiClient,
    testObject: TestObject,
  ) {
    this.authClient = authClient;
    this.orderClient = orderClient;
    this.jobClient = jobClient;
    this.testObject = testObject;
  }

  get isConfigured(): boolean {
    return SfccSettings.missing.length === 0;
  }

  get exportTimeoutMs(): number {
    return SfccSettings.exportTimeoutMs;
  }

  /**
   * Looks the order up in SFCC and compares it with what was placed.
   * Defaults to the order this test placed (`testObject`); pass a ledger entry to check
   * an order from an earlier run.
   * @returns the SFCC order, so later checks (OMS) can compare against it
   */
  async verifyOrderInSfcc(order?: PlacedOrder): Promise<SfccOrder> {
    const expected = order ?? PlacedOrderLedger.fromTestObject(this.testObject);
    return test.step(`SFCC - Verify order ${expected.orderNo}`, async () => {
      this.assertConfigured();
      // What the test placed, attached next to "SFCC order <no>" so both can be compared.
      await attachJson(`Expected order ${expected.orderNo} (placed by test)`, expected);

      const table = new ComparisonTable('SFCC');
      try {
        const sfccOrder = await this.getOrder(expected.orderNo, table);

        await this.verifyOrderStatus(sfccOrder, table);
        await this.verifyCustomer(sfccOrder, expected, table);
        await this.verifyProducts(sfccOrder, expected, table);
        await this.verifyShipping(sfccOrder, expected, table);
        await this.verifyBillingAddress(sfccOrder, expected, table);
        await this.verifyTotals(sfccOrder, expected, table);
        await this.verifyPayment(sfccOrder, expected, table);
        return sfccOrder;
      } finally {
        // Attached even when a hard check stops the step, so the report shows how far it got.
        await table.attach(`SFCC order ${expected.orderNo} - expected vs SFCC`);
      }
    });
  }

  /** Waits until SFCC marks the order exported (sent on to the OMS); fails at once on `failed`. */
  async waitForOrderExport(orderNo: string) {
    await test.step(`SFCC - Wait for order ${orderNo} to be exported`, async () => {
      this.assertConfigured();
      let exportStatus = '';
      await expect
        .poll(
          async () => {
            const sfccOrder = await this.orderClient.getOrder(orderNo, await this.getAccessToken());
            exportStatus = sfccOrder?.exportStatus ?? '';
            return exportStatus;
          },
          {
            message: `SFCC exportStatus of ${orderNo} reaches "exported"`,
            timeout: this.exportTimeoutMs,
            intervals: SYNC_POLL_INTERVALS,
          },
        )
        .toMatch(/^(exported|failed)$/);
      expect(exportStatus, `SFCC export of order ${orderNo}`).toBe('exported');
      annotate('SFCC export', `${orderNo}: exported`);
    });
  }

  /**
   * Runs the order job (`SFCC_ORDER_JOB_ID`, default `AdyenProcessCustomObjects`) and checks its
   * status every `SFCC_JOB_POLL_INTERVAL_MS` (5 s) until it is OK. Fails at once when the job
   * ends with an error or is aborted. Skipped on production, because it changes data.
   *
   * The job is site-wide, so tests running in parallel collide: SCAPI refuses a second start
   * ("Job Already Running", HTTP 400) or the execution ends with exit code `JOB ALREADY RUNNING`.
   * Either way the job is started again after `SFCC_JOB_POLL_INTERVAL_MS`, until
   * `SFCC_JOB_TIMEOUT_MS`, so this test's own run processes its order.
   */
  async runOrderJob() {
    const jobId = SfccSettings.orderJobId;
    await test.step(`SFCC - Run job ${jobId}`, async () => {
      if (Constants.EnvironmentVariables.ENVIRONMENT?.toLowerCase() === 'production') return;
      this.assertConfigured();
      const deadline = Date.now() + SfccSettings.jobTimeoutMs;
      let busyAttempts = 0;

      for (;;) {
        const accessToken = await this.getAccessToken();
        const started = await this.jobClient.startJobExecution(jobId, accessToken);
        const execution = started
          ? await this.waitForJobExecution(jobId, started, accessToken)
          : null;
        if (execution && !isJobAlreadyRunning(execution)) {
          await attachJson(`SFCC job ${jobId} execution ${execution.id}`, execution);
          expect(jobState(execution), `Job ${jobId} execution ${execution.id} status`).toBe('ok');
          const retries = busyAttempts ? ` (after ${busyAttempts} "already running" retries)` : '';
          annotate(
            'SFCC job',
            `${jobId} execution ${execution.id}: ${execution.status ?? 'OK'}${retries}`,
          );
          return;
        }
        busyAttempts += 1;
        expect(
          Date.now() + SfccSettings.jobPollIntervalMs,
          `Job ${jobId} could start within ${SfccSettings.jobTimeoutMs} ms (another run kept it busy)`,
        ).toBeLessThan(deadline);
        await new Promise((resolve) => setTimeout(resolve, SfccSettings.jobPollIntervalMs));
      }
    });
  }

  /** Polls one job execution until it is no longer running. */
  private async waitForJobExecution(
    jobId: string,
    started: SfccJobExecution,
    accessToken: string,
  ): Promise<SfccJobExecution> {
    expect(started.id, `Job ${jobId} returns an execution id`).toBeTruthy();
    let execution: SfccJobExecution = started;
    await test.step(`SFCC - Job execution status ${started.id}`, async () => {
      await expect
        .poll(
          async () => {
            execution = await this.jobClient.getJobExecution(jobId, started.id, accessToken);
            return jobState(execution);
          },
          {
            message: `Job ${jobId} execution ${started.id} finishes`,
            timeout: SfccSettings.jobTimeoutMs,
            intervals: [SfccSettings.jobPollIntervalMs],
          },
        )
        .not.toBe('running');
    });
    return execution;
  }

  /**
   * After the OMS fulfillment: SCAPI get order every `SFCC_FULFILLMENT_POLL_INTERVAL_MS` (10 s),
   * up to `SFCC_FULFILLMENT_TIMEOUT_MS` (5 min), until `shippingStatus` is `shipped` (the OMS sends
   * the shipment back to SFCC on a delay). The result goes in an "SFCC order <no> - fulfillment"
   * table: shipping status checked; order status, export status and each shipment's status and
   * tracking number as info. With `options.cancelled` (after a partial cancel) each product line's
   * `externalLineItemStatus` is added as info, the cancelled ones marked.
   * @param orderNo - SFCC order number; defaults to the order this test placed
   * @param options.cancelled - what `omsOrderFlow.cancelLineItemsInOms` returned
   */
  async verifyOrderFulfilledInSfcc(
    orderNo?: string,
    options: { cancelled?: OmsLineCancelRequest } = {},
  ) {
    const cancelledSkus = new Set(options.cancelled?.skus ?? []);
    const name = orderNo ?? PlacedOrderLedger.fromTestObject(this.testObject).orderNo;
    await test.step(`SFCC - Verify order ${name} is shipped`, async () => {
      this.assertConfigured();
      let sfccOrder: SfccOrder | null = null;
      await expect
        .poll(
          async () => {
            sfccOrder = await this.orderClient.getOrder(name, await this.getAccessToken());
            return sfccOrder?.shippingStatus;
          },
          {
            message: `SFCC shippingStatus of ${name} reaches "shipped"`,
            timeout: SfccSettings.fulfillmentTimeoutMs,
            intervals: [SfccSettings.fulfillmentPollIntervalMs],
          },
        )
        .toBe('shipped')
        .catch(() => {
          // Fall through: the table below shows what SFCC has and fails the check.
        });
      expect(sfccOrder, `Order ${name} exists in SFCC`).not.toBeNull();
      const order = sfccOrder as unknown as SfccOrder;
      await attachJson(`SFCC order ${name} (after fulfillment)`, order);

      const table = new ComparisonTable('SFCC');
      try {
        table.equals('Fulfillment', 'Shipping status', order.shippingStatus, 'shipped');
        table.satisfies(
          'Fulfillment',
          'Order status',
          order.status,
          'not cancelled / failed',
          !['cancelled', 'failed'].includes(order.status),
        );
        table.info('Fulfillment', 'Export status', order.exportStatus);
        for (const shipment of order.shipments ?? []) {
          const area = `Shipment ${shipment.shipmentId ?? ''}`.trim();
          table.info(area, 'Shipping status', shipment.shippingStatus);
          table.info(area, 'Tracking number', shipment.trackingNumber);
        }
        if (cancelledSkus.size) {
          for (const item of order.productItems ?? []) {
            const tag = cancelledSkus.has(item.productId) ? ' (cancelled in OMS)' : '';
            table.info(
              `Item ${item.productId}${tag}`,
              'externalLineItemStatus',
              item.externalLineItemStatus,
            );
          }
        }
      } finally {
        await table.attach(`SFCC order ${name} - fulfillment`);
      }
      annotate(
        'SFCC fulfillment',
        `${name}: shippingStatus ${order.shippingStatus ?? '-'}, status ${order.status}`,
      );
    });
  }

  /**
   * After the OMS refund (`refund_line_items` sends it on to SFCC): SCAPI get order every
   * `SFCC_FULFILLMENT_POLL_INTERVAL_MS` (10 s), up to `SFCC_REFUND_TIMEOUT_MS` (5 min), until the
   * order shows a refund: a refunded line has a "refund…" `externalLineItemStatus`, the Adyen event
   * is a refund, or a refund attribute appears. The "SFCC order <no> - <type> refund" table checks
   * that, that every refunded line is `REFUNDED` and, for a partial refund, that the other paid
   * lines are not; order status, payment status, the Adyen event (`REFUND`) and refund attributes
   * are info rows.
   * @param refund - what the OMS refund step returned; nothing is checked without it
   */
  async verifyOrderRefundedInSfcc(refund: OmsRefundRequest | undefined, orderNo?: string) {
    const name = orderNo ?? PlacedOrderLedger.fromTestObject(this.testObject).orderNo;
    await test.step(`SFCC - Verify order ${name} is refunded`, async () => {
      if (!refund) {
        annotate('SFCC refund check skipped', 'No refund was sent');
        return;
      }
      this.assertConfigured();
      let sfccOrder: SfccOrder | null = null;
      await expect
        .poll(
          async () => {
            sfccOrder = await this.orderClient.getOrder(name, await this.getAccessToken());
            return sfccOrder ? refundSigns(sfccOrder, refund.skus).length > 0 : false;
          },
          {
            message: `SFCC order ${name} shows the refund`,
            timeout: SfccSettings.refundTimeoutMs,
            intervals: [SfccSettings.fulfillmentPollIntervalMs],
          },
        )
        .toBe(true)
        .catch(() => {
          // Fall through: the table below shows what SFCC has and fails the check.
        });
      expect(sfccOrder, `Order ${name} exists in SFCC`).not.toBeNull();
      const order = sfccOrder as unknown as SfccOrder;
      await attachJson(`SFCC order ${name} (after ${refund.type} refund)`, order);

      const signs = refundSigns(order, refund.skus);
      const refunded = new Set(refund.skus);
      const table = new ComparisonTable('SFCC');
      try {
        table.satisfies(
          'Refund',
          'Refund recorded',
          signs.length ? signs.join('; ') : 'nothing',
          'a refund status / event / attribute',
          signs.length > 0,
        );
        for (const item of order.productItems ?? []) {
          const isRefunded = refunded.has(item.productId);
          const area = `Item ${item.productId}${isRefunded ? ' (refunded)' : ''}`;
          const status = item.externalLineItemStatus ?? '';
          if (isRefunded) {
            table.satisfies(
              area,
              'externalLineItemStatus',
              status,
              'REFUNDED',
              REFUND.test(status),
            );
          } else if (refund.type === 'partial' && !item.bonusProductLineItem) {
            table.satisfies(
              area,
              'externalLineItemStatus',
              status,
              'not refunded',
              !REFUND.test(status),
            );
          } else {
            table.info(area, 'externalLineItemStatus', status);
          }
        }
        table.info('Order', 'Status', order.status);
        table.info('Order', 'Payment status', order.paymentStatus);
        table.info('Order', 'Adyen event', order.c_Adyen_eventCode);
        for (const [key, value] of Object.entries(order)) {
          if (REFUND.test(key)) table.info('Order', key, value);
        }
      } finally {
        await table.attach(`SFCC order ${name} - ${refund.type} refund`);
      }
      annotate('SFCC refund', `${name}: ${signs.join('; ') || 'no refund found'}`);
    });
  }

  // ---------- 1. Access token ----------

  /** Fetches a token on first use and reuses it until a minute before it expires. */
  private async getAccessToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.accessTokenExpiresAt) return this.accessToken;
    await test.step('SFCC - Get access token', async () => {
      const token = await this.authClient.getAccessToken();
      expect(token.accessToken, 'Access token is returned').toBeTruthy();
      expect(token.tokenType.toLowerCase(), 'Token type').toBe('bearer');
      expect(token.scope, 'Token scope includes sfcc.orders').toContain('sfcc.orders');
      this.accessToken = token.accessToken;
      this.accessTokenExpiresAt = Date.now() + Math.max(token.expiresIn - 60, 30) * 1000;
    });
    return this.accessToken;
  }

  // ---------- 2. Get order ----------

  /** Stops the verification (hard assertion) when the order is not in SFCC. */
  private async getOrder(orderNo: string, table: ComparisonTable): Promise<SfccOrder> {
    expect(orderNo, 'Order number to look up').toBeTruthy();
    const accessToken = await this.getAccessToken();
    return test.step(`SFCC - Get order ${orderNo}`, async () => {
      const sfccOrder = await this.orderClient.getOrder(orderNo, accessToken);
      expect(sfccOrder, `Order ${orderNo} exists in SFCC`).not.toBeNull();
      const found = sfccOrder as SfccOrder;
      await attachJson(`SFCC order ${orderNo}`, found);
      table.equals('Order', 'Order number', found.orderNo, orderNo);
      return found;
    });
  }

  // ---------- 3. Verify ----------

  private async verifyOrderStatus(sfccOrder: SfccOrder, table: ComparisonTable) {
    await test.step('SFCC - Verify order status', () => {
      table.satisfies(
        'Status',
        'Order status',
        sfccOrder.status,
        `not ${INVALID_ORDER_STATUSES.join('/')}`,
        !INVALID_ORDER_STATUSES.includes(sfccOrder.status),
      );
      table.satisfies(
        'Status',
        'Export status',
        sfccOrder.exportStatus,
        'not failed',
        sfccOrder.exportStatus !== 'failed',
      );
    });
  }

  private async verifyCustomer(
    sfccOrder: SfccOrder,
    expected: PlacedOrder,
    table: ComparisonTable,
  ) {
    await test.step('SFCC - Verify customer email and account', () => {
      const customer = sfccOrder.customerInfo;
      if (expected.email) {
        table.equals(
          'Customer',
          'Email',
          customer?.email?.toLowerCase(),
          expected.email.toLowerCase(),
        );
      } else {
        this.noExpectedData('customer email');
      }
      // A registered shopper's order is linked to the account by its customer number.
      if (expected.registered) {
        table.satisfies(
          'Customer',
          'Customer number (registered)',
          customer?.customerNo,
          'present',
          !!customer?.customerNo,
        );
      } else {
        table.info('Customer', 'Customer number', customer?.customerNo);
      }
    });
  }

  /**
   * Each product the test added must be on the order once, with the same name, quantity and
   * price. The free bonus item and other promotion items are ignored; any other paid item fails.
   */
  private async verifyProducts(
    sfccOrder: SfccOrder,
    expected: PlacedOrder,
    table: ComparisonTable,
  ) {
    await test.step('SFCC - Verify products, quantities and prices', () => {
      const items = sfccOrder.productItems ?? [];
      expect(items.length, 'Order has product line items').toBeGreaterThan(0);

      const expectedProducts = expected.products ?? [];
      if (!expectedProducts.length) return this.noExpectedData('products');

      for (const product of expectedProducts) {
        const area = `Product ${product.pid}`;
        const lines = items.filter(
          (item) => item.productId === product.pid && !item.bonusProductLineItem,
        );
        table.equals(area, 'Line items', lines.length, 1);
        const line = lines[0];
        if (!line) continue;

        table.equals(area, 'Quantity', line.quantity, product.quantity);
        if (product.name) table.equals(area, 'Name', line.productName?.trim(), product.name);
        if (product.unitPrice !== undefined) {
          // After product promotions, so a PDP promo price still matches.
          table.closeTo(
            area,
            `Line price (${product.unitPrice} x ${product.quantity})`,
            line.priceAfterItemDiscount ?? line.price,
            product.unitPrice * product.quantity,
          );
        }
      }

      const expectedIds = new Set(expectedProducts.map((product) => product.pid));
      const unexpectedPaidItems = items
        .filter(
          (item) =>
            !expectedIds.has(item.productId) &&
            !item.bonusProductLineItem &&
            (item.priceAfterItemDiscount ?? item.price ?? 0) > 0,
        )
        .map((item) => item.productId);
      table.satisfies(
        'Products',
        'Paid items the test did not add',
        unexpectedPaidItems,
        '(none)',
        unexpectedPaidItems.length === 0,
      );
    });
  }

  private async verifyShipping(
    sfccOrder: SfccOrder,
    expected: PlacedOrder,
    table: ComparisonTable,
  ) {
    await test.step('SFCC - Verify shipping address and method', () => {
      const shipments = sfccOrder.shipments ?? [];
      expect(shipments.length, 'Order has a shipment').toBeGreaterThan(0);
      if (!expected.shippingAddress) {
        this.noExpectedData('shipping address');
      } else {
        compareAddress(table, 'Shipping', shipments[0].shippingAddress, expected.shippingAddress);
      }
      if (expected.shippingMethodId) {
        table.equals(
          'Shipping',
          'Shipping method',
          shipments[0].shippingMethod?.id,
          expected.shippingMethodId,
        );
      }
    });
  }

  /**
   * The billing address on the order must be the one sent with the payment: the shipping address,
   * or a different billing address when the test used one.
   */
  private async verifyBillingAddress(
    sfccOrder: SfccOrder,
    expected: PlacedOrder,
    table: ComparisonTable,
  ) {
    await test.step('SFCC - Verify billing address', () => {
      if (!expected.billingAddress) {
        table.satisfies(
          'Billing',
          'Billing address',
          sfccOrder.billingAddress ? 'present' : 'missing',
          'present',
          !!sfccOrder.billingAddress,
        );
        return this.noExpectedData('billing address');
      }
      compareAddress(table, 'Billing', sfccOrder.billingAddress, expected.billingAddress);
    });
  }

  /**
   * Compares SFCC totals with the totals the shopper saw at checkout.
   * SCAPI `shippingTotal` is compared with shipping cost minus shipping discount.
   */
  private async verifyTotals(sfccOrder: SfccOrder, expected: PlacedOrder, table: ComparisonTable) {
    await test.step('SFCC - Verify order totals', () => {
      if (expected.currency)
        table.equals('Totals', 'Currency', sfccOrder.currency, expected.currency);
      const totals = expected.totals;
      if (!totals) {
        table.info('Totals', 'Order total', sfccOrder.orderTotal);
        return this.noExpectedData('order totals');
      }
      table.closeTo('Totals', 'Product subtotal', sfccOrder.productSubTotal, totals.subTotal);
      table.closeTo(
        'Totals',
        'Shipping (after shipping discount)',
        sfccOrder.shippingTotal,
        totals.shippingCost - totals.shippingDiscount,
      );
      table.closeTo('Totals', 'Tax', sfccOrder.taxTotal, totals.tax);
      table.closeTo('Totals', 'Order total', sfccOrder.orderTotal, totals.grandTotal);
    });
  }

  /**
   * The payment instruments must cover the whole order total. SCAPI keeps the charged amount
   * in `paymentTransaction.amount`, not on the instrument. When the test knows the card, its
   * type and last 4 digits are compared too.
   */
  private async verifyPayment(sfccOrder: SfccOrder, expected: PlacedOrder, table: ComparisonTable) {
    await test.step('SFCC - Verify payment', () => {
      const instruments = sfccOrder.paymentInstruments ?? [];
      expect(instruments.length, 'Order has a payment instrument').toBeGreaterThan(0);
      const paid = instruments.reduce(
        (sum, instrument) => sum + (instrument.paymentTransaction?.amount ?? 0),
        0,
      );
      table.closeTo('Payment', 'Amount = order total', paid, sfccOrder.orderTotal ?? 0);

      const card = instruments[0]?.paymentCard;
      if (expected.payment?.cardType) {
        table.equals(
          'Payment',
          'Card type',
          normalizeCardType(card?.cardType),
          normalizeCardType(expected.payment.cardType),
        );
      }
      if (expected.payment?.lastDigits) {
        table.equals(
          'Payment',
          'Card last 4 digits',
          card?.numberLastDigits,
          expected.payment.lastDigits,
        );
      }
    });
  }

  // ---------- helpers ----------

  private assertConfigured() {
    expect(SfccSettings.missing, 'SFCC SCAPI settings missing from the environment file').toEqual(
      [],
    );
  }

  /** Orders looked up by ORDER_NUMBER alone have no expected values to compare. */
  private noExpectedData(what: string) {
    annotate('SFCC check skipped', `No expected ${what} for this order`);
  }
}

/**
 * Adds one row per expected address field (fields the test did not set are skipped).
 * Country is compared case-insensitively; SFCC may store ZIP+4, so only the start of the
 * postal code that the test sent is compared.
 */
function compareAddress(
  table: ComparisonTable,
  area: string,
  actual: SfccAddress | undefined,
  expected: PlacedAddress,
) {
  const sfcc = actual ?? {};
  const fields = ['firstName', 'lastName', 'address1', 'address2', 'city', 'stateCode'] as const;
  for (const field of fields) {
    if (expected[field]) table.equals(area, field, sfcc[field]?.trim(), expected[field]);
  }
  if (expected.countryCode) {
    table.equals(
      area,
      'countryCode',
      sfcc.countryCode?.toUpperCase(),
      expected.countryCode.toUpperCase(),
    );
  }
  if (expected.postalCode) {
    table.equals(
      area,
      'postalCode',
      sfcc.postalCode?.slice(0, expected.postalCode.length),
      expected.postalCode,
    );
  }
}

/** `Mastercard` / `mastercard` / `master card` → `mastercard`. */
function normalizeCardType(cardType: string | undefined): string {
  return (cardType ?? '').toLowerCase().replace(/[\s_-]/g, '');
}

/**
 * `ok` when the job finished with an OK exit status, `error` when it failed or was aborted,
 * `running` while it is pending or running.
 */
/** The execution was refused because another execution of the same job was running. */
function isJobAlreadyRunning(execution: SfccJobExecution): boolean {
  return /already running/i.test(`${execution.exitStatus?.code ?? ''} ${execution.status ?? ''}`);
}

function jobState(execution: SfccJobExecution): 'ok' | 'error' | 'running' {
  const status = (execution.status ?? '').toUpperCase();
  const executionStatus = (execution.executionStatus ?? '').toLowerCase();
  const exitStatus = (
    execution.exitStatus?.status ??
    execution.exitStatus?.code ??
    ''
  ).toUpperCase();
  if (status === 'OK') return 'ok';
  if (['ERROR', 'ABORTED'].includes(status) || executionStatus === 'aborted') return 'error';
  if (executionStatus === 'finished') return exitStatus === 'OK' ? 'ok' : 'error';
  return 'running';
}

/**
 * What in the SFCC order shows a refund: a refunded line's `externalLineItemStatus`, the Adyen
 * event code, or any order attribute whose name contains "refund" and has a value.
 */
function refundSigns(order: SfccOrder, refundedSkus: string[]): string[] {
  const signs: string[] = [];
  for (const item of order.productItems ?? []) {
    if (refundedSkus.includes(item.productId) && REFUND.test(item.externalLineItemStatus ?? '')) {
      signs.push(`${item.productId}: ${item.externalLineItemStatus}`);
    }
  }
  if (REFUND.test(order.c_Adyen_eventCode ?? '')) {
    signs.push(`Adyen event ${order.c_Adyen_eventCode}`);
  }
  // Custom attributes (`c_…`) are not in the type, so the order is read as a plain record.
  for (const [key, value] of Object.entries(order as Record<string, unknown>)) {
    if (
      REFUND.test(key) &&
      value !== null &&
      value !== undefined &&
      value !== '' &&
      value !== false
    ) {
      signs.push(key);
    }
  }
  return signs;
}
