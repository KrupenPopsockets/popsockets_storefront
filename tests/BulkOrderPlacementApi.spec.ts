import { test } from '../src/fixtures';
import { Constants, TestDataManager, TestDataTypes } from 'popsocket_base';

/**
 * Places one guest order per SKU in the `bulk_order` list of `product.data.json`, through the
 * storefront API only (no SFCC / OMS / NAV steps), so it is quick. One test per SKU, so they run
 * in parallel (`npm run test:bulkorder` uses 7 workers). `ORDER_COUNT` limits how many SKUs are
 * used (default: all). Each order goes to the order ledger, like the other API checkouts.
 */
const allProducts = ((): { id: string; name?: string }[] => {
  try {
    const list: unknown = TestDataManager.getProductData().getData('bulk_order', undefined, 'all');
    return Array.isArray(list) ? (list as { id: string; name?: string }[]) : [];
  } catch {
    return [];
  }
})();
const orderCount = Number(process.env.ORDER_COUNT) || allProducts.length;
const products = allProducts.slice(0, orderCount);

test.describe('Guest User - Bulk Order Placement API - Order Confirmation', () => {
  test.skip(!products.length, 'No `bulk_order` products in product.data.json for this environment');

  for (const product of products) {
    test(
      `Guest user places an order for SKU ${product.id} through the storefront API`,
      { tag: ['@api', '@guestuser', '@bulkorder'] },
      async ({ testObject, storefrontApiFlow }) => {
        test.setTimeout(120_000);
        const addressData: any = TestDataManager.getAddressData().getData(
          TestDataTypes.AddressData.VALID,
        );
        const cardData = TestDataManager.getPaymentData().getData(
          TestDataTypes.PaymentData.ADYEN_VALID,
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
        }
      },
    );
  }
});
