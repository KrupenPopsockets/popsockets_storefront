import { test } from '../../src/fixtures';
import { PlacedOrderLedger } from '../../src/utils/placedOrderLedger';

/**
 * Orders to check: ORDER_NUMBER=00012345[,00012346] when set, otherwise orders placed by the
 * API checkout that are not verified yet (see `.order-ledger/`). Read-only: places no orders.
 */
const orders = PlacedOrderLedger.ordersToVerify();

test.describe('Order Sync - SFCC to OMS to NAV - Order Status', () => {
  if (!orders.length) {
    test('No orders to verify', { tag: ['@api', '@ordersync'] }, () => {
      test.skip(true, 'Set ORDER_NUMBER, or place an order with the API checkout spec first');
    });
  }

  for (const order of orders) {
    test(
      `Order ${order.orderNo} reaches SFCC, OMS and NAV`,
      { tag: ['@regression', '@api', '@ordersync'] },
      async ({ sfccOrderFlow, omsOrderFlow, navOrderFlow }) => {
        test.skip(
          !sfccOrderFlow.isConfigured,
          'SFCC SCAPI settings (SFCC_SCAPI_*) missing from the environment file',
        );
        test.setTimeout(sfccOrderFlow.exportTimeoutMs + navOrderFlow.syncTimeoutMs + 120_000);

        const sfccOrder = await sfccOrderFlow.verifyOrderInSfcc(order);
        await sfccOrderFlow.waitForOrderExport(order.orderNo);

        // OMS `name` = SFCC order number; the OMS order is compared with the SFCC order.
        await omsOrderFlow.verifyOrderInOms(sfccOrder, order);

        await navOrderFlow.verifyOrderInNav(order);

        if (sfccOrderFlow.isConfigured && omsOrderFlow.isConfigured && navOrderFlow.isConfigured) {
          PlacedOrderLedger.markVerified(order.orderNo);
        }
      },
    );
  }
});
