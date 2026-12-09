import { APIRequestContext, APIResponse } from '@playwright/test';

export { QA_USER_AGENT } from '../common/apiConfig';

const AJAX_HEADERS = { 'X-Requested-With': 'XMLHttpRequest' };

/** Address fields sent to the shipping and billing routes. */
export type ApiAddress = {
  firstName: string;
  lastName: string;
  address1: string;
  address2: string;
  city: string;
  stateCode: string;
  postalCode: string;
  countryCode: string;
  phone: string;
};

/** Card fields sent to CheckoutServices-SubmitPayment. */
export type ApiCardPayment = {
  email: string;
  /** Adyen brand code: visa, mc, amex, discover. */
  cardBrand: string;
  maskedCardNumber: string;
  /** JSON string the Adyen card component would put in `adyenStateData`. */
  adyenStateData: string;
};

/**
 * Builds one readable message from an SFRA error body
 * (`errorMessage`, `serverErrors`, `fieldErrors`, cart and Smarty address errors).
 */
export function describeApiError(body: any): string {
  const parts: string[] = [];
  // Account-Login returns `error: [message]` for a wrong password.
  if (Array.isArray(body.error)) for (const error of body.error) parts.push(String(error));
  for (const key of ['errorMessage', 'message']) {
    if (body[key]) parts.push(String(body[key]));
  }
  for (const serverError of body.serverErrors ?? []) parts.push(String(serverError));
  const fieldErrors = Array.isArray(body.fieldErrors) ? body.fieldErrors : [body.fieldErrors];
  for (const group of fieldErrors) {
    if (group && typeof group === 'object') {
      for (const [field, message] of Object.entries(group))
        parts.push(`${field}: ${String(message)}`);
    }
  }
  if (body.cartError) parts.push('cart error');
  const smarty = body.smartyValidation ?? {};
  if (smarty.invalidAddress || smarty.ambiguousAddress) {
    parts.push('address rejected by Smarty address validation');
  }
  return parts.join('; ') || 'error: true';
}

/**
 * SFRA storefront controllers, called in the order a shopper's browser calls them.
 * One method per controller; the session lives in the request context's cookie jar.
 * Assertions belong in the flow (`StorefrontApiFlow`), not here.
 */
export class StorefrontApiClient {
  private readonly request: APIRequestContext;
  private readonly controllerBaseUrl: string;
  private csrfToken = '';

  /**
   * @param request - context that keeps cookies between calls (one per test)
   * @param controllerBaseUrl - `<origin>/on/demandware.store/Sites-<site>-Site/<locale>`
   */
  constructor(request: APIRequestContext, controllerBaseUrl: string) {
    this.request = request;
    this.controllerBaseUrl = controllerBaseUrl;
  }

  /** Opens the shopper session. `glCountry=US` stops Global-e from picking the country by IP. */
  async startSession(): Promise<string> {
    const response = await this.request.get(this.route('Home-Show'), {
      params: { glCountry: 'US', glCurrency: 'USD' },
    });
    return this.readHtml(response, 'Home-Show');
  }

  /** Fetches the CSRF token sent with every later POST. Call again after the session changes. */
  async refreshCsrfToken(): Promise<void> {
    const body = await this.postForm('CSRF-Generate', {});
    this.csrfToken = body.csrf.token;
  }

  /**
   * Logs the shopper in (the login drawer's call; `/login?isAjax=true` is its SEO alias).
   * Returns `{ success, redirectUrl }`; a wrong password throws with the storefront's message.
   * Logging in restores the account's saved basket.
   */
  async login(email: string, password: string): Promise<any> {
    const response = await this.request.post(this.route('Account-Login'), {
      params: { isAjax: 'true' },
      form: {
        loginEmail: email,
        loginPassword: password,
        loginRememberMe: 'false',
        csrf_token: this.csrfToken,
      },
      headers: AJAX_HEADERS,
    });
    return this.readJson(response, 'Account-Login');
  }

  async getProductVariation(pid: string): Promise<any> {
    const response = await this.request.get(this.route('Product-Variation'), {
      params: { pid },
      headers: AJAX_HEADERS,
    });
    return this.readJson(response, 'Product-Variation');
  }

  async addProductToCart(pid: string, quantity: number): Promise<any> {
    return this.postForm('Cart-AddProduct', {
      pid,
      quantity: String(quantity),
      options: '[]',
      csrf_token: this.csrfToken,
    });
  }

  /** Loads the cart page as a shopper would, which runs the cart hooks. */
  async showCart(): Promise<string> {
    return this.readHtml(await this.request.get(this.route('Cart-Show')), 'Cart-Show');
  }

  async beginCheckout(): Promise<string> {
    return this.readHtml(await this.request.get(this.route('Checkout-Begin')), 'Checkout-Begin');
  }

  async submitCustomer(email: string): Promise<any> {
    return this.postForm('CheckoutServices-SubmitCustomer', {
      dwfrm_coCustomer_email: email,
      csrf_token: this.csrfToken,
    });
  }

  /** The only checkout route that reads plain field names (`stateCode`) instead of `dwfrm_…`. */
  async updateShippingMethodsList(address: ApiAddress, shipmentUUID: string): Promise<any> {
    return this.postForm('CheckoutShippingServices-UpdateShippingMethodsList', {
      firstName: address.firstName,
      lastName: address.lastName,
      address1: address.address1,
      address2: address.address2,
      city: address.city,
      stateCode: address.stateCode,
      postalCode: address.postalCode,
      countryCode: address.countryCode,
      phone: address.phone,
      ...this.shipmentFields(shipmentUUID),
      csrf_token: this.csrfToken,
    });
  }

