import { Page, test, expect } from '@playwright/test';
import { Constants } from 'popsocket_base';
import { TestObject } from '../dataObjects/testObject';
import { PageFactory, PageObjectType } from '../utils/pageFactory';
import { PopupComponent } from '../pageobjects/base/popupComponent';
import type { CategoryProduct } from '../pageobjects/base/categoryPageAbs';

/** How many categories / products to try before giving up (some are empty or can't be added). */
const MAX_TRIES = 3;

/** Top-level categories (e.g. /en-us/grips) are picked more often than collections. */
const TOP_LEVEL_SHARE = 0.6;

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function note(type: string, description: string) {
  test.info().annotations.push({ type, description });
}

/** Browsing as a shopper: home page → a category from the header menu → a product in it. */
export class BrowseFlow {
  private readonly page: Page;
  private pageInstance: PageObjectType;
  private popup: PopupComponent;

  constructor(page: Page, testObject: TestObject) {
    this.page = page;
    this.pageInstance = PageFactory.getPageInstance(this.page, testObject);
    this.popup = new PopupComponent(this.page);
  }

  async openHomePage() {
    await test.step('Home page', async () => {
      const response = await this.pageInstance.homePage.openHomePage();
      expect(response?.status() ?? 0, `Home page HTTP status (${this.page.url()})`).toBeLessThan(
        400,
      );
      await this.popup.closeGlobalEWelcomeModal();
      await this.pageInstance.homePage.verifyHomePage();
    });
  }

  /** Picks a random category from the header menu and opens it. Tries another if it has no products. */
  async openRandomCategory(): Promise<CategoryProduct[]> {
    return test.step('Category page', async () => {
      const links = await this.pageInstance.homePage.getCategoryLinks();
      expect(links.length, 'Category links in the header menu').toBeGreaterThan(0);
      // Top level = one path segment under the locale: /en-us/grips, not /en-us/new-and-featured/miffy
      const depth = (u: string) => new URL(u).pathname.split('/').filter(Boolean).length;
      const topLevelDepth = depth(Constants.EnvironmentVariables.URL!) + 1;
      const topLevel = links.filter((u) => depth(u) === topLevelDepth);
      note('Menu categories', `${links.length} links, ${topLevel.length} top level`);
      const pool = topLevel.length && Math.random() < TOP_LEVEL_SHARE ? topLevel : links;
      const tried: string[] = [];
      for (const url of shuffle(pool).slice(0, MAX_TRIES)) {
        tried.push(url);
        const response = await this.pageInstance.categoryPage.openCategoryPage(url);
        expect(response?.status() ?? 0, `Category page HTTP status (${url})`).toBeLessThan(400);
        await this.popup.closeGlobalEWelcomeModal();
        await this.pageInstance.categoryPage.verifyNotErrorPage();
        const products = await this.pageInstance.categoryPage.getProducts();
        if (products.length) {
          note(
            'Category',
            `${new URL(url).pathname} (${products.length} products on the first page)`,
          );
          return products;
        }
        note('Skipped category', `${new URL(url).pathname}: no products`);
      }
      throw new Error(`No products in ${tried.length} categories tried: ${tried.join(', ')}`);
    });
  }

  /** Opens random products from the list until one can be added to the cart. */
  async openRandomProduct(products: CategoryProduct[]) {
    await test.step('Product page', async () => {
      const tried: string[] = [];
      for (const product of shuffle(products).slice(0, MAX_TRIES)) {
        tried.push(product.pid);
        await this.openProduct(product.url);
        if (await this.pageInstance.pdp.isAddToCartAvailable()) {
          note('Product', `${product.pid} ${new URL(product.url).pathname}`);
          return;
        }
        note('Skipped product', `${product.pid}: can't be added to the cart`);
      }
      throw new Error(
        `None of ${tried.length} products could be added to the cart: ${tried.join(', ')}`,
      );
    });
  }

  /** Opens one known product (from product.data.json): separates a product problem from a site problem. */
  async openKnownProduct(product: { id: string; url: string }) {
    await test.step('Product page', async () => {
      await this.openProduct(`${Constants.EnvironmentVariables.URL}${product.url}`);
      expect(
        await this.pageInstance.pdp.isAddToCartAvailable(),
        `Known product ${product.id} can be added to the cart`,
      ).toBeTruthy();
      note('Product', `${product.id} ${product.url}`);
    });
  }

  private async openProduct(url: string) {
    const response = await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    expect(response?.status() ?? 0, `Product page HTTP status (${url})`).toBeLessThan(400);
    await this.popup.closeGlobalEWelcomeModal();
    await this.pageInstance.categoryPage.verifyNotErrorPage();
    await this.pageInstance.pdp.verifyPDP();
  }
}
