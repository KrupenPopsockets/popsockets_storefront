import { Locator } from '@playwright/test';

/**
 * On touch devices (mobile projects with `hasTouch`) PopSockets listens for touch events,
 * so a mouse click() does nothing on some buttons (e.g. Add To Cart). Tap there, click elsewhere.
 */
export async function tapOrClick(locator: Locator) {
  // navigator.maxTouchPoints is 0 in emulated WebKit, so check for touch events instead
  const isTouch = await locator.page().evaluate(() => 'ontouchstart' in window);
  if (isTouch) {
    await locator.tap();
  } else {
    await locator.click();
  }
}
