import { Locator } from '@playwright/test';
import { CurrencyUtils } from 'popsocket_base';
import { LineItemDetails } from '../base/lineItemTypes';

/**
 * Reads a product line item inside `container` (mini cart, cart, checkout summary or order confirmation).
 * Free bonus products (e.g. "Mystery Adhesive PopGrip with any purchase") are skipped.
 */
export async function getLineItemDetails(
  container: Locator,
  productId: string,
): Promise<LineItemDetails> {
  const row = container
    .locator('.product-line-item:not(.bonus-product), .card-body.product-info:not(.bonus-product)')
    .filter({ has: container.page().locator(`a.line-item-name[href*="/${productId}.html"]`) })
    .filter({ visible: true })
    .first();
  await row.waitFor({ state: 'visible', timeout: 30000 });

  const nameLink = row.locator('a.line-item-name').first();
  const title =
    (await nameLink.getAttribute('title')) ??
    (await nameLink.getAttribute('aria-label'))?.replace(/^product title\s*/i, '') ??
    '';

  const qtyCount = row.locator('.qty-card-quantity-count').first();
  const qtySelect = row.locator('select.quantity').first();
  let quantity = 1;
  if ((await qtyCount.count()) > 0) {
    quantity = parseInt((await qtyCount.textContent())!.trim());
  } else if ((await qtySelect.count()) > 0) {
    quantity = parseInt(await qtySelect.inputValue());
  }

  const salesPrice = await row.locator('.line-item-total-price-amount').first().textContent();
  // Struck-through price - contains "null" / no number when the item isn't discounted
  const strikeThrough = row.locator('.strike-through').first();
  const strikeText = (await strikeThrough.count()) > 0 ? await strikeThrough.textContent() : null;
  const originalPrice = strikeText && /\d/.test(strikeText) ? strikeText : null;

  return {
    pid: productId,
    productName: title.replace(/\s+/g, ' ').trim(),
    quantity,
    salesPrice: CurrencyUtils.removeSymbolFromPrice(salesPrice),
    ...(originalPrice ? { originalPrice: CurrencyUtils.removeSymbolFromPrice(originalPrice) } : {}),
  };
}
