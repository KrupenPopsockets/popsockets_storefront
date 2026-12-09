import { test, expect } from '@playwright/test';
import { getField } from '../api/common/apiConfig';
import { NavApiSettings, NavOrderApiClient } from '../api/nav/navOrderApiClient';
import { PlacedOrder } from '../utils/placedOrderLedger';
import { annotate, attachJson, SYNC_POLL_INTERVALS } from '../utils/reportUtils';

type NavDocument = { kind: 'Sales order' | 'Posted invoice'; record: Record<string, any> };

/** Checks that an order reached Dynamics NAV (read-only). */
export class NavOrderFlow {
  private readonly apiClient: NavOrderApiClient;

  constructor(apiClient: NavOrderApiClient) {
    this.apiClient = apiClient;
  }

  get isConfigured(): boolean {
    return NavApiSettings.missing.length === 0;
  }

  get syncTimeoutMs(): number {
    return NavApiSettings.syncTimeoutMs;
  }

  /**
   * Waits until NAV has a sales order (or, once invoiced, a posted invoice) for the order.
   * When NAV_EXPECTED_STATUSES is set, an open sales order must reach one of those statuses;
   * a posted invoice counts as done. Without NAV settings it records a "skipped" annotation.
   */
  async verifyOrderInNav(order: PlacedOrder) {
    await test.step(`NAV - Verify order ${order.orderNo}`, async () => {
      if (!this.isConfigured) {
        annotate('NAV check skipped', `Set ${NavApiSettings.missing.join(', ')}`);
        return;
      }
      const statusField = NavApiSettings.statusField;
      const expectedStatuses = NavApiSettings.expectedStatuses.map((status) =>
        status.toLowerCase(),
      );
      let document: NavDocument | null = null;

      await expect
        .poll(
          async () => {
            document = await this.findDocument(order.orderNo);
            if (!document) return 'missing';
            if (document.kind === 'Posted invoice' || !expectedStatuses.length) return 'ok';
            const status = String(getField(document.record, statusField) ?? '').toLowerCase();
            return expectedStatuses.includes(status) ? 'ok' : `status ${status}`;
          },
          {
            message:
              `Order ${order.orderNo} is in NAV (${NavApiSettings.orderIdField})` +
              (expectedStatuses.length ? ` with status ${expectedStatuses.join(' / ')}` : ''),
            timeout: this.syncTimeoutMs,
            intervals: SYNC_POLL_INTERVALS,
          },
        )
        .toBe('ok');

      const found = document as NavDocument | null;
      if (!found) return;
      await attachJson(`NAV ${found.kind.toLowerCase()} ${order.orderNo}`, found.record);
      annotate(
        'NAV document',
        `${order.orderNo}: ${found.kind} ${String(found.record.No ?? '')}, ` +
          `${statusField}=${String(getField(found.record, statusField) ?? '-')}`,
      );
    });
  }

  private async findDocument(orderNo: string): Promise<NavDocument | null> {
    const salesOrder = await this.apiClient.findSalesOrder(orderNo);
    if (salesOrder) return { kind: 'Sales order', record: salesOrder };
    const postedInvoice = await this.apiClient.findPostedInvoice(orderNo);
    return postedInvoice ? { kind: 'Posted invoice', record: postedInvoice } : null;
  }
}
