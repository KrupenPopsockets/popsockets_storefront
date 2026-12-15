import { test } from '../../src/fixtures';
import { Constants, TestDataManager, TestDataTypes } from 'popsocket_base';

test.describe('Guest User - Partial Cancel Then Fulfill API - OMS Remaining Lines Shipped', () => {
  test(
    'Guest user places an order for three products, one product is cancelled in the OMS and the other two are shipped',
    { tag: ['@regression', '@api', '@guestuser', '@cancelorder', '@cancelthenship'] },
    async ({ testObject, storefrontApiFlow, sfccOrderFlow, omsOrderFlow }) => {
      test.setTimeout(50 * 120_000);
      const product: any = TestDataManager.getProductData().getData(
        TestDataTypes.ProductData.SIMPLE_PRODUCT,
      );
      // Three different paid products, so one can be cancelled and the other two shipped.
      const secondProduct: any = TestDataManager.getProductData().getData(
        TestDataTypes.ProductData.VARIATION_PRODUCT,
        undefined,
        1,
      );
      const thirdProduct: any = TestDataManager.getProductData().getData(
        TestDataTypes.ProductData.VARIATION_PRODUCT,
        undefined,
        2,
      );
      const addressData: any = TestDataManager.getAddressData().getData(
        TestDataTypes.AddressData.VALID,
      );
      const cardData = TestDataManager.getPaymentData().getData(
        TestDataTypes.PaymentData.ADYEN_VALID,
        { cardType: 'amex' },
      );
      const guestEmail = testObject.userObject.email;

      await storefrontApiFlow.startGuestSession();
      await storefrontApiFlow.addProductToCart(product);
      await storefrontApiFlow.addProductToCart(secondProduct);
      await storefrontApiFlow.addProductToCart(thirdProduct);

      await storefrontApiFlow.beginCheckout();
      await storefrontApiFlow.checkoutAsGuestUser(guestEmail);
      await storefrontApiFlow.submitShippingDetails(addressData);

      if (Constants.EnvironmentVariables.ENVIRONMENT?.toLowerCase() !== 'production') {
        await storefrontApiFlow.submitCreditCardDetails(cardData);
        await storefrontApiFlow.placeOrder();

        await storefrontApiFlow.verifyOrderConfirmation();

        const sfccOrder = await sfccOrderFlow.verifyOrderInSfcc();
        await sfccOrderFlow.runOrderJob();

        // Same steps as the checkout spec: sync → split → create in NAV → release, then compare.
        await omsOrderFlow.processOrderInOms();
        await omsOrderFlow.verifyOrderInOms(sfccOrder);

        // Cancel one product ("cancel_line_items"), then check only that line is cancelled.
        const cancel = await omsOrderFlow.cancelLineItemsInOms();
        await omsOrderFlow.verifyLineItemsCancelledInOms(cancel);

        // Ship the other two products ("manual_fulfillment" leaves the cancelled line out).
        await omsOrderFlow.fulfillOrderInOms();
        await omsOrderFlow.verifyOrderFulfilledInOms(undefined, { cancelled: cancel });
        await sfccOrderFlow.verifyOrderFulfilledInSfcc(undefined, { cancelled: cancel });
      }
    },
  );
});
