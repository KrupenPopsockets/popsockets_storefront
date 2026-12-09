import { APIRequestContext } from '@playwright/test';
import { BaseApiClient } from '../common/baseApiClient';
import { OmsSettings } from './omsConfig';
import {
  OmsOrder,
  OmsOrderAction,
  OmsOrderActionResult,
  OmsSyncMissingOrderResult,
} from './omsOrderTypes';

/** "Get Order by Name": the OMS looks orders up by `name`, which is the SFCC order number. */
const ORDER_BY_NAME_QUERY = `
query OrderByName($name: String!) {
  order(name: $name) {
    id name platformId platformOrderNumber platformCreatedAt platformCancelled
    platformFinancialStatus platformFulfillmentStatus email source storeId storeUrl
    warehouseTitles createdAt updatedAt note currency
    subtotalPrice totalTax totalPrice
    shippingAddress {
      id fullAddress firstName lastName phone address1 address2 city
      province provinceCode zip country countryCode
    }
    orderStatus { id status cancelled fulfilled navExported updatedAt }
    lineItems {
      id sku name title quantity status price totalDiscount fulfillableQuantity
      lineItemDetail { orderLineNumber processingType productType productionType }
      components { componentType componentSku subProduct phoneModel finish imageId }
    }
    orderAudits { status subStatus action createdAt }
  }
}`;

/** Postman "Sync Missing Order": imports an SFCC order the OMS does not have yet. */
const SYNC_MISSING_ORDER_MUTATION = `
mutation SyncMissingOrder($orderName: String!) {
  syncMissingOrder(orderName: $orderName) { success message orderId orderName syncStatus }
}`;

/** Postman "split", "create_in_nav" and "cancel_order": `performOrderAction` without arguments. */
const PERFORM_ORDER_ACTION_MUTATION = `
mutation PerformAction($orderId: Int!, $action: String!) {
  performOrderAction(orderId: $orderId, action: $action) { success message orderId }
}`;

/** Postman "release_from_nav": `performOrderAction` with an `arguments` JSON object. */
const PERFORM_ORDER_ACTION_WITH_ARGUMENTS_MUTATION = `
mutation PerformAction($orderId: Int!, $action: String!, $arguments: JSON) {
  performOrderAction(orderId: $orderId, action: $action, arguments: $arguments) {
    success message orderId
  }
}`;

/** GraphQL error messages that mean "no such order (yet)", so the flow keeps polling. */
const NOT_FOUND_ERROR = /not\s*found|no order|does not exist|couldn't find|could not find/i;

/** OMS GraphQL API. One method per query or mutation, no assertions. */
export class OmsOrderApiClient extends BaseApiClient {
  constructor(request: APIRequestContext) {
    super(request, 'OMS');
  }

  /**
   * @param orderName - the SFCC order number (OMS `name`)
   * @returns the order, or `null` when the OMS does not have it yet
   */
  async getOrderByName(orderName: string): Promise<OmsOrder | null> {
    const response = await this.request.post(OmsSettings.graphqlUrl, {
      headers: this.headers(),
      data: { query: ORDER_BY_NAME_QUERY, variables: { name: orderName } },
    });
    const body = await this.readJson(response, `get order ${orderName}`);
    const errors: { message?: string }[] = Array.isArray(body?.errors) ? body.errors : [];
    const messages = errors.map((error) => error.message ?? JSON.stringify(error));
    if (messages.length && !messages.every((message) => NOT_FOUND_ERROR.test(message))) {
      throw new Error(`OMS get order ${orderName}: GraphQL error - ${messages.join('; ')}`);
    }
    return (body?.data?.order as OmsOrder | null | undefined) ?? null;
  }

  /**
   * @param orderName - the SFCC order number (OMS `name`)
   */
  async syncMissingOrder(orderName: string): Promise<OmsSyncMissingOrderResult> {
    const data = await this.graphql(
      SYNC_MISSING_ORDER_MUTATION,
      { orderName },
      `sync missing order ${orderName}`,
    );
    return data.syncMissingOrder as OmsSyncMissingOrderResult;
  }

  /**
   * @param orderId - the OMS order id (from `syncMissingOrder` or `getOrderByName`), not the
   *   SFCC order number
   * @param args - action arguments, e.g. `{ nav_buffer_id, assembly_orders }` for `release_from_nav`
   */
  async performOrderAction(
    orderId: number,
    action: OmsOrderAction,
    args?: Record<string, unknown>,
  ): Promise<OmsOrderActionResult> {
    // Same request bodies as Postman: `arguments` is sent only when the action takes it.
    const data = args
      ? await this.graphql(
          PERFORM_ORDER_ACTION_WITH_ARGUMENTS_MUTATION,
          { orderId, action, arguments: args },
          `${action} order ${orderId}`,
        )
      : await this.graphql(
          PERFORM_ORDER_ACTION_MUTATION,
          { orderId, action },
          `${action} order ${orderId}`,
        );
    return data.performOrderAction as OmsOrderActionResult;
  }

  /** Posts a query or mutation and returns `data`; throws on HTTP or GraphQL errors. */
  private async graphql(
    query: string,
    variables: Record<string, unknown>,
    step: string,
  ): Promise<any> {
    const response = await this.request.post(OmsSettings.graphqlUrl, {
      headers: this.headers(),
      data: { query, variables },
    });
    const body = await this.readJson(response, step);
    const errors: { message?: string }[] = Array.isArray(body?.errors) ? body.errors : [];
    if (errors.length) {
      const messages = errors.map((error) => error.message ?? JSON.stringify(error));
      throw new Error(`OMS ${step}: GraphQL error - ${messages.join('; ')}`);
    }
    return body?.data ?? {};
  }

  private headers() {
    return {
      Authorization: `Bearer ${OmsSettings.apiToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
  }
}
