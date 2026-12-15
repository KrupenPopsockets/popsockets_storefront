import { test, expect } from '@playwright/test';
import { Constants, CurrencyUtils, PaymentUtils } from 'popsocket_base';
import { TestObject } from '../dataObjects/testObject';
import { ProductObject } from '../dataObjects/productObject';
import { OrderObject } from '../dataObjects/orderObject';
import { AddressObject } from '../dataObjects/addressObject';
import {
  ApiAddress,
  QA_USER_AGENT,
  StorefrontApiClient,
  describeApiError,
} from '../api/sfcc/storefrontApiClient';
import { PlacedOrderLedger } from '../utils/placedOrderLedger';

/** `cardType` in payment.data.json → Adyen brand code. */
const ADYEN_BRAND_CODES: Record<string, string> = {
  visa: 'visa',
  mastercard: 'mc',
  amex: 'amex',
  discover: 'discover',
};

function toAddressObject(address: ApiAddress): AddressObject {
  const addressObject = new AddressObject();
  addressObject.firstName = address.firstName;
  addressObject.lastName = address.lastName;
  addressObject.address1 = address.address1;
  addressObject.address2 = address.address2;
  addressObject.city = address.city;
  addressObject.stateCode = address.stateCode;
  addressObject.postalcode = address.postalCode;
  addressObject.country = address.countryCode;
  addressObject.phone = address.phone;
  return addressObject;
}

/**
 * Checkout through the SFRA storefront controllers (no browser), as a guest or a registered
 * shopper. Steps follow the Postman collections "PopForge — SFCC Storefront Checkout · Guest user"
 * and "… · Registered user (Adyen test cards)". A registered checkout logs in after the session
 * starts (`loginAsRegisteredUser`) and skips the guest email step.
 */
export class StorefrontApiFlow {
  private readonly apiClient: StorefrontApiClient;
  private testObject: TestObject;
  private shipmentUUID = '';
  private shippingAddress: ApiAddress | undefined;
  private placedOrder: { orderID: string; orderToken: string; continueUrl: string } | undefined;
  private isRegisteredUser = false;
  /** Quantity added per product id in this test, so earlier adds don't count as leftovers. */
  private readonly addedQuantities = new Map<string, number>();

  constructor(apiClient: StorefrontApiClient, testObject: TestObject) {
    this.apiClient = apiClient;
    this.testObject = testObject;
  }

  private get isProduction() {
    return Constants.EnvironmentVariables.ENVIRONMENT?.toLowerCase() === 'production';
  }

  async startGuestSession() {
    await test.step('API - Start shopper session', async () => {
      const html = await this.apiClient.startSession();
      expect(
        html.includes('data-ge-operated="true"'),
        'Session is handled by Global-e - native checkout unavailable',
      ).toBe(false);
      await this.apiClient.refreshCsrfToken();
    });
  }

  /**
   * Logs in on the storefront (`Account-Login`), then fetches a new CSRF token, because login
   * rebinds the session to the customer. The account's email and name are used for the order.
   * @param userData - user.data.json entry with `email`, `password`, `firstName`, `lastName`
   */
  async loginAsRegisteredUser(userData: any) {
    const email: string = userData.email;
    await test.step(`API - Log in as Registered User - ${email}`, async () => {
      const body = await this.apiClient.login(email, userData.password);
      expect(body.success, `Login as ${email} succeeds`).not.toBe(false);
      await this.apiClient.refreshCsrfToken();

      const user = this.testObject.userObject;
      user.email = email;
      if (userData.firstName) user.firstName = userData.firstName;
      if (userData.lastName) user.lastName = userData.lastName;
      user.fullName = `${user.firstName} ${user.lastName}`;
      this.isRegisteredUser = true;
      // Recorded on the order, so the SFCC check expects an account-linked order.
      this.testObject.isRegisteredUser = true;
    });
  }

