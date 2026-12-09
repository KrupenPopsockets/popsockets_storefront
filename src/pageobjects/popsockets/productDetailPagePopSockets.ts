import { Page } from '@playwright/test';
import { CurrencyUtils } from 'popsocket_base';
import { ProductDetailsPageAbs, PdpProductDetails } from '../base/productDetailPageAbs';

export class ProductDetailsPagePopSockets extends ProductDetailsPageAbs {
  constructor(page: Page) {
    super(page);
  }

  /** Reads the selected variant from the add to cart button's analytics data. */
  override async getProductDetails(): Promise<PdpProductDetails> {
    const gtmData = await this.addToCartBtn.getAttribute('data-gtmdata');
    const data = JSON.parse(gtmData ?? '{}') as {
      variantid?: string;
      name?: string;
      price?: string;
    };
    const pid = data.variantid ?? (await this.addToCartBtn.getAttribute('data-pid')) ?? '';
    return {
      pid,
      productName: (data.name ?? '').replace(/\s+/g, ' ').trim(),
      salesPrice: CurrencyUtils.removeSymbolFromPrice(data.price ?? '0'),
    };
  }
}
