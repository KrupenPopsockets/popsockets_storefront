import { Page, Locator } from '@playwright/test';
import { LocatorUtils } from 'popsocket_base';

export class Loader {
  private page: Page;
  private screenLoader: Locator;
  constructor(page: Page) {
    this.page = page;
    this.screenLoader = this.page.locator('div.spinner, div.veil .underlay');
  }

  async waitForLoaderToDisappear() {
    if (await LocatorUtils.isVisible(this.screenLoader.first(), 3000)) {
      await this.screenLoader.first().waitFor({ state: 'hidden', timeout: 45000 });
    }
    await this.page.waitForLoadState('domcontentloaded', { timeout: 60000 });
  }
}
