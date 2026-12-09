import { Page, Locator, expect } from '@playwright/test';
import { LineItemDetails } from './lineItemTypes';

export abstract class MiniCartAbs {
  protected page: Page;
  protected minicartButton: Locator;
  protected minicartPopup: Locator;
  protected minicartCloseButton: Locator;
  protected minicartQuantity: Locator;
  protected checkoutButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.minicartButton = this.page.locator('button.minicart-link');
    this.minicartPopup = this.page.locator('#mini-cart-container');
    this.minicartCloseButton = this.minicartPopup.locator('button.data-flyout-close');
    this.minicartQuantity = this.page.locator('span.minicart-quantity');
    this.checkoutButton = this.minicartPopup.locator('a.checkout-btn');
  }

  async openMiniCart() {
    if (!(await this.minicartPopup.isVisible())) {
      await this.minicartButton.click();
    }
    await expect(this.minicartPopup).toBeVisible();
  }

  async closeMiniCart() {
    if (await this.minicartPopup.isVisible()) {
      await this.minicartCloseButton.click();
      await expect(this.minicartPopup).toBeHidden();
    }
  }

  async clickCheckout() {
    await this.openMiniCart();
    // An invisible Monetate cross-sell link (#cross-sell-data) sits on top of the button
    // and swallows real clicks/taps, so trigger the button's own click handler
    const checkoutButton = this.checkoutButton.filter({ visible: true }).first();
    await checkoutButton.scrollIntoViewIfNeeded();
    await checkoutButton.evaluate((el: HTMLElement) => el.click());
  }

  async getMiniCartQuantity(): Promise<number> {
    const minicartQuantity = await this.minicartQuantity.first().textContent();
    return parseInt(minicartQuantity!.trim());
  }

  abstract getMiniCartProductDetails(productId: string): Promise<LineItemDetails>;
}
