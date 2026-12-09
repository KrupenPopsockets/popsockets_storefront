import { Page } from '@playwright/test';
import { ShippingCheckoutPageComponentAbs } from '../base/shippingCheckoutPageComponentAbs';

export class ShippingCheckoutPageComponentPopSockets extends ShippingCheckoutPageComponentAbs {
  constructor(page: Page) {
    super(page);
  }
}
