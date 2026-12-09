import { Page } from '@playwright/test';
import { PaymentCheckoutPageComponentAbs } from '../base/paymentCheckoutPageComponentAbs';

export class PaymentCheckoutPageComponentPopSockets extends PaymentCheckoutPageComponentAbs {
  constructor(page: Page) {
    super(page);
  }
}
