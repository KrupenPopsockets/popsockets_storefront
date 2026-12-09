import { test } from '../../src/fixtures';
import { Constants, TestDataManager, TestDataTypes } from 'popsocket_base';

test.describe('Registered User - Partial Refund API - Order Refunded in SFCC and OMS', () => {
  test(
    'Registered user places an order for two products, it is fulfilled, then one product is refunded in the OMS and SFCC',
    { tag: ['@regression', '@api', '@registereduser', '@refund', '@partialrefund'] },
    async ({ storefrontApiFlow, sfccOrderFlow, omsOrderFlow }) => {
      test.setTimeout(50 * 60_000);
      const product: any = TestDataManager.getProductData().getData(
        TestDataTypes.ProductData.SIMPLE_PRODUCT,
      );
      // Two paid products, so one can be refunded and the other kept.
      const secondProduct: any = TestDataManager.getProductData().getData(
        TestDataTypes.ProductData.VARIATION_PRODUCT,
      );
      const userData: any = TestDataManager.getUserData().getData(TestDataTypes.UserData.VALID);
      const addressData: any = TestDataManager.getAddressData().getData(
        TestDataTypes.AddressData.VALID,
      );
      const cardData = TestDataManager.getPaymentData().getData(
        TestDataTypes.PaymentData.ADYEN_VALID,
        { cardType: 'mastercard' },
      );

      // Log in restores the account's saved basket; add to cart fails if it held other items.
      await storefrontApiFlow.startGuestSession();
      await storefrontApiFlow.loginAsRegisteredUser(userData);
      await storefrontApiFlow.addProductToCart(product);
      await storefrontApiFlow.addProductToCart(secondProduct);

      // No guest email step: SFRA opens checkout at shipping for a logged-in shopper.
      await storefrontApiFlow.beginCheckout();
      await storefrontApiFlow.submitShippingDetails(addressData);

      if (Constants.EnvironmentVariables.ENVIRONMENT?.toLowerCase() !== 'production') {
        await storefrontApiFlow.submitCreditCardDetails(cardData);
        await storefrontApiFlow.placeOrder();

        await storefrontApiFlow.verifyOrderConfirmation();

        // Also checks the order is linked to the account (customer number) and the account prices.
        const sfccOrder = await sfccOrderFlow.verifyOrderInSfcc();
        await sfccOrderFlow.runOrderJob();

        // Same steps as the checkout spec: sync → split → create in NAV → release, then compare.
        await omsOrderFlow.processOrderInOms();
        await omsOrderFlow.verifyOrderInOms(sfccOrder);

        // A refund needs a fulfilled order: ship it first ("manual_fulfillment").
        await omsOrderFlow.fulfillOrderInOms();
        await omsOrderFlow.verifyOrderFulfilledInOms();
        await sfccOrderFlow.verifyOrderFulfilledInSfcc();

        // Refund one product (full quantity), not the shipping ("refund_line_items"), then check OMS and SFCC.
        const refund = await omsOrderFlow.refundPartialOrderInOms();
        await omsOrderFlow.verifyOrderRefundedInOms(refund);
        await sfccOrderFlow.verifyOrderRefundedInSfcc(refund);
      }
    },
  );
});
