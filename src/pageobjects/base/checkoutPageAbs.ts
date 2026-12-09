import { Page, Locator, expect } from '@playwright/test';
import { CurrencyUtils } from 'popsocket_base';
import { Loader } from './loaderComponent';
import { LineItemDetails } from './lineItemTypes';
import { tapOrClick } from '../../utils/clickUtils';

export abstract class CheckoutPageAbs {
  protected readonly page: Page;
  protected loader: Loader;
  protected emailInput: Locator;
  protected customerSummaryEmail: Locator;
  protected loginLink: Locator;
  protected registeredLoginForm: Locator;
  protected registeredEmailInput: Locator;
  protected registeredPasswordInput: Locator;
  protected registeredLoginBtn: Locator;
  protected orderSummary: Locator;
  protected subTotal: Locator;
  protected shippingCost: Locator;
  protected salesTax: Locator;
  protected total: Locator;
  protected orderDiscount: Locator;
  protected shippingDiscount: Locator;
  protected mobileOrderSummaryToggle: Locator;

  constructor(page: Page) {
    this.page = page;
    this.loader = new Loader(this.page);

    // Guest checkout - PopSockets has no separate login step, the guest email is on the shipping form
    this.emailInput = this.page.locator('#email-guest');
    this.customerSummaryEmail = this.page.locator('span.customer-summary-email');

    // Registered customer login on the checkout page ("Log in" link next to the guest email)
    this.loginLink = this.page
      .locator('button.js-login-customer')
      .filter({ visible: true })
      .first();
    this.registeredLoginForm = this.page.locator('form#registered-customer');
    this.registeredEmailInput = this.registeredLoginForm.locator('#email');
    this.registeredPasswordInput = this.registeredLoginForm.locator('#password');
    this.registeredLoginBtn = this.registeredLoginForm.locator('button.submit-customer-login');

    // Order summary - rendered twice (mobile + desktop), only one is visible
    this.orderSummary = this.page.locator('.order-total-summary').filter({ visible: true });
    this.subTotal = this.page.locator('span.sub-total').filter({ visible: true }).first();
    this.shippingCost = this.page
      .locator('span.shipping-total-cost')
      .filter({ visible: true })
      .first();
    this.salesTax = this.page.locator('span.tax-total').filter({ visible: true }).first();
    this.total = this.page.locator('span.grand-total-sum').filter({ visible: true }).first();
    // Discount rows are hidden when no promotion applies
    this.orderDiscount = this.page
      .locator('span.order-discount-total')
      .filter({ visible: true })
      .first();
    this.shippingDiscount = this.page
      .locator('span.shipping-discount-total')
      .filter({ visible: true })
      .first();
    // Mobile only - the order summary is a collapsed panel above the checkout form
    this.mobileOrderSummaryToggle = this.page
      .locator('button[data-target="#orderTotalSummary"]')
      .filter({ visible: true })
      .first();
  }

  /** On mobile the order summary starts collapsed - open it so its items and totals can be read. */
  async expandOrderSummary() {
    if (await this.subTotal.isVisible()) return;
    if (await this.mobileOrderSummaryToggle.isVisible()) {
      await tapOrClick(this.mobileOrderSummaryToggle);
    }
    await expect(this.subTotal).toBeVisible();
  }

  async verifyCheckoutPage() {
    await this.page.waitForURL(/\/checkout/, { timeout: 60000 });
    // Guest: email field. Registered: the field is hidden and the email shows in the customer summary
    await expect(
      this.emailInput
        .filter({ visible: true })
        .or(this.customerSummaryEmail.filter({ visible: true }))
        .first(),
    ).toBeVisible();
  }

  async fillEmail(email: string) {
    await this.emailInput.fill(email);
  }

  /** Clicks the "Log in" link next to the guest email, which opens the registered customer login form. */
  async clicksignInBtn() {
    await this.page.waitForLoadState('load', { timeout: 60000 });
    await tapOrClick(this.loginLink);
    await expect(this.registeredLoginForm).toBeVisible();
  }

  /** Email field of the checkout login form (fillEmail is the guest email field). */
  async fillLoginEmail(email: string) {
    await this.registeredEmailInput.fill(email);
  }

  async fillPassword(password: string) {
    await this.registeredPasswordInput.fill(password);
  }

  /** Submits the checkout login form and waits for checkout to reload at the shipping step. */
  async clickLoginBtn() {
    const loginResponse = this.page.waitForResponse(
      (res) => res.url().includes('CheckoutServices-LoginCustomer'),
      { timeout: 60000 },
    );
    await tapOrClick(this.registeredLoginBtn);
    await loginResponse;
    await this.page.waitForURL(/\/checkout\?stage=shipping/, { timeout: 60000 });
    await this.loader.waitForLoaderToDisappear();
  }

  /** Registered users - the account email is shown in the customer summary instead of the email field. */
  async getCustomerEmail() {
    await expect(this.customerSummaryEmail.filter({ visible: true }).first()).toBeVisible();
    return (await this.customerSummaryEmail
      .filter({ visible: true })
      .first()
      .textContent())!.trim();
  }

  async getSubtotalPrice() {
    await this.expandOrderSummary();
    return CurrencyUtils.removeSymbolFromPrice(await this.subTotal.textContent());
  }

  async getShippingCost() {
    return CurrencyUtils.removeSymbolFromPrice(await this.shippingCost.textContent());
  }

  async getSalesTax() {
    return CurrencyUtils.removeSymbolFromPrice(await this.salesTax.textContent());
  }

  /** Order level discount as a positive amount, 0 when none is applied. */
  async getOrderDiscount() {
    if (!(await this.orderDiscount.isVisible())) return 0;
    return Math.abs(CurrencyUtils.removeSymbolFromPrice(await this.orderDiscount.textContent()));
  }

  /** Shipping discount as a positive amount, 0 when none is applied. */
  async getShippingDiscount() {
    if (!(await this.shippingDiscount.isVisible())) return 0;
    return Math.abs(CurrencyUtils.removeSymbolFromPrice(await this.shippingDiscount.textContent()));
  }

  async getTotal() {
    return CurrencyUtils.removeSymbolFromPrice(await this.total.textContent());
  }

  abstract getItemSummaryProductDetails(productId: string): Promise<LineItemDetails>;
}
