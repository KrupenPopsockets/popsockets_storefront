import { test } from '../src/fixtures';
import { Constants, TestDataManager, TestDataTypes } from 'popsocket_base';

test.describe('Registered User - Checkout - Order Confirmation Page', () => {
  test(
    'Registered user checkout with saved address from PDP',
    { tag: ['@sanity', '@regression', '@registereduser', '@smoke', '@checkout'] },
    async ({ pdpFlow, checkoutFlow, orderConfirmationFlow }) => {
      test.setTimeout(220_000);
      const variationProduct: any = TestDataManager.getProductData().getData(
        TestDataTypes.ProductData.VARIATION_PRODUCT,
      );
      const userData: any = TestDataManager.getUserData().getData(TestDataTypes.UserData.VALID);
      test.skip(!userData?.password, 'No registered user (with password) in user.data.json');
      const cardData = TestDataManager.getPaymentData().getData(
        TestDataTypes.PaymentData.ADYEN_VALID,
        { cardType: 'mastercard' },
      );

      await pdpFlow.openAndVerifyProductDetailsPage(variationProduct);
      await pdpFlow.addProductToCart();
      await pdpFlow.verifyMiniCart();
      await pdpFlow.navigateToCheckoutFromMiniCart();

      await checkoutFlow.verifyCheckoutPage();
      await checkoutFlow.checkoutAsRegisteredUser(userData.email, userData.password);
      await checkoutFlow.clickOnContinueToPaymentBtnWithSavedAddress();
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
