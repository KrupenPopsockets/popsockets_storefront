import { test } from '../../src/fixtures';
import { Constants, TestDataManager, TestDataTypes } from 'popsocket_base';

test.describe('Guest User - Checkout API - Order Confirmation Page', () => {
  test(
    'Guest user places an order with credit card through the storefront API',
    { tag: ['@sanity', '@regression', '@api', '@guestuser', '@checkout'] },
    async ({ testObject, storefrontApiFlow, sfccOrderFlow, omsOrderFlow }) => {
      test.setTimeout(120_0000);
      const product: any = TestDataManager.getProductData().getData(
        TestDataTypes.ProductData.SIMPLE_PRODUCT,
      );
      const addressData: any = TestDataManager.getAddressData().getData(
        TestDataTypes.AddressData.VALID,
      );
      const cardData = TestDataManager.getPaymentData().getData(
        TestDataTypes.PaymentData.ADYEN_VALID,
        { cardType: 'mastercard' },
      );
      const guestEmail = testObject.userObject.email;

      await storefrontApiFlow.startGuestSession(); 
      await storefrontApiFlow.addProductToCart(product);

      await storefrontApiFlow.beginCheckout();
      await storefrontApiFlow.checkoutAsGuestUser(guestEmail);
      await storefrontApiFlow.submitShippingDetails(addressData);

      if (Constants.EnvironmentVariables.ENVIRONMENT?.toLowerCase() !== 'production') {
        // Billing address = shipping address
        await storefrontApiFlow.submitCreditCardDetails(cardData);
        await storefrontApiFlow.placeOrder();

        await storefrontApiFlow.verifyOrderConfirmation();

        const sfccOrder = await sfccOrderFlow.verifyOrderInSfcc();
        await sfccOrderFlow.runOrderJob();

        // Sync missing order → split → create in NAV → release from NAV, then get and compare.
        await omsOrderFlow.processOrderInOms();
        await omsOrderFlow.verifyOrderInOms(sfccOrder);
      }
    },
  );
});
