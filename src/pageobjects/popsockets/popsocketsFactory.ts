import { Page } from '@playwright/test';
import { PageObject } from '../../utils/pageEnum';
import { PageObjectType } from '../../utils/pageFactory';
import { BaseFactory } from '../base/baseFactory';
import { TestObject } from '../../dataObjects/testObject';
import { HomePagePopSockets } from './homePagePopSockets';
import { CategoryPagePopSockets } from './categoryPagePopSockets';
import { ProductDetailsPagePopSockets } from './productDetailPagePopSockets';
import { MiniCartPopSockets } from './miniCartComponentPopSockets';
import { CheckoutPagePopSockets } from './checkoutPagePopSockets';
import { ShippingCheckoutPageComponentPopSockets } from './shippingCheckoutPageComponentPopSockets';
import { PaymentCheckoutPageComponentPopSockets } from './paymentCheckoutPageComponentPopSockets';
import { OrderConfirmationPagePopSockets } from './orderConfirmationPagePopSockets';

export class PopSocketsFactory implements BaseFactory {
  // testObject is kept for parity with the other brand factories (mobile page objects etc.)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  getPageInstances(page: Page, _testObject: TestObject): PageObjectType {
    return {
      [PageObject.HOMEPAGE]: new HomePagePopSockets(page),
      [PageObject.CATEGORYPAGE]: new CategoryPagePopSockets(page),
      [PageObject.PDP]: new ProductDetailsPagePopSockets(page),
      [PageObject.MINICART]: new MiniCartPopSockets(page),
      [PageObject.CHECKOUTPAGE]: new CheckoutPagePopSockets(page),
      [PageObject.SHIPPINGCOMPONENT]: new ShippingCheckoutPageComponentPopSockets(page),
      [PageObject.PAYMENTCOMPONENT]: new PaymentCheckoutPageComponentPopSockets(page),
      [PageObject.ORDERCONFIRMATIONPAGE]: new OrderConfirmationPagePopSockets(page),
    };
  }
}
