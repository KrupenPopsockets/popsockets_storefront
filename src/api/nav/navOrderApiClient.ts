import { APIRequestContext } from '@playwright/test';
import { BaseApiClient } from '../common/baseApiClient';
import { env, envList, envNumber, missingEnv } from '../common/apiConfig';

/**
 * Settings for Dynamics NAV OData v4 web services, read from the environment file.
 *
 * - NAV_BASE_URL (required): service root up to the instance, e.g. https://nav-host:7048/DynamicsNAV110
 * - NAV_COMPANY (required): company name exactly as in NAV.
 * - NAV_USERNAME / NAV_PASSWORD (required): NavUserPassword credentials, or the user's
 *   Web Service Access Key as the password. Windows (NTLM) auth is not supported by
 *   Playwright's request context.
 * - NAV_SALES_ORDER_SERVICE: published web service for page 42 "Sales Order" (default `SalesOrder`).
 * - NAV_POSTED_INVOICE_SERVICE: optional published service for posted sales invoices; checked when
 *   the sales order is gone (shipped and invoiced orders are deleted from Sales Orders).
 * - NAV_ORDER_ID_FIELD: field that holds the SFCC order number (default `External_Document_No`).
 * - NAV_STATUS_FIELD: default `Status` (Open / Released / Pending Approval ...).
 * - NAV_EXPECTED_STATUSES: comma list; when set, the check waits until the sales order has one of them.
 * - NAV_SYNC_TIMEOUT_MS: how long to wait for the order to arrive (default 30 min).
 */
export class NavApiSettings {
  static readonly REQUIRED = ['NAV_BASE_URL', 'NAV_COMPANY', 'NAV_USERNAME', 'NAV_PASSWORD'];

  static get missing(): string[] {
    return missingEnv(NavApiSettings.REQUIRED);
  }

  static get salesOrderService(): string {
    return env('NAV_SALES_ORDER_SERVICE') ?? 'SalesOrder';
  }

  static get postedInvoiceService(): string | undefined {
    return env('NAV_POSTED_INVOICE_SERVICE');
  }

  static get orderIdField(): string {
    return env('NAV_ORDER_ID_FIELD') ?? 'External_Document_No';
  }

  static get statusField(): string {
    return env('NAV_STATUS_FIELD') ?? 'Status';
  }

  static get expectedStatuses(): string[] {
    return envList('NAV_EXPECTED_STATUSES');
  }

  static get syncTimeoutMs(): number {
    return envNumber('NAV_SYNC_TIMEOUT_MS', 30 * 60_000);
  }

  /** `<base>/ODataV4/Company('<company>')/<service>`; quotes in the company name are doubled. */
  static serviceUrl(service: string): string {
    const base = (env('NAV_BASE_URL') ?? '').replace(/\/+$/, '');
    const company = encodeURIComponent((env('NAV_COMPANY') ?? '').replace(/'/g, "''"));
    return `${base}/ODataV4/Company('${company}')/${service}`;
  }
}

/** Reads sales documents from NAV OData web services. Returns raw records. No assertions. */
export class NavOrderApiClient extends BaseApiClient {
  constructor(request: APIRequestContext) {
    super(request, 'NAV');
  }

  /** Open sales order whose order-id field equals `orderNo`, or `null`. */
  async findSalesOrder(orderNo: string): Promise<Record<string, any> | null> {
    return this.findByOrderId(NavApiSettings.salesOrderService, orderNo);
  }

  /** Posted sales invoice for `orderNo`, or `null` (also `null` when no service is configured). */
  async findPostedInvoice(orderNo: string): Promise<Record<string, any> | null> {
    const service = NavApiSettings.postedInvoiceService;
    return service ? this.findByOrderId(service, orderNo) : null;
  }

  private async findByOrderId(
    service: string,
    orderNo: string,
  ): Promise<Record<string, any> | null> {
    const filterValue = orderNo.replace(/'/g, "''");
    const response = await this.request.get(NavApiSettings.serviceUrl(service), {
      params: { $filter: `${NavApiSettings.orderIdField} eq '${filterValue}'`, $top: '1' },
      headers: { Accept: 'application/json' },
    });
    const body = await this.readJson(response, `${service} lookup for ${orderNo}`);
    return (body?.value?.[0] as Record<string, any>) ?? null;
  }
}
