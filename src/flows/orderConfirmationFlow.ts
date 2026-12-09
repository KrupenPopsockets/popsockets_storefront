import { Page, test, expect } from '@playwright/test';
import { Constants } from 'popsocket_base';
import { TestObject } from '../dataObjects/testObject';
import { OrderObject } from '../dataObjects/orderObject';
import { PageFactory, PageObjectType } from '../utils/pageFactory';

export class OrderConfirmationFlow {
  private readonly page: Page;
  private pageInstance: PageObjectType;
  private testObject: TestObject;

  constructor(page: Page, testObject: TestObject) {
    this.page = page;
    this.testObject = testObject;
    this.pageInstance = PageFactory.getPageInstance(this.page, this.testObject);
  }

  async verifyOrderConfirmation() {
    if (Constants.EnvironmentVariables.ENVIRONMENT?.toLowerCase() === 'production') return;
    await test.step('Verify Order Confirmation page', async () => {
      await this.pageInstance.orderConfirmationPage.waitForOrderConfirmationPage();
      const orderNumber =
        await this.pageInstance.orderConfirmationPage.getOrderConfirmationNumber();
      expect(orderNumber, 'Order number is shown').not.toEqual('');

      await this.verifyItemDetails();
      expect(await this.pageInstance.orderConfirmationPage.getOrderTotal()).toEqual(
        this.testObject.cartObject.grandTotal,
      );

      test.info().annotations.push({ type: 'order', description: `Order Number - ${orderNumber}` });
      test.info().annotations.push({
        type: 'Payment',
        description: `Payment method - ${this.testObject.paymentObject.creditCardType}`,
      });
      this.setOrderObject(orderNumber);
    });
  }

  private async verifyItemDetails() {
    for (const [key, obj] of this.testObject.productObject) {
      await test.step(`Verify order item for Product ID - ${key}`, async () => {
        const item = await this.pageInstance.orderConfirmationPage.getOrderProductDetails(key);
        expect(item.productName).toEqual(obj.productName);
        expect(item.quantity).toEqual(obj.quantity);
        expect(item.salesPrice).toEqual(obj.salesPrice * obj.quantity);
      });
    }
  }

  private setOrderObject(orderNumber: string) {
    const order = new OrderObject();
    order.orderNumber = orderNumber;
    order.productObject = this.testObject.productObject;
    order.cartObject = this.testObject.cartObject;
    order.userObject = this.testObject.userObject;
    order.shippingAddressObject = this.testObject.shippingAddressObject;
    order.billingAddressObject = this.testObject.billingAddressObject;
    order.paymentObject = this.testObject.paymentObject;
    order.isPaypal = this.testObject.isPaypal;
    this.testObject.orderObject = order;
  }
}
