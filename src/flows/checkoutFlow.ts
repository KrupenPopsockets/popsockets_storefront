import { Page, test, expect } from '@playwright/test';
import { Constants, CurrencyUtils } from 'popsocket_base';
import { TestObject } from '../dataObjects/testObject';
import { AddressObject } from '../dataObjects/addressObject';
import { PageFactory, PageObjectType } from '../utils/pageFactory';

export class CheckoutFlow {
  private readonly page: Page;
  private pageInstance: PageObjectType;
  private testObject: TestObject;

  constructor(page: Page, testObject: TestObject) {
    this.page = page;
    this.testObject = testObject;
    this.pageInstance = PageFactory.getPageInstance(this.page, this.testObject);
  }

  private get isProduction() {
    return Constants.EnvironmentVariables.ENVIRONMENT?.toLowerCase() === 'production';
  }

  async verifyCheckoutPage() {
    await test.step('Verify Checkout page is opened', async () => {
      await this.pageInstance.checkoutPage.verifyCheckoutPage();
    });
  }

  /** PopSockets has no login / guest gate - the guest email is entered on the shipping form. */
  async checkoutAsGuestUser(guestUserEmail: string) {
    await test.step(`Checkout as Guest User - ${guestUserEmail}`, async () => {
      await this.pageInstance.checkoutPage.fillEmail(guestUserEmail);
      this.testObject.userObject.email = guestUserEmail;
    });
  }

  async submitShippingDetails(addressData: any) {
    const userData = this.testObject.userObject;
    await test.step('Submit Shipping Details', async () => {
      await this.pageInstance.shippingComponent.fillFirstName(userData.firstName);
      await this.pageInstance.shippingComponent.fillLastName(userData.lastName);
      await this.pageInstance.shippingComponent.fillPhoneNumber(addressData.phone);
      await this.pageInstance.shippingComponent.fillAddress(addressData);
      await this.pageInstance.shippingComponent.fillAddress2(addressData.address2);
      this.setShippingAddressData(addressData);
      await this.pageInstance.shippingComponent.clickSaveAndContinue();
    });
  }

  /**
   * Logs in with the "Log in" link on the checkout page and verifies the account email is shown.
   * @param userEmail - registered user email from user.data.json
   * @param userPassword - registered user password from user.data.json
   */
  async checkoutAsRegisteredUser(userEmail: string, userPassword: string) {
    await test.step(`Checkout as Registered User - ${userEmail}`, async () => {
      await this.page.waitForLoadState('domcontentloaded', { timeout: 60000 });
      this.testObject.isRegisteredUser = true;
      await this.pageInstance.checkoutPage.clicksignInBtn();
      await this.pageInstance.checkoutPage.fillLoginEmail(userEmail);
      await this.pageInstance.checkoutPage.fillPassword(userPassword);
      await this.pageInstance.checkoutPage.clickLoginBtn();
      expect(await this.pageInstance.checkoutPage.getCustomerEmail()).toEqual(userEmail);
      this.testObject.userObject.email = userEmail;
      await this.updateProductPricesAfterLogin();
    });
  }

  /**
   * A registered account can have its own promotions ("Price reduced from $40 to $20").
   * Checks the price before the promotion equals the PDP price, then expects the reduced price from here on.
   */
  private async updateProductPricesAfterLogin() {
    for (const [pid, product] of this.testObject.productObject) {
      const item = await this.pageInstance.checkoutPage.getItemSummaryProductDetails(pid);
      const pdpTotal = product.salesPrice * product.quantity;
      if (item.originalPrice === undefined || item.salesPrice === pdpTotal) continue;
      expect(item.originalPrice, `Price before account promotion for ${pid}`).toEqual(pdpTotal);
      product.salesPrice = item.salesPrice / product.quantity;
      test.info().annotations.push({
        type: 'Account promotion',
        description: `${pid}: price reduced from $${item.originalPrice} to $${item.salesPrice} after login`,
      });
    }
  }

  /**
   * Registered users - selects the first address in the account's address book,
   * saves it and continues to payment with the default shipping method.
   */
  async clickOnContinueToPaymentBtnWithSavedAddress() {
    await test.step('Click on Continue to payment button with saved address', async () => {
      const savedAddress = await this.pageInstance.shippingComponent.selectSavedAddress();
      expect(savedAddress, 'Registered account has a saved address').not.toBeNull();
      test.info().annotations.push({ type: 'Shipping address', description: `${savedAddress}` });
      await this.setSavedShippingAddress();
      await this.pageInstance.shippingComponent.clickSaveAndContinue();
    });
    await this.clickOnContinueToPayment();
  }

  /** Stores the selected saved address (read back from the shipping form) in the test object. */
  private async setSavedShippingAddress() {
    await test.step('Set saved shipping address', async () => {
      const addressData = await this.pageInstance.shippingComponent.getSavedAddressData();
      this.setShippingAddressData(addressData);
      this.testObject.userObject.firstName = addressData.firstname;
      this.testObject.userObject.lastName = addressData.lastname;
      this.testObject.userObject.fullName = `${addressData.firstname} ${addressData.lastname}`;
    });
  }

