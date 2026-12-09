import { Page } from '@playwright/test';
import { Project } from './projectEnums';
import { PageObject } from './pageEnum';
import {
  HomePageAbs,
  CategoryPageAbs,
  ProductDetailsPageAbs,
  MiniCartAbs,
  CheckoutPageAbs,
  ShippingCheckoutPageComponentAbs,
  PaymentCheckoutPageComponentAbs,
  OrderConfirmationPageAbs,
} from '../pageobjects/base';
import { PopSocketsFactory } from '../pageobjects/popsockets/popsocketsFactory';
import { TestObject } from '../dataObjects/testObject';

export type PageObjectType = {
  [PageObject.HOMEPAGE]: HomePageAbs;
  [PageObject.CATEGORYPAGE]: CategoryPageAbs;
  [PageObject.PDP]: ProductDetailsPageAbs;
  [PageObject.MINICART]: MiniCartAbs;
  [PageObject.CHECKOUTPAGE]: CheckoutPageAbs;
  [PageObject.SHIPPINGCOMPONENT]: ShippingCheckoutPageComponentAbs;
  [PageObject.PAYMENTCOMPONENT]: PaymentCheckoutPageComponentAbs;
  [PageObject.ORDERCONFIRMATIONPAGE]: OrderConfirmationPageAbs;
};

export class PageFactory {
  public static getPageInstance(page: Page, testObject: TestObject): PageObjectType {
    const projectName = testObject.projectName as Project;
    switch (projectName) {
      case Project.POPSOCKETS:
        return new PopSocketsFactory().getPageInstances(page, testObject);
      default:
        throw new Error(`Page Object for ${String(projectName)} not found`);
    }
  }
}