  async addProductToCart(productData: any, quantity = 1) {
    const pid: string = productData.id;
    await test.step(`API - Add product to cart - ${pid} x ${quantity}`, async () => {
      const { product } = await this.apiClient.getProductVariation(pid);
      expect(product?.available, `Product ${pid} is available`).not.toBe(false);
      expect(product?.readyToOrder, `Product ${pid} is ready to order`).not.toBe(false);

      const cart = await this.apiClient.addProductToCart(pid, quantity);
      this.addedQuantities.set(pid, (this.addedQuantities.get(pid) ?? 0) + quantity);
      if (this.isRegisteredUser) this.verifyNoLeftoverBasketItems(cart);
      // A promotion can add a free bonus item, so the cart can hold more than was added.
      expect(cart.quantityTotal, 'Cart quantity after add to cart').toBeGreaterThanOrEqual(
        quantity,
      );
      await this.apiClient.showCart();
      this.setProductDetails(pid, product, quantity);
    });
  }

  async beginCheckout() {
    await test.step('API - Begin checkout', async () => {
      const html = await this.apiClient.beginCheckout();
      expect(
        html.includes('Intrnl_CO_Container'),
        'Global-e checkout returned instead of native checkout',
      ).toBe(false);
      expect(
        html.includes('checkout-main'),
        'Native checkout page is returned (not redirected to cart)',
      ).toBe(true);
      if (this.isRegisteredUser) {
        // SFRA skips the customer (email) stage for a logged-in shopper.
        expect(
          html.includes('data-customer-type="guest"'),
          'Checkout sees a registered customer (login kept)',
        ).toBe(false);
      }
      this.shipmentUUID = /name="shipmentUUID"\s+value="([^"]+)"/.exec(html)?.[1] ?? '';
      // Starting checkout can change the session, so the token is fetched again.
      await this.apiClient.refreshCsrfToken();
    });
  }

  async checkoutAsGuestUser(guestUserEmail: string) {
    await test.step(`API - Checkout as Guest User - ${guestUserEmail}`, async () => {
      await this.apiClient.submitCustomer(guestUserEmail);
      this.testObject.userObject.email = guestUserEmail;
    });
  }

  /** Picks the pre-selected shipping method, or else the first applicable one. */
  async submitShippingDetails(addressData: any) {
    await test.step('API - Submit Shipping Details', async () => {
      const address = this.toApiAddress(addressData);
      const methodsResponse = await this.apiClient.updateShippingMethodsList(
        address,
        this.shipmentUUID,
      );
      const shipment = methodsResponse.order?.shipping?.[0] ?? {};
      const methods: any[] = shipment.applicableShippingMethods ?? [];
      expect(methods.length, 'Shipping methods for this address').toBeGreaterThan(0);
      const shippingMethodId: string = shipment.selectedShippingMethod?.ID ?? methods[0].ID;

      await this.apiClient.submitShipping(address, shippingMethodId, this.shipmentUUID);
      this.shippingAddress = address;
      this.setShippingAddressData(address);
      this.testObject.cartObject.shippingMethodId = shippingMethodId;
      test.info().annotations.push({
        type: 'Shipping method',
        description: `${shippingMethodId} (${methods.length} offered)`,
      });
    });
  }

  /**
   * Submits the card with the billing address. Without `billingAddressData` the billing address
   * is the shipping address; with it (an entry from address.data.json, e.g. the `billing` key)
   * the order is placed with a different billing address.
   * Adyen's TEST environment accepts `test_<value>` in place of each encrypted card field,
   * which production Adyen rejects.
   */
  async submitCreditCardDetails(cardData: any, billingAddressData?: any) {
    if (this.isProduction) return;
    const billingNote = billingAddressData ? ' with a different billing address' : '';
    await test.step(`API - Submit Credit Card Details - ${cardData.cardType}${billingNote}`, async () => {
      if (!this.shippingAddress) throw new Error('Call submitShippingDetails before payment');
      const billingAddress = billingAddressData
        ? this.toApiAddress(billingAddressData, true)
        : this.shippingAddress;
      this.setBillingAddressData(billingAddress, !billingAddressData);
      const cardBrand = ADYEN_BRAND_CODES[cardData.cardType as string];
      if (!cardBrand) throw new Error(`No Adyen brand code for card type "${cardData.cardType}"`);

      const paymentMethods = await this.apiClient.getAdyenPaymentMethods();
      const offered: any[] = paymentMethods.AdyenPaymentMethods?.paymentMethods ?? [];
      const types = offered.map((method) => String(method.type));
      if (types.length) expect(types, 'Cards (scheme) are offered').toContain('scheme');

      this.setPaymentData(cardData);
      const paymentResponse = await this.apiClient.submitPayment(billingAddress, {
        email: this.testObject.userObject.email,
        cardBrand,
        maskedCardNumber: PaymentUtils.maskCreditCardNumber(cardData.cardNumber),
        adyenStateData: this.buildAdyenStateData(cardData),
      });
      this.setCartTotals(paymentResponse.order?.totals);
      expect(
        this.testObject.cartObject.grandTotal,
        'Order total before placing order',
      ).toBeGreaterThan(0);
    });
  }

  async placeOrder() {
    if (this.isProduction) return;
    await test.step('API - Place Order', async () => {
      const body = await this.apiClient.placeOrder();
      expect(body.error, `Place order failed: ${describeApiError(body)}`).toBeFalsy();
      expect(
        String(body.continueUrl ?? ''),
        'Adyen asked for 3-D Secure - not supported',
      ).not.toContain('Adyen3DS');
      expect(body.orderID, 'Order number is returned').toBeTruthy();

      this.placedOrder = {
        orderID: body.orderID,
        orderToken: body.orderToken ?? '',
        continueUrl: body.continueUrl ?? '',
      };
      this.setOrderObject(body.orderID);
      // OMS and NAV get the order later; the order-sync spec picks it up from the ledger.
      PlacedOrderLedger.record(PlacedOrderLedger.fromTestObject(this.testObject));
      test.info().annotations.push({
        type: 'order',
        description: `Order Number - ${body.orderID}`,
      });
    });
  }

  /** The order already exists after `placeOrder`, even if this step fails. */
  async verifyOrderConfirmation() {
    if (this.isProduction) return;
    await test.step('API - Verify Order Confirmation page', async () => {
      if (!this.placedOrder) throw new Error('Call placeOrder before verifyOrderConfirmation');
      const { orderID, orderToken, continueUrl } = this.placedOrder;
      const html = await this.apiClient.confirmOrder(continueUrl, orderID, orderToken);
      expect(html.includes(orderID), `Confirmation page shows order number ${orderID}`).toBe(true);
    });
  }

  /**
   * A registered account keeps its basket between sessions, so a run that failed before placing
   * the order leaves items behind. The cart must hold only what this test added so far (bonus
   * items from promotions aside); otherwise the SFCC and OMS checks would see extra items.
   */
  private verifyNoLeftoverBasketItems(cart: any) {
    const items: any[] = cart.cart?.items ?? [];
    const leftovers: string[] = [];
    for (const item of items.filter((i) => !i.isBonusProductLineItem)) {
      const id = String(item.id);
      const extra = Number(item.quantity) - (this.addedQuantities.get(id) ?? 0);
      if (extra > 0) leftovers.push(`${id} x${extra} not added by this test`);
    }
    expect(
      leftovers,
      "Account's saved basket was empty - empty the cart for this account on the storefront, then re-run",
    ).toEqual([]);
  }

  /**
   * The shipping address uses the shopper's name. A billing address can carry its own
   * `firstName` / `lastName` (the card holder), falling back to the shopper's name.
   */
  private toApiAddress(addressData: any, useAddressName = false): ApiAddress {
    const user = this.testObject.userObject;
    return {
      firstName: (useAddressName && addressData.firstName) || user.firstName,
      lastName: (useAddressName && addressData.lastName) || user.lastName,
      address1: addressData.address1,
      address2: addressData.address2 ?? '',
      city: addressData.city,
      stateCode: addressData.state,
      postalCode: addressData.postalCode,
      countryCode: addressData.country,
      phone: addressData.phone,
    };
  }

  /** The JSON the Adyen card component would put in `adyenStateData`. */
  private buildAdyenStateData(cardData: any): string {
    return JSON.stringify({
      paymentMethod: {
        type: 'scheme',
        holderName: this.testObject.userObject.fullName,
        encryptedCardNumber: `test_${cardData.cardNumber}`,
        encryptedExpiryMonth: `test_${cardData.expiryMonth}`,
        encryptedExpiryYear: `test_${cardData.expiryYear}`,
        encryptedSecurityCode: `test_${cardData.securityCode}`,
      },
      browserInfo: {
        acceptHeader: '*/*',
        colorDepth: 24,
        language: 'en-US',
        javaEnabled: false,
        screenHeight: 1080,
        screenWidth: 1920,
        userAgent: QA_USER_AGENT,
        timeZoneOffset: 0,
      },
    });
  }

  private setProductDetails(pid: string, product: any, quantity: number) {
    const productObject = new ProductObject();
    productObject.pid = pid;
    productObject.productName = String(product?.productName ?? '').trim();
    productObject.salesPrice = Number(product?.price?.sales?.value ?? 0);
    productObject.listPrice = Number(product?.price?.list?.value ?? productObject.salesPrice);
    productObject.quantity = quantity;
    this.testObject.productObject.set(pid, productObject);
  }

  private setShippingAddressData(address: ApiAddress) {
    this.testObject.shippingAddressObject = toAddressObject(address);
      this.testObject.isBillingSameAsShipping = true;
  }

  private setBillingAddressData(address: ApiAddress, sameAsShipping: boolean) {
    this.testObject.isBillingSameAsShipping = sameAsShipping;
    if (sameAsShipping) return;
    this.testObject.billingAddressObject = toAddressObject(address);
    test.info().annotations.push({
      type: 'Billing address',
      description:
        `${address.firstName} ${address.lastName}, ${address.address1}, ` +
        `${address.city}, ${address.stateCode} ${address.postalCode} (different from shipping)`,
    });
  }

  private setPaymentData(cardData: any) {
    const paymentObject = this.testObject.paymentObject;
    paymentObject.paymentType = 'card';
    paymentObject.creditCardNumber = cardData.cardNumber;
    paymentObject.creditCardCvv = cardData.securityCode;
    paymentObject.creditCardExpiryMonth = cardData.expiryMonth;
    paymentObject.creditCardExpiryYear = cardData.expiryYear;
    paymentObject.creditCardType = cardData.cardType;
  }

  /**
   * Totals from the SFRA order model in the SubmitPayment response: the last totals the shopper
   * sees before placing the order. SFCC's order is compared against them later.
   */
  private setCartTotals(totals: any) {
    const cart = this.testObject.cartObject;
    cart.subTotal = CurrencyUtils.removeSymbolFromPrice(totals?.subTotal ?? null);
    cart.shippingCost = CurrencyUtils.removeSymbolFromPrice(totals?.totalShippingCost ?? null);
    cart.salesTax = CurrencyUtils.removeSymbolFromPrice(totals?.totalTax ?? null);
    cart.grandTotal = CurrencyUtils.removeSymbolFromPrice(totals?.grandTotal ?? null);
    cart.orderDiscount = Number(totals?.orderLevelDiscountTotal?.value ?? 0);
    cart.shippingDiscount = Number(totals?.shippingLevelDiscountTotal?.value ?? 0);
    test.info().annotations.push({
      type: 'Order totals',
      description:
        `subtotal ${cart.subTotal}, order discount ${cart.orderDiscount}, ` +
        `shipping ${cart.shippingCost}, shipping discount ${cart.shippingDiscount}, ` +
        `tax ${cart.salesTax}, total ${cart.grandTotal}`,
    });
  }

  private setOrderObject(orderNumber: string) {
    const order = new OrderObject();
    order.orderNumber = orderNumber;
    order.productObject = this.testObject.productObject;
    order.cartObject = this.testObject.cartObject;
    order.userObject = this.testObject.userObject;
    order.shippingAddressObject = this.testObject.shippingAddressObject;
    order.billingAddressObject = this.testObject.billingAddressObject;
    order.paymentObject = this.testObject.paymentObject;
    this.testObject.orderObject = order;
  }
}