  async clickOnContinueToPayment() {
    await test.step('Continue to Payment with the default shipping method', async () => {
      const shippingMethod = await this.pageInstance.shippingComponent.getSelectedShippingMethod();
      test.info().annotations.push({ type: 'Shipping method', description: `${shippingMethod}` });
      await this.pageInstance.shippingComponent.clickContinueToPayment();
      await this.pageInstance.payementComponent.waitForPaymentForm();
      await this.updateCartObject();
    });
  }

  async verifyItemsAndPriceDetails() {
    await this.verifyItemDetails();
    await this.verifyCartPrice();
  }

  async setPaymentData(cardData: any, paymentType: 'card' | 'paypal') {
    await test.step('Set Payment Data', () => {
      const paymentObject = this.testObject.paymentObject;
      paymentObject.paymentType = paymentType;
      if (paymentType === 'card') {
        paymentObject.creditCardNumber = cardData.cardNumber;
        paymentObject.creditCardCvv = cardData.securityCode;
        paymentObject.creditCardExpiryMonth = cardData.expiryMonth;
        paymentObject.creditCardExpiryYear = cardData.expiryYear;
        paymentObject.creditCardType = cardData.cardType;
      }
      this.testObject.isPaypal = paymentType === 'paypal';
    });
  }

  async submitCreditCardDetails() {
    await this.pageInstance.payementComponent.waitForPaymentForm();
    if (this.isProduction) return;
    if (!(await this.pageInstance.payementComponent.isPaymentRequired())) {
      test.info().annotations.push({
        type: 'Payment',
        description: `No payment needed - order total is $${this.testObject.cartObject.grandTotal}, card details not entered`,
      });
      this.testObject.paymentObject.creditCardType = 'not required ($0 order)';
      return;
    }
    await test.step('Fill Credit Card Details', async () => {
      const paymentObject = this.testObject.paymentObject;
      const expiryYear = paymentObject.creditCardExpiryYear.slice(-2);
      await this.pageInstance.payementComponent.selectCreditCard();
      await this.pageInstance.payementComponent.fillCardNumber(paymentObject.creditCardNumber);
      await this.pageInstance.payementComponent.fillCardExpiryDate(
        `${paymentObject.creditCardExpiryMonth}/${expiryYear}`,
      );
      await this.pageInstance.payementComponent.fillCardSecurityCode(paymentObject.creditCardCvv);
      await this.pageInstance.payementComponent.fillCardOwner(this.testObject.userObject.fullName);
    });
  }

  /** Review order and place it. Never runs against production. */
  async completeOrder() {
    if (this.isProduction) return;
    await test.step('Review and place the order', async () => {
      await this.pageInstance.payementComponent.clickReviewOrder();
      await this.pageInstance.payementComponent.clickPlaceOrder();
    });
  }

  private async verifyItemDetails() {
    await test.step('Verify items in checkout order summary', async () => {
      for (const [key, obj] of this.testObject.productObject) {
        await test.step(`Verify checkout item for Product ID - ${key}`, async () => {
          const item = await this.pageInstance.checkoutPage.getItemSummaryProductDetails(key);
          expect(item.productName).toEqual(obj.productName);
          expect(item.quantity).toEqual(obj.quantity);
          expect(item.salesPrice).toEqual(obj.salesPrice * obj.quantity);
        });
      }
    });
  }

  private async verifyCartPrice() {
    await test.step('Verify checkout price summary', async () => {
      const cart = this.testObject.cartObject;
      expect(await this.pageInstance.checkoutPage.getSubtotalPrice()).toEqual(cart.subTotal);
      const expectedTotal =
        cart.subTotal -
        cart.orderDiscount +
        cart.shippingCost -
        cart.shippingDiscount +
        cart.salesTax;
      expect(
        CurrencyUtils.verifyTwoPricesAreEqual(cart.grandTotal, expectedTotal),
        `Total ${cart.grandTotal} = subtotal ${cart.subTotal} - order discount ${cart.orderDiscount}` +
          ` + shipping ${cart.shippingCost} - shipping discount ${cart.shippingDiscount} + tax ${cart.salesTax}`,
      ).toBeTruthy();
    });
  }

  /** Reads the checkout order summary (tax is only known once the shipping address is saved). */
  private async updateCartObject() {
    const cart = this.testObject.cartObject;
    cart.subTotal = await this.pageInstance.checkoutPage.getSubtotalPrice();
    cart.shippingCost = await this.pageInstance.checkoutPage.getShippingCost();
    cart.salesTax = await this.pageInstance.checkoutPage.getSalesTax();
    cart.orderDiscount = await this.pageInstance.checkoutPage.getOrderDiscount();
    cart.shippingDiscount = await this.pageInstance.checkoutPage.getShippingDiscount();
    cart.grandTotal = await this.pageInstance.checkoutPage.getTotal();
  }

  private setShippingAddressData(addressData: any) {
    const address = new AddressObject();
    address.address1 = addressData.address1;
    address.address2 = addressData.address2;
    address.city = addressData.city;
    address.stateCode = addressData.state;
    address.postalcode = addressData.postalCode;
    address.country = addressData.country;
    this.testObject.shippingAddressObject = address;
    this.testObject.isBillingSameAsShipping = true;
  }
}
