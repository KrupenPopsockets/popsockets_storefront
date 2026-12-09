import { Page, Locator, FrameLocator, Request } from '@playwright/test';
import { LocatorUtils } from 'popsocket_base';
import { Loader } from './loaderComponent';

export abstract class PaymentCheckoutPageComponentAbs {
  protected page: Page;
  protected loader: Loader;
  protected creditCardOption: Locator;
  protected adyenCardComponent: Locator;
  protected cardNumberFrame: FrameLocator;
  protected cardExpiryFrame: FrameLocator;
  protected cardSecurityCodeFrame: FrameLocator;
  protected cardHolderNameInput: Locator;
  protected reviewOrderBtn: Locator;
  protected placeOrderBtn: Locator;
  protected postPurchaseUpsellDeclineBtn: Locator;

  constructor(page: Page) {
    this.page = page;
    this.loader = new Loader(this.page);
    this.creditCardOption = this.page.locator('li.paymentMethod label#lb_scheme');
    // Adyen secured fields - each card field is in its own cross-origin iframe
    this.adyenCardComponent = this.page.locator('#component_scheme');
    this.cardNumberFrame = this.adyenCardComponent
      .locator("span[data-cse='encryptedCardNumber'] iframe")
      .contentFrame();
    this.cardExpiryFrame = this.adyenCardComponent
      .locator("span[data-cse='encryptedExpiryDate'] iframe")
      .contentFrame();
    this.cardSecurityCodeFrame = this.adyenCardComponent
      .locator("span[data-cse='encryptedSecurityCode'] iframe")
      .contentFrame();
    this.cardHolderNameInput = this.adyenCardComponent.locator(
      "input[name='holderName'], .adyen-checkout__card__holderName input",
    );
    this.reviewOrderBtn = this.page.locator("button.submit-payment[value='submit-payment']");
    this.placeOrderBtn = this.page.locator("#submit-order, button[value='place-order']").first();
    this.postPurchaseUpsellDeclineBtn = this.page.locator(
      '#postPurchaseUpsellModal button.ppu-decline',
    );
  }

  /**
   * Waits for the payment step. When the order total is $0 (e.g. an account with a 100% discount)
   * the site hides all payment methods and only shows Review Order.
   */
  async waitForPaymentForm() {
    await this.page.waitForURL(/stage=payment/, { timeout: 60000 });
    await this.creditCardOption
      .filter({ visible: true })
      .or(this.reviewOrderBtn.filter({ visible: true }))
      .first()
      .waitFor({ state: 'visible', timeout: 60000 });
  }

  /** false when the order total is $0 and no payment method is shown */
  async isPaymentRequired() {
    return LocatorUtils.isVisible(this.creditCardOption, 5000);
  }

  async selectCreditCard() {
    await this.creditCardOption.scrollIntoViewIfNeeded();
    await this.creditCardOption.click();
    await this.cardNumberFrame
      .locator('#encryptedCardNumber')
      .waitFor({ state: 'visible', timeout: 30000 });
  }

  async fillCardNumber(cardNumber: string) {
    await this.cardNumberFrame.locator('#encryptedCardNumber').fill(cardNumber);
  }

  /** @param expiryDate - `MM/YY` */
  async fillCardExpiryDate(expiryDate: string) {
    await this.cardExpiryFrame.locator('#encryptedExpiryDate').fill(expiryDate.replace('/', ''));
  }

  async fillCardSecurityCode(securityCode: string) {
    await this.cardSecurityCodeFrame.locator('#encryptedSecurityCode').fill(securityCode);
  }

  /** Card holder name is optional in the Adyen component - fill it only when shown. */
  async fillCardOwner(name: string) {
    if (await LocatorUtils.isVisible(this.cardHolderNameInput.first(), 3000)) {
      await this.cardHolderNameInput.first().fill(name);
    }
  }

  async clickReviewOrder() {
    await this.reviewOrderBtn.scrollIntoViewIfNeeded();
    await this.reviewOrderBtn.click();
    await this.loader.waitForLoaderToDisappear();
    await this.page.waitForURL(/stage=placeOrder/, { timeout: 60000 });
  }

  async clickPlaceOrder() {
    await this.placeOrderBtn.waitFor({ state: 'visible', timeout: 30000 });
    await this.placeOrderBtn.scrollIntoViewIfNeeded();
    await this.placeOrderBtn.click();
    await this.declinePostPurchaseUpsell();
    await this.loader.waitForLoaderToDisappear();
  }

  /** A "post purchase" upsell can open after Place Order; declining it submits the order. */
  private async declinePostPurchaseUpsell() {
    if (await LocatorUtils.isVisible(this.postPurchaseUpsellDeclineBtn, 10000)) {
      const placeOrderRequest = this.page.waitForRequest(
        (req: Request) => req.url().includes('CheckoutServices-PlaceOrder'),
        { timeout: 15000 },
      );
      await this.postPurchaseUpsellDeclineBtn.click();
      await placeOrderRequest.catch(() => undefined);
    }
  }
}
