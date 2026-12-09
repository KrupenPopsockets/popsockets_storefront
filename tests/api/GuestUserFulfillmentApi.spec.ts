import { test } from '../../src/fixtures';
import { Constants, TestDataManager, TestDataTypes } from 'popsocket_base';

test.describe('Guest User - Fulfillment API - Order Shipped in SFCC and OMS', () => {
  test(
    'Guest user places an order through the storefront API with an Amex card and the order is fulfilled in the OMS and SFCC',
    { tag: ['@regression', '@api', '@guestuser', '@fulfillment'] },
    async ({ testObject, storefrontApiFlow, sfccOrderFlow, omsOrderFlow }) => {
      test.setTimeout(50 * 60_000);
      const product: any = TestDataManager.getProductData().getData(
        TestDataTypes.ProductData.SIMPLE_PRODUCT,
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

        // Ship the order ("manual_fulfillment"), then check OMS and SFCC show it shipped.
        await omsOrderFlow.fulfillOrderInOms();
        await omsOrderFlow.verifyOrderFulfilledInOms();
        await sfccOrderFlow.verifyOrderFulfilledInSfcc();
      }
    },
  );
});
