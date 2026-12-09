import { Page, Locator } from '@playwright/test';
import { CurrencyUtils } from 'popsocket_base';
import { LineItemDetails } from './lineItemTypes';

export abstract class OrderConfirmationPageAbs {
  protected page: Page;
  protected orderNumber: Locator;
  protected orderTotal: Locator;

  constructor(page: Page) {
    this.page = page;
    this.orderNumber = this.page.locator('span.summary-details.order-number').first();
    this.orderTotal = this.page.locator('span.grand-total-sum').filter({ visible: true }).first();
  }

  async waitForOrderConfirmationPage() {
    await this.orderNumber.waitFor({ state: 'visible', timeout: 90000 });
  }

  async getOrderConfirmationNumber() {
    return (await this.orderNumber.innerText()).trim();
  }

  async getOrderTotal() {
    return CurrencyUtils.removeSymbolFromPrice(await this.orderTotal.textContent());
  }

  abstract getOrderProductDetails(productId: string): Promise<LineItemDetails>;
}
