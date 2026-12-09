import { test } from '../src/fixtures';
import { Constants, TestDataManager, TestDataTypes } from 'popsocket_base';

test.describe('Guest User - Checkout - Order Confirmation Page', () => {
  test(
    'Guest user checkout with credit card from PDP',
    { tag: ['@sanity', '@regression', '@guestuser', '@smoke', '@checkout'] },
    async ({ testObject, pdpFlow, checkoutFlow, orderConfirmationFlow }) => {
      test.setTimeout(220_000);
      const variationProduct: any = TestDataManager.getProductData().getData(
        TestDataTypes.ProductData.VARIATION_PRODUCT,
      );
      const addressData: any = TestDataManager.getAddressData().getData(
        TestDataTypes.AddressData.VALID,
      );
      const cardData = TestDataManager.getPaymentData().getData(
        TestDataTypes.PaymentData.ADYEN_VALID,
        { cardType: 'mastercard' },
      );
      const guestEmail = testObject.userObject.email;

      await pdpFlow.openAndVerifyProductDetailsPage(variationProduct);
      await pdpFlow.addProductToCart();
      await pdpFlow.verifyMiniCart();
      await pdpFlow.navigateToCheckoutFromMiniCart();

      await checkoutFlow.verifyCheckoutPage();
      await checkoutFlow.checkoutAsGuestUser(guestEmail);
      await checkoutFlow.submitShippingDetails(addressData);
      await checkoutFlow.clickOnContinueToPayment();
      await checkoutFlow.verifyItemsAndPriceDetails();

      if (Constants.EnvironmentVariables.ENVIRONMENT?.toLowerCase() !== 'production') {
        await checkoutFlow.setPaymentData(cardData, 'card');
        await checkoutFlow.submitCreditCardDetails();
        await checkoutFlow.completeOrder();

        await orderConfirmationFlow.verifyOrderConfirmation();
      }
    },
  );
});
