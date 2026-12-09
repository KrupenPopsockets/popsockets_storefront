import { Page } from '@playwright/test';
import { CheckoutPageAbs } from '../base/checkoutPageAbs';
import { getLineItemDetails } from './lineItemHelper';

export class CheckoutPagePopSockets extends CheckoutPageAbs {
  constructor(page: Page) {
    super(page);
  }

  override async getItemSummaryProductDetails(productId: string) {
    await this.expandOrderSummary();
    return getLineItemDetails(this.orderSummary.first(), productId);
  }
}
