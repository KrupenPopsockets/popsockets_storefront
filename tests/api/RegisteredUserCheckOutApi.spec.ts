import { test } from '../../src/fixtures';
import { Constants, TestDataManager, TestDataTypes } from 'popsocket_base';

test.describe('Registered User - Checkout API - Order Confirmation Page', () => {
  test(
    'Registered user places an order with credit card through the storefront API',
    { tag: ['@sanity', '@regression', '@api', '@registereduser', '@checkout'] },
    async ({ storefrontApiFlow, sfccOrderFlow, omsOrderFlow }) => {
      test.setTimeout(120_0000);
      const product: any = TestDataManager.getProductData().getData(
        TestDataTypes.ProductData.SIMPLE_PRODUCT,
      );
      const userData: any = TestDataManager.getUserData().getData(TestDataTypes.UserData.VALID);

      const addressData: any = TestDataManager.getAddressData().getData(
        TestDataTypes.AddressData.VALID,
      );
      const cardData = TestDataManager.getPaymentData().getData(
        TestDataTypes.PaymentData.ADYEN_VALID,
        { cardType: 'visa' },
      );

      // Log in restores the account's saved basket; add to cart fails if it held other items.
      await storefrontApiFlow.startGuestSession();
      await storefrontApiFlow.loginAsRegisteredUser(userData);
      await storefrontApiFlow.addProductToCart(product);

      // No guest email step: SFRA opens checkout at shipping for a logged-in shopper.
      await storefrontApiFlow.beginCheckout();
      await storefrontApiFlow.submitShippingDetails(addressData);

      if (Constants.EnvironmentVariables.ENVIRONMENT?.toLowerCase() !== 'production') {
        // Billing address = shipping address; the account email goes with the payment.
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
