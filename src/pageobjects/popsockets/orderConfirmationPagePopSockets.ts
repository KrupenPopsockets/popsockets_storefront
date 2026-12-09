import { Page } from '@playwright/test';
import { OrderConfirmationPageAbs } from '../base/orderConfirmationPageAbs';
import { getLineItemDetails } from './lineItemHelper';

export class OrderConfirmationPagePopSockets extends OrderConfirmationPageAbs {
  constructor(page: Page) {
    super(page);
  }

  override async getOrderProductDetails(productId: string) {
    return getLineItemDetails(this.page.locator('body'), productId);
  }
}
