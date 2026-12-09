import { Page } from '@playwright/test';
import { MiniCartAbs } from '../base/miniCartComponentAbs';
import { getLineItemDetails } from './lineItemHelper';

export class MiniCartPopSockets extends MiniCartAbs {
  constructor(page: Page) {
    super(page);
  }

  override async getMiniCartProductDetails(productId: string) {
    await this.openMiniCart();
    return getLineItemDetails(this.minicartPopup, productId);
  }
}
