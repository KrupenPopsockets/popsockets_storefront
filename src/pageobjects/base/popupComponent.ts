import { Page, Locator } from '@playwright/test';
import { LocatorUtils } from 'popsocket_base';

/**
 * Popups that can block the PopSockets storefront:
 * Global-E welcome modal and the add-to-cart / checkout upsell modals.
 */
export class PopupComponent {
  private page: Page;
  private globalEWelcomeModal: Locator;
  private globalEWelcomeCloseBtn: Locator;
  private customKitHeading: Locator;
  private noThanksBtn: Locator;
  private addonPopover: Locator;
  private addonPopoverCloseBtn: Locator;
  private quickViewDialog: Locator;
  private quickViewNoThanksBtn: Locator;

  constructor(page: Page) {
    this.page = page;
    this.globalEWelcomeModal = this.page.locator('#globaleWelcomeModal');
    this.globalEWelcomeCloseBtn = this.page.locator('#closeWelcomeModal');
    this.customKitHeading = this.page.getByText(/Complete Your Custom .* Kit/);
    this.noThanksBtn = this.page.getByText('No Thanks', { exact: true }).filter({ visible: true });
    this.addonPopover = this.page.locator('div.addon-popover__content');
    this.addonPopoverCloseBtn = this.page.locator('button.addon-popover__close-btn');
    this.quickViewDialog = this.page.locator('div.modal-dialog.quick-view-dialog');
    this.quickViewNoThanksBtn = this.page.locator("//button[normalize-space()='No Thanks']");
  }

  async closeGlobalEWelcomeModal() {
    if (await LocatorUtils.isVisible(this.globalEWelcomeModal, 2000)) {
      await this.globalEWelcomeCloseBtn.click();
      await this.globalEWelcomeModal.waitFor({ state: 'hidden', timeout: 10000 });
    }
  }

  /** Declines any upsell shown after add to cart or after clicking checkout. */
  async declineUpsellIfVisible() {
    if (await LocatorUtils.isVisible(this.customKitHeading.first(), 3000)) {
      await this.noThanksBtn.first().click();
      await this.customKitHeading.first().waitFor({ state: 'hidden', timeout: 10000 });
    } else if (await this.addonPopover.isVisible()) {
      await this.addonPopoverCloseBtn.click();
    } else if (await this.quickViewDialog.isVisible()) {
      await this.quickViewNoThanksBtn.first().click();
    }
  }
}