  /** Smarty validates the address here; a made-up address comes back as `error: true`. */
  async submitShipping(
    address: ApiAddress,
    shippingMethodId: string,
    shipmentUUID: string,
  ): Promise<any> {
    const prefix = 'dwfrm_shipping_shippingAddress';
    return this.postForm('CheckoutShippingServices-SubmitShipping', {
      [`${prefix}_addressFields_firstName`]: address.firstName,
      [`${prefix}_addressFields_lastName`]: address.lastName,
      [`${prefix}_addressFields_address1`]: address.address1,
      [`${prefix}_addressFields_address2`]: address.address2,
      [`${prefix}_addressFields_city`]: address.city,
      [`${prefix}_addressFields_postalCode`]: address.postalCode,
      [`${prefix}_addressFields_country`]: address.countryCode,
      [`${prefix}_addressFields_states_stateCode`]: address.stateCode,
      [`${prefix}_addressFields_phone`]: address.phone,
      [`${prefix}_shippingMethodID`]: shippingMethodId,
      [`${prefix}_shippingAddressUseAsBillingAddress`]: 'true',
      ...this.shipmentFields(shipmentUUID, true),
      csrf_token: this.csrfToken,
    });
  }

  async getAdyenPaymentMethods(): Promise<any> {
    const response = await this.request.get(this.route('Adyen-GetPaymentMethods'), {
      headers: AJAX_HEADERS,
    });
    return this.readJson(response, 'Adyen-GetPaymentMethods');
  }

  /**
   * `cardType` and the masked `cardNumber` are what the Adyen widget fills in the browser;
   * without `cardType` the route returns HTTP 500.
   */
  async submitPayment(billingAddress: ApiAddress, payment: ApiCardPayment): Promise<any> {
    const prefix = 'dwfrm_billing';
    return this.postForm('CheckoutServices-SubmitPayment', {
      [`${prefix}_addressFields_firstName`]: billingAddress.firstName,
      [`${prefix}_addressFields_lastName`]: billingAddress.lastName,
      [`${prefix}_addressFields_address1`]: billingAddress.address1,
      [`${prefix}_addressFields_address2`]: billingAddress.address2,
      [`${prefix}_addressFields_city`]: billingAddress.city,
      [`${prefix}_addressFields_postalCode`]: billingAddress.postalCode,
      [`${prefix}_addressFields_country`]: billingAddress.countryCode,
      [`${prefix}_addressFields_states_stateCode`]: billingAddress.stateCode,
      [`${prefix}_addressFields_phone`]: billingAddress.phone,
      [`${prefix}_creditCardFields_cardType`]: payment.cardBrand,
      [`${prefix}_creditCardFields_cardNumber`]: payment.maskedCardNumber,
      [`${prefix}_contactInfoFields_email`]: payment.email,
      [`${prefix}_contactInfoFields_phone`]: billingAddress.phone,
      [`${prefix}_paymentMethod`]: 'AdyenComponent',
      [`${prefix}_adyenPaymentFields_adyenStateData`]: payment.adyenStateData,
      [`${prefix}_adyenPaymentFields_adyenFingerprint`]: '',
      brandCode: 'scheme',
      csrf_token: this.csrfToken,
    });
  }

  /**
   * Returns the body even when it has `error: true`, so the flow can tell a payment refusal
   * (`errorStage.stage === 'payment'`) from other failures.
   */
  async placeOrder(): Promise<any> {
    const response = await this.request.post(this.route('CheckoutServices-PlaceOrder'), {
      form: { csrf_token: this.csrfToken },
      headers: AJAX_HEADERS,
    });
    return this.parseJson(response, 'CheckoutServices-PlaceOrder');
  }

  /**
   * Copies the browser's hidden form: a page POST to PlaceOrder's `continueUrl`, with no AJAX
   * header and no CSRF token. Posting to the raw `Order-Confirm` route returns HTTP 500.
   */
  async confirmOrder(continueUrl: string, orderID: string, orderToken: string): Promise<string> {
    const url = continueUrl
      ? new URL(continueUrl, this.controllerBaseUrl).toString()
      : this.route('Order-Confirm');
    const response = await this.request.post(url, { form: { orderID, orderToken } });
    return this.readHtml(response, 'Order confirmation');
  }

  private route(controller: string): string {
    return `${this.controllerBaseUrl}/${controller}`;
  }

  /** The storefront leaves these out when the checkout page has no shipmentUUID; do the same. */
  private shipmentFields(shipmentUUID: string, withOriginal = false): Record<string, string> {
    if (!shipmentUUID) return {};
    return withOriginal ? { shipmentUUID, originalShipmentUUID: shipmentUUID } : { shipmentUUID };
  }

  private async postForm(controller: string, form: Record<string, string>): Promise<any> {
    const response = await this.request.post(this.route(controller), {
      form,
      headers: AJAX_HEADERS,
    });
    return this.readJson(response, controller);
  }

  private assertHttpOk(response: APIResponse, step: string): void {
    if (response.status() === 401) {
      throw new Error(`${step}: HTTP 401 - storefront HTTP auth is missing or wrong`);
    }
    if (!response.ok()) throw new Error(`${step}: HTTP ${response.status()}`);
  }

  private async readHtml(response: APIResponse, step: string): Promise<string> {
    this.assertHttpOk(response, step);
    return response.text();
  }

  private async parseJson(response: APIResponse, step: string): Promise<any> {
    this.assertHttpOk(response, step);
    try {
      return await response.json();
    } catch {
      throw new Error(`${step}: expected JSON, got HTML - session or CSRF token probably expired`);
    }
  }

  private async readJson(response: APIResponse, step: string): Promise<any> {
    const body = await this.parseJson(response, step);
    if (body.error) throw new Error(`${step}: ${describeApiError(body)}`);
    return body;
  }
}
