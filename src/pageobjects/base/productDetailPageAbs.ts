import { Page, Locator, expect } from '@playwright/test';
import { Constants } from 'popsocket_base';
import { Loader } from './loaderComponent';
import { tapOrClick } from '../../utils/clickUtils';

export type PdpProductDetails = {
  pid: string;
  productName: string;
  salesPrice: number;
};

export abstract class ProductDetailsPageAbs {
  protected readonly page: Page;
  protected loader: Loader;
  protected productDetailContainer: Locator;
  protected productName: Locator;
  protected addToCartBtn: Locator;
  protected miniCartOpened: Locator;

  constructor(page: Page) {
    this.page = page;
    this.loader = new Loader(this.page);
    this.productDetailContainer = this.page.locator('div.product-detail');
    // Desktop and mobile layouts both render these, only one is visible
    this.productName = this.productDetailContainer
      .locator('h1.product-name')
      .filter({ visible: true });
    this.addToCartBtn = this.page
      .locator('#qty-cart-container button.add-to-cart')
      .filter({ visible: true })
      .first();
    this.miniCartOpened = this.page.locator('button.minicart-link.flyout-active');
  }

  /** @param productUrl - path relative to URL, e.g. `/p/grips/.../807622.html` */
  async openPDP(productUrl: string) {
    await this.page.goto(`${Constants.EnvironmentVariables.URL}${productUrl}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
  }

  async verifyPDP() {
    await expect(this.productDetailContainer).toBeVisible();
    await expect(this.productName.first()).toBeVisible();
    await expect(this.addToCartBtn).toBeVisible();
  }

  /** True when the product can be added: the button is shown, enabled and says "Add to cart". */
  async isAddToCartAvailable(): Promise<boolean> {
    if (!(await this.addToCartBtn.isVisible())) return false;
    if (!(await this.addToCartBtn.isEnabled())) return false;
    return /add to cart/i.test((await this.addToCartBtn.textContent()) ?? '');
  }

  async clickAddToCart() {
    await this.addToCartBtn.scrollIntoViewIfNeeded();
    await tapOrClick(this.addToCartBtn);
    await this.loader.waitForLoaderToDisappear();
  }

  async waitForMiniCartToOpen() {
    await this.miniCartOpened.waitFor({ state: 'visible', timeout: 15000 });
  }

  abstract getProductDetails(): Promise<PdpProductDetails>;
}
