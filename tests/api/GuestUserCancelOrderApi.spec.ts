import { test } from '../../src/fixtures';
import { Constants, TestDataManager, TestDataTypes } from 'popsocket_base';

test.describe('Guest User - Cancel Order API - OMS Order Cancelled', () => {
  test(
    'Guest user places an order through the storefront API and the order is cancelled in the OMS',
    { tag: ['@regression', '@api', '@guestuser', '@cancelorder'] },
    async ({ testObject, storefrontApiFlow, sfccOrderFlow, omsOrderFlow }) => {
      // Up to OMS_ACK_TIMEOUT_MS (35 min) waiting for the OMS acknowledgement before the cancel.
      test.setTimeout(50 * 60_000);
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
        await storefrontApiFlow.submitCreditCardDetails(cardData);
        await storefrontApiFlow.placeOrder();

        await storefrontApiFlow.verifyOrderConfirmation();

        const sfccOrder = await sfccOrderFlow.verifyOrderInSfcc();
        await sfccOrderFlow.runOrderJob();

        // Sync → split → create in NAV, without the release: once released, printable items go to
        // PrintStation at once and the OMS refuses the cancel ("already exported to PrintStation").
        await omsOrderFlow.processOrderInOms(undefined, { release: false });
        await omsOrderFlow.verifyOrderInOms(sfccOrder);

        // Cancel the whole order ("cancel_order") once the OMS has acknowledged it, then check
        // the OMS shows it cancelled.
        await omsOrderFlow.cancelOrderInOms();
        await omsOrderFlow.verifyOrderCancelledInOms();
      }
    },
  );
});
