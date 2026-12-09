import { APIRequestContext } from '@playwright/test';
import { BaseApiClient } from '../common/baseApiClient';
import { SfccSettings } from './sfccConfig';
import { SfccOrder } from './sfccOrderTypes';

/** SCAPI Orders API. Postman: "SFCC SCAPI" → "SCAPI - Get order". No assertions. */
export class SfccOrderApiClient extends BaseApiClient {
  constructor(request: APIRequestContext) {
    super(request, 'SFCC');
  }

  /**
   * `GET /checkout/orders/v1/organizations/{organizationId}/orders/{orderNo}?siteId={siteId}`.
   * Returns `null` when the order does not exist.
   */
  async getOrder(orderNo: string, accessToken: string): Promise<SfccOrder | null> {
    const url =
      `${SfccSettings.apiBaseUrl}/checkout/orders/v1/organizations/` +
      `${encodeURIComponent(SfccSettings.organizationId)}/orders/${encodeURIComponent(orderNo)}`;
    const response = await this.request.get(url, {
      params: { siteId: SfccSettings.siteId },
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
    return (await this.readJsonOrNull(response, `get order ${orderNo}`)) as SfccOrder | null;
  }
}
