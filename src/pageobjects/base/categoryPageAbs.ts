import { Page, Locator, Response, expect } from '@playwright/test';

export type CategoryProduct = { pid: string; url: string };

/** Product listing page (PLP). */
export abstract class CategoryPageAbs {
  protected readonly page: Page;
  protected productGrid: Locator;
  protected productTiles: Locator;
  protected errorPage: Locator;

  constructor(page: Page) {
    this.page = page;
    this.productGrid = this.page.locator('.product-grid').first();
    this.productTiles = this.page.locator('.product-grid .product[data-pid]');
    this.errorPage = this.page.getByText('There was an error!');
  }

  async openCategoryPage(url: string): Promise<Response | null> {
    return this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  }

  async verifyNotErrorPage() {
    await expect(
      this.errorPage,
      `${this.page.url()} shows the "There was an error!" page`,
    ).toHaveCount(0);
  }

  /** Products shown in the grid, with absolute PDP URLs. Empty when the page has no grid. */
  async getProducts(): Promise<CategoryProduct[]> {
    await this.productGrid.waitFor({ state: 'visible', timeout: 10000 }).catch(() => undefined);
    const products = await this.productTiles.evaluateAll((tiles) =>
      tiles.map((tile) => ({
        pid: tile.getAttribute('data-pid') ?? '',
        url: tile.querySelector<HTMLAnchorElement>('a[href*="/p/"]')?.href ?? '',
      })),
    );
    const seen = new Set<string>();
    return products.filter((p) => p.pid && p.url && !seen.has(p.pid) && seen.add(p.pid));
  }
}
