import { Page, test, expect } from '@playwright/test';
import { TestObject } from '../dataObjects/testObject';
import { ProductObject } from '../dataObjects/productObject';
import { PageFactory, PageObjectType } from '../utils/pageFactory';
import { PopupComponent } from '../pageobjects/base/popupComponent';

export class ProductDetailsFlow {
  private readonly page: Page;
  private pageInstance: PageObjectType;
  private testObject: TestObject;
  private popup: PopupComponent;

  constructor(page: Page, testObject: TestObject) {
    this.page = page;
    this.testObject = testObject;
    this.pageInstance = PageFactory.getPageInstance(this.page, this.testObject);
    this.popup = new PopupComponent(this.page);
  }

  /** @param product - item from product.data.json ({ id, name, url }) */
  async openAndVerifyProductDetailsPage(product: { id: string; url: string }) {
    await test.step(`Open PDP ${product.id} and verify PDP components`, async () => {
      await this.pageInstance.pdp.openPDP(product.url);
      await this.popup.closeGlobalEWelcomeModal();
      await this.pageInstance.pdp.verifyPDP();
    });
  }

  async verifyPDPpage() {
    await this.pageInstance.pdp.verifyPDP();
  }

  async addProductToCart() {
    await test.step('Add product to cart', async () => {
      await this.page.waitForLoadState('load', { timeout: 60000 });
      await this.pageInstance.pdp.clickAddToCart();
      await this.popup.declineUpsellIfVisible();
      await this.pageInstance.pdp.waitForMiniCartToOpen();
      await this.setProductDetails();
    });
  }

  async verifyMiniCart() {
    await test.step('Verify mini cart', async () => {
      for (const [key, value] of this.testObject.productObject) {
        await test.step(`Verify mini cart details for Product ID - ${key}`, async () => {
          const miniCartProduct = await this.pageInstance.miniCart.getMiniCartProductDetails(key);
          expect(miniCartProduct.productName).toEqual(value.productName);
          expect(miniCartProduct.quantity).toEqual(value.quantity);
          expect(miniCartProduct.salesPrice).toEqual(value.salesPrice * value.quantity);
        });
      }
    });
    await this.pageInstance.miniCart.closeMiniCart();
  }

  async navigateToCheckoutFromMiniCart() {
    await test.step('Navigate to checkout from mini cart', async () => {
      await this.pageInstance.miniCart.clickCheckout();
      await this.popup.declineUpsellIfVisible();
    });
  }

  /** Stores the added product in the test object, adding to the quantity if it is already there. */
  private async setProductDetails() {
    const details = await this.pageInstance.pdp.getProductDetails();
    const existing = this.testObject.productObject.get(details.pid);
    if (existing) {
      existing.quantity += 1;
      return;
    }
    const productObject = new ProductObject();
    productObject.pid = details.pid;
    productObject.productName = details.productName;
    productObject.salesPrice = details.salesPrice;
    productObject.listPrice = details.salesPrice;
    productObject.quantity = 1;
    this.testObject.productObject.set(details.pid, productObject);
  }
}
