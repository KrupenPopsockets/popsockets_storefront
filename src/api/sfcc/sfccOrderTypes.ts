/** Account Manager token response, reduced to what the tests use. */
export type SfccAccessToken = {
  accessToken: string;
  tokenType: string;
  /** Seconds until the token expires. */
  expiresIn: number;
  scope: string;
};

/** The fields of a SCAPI order (`checkout/orders/v1`) that the checks read. */
export type SfccOrder = {
  orderNo: string;
  creationDate?: string;
  /** created | new | open | completed | cancelled | replaced | failed */
  status: string;
  /** not_confirmed | confirmed */
  confirmationStatus?: string;
  /** not_exported | ready | exported | failed */
  exportStatus?: string;
  /** not_paid | part_paid | paid */
  paymentStatus?: string;
  /** not_shipped | part_shipped | shipped */
  shippingStatus?: string;
  currency?: string;
  /** Products after product-level discounts, before order-level discounts. */
  productSubTotal?: number;
  productTotal?: number;
  shippingTotal?: number;
  taxTotal?: number;
  orderTotal?: number;
  customerInfo?: {
    email?: string;
    customerName?: string;
    /** Account number; set when a registered shopper placed the order. */
    customerNo?: string;
    customerId?: string;
  };
  billingAddress?: SfccAddress;
  productItems?: SfccProductItem[];
  shipments?: SfccShipment[];
  paymentInstruments?: SfccPaymentInstrument[];
  /** Adyen notification of the last payment event, e.g. `CAPTURE`, `REFUND`. */
  c_Adyen_eventCode?: string;
};

export type SfccProductItem = {
  itemId?: string;
  productId: string;
  productName?: string;
  quantity: number;
  /** Unit price from the price book. */
  basePrice?: number;
  /** `basePrice × quantity`, before discounts. */
  price?: number;
  /** Line price after product-level promotions. */
  priceAfterItemDiscount?: number;
  /** True for promotion bonus items, e.g. the free Mystery Adhesive PopGrip. */
  bonusProductLineItem?: boolean;
  /** Status the OMS sent back, e.g. `SHIPPED`. */
  externalLineItemStatus?: string;
};

export type SfccAddress = {
  firstName?: string;
  lastName?: string;
  address1?: string;
  address2?: string;
  city?: string;
  stateCode?: string;
  postalCode?: string;
  countryCode?: string;
  phone?: string;
};

export type SfccShipment = {
  shipmentId?: string;
  shippingAddress?: SfccAddress;
  shippingMethod?: { id?: string; name?: string };
  /** not_shipped | shipped */
  shippingStatus?: string;
  trackingNumber?: string;
};

export type SfccPaymentInstrument = {
  paymentInstrumentId?: string;
  paymentMethodId?: string;
  paymentCard?: { cardType?: string; numberLastDigits?: string };
  /** The charged amount is here, not on the instrument itself. */
  paymentTransaction?: { amount?: number; transactionId?: string };
};
