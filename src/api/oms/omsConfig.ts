import { env, envNumber, missingEnv } from '../common/apiConfig';

/**
 * OMS GraphQL settings, read from the environment file. Names match the
 * "SFCC --- SCAPI --- OMS" Postman collection ("Get Order by Name" request).
 *
 * - OMS_BASE_URL (required): Postman `base_url_oms`, without `/graphql`
 * - OMS_API_TOKEN (required): Postman `api_token_oms`, sent as `Authorization: Bearer <token>`
 * - OMS_GRAPHQL_PATH: default `/graphql`
 * - OMS_SYNC_FIRST_WAIT_MS: wait after the first "Sync Missing Order" call (default 10 s)
 * - OMS_SYNC_POLL_INTERVAL_MS: wait between later calls (default 5 s)
 * - OMS_SYNC_TIMEOUT_MS: wait for syncStatus = ALREADY_EXISTS (default 30 s)
 * - OMS_CANCEL_RETRY_WAIT_MS: wait between the two "cancel_order" calls (default 3 s)
 * - OMS_CANCEL_TIMEOUT_MS: wait for the OMS to show the order cancelled (default 30 s)
 * - OMS_FULFILLMENT_TRACKING_NUMBER / _COMPANY / _URL: "manual_fulfillment" tracking details
 *   (defaults as in Postman: `1Z999AA10123456784`, `UPS`, the UPS tracking page)
 * - OMS_ACK_TIMEOUT_MS / OMS_ACK_POLL_INTERVAL_MS: wait for the "platform order acknowledged" audit
 *   before "manual_fulfillment" (default every 30 s for up to 35 min)
 * - OMS_FULFILLMENT_TIMEOUT_MS: wait for the OMS to show the order fulfilled (default 60 s)
 * - OMS_REFUND_REASON_FULL / OMS_REFUND_REASON_PARTIAL: `refund_reason` of "refund_line_items"
 * - OMS_REFUND_SHIPPING: `refund_shipping` of the full refund (default true)
 * - OMS_REFUND_TIMEOUT_MS: wait for the OMS to show the refund (default 60 s)
 * - OMS_NAV_BUFFER_ID: `nav_buffer_id` sent with "release_from_nav" and "manual_fulfillment"
 *   (default `123456`, as in Postman)
 * - OMS_RELEASE_LOT_NUMBER: `lot_number` of each assembly order (default `LOT123`, as in Postman)
 * - OMS_RELEASE_PRINTABLE: overrides `printableattribute` (default: line `productionType` = `print`)
 * - OMS_RELEASE_FINISHED_GOODS: `true` sends `assembly_orders: []` (finished-goods order)
 */
export class OmsSettings {
  static get missing(): string[] {
    return missingEnv(['OMS_BASE_URL', 'OMS_API_TOKEN']);
  }

  static get graphqlUrl(): string {
    const base = (env('OMS_BASE_URL') ?? '').replace(/\/+$/, '');
    const path = env('OMS_GRAPHQL_PATH') ?? '/graphql';
    return `${base}${path.startsWith('/') ? path : `/${path}`}`;
  }

  static get apiToken(): string {
    return env('OMS_API_TOKEN') ?? '';
  }

  /** Wait after the first "Sync Missing Order" call (`SYNCING`) before calling again. */
  static get syncFirstWaitMs(): number {
    return envNumber('OMS_SYNC_FIRST_WAIT_MS', 10_000);
  }

  /** Wait between later "Sync Missing Order" calls while the status is still `SYNCING`. */
  static get syncPollIntervalMs(): number {
    return envNumber('OMS_SYNC_POLL_INTERVAL_MS', 5_000);
  }

  /** How long to wait for `syncStatus` = `ALREADY_EXISTS`. */
  static get syncTimeoutMs(): number {
    return envNumber('OMS_SYNC_TIMEOUT_MS', 30_000);
  }

  /** Wait between the first "cancel_order" call (which starts the cancel) and the second. */
  static get cancelRetryWaitMs(): number {
    return envNumber('OMS_CANCEL_RETRY_WAIT_MS', 3_000);
  }

  /** How long to wait, after `cancel_order`, for the OMS order to show as cancelled. */
  static get cancelTimeoutMs(): number {
    return envNumber('OMS_CANCEL_TIMEOUT_MS', 30_000);
  }

  /** `tracking_number` sent with "manual_fulfillment" (default as in Postman). */
  static get fulfillmentTrackingNumber(): string {
    return env('OMS_FULFILLMENT_TRACKING_NUMBER') ?? '1Z999AA10123456784';
  }

  static get fulfillmentTrackingCompany(): string {
    return env('OMS_FULFILLMENT_TRACKING_COMPANY') ?? 'UPS';
  }

  /** Default: the UPS tracking page for the tracking number. */
  static get fulfillmentTrackingUrl(): string {
    return (
      env('OMS_FULFILLMENT_TRACKING_URL') ??
      `https://www.ups.com/track?tracknum=${OmsSettings.fulfillmentTrackingNumber}`
    );
  }

  /** How long to wait for the "platform order acknowledged" audit before fulfilling. */
  static get ackTimeoutMs(): number {
    return envNumber('OMS_ACK_TIMEOUT_MS', 35 * 60_000);
  }

  static get ackPollIntervalMs(): number {
    return envNumber('OMS_ACK_POLL_INTERVAL_MS', 30_000);
  }

  /** How long to wait, after "manual_fulfillment", for the OMS order to show as fulfilled. */
  static get fulfillmentTimeoutMs(): number {
    return envNumber('OMS_FULFILLMENT_TIMEOUT_MS', 60_000);
  }

  /** `refund_reason` of a full refund (at most 191 characters). */
  static get refundReasonFull(): string {
    return env('OMS_REFUND_REASON_FULL') ?? 'Customer requested full refund';
  }

  /** `refund_reason` of a partial refund. */
  static get refundReasonPartial(): string {
    return env('OMS_REFUND_REASON_PARTIAL') ?? 'Defective Product';
  }

  /**
   * `refund_shipping` of a full refund (default true, as in the OMS refund cases). The OMS refuses
   * it ("Shipping refund is not allowed for this order") when the order's shipping line does not
   * allow a refund; `false` then refunds every line without the shipping.
   */
  static get refundShippingOnFull(): boolean {
    return (env('OMS_REFUND_SHIPPING') ?? 'true').toLowerCase() !== 'false';
  }

  /** How long to wait, after "refund_line_items", for the OMS to show the refund. */
  static get refundTimeoutMs(): number {
    return envNumber('OMS_REFUND_TIMEOUT_MS', 60_000);
  }

  static get navBufferId(): string {
    return env('OMS_NAV_BUFFER_ID') ?? '123456';
  }

  static get releaseLotNumber(): string {
    return env('OMS_RELEASE_LOT_NUMBER') ?? 'LOT123';
  }

  /** Overrides `printableattribute`; unset = taken from each line's `productionType`. */
  static get releasePrintable(): boolean | undefined {
    const value = env('OMS_RELEASE_PRINTABLE');
    return value === undefined ? undefined : value.toLowerCase() !== 'false';
  }

  static get releaseFinishedGoods(): boolean {
    return (env('OMS_RELEASE_FINISHED_GOODS') ?? 'false').toLowerCase() === 'true';
  }
}
