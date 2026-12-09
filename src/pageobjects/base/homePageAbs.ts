import { Page, Locator, Response, expect } from '@playwright/test';
import { Constants } from 'popsocket_base';

/** Paths in the header that are not product listing pages. */
const NOT_A_CATEGORY = /\/(p|pages|login|account|cart|checkout|home|search|custom)(\/|$|\.)/i;

export abstract class HomePageAbs {
  protected readonly page: Page;
  protected header: Locator;
  protected headerLinks: Locator;
  protected mainContent: Locator;
  protected errorPage: Locator;

  constructor(page: Page) {
    this.page = page;
    this.header = this.page.locator('header').first();
    this.headerLinks = this.page.locator('header a[href]');
    this.mainContent = this.page.locator('#maincontent');
    this.errorPage = this.page.getByText('There was an error!');
  }

  /** The site root, which is where most visitors land (URL's locale path itself is not a page). */
  homeUrl(): string {
    return `${new URL(Constants.EnvironmentVariables.URL!).origin}/`;
  }

  async openHomePage(): Promise<Response | null> {
    return this.page.goto(this.homeUrl(), { waitUntil: 'domcontentloaded', timeout: 60000 });
  }

  async verifyHomePage() {
    await expect(this.errorPage, 'Home page shows the "There was an error!" page').toHaveCount(0);
    await expect(this.header).toBeVisible();
    await expect(this.mainContent).toBeVisible();
  }

  /**
   * Category (listing page) links in the header menu, as absolute URLs, de-duplicated.
   * Only links under the storefront's locale path (e.g. /en-us/grips) are kept.
   */
  async getCategoryLinks(): Promise<string[]> {
    const base = new URL(Constants.EnvironmentVariables.URL!);
    const localePath = base.pathname.replace(/\/$/, '');
    const hrefs = await this.headerLinks.evaluateAll((links) =>
      links.map((a) => (a as HTMLAnchorElement).href),
    );
    const urls = new Set<string>();
    for (const href of hrefs) {
      let url: URL;
      try {
        url = new URL(href);
      } catch {
        continue;
      }
      if (url.origin !== base.origin || !url.pathname.startsWith(`${localePath}/`)) continue;
      if (NOT_A_CATEGORY.test(url.pathname.slice(localePath.length))) continue;
      urls.add(`${url.origin}${url.pathname}`);
    }
    return [...urls];
  }
}
