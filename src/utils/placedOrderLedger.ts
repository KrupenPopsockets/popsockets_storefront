import fs from 'fs';
import path from 'path';
import { TestObject } from '../dataObjects/testObject';
import { AddressObject } from '../dataObjects/addressObject';

export type PlacedProduct = {
  pid: string;
  name?: string;
  quantity: number;
  /** Price per unit the shopper paid (PDP sales price). */
  unitPrice?: number;
};

export type PlacedAddress = {
  firstName?: string;
  lastName?: string;
  address1?: string;
  address2?: string;
  city?: string;
  stateCode?: string;
  postalCode?: string;
  countryCode?: string;
};

/** Order totals the shopper saw at checkout (SFRA order model). */
export type PlacedOrderTotals = {
  subTotal: number;
  orderDiscount: number;
  shippingCost: number;
  shippingDiscount: number;
  tax: number;
  grandTotal: number;
};

/**
 * What the test placed, i.e. the expected values for SFCC, OMS and NAV.
 * Only `orderNo` is required: an order given by ORDER_NUMBER has no expected details.
 */
export type PlacedOrder = {
  orderNo: string;
  environment?: string;
  placedAt?: string;
  email?: string;
  /** True when a logged-in (registered) shopper placed the order. */
  registered?: boolean;
  currency?: string;
  products?: PlacedProduct[];
  shippingAddress?: PlacedAddress;
  billingAddress?: PlacedAddress;
  /** False when the order was placed with a billing address different from the shipping one. */
  billingSameAsShipping?: boolean;
  shippingMethodId?: string;
  totals?: PlacedOrderTotals;
  /** Card type and last 4 digits only; the full card number is never stored. */
  payment?: { cardType?: string; lastDigits?: string };
  /** Set once SFCC, OMS and NAV all passed. */
  verifiedAt?: string;
};

const LEDGER_DIR = path.join(process.cwd(), '.order-ledger');

/**
 * Orders placed by the API checkout, kept in `.order-ledger/placed-orders.<env>.json`
 * (git-ignored, and outside test-results, which Playwright clears on every run).
 * The order-sync spec reads it later, because OMS and NAV receive orders on a delay.
 */
export class PlacedOrderLedger {
  private static get environment(): string {
    return (process.env.ENVIRONMENT ?? 'staging').toLowerCase();
  }

  private static get file(): string {
    return path.join(LEDGER_DIR, `placed-orders.${PlacedOrderLedger.environment}.json`);
  }

  /** Builds the expected order from what the checkout recorded in `testObject`. */
  static fromTestObject(testObject: TestObject): PlacedOrder {
    const order = testObject.orderObject;
    const user = order.userObject;
    const cart = order.cartObject;
    const payment = order.paymentObject;
    // Names fall back to the shopper's name when the address does not carry its own.
    const toPlacedAddress = (address: AddressObject): PlacedAddress => ({
      firstName: address.firstName || user.firstName,
      lastName: address.lastName || user.lastName,
      address1: address.address1,
      address2: address.address2 || undefined,
      city: address.city,
      stateCode: address.stateCode,
      postalCode: address.postalcode,
      countryCode: address.country,
    });
    return {
      orderNo: order.orderNumber,
      environment: PlacedOrderLedger.environment,
      placedAt: new Date().toISOString(),
      email: user.email,
      registered: testObject.isRegisteredUser || undefined,
      currency: testObject.currency,
      products: [...order.productObject.values()].map((product) => ({
        pid: product.pid,
        name: product.productName,
        quantity: product.quantity,
        unitPrice: product.salesPrice,
      })),
      shippingAddress: toPlacedAddress(order.shippingAddressObject),
      billingAddress: toPlacedAddress(order.billingAddressObject),
      billingSameAsShipping: testObject.isBillingSameAsShipping,
      shippingMethodId: cart.shippingMethodId || undefined,
      // Totals are only known when payment was submitted through the API.
      totals:
        cart.grandTotal > 0
          ? {
              subTotal: cart.subTotal,
              orderDiscount: cart.orderDiscount,
              shippingCost: cart.shippingCost,
              shippingDiscount: cart.shippingDiscount,
              tax: cart.salesTax,
              grandTotal: cart.grandTotal,
            }
          : undefined,
      payment: payment.creditCardNumber
        ? {
            cardType: payment.creditCardType,
            lastDigits: String(payment.creditCardNumber).replace(/\D/g, '').slice(-4),
          }
        : undefined,
    };
  }

  static record(order: PlacedOrder): void {
    const orders = PlacedOrderLedger.readAll().filter((entry) => entry.orderNo !== order.orderNo);
    PlacedOrderLedger.writeAll([...orders, order]);
  }

  static markVerified(orderNo: string): void {
    const orders = PlacedOrderLedger.readAll();
    const order = orders.find((entry) => entry.orderNo === orderNo);
    if (!order) return;
    order.verifiedAt = new Date().toISOString();
    PlacedOrderLedger.writeAll(orders);
  }

  /**
   * Orders for the sync spec: `ORDER_NUMBER` (comma-separated) when set, otherwise unverified
   * ledger orders from the last `ORDER_SYNC_MAX_AGE_DAYS` days (default 7).
   */
  static ordersToVerify(): PlacedOrder[] {
    const requested = (process.env.ORDER_NUMBER ?? '')
      .split(',')
      .map((orderNo) => orderNo.trim())
      .filter(Boolean);
    const ledger = PlacedOrderLedger.readAll();
    if (requested.length) {
      // Reuse what the ledger knows about an order (items, email) when it is there.
      return requested.map(
        (orderNo) => ledger.find((entry) => entry.orderNo === orderNo) ?? { orderNo },
      );
    }
    const maxAgeDays = Number(process.env.ORDER_SYNC_MAX_AGE_DAYS) || 7;
    const oldest = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
    return ledger.filter(
      (entry) => !entry.verifiedAt && Date.parse(entry.placedAt ?? '') >= oldest,
    );
  }

  private static readAll(): PlacedOrder[] {
    try {
      return JSON.parse(fs.readFileSync(PlacedOrderLedger.file, 'utf8')) as PlacedOrder[];
    } catch {
      return [];
    }
  }

  private static writeAll(orders: PlacedOrder[]): void {
    fs.mkdirSync(LEDGER_DIR, { recursive: true });
    fs.writeFileSync(PlacedOrderLedger.file, `${JSON.stringify(orders, null, 2)}\n`);
  }
}
