import { Page, Locator, expect } from '@playwright/test';
import { LocatorUtils } from 'popsocket_base';
import { Loader } from './loaderComponent';

export abstract class ShippingCheckoutPageComponentAbs {
  protected page: Page;
  protected loader: Loader;
  protected firstNameInput: Locator;
  protected lastNameInput: Locator;
  protected phoneInput: Locator;
  protected address1Input: Locator;
  protected address2Link: Locator;
  protected address2Input: Locator;
  protected cityInput: Locator;
  protected stateSelect: Locator;
  protected zipInput: Locator;
  protected countrySelect: Locator;
  protected addressSuggestion: Locator;
  protected savedAddressSelect: Locator;
  protected saveAndContinueBtn: Locator;
  protected selectedShippingMethod: Locator;
  protected continueToPaymentBtn: Locator;

  constructor(page: Page) {
    this.page = page;
    this.loader = new Loader(this.page);
    this.firstNameInput = this.page.locator('#shippingFirstNamedefault');
    this.lastNameInput = this.page.locator('#shippingLastNamedefault');
    this.phoneInput = this.page.locator('#shippingPhoneNumberdefault');
    this.address1Input = this.page.locator('#shippingAddressOnedefault');
    this.address2Link = this.page.locator('.single-shipping a#add-shipping-address2');
    this.address2Input = this.page.locator('#shippingAddressTwodefault');
    this.cityInput = this.page.locator('#shippingAddressCitydefault');
    this.stateSelect = this.page.locator('#shippingStatedefault');
    this.zipInput = this.page.locator('#shippingZipCodedefault');
    this.countrySelect = this.page.locator('#shippingCountrydefault');
    // Smarty address autocomplete
    this.addressSuggestion = this.page.locator('.suggestion-item').filter({ visible: true });
    // Registered users - saved address / existing shipment dropdown
    this.savedAddressSelect = this.page
      .locator("select[id^='shipmentSelector-']")
      .filter({ visible: true })
      .first();
    this.saveAndContinueBtn = this.page.locator("button.submit-shipping[value='submit-shipping']");
    this.selectedShippingMethod = this.page.locator("input[id^='shippingMethod-']:checked");
    this.continueToPaymentBtn = this.page
      .locator('a.submit-shipping-method')
      .filter({ visible: true })
      .first();
  }

  async fillFirstName(firstName: string) {
    await this.firstNameInput.fill(firstName);
  }

  async fillLastName(lastName: string) {
    await this.lastNameInput.fill(lastName);
  }

  async fillPhoneNumber(phone: string) {
    // The phone field has an input mask, so type it instead of fill()
    await this.phoneInput.click();
    await this.phoneInput.clear();
    await this.phoneInput.pressSequentially(phone, { delay: 50 });
    await this.phoneInput.blur();
  }

  /**
   * Types the street into address 1 and picks the Smarty suggestion for the given city,
   * which fills city, state and zip. Falls back to filling them by hand if no suggestion matches.
   */
  async fillAddress(addressData: {
    address1: string;
    city: string;
    state: string;
    postalCode: string;
  }) {
    await this.address1Input.click();
    await this.address1Input.clear();
    await this.address1Input.pressSequentially(addressData.address1, { delay: 100 });

    const suggestion = this.addressSuggestion
      .filter({ hasText: `${addressData.address1} , ${addressData.city}, ${addressData.state}` })
      .first();
    if (await LocatorUtils.isVisible(suggestion, 30000)) {
      await suggestion.click();
      await this.loader.waitForLoaderToDisappear();
    }

    // Smarty may pick a different zip+4 or not respond at all - make sure the fields are right
    await expect(this.address1Input).toHaveValue(addressData.address1);
    if ((await this.cityInput.inputValue()) !== addressData.city) {
      await this.cityInput.fill(addressData.city);
    }
    if ((await this.stateSelect.inputValue()) !== addressData.state) {
      await this.stateSelect.selectOption(addressData.state);
    }
    if (!(await this.zipInput.inputValue()).startsWith(addressData.postalCode)) {
      await this.zipInput.fill(addressData.postalCode);
    }
  }

  /**
   * Registered users only - selects the first address from the account's address book.
   * @returns the selected option text, or null when the account has no saved address
   */
  async selectSavedAddress(): Promise<string | null> {
    if (!(await LocatorUtils.isVisible(this.savedAddressSelect, 15000))) return null;
    const options = await this.savedAddressSelect
      .locator('option')
      .evaluateAll((opts: HTMLOptionElement[]) =>
        opts.map((o) => ({ value: o.value, text: o.text.replace(/\s+/g, ' ').trim() })),
      );
    // Address book entries are listed after the "- Address Book -" separator
    const addressBookStart = options.findIndex((o) => o.text.includes('Address Book'));
    if (addressBookStart === -1) return null;
    const savedAddress = options.slice(addressBookStart + 1).find((o) => o.value);
    if (!savedAddress) return null;
    await this.savedAddressSelect.selectOption(savedAddress.value);
    await this.loader.waitForLoaderToDisappear();
    await expect(this.address1Input).not.toHaveValue('');
    return savedAddress.text;
  }

  /** Reads the selected saved address back from the shipping form (selecting it fills the form). */
  async getSavedAddressData() {
    return {
      address1: await this.address1Input.inputValue(),
      address2: await this.address2Input.inputValue(),
      city: await this.cityInput.inputValue(),
      state: await this.stateSelect.inputValue(),
      postalCode: await this.zipInput.inputValue(),
      country: await this.countrySelect.inputValue(),
      firstname: await this.firstNameInput.inputValue(),
      lastname: await this.lastNameInput.inputValue(),
    };
  }

  async selectNewAddress() {
    if (await this.savedAddressSelect.isVisible()) {
      await this.savedAddressSelect.selectOption({ label: 'New Address' });
      await expect(this.address1Input).toBeVisible();
    }
  }

  async fillAddress2(address2: string) {
    if (!address2) return;
    if (!(await this.address2Input.isVisible()) && (await this.address2Link.isVisible())) {
      await this.address2Link.click();
    }
    await this.address2Input.fill(address2);
  }

  async clickSaveAndContinue() {
    await this.saveAndContinueBtn.scrollIntoViewIfNeeded();
    await this.saveAndContinueBtn.click();
    await this.loader.waitForLoaderToDisappear();
    await this.page.waitForURL(/stage=(shipping|payment)/, { timeout: 60000 });
  }

  async getSelectedShippingMethod() {
    await this.selectedShippingMethod.first().waitFor({ state: 'attached', timeout: 30000 });
    return this.selectedShippingMethod.first().getAttribute('value');
  }

  async clickContinueToPayment() {
    if (await LocatorUtils.isVisible(this.continueToPaymentBtn, 15000)) {
      await this.continueToPaymentBtn.click();
      await this.loader.waitForLoaderToDisappear();
    }
  }
}
