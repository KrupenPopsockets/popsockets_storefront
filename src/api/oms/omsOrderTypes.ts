/**
 * The OMS GraphQL `order` fields the checks read.
 * OMS `name` (and `platformId`) is the SFCC order number (`orderNo`); `id` is the OMS's own id.
 */
export type OmsOrder = {
  id: string;
  /** SFCC order number, e.g. `STG_PSA0164588`. */
  name: string;
  platformId?: string;
  platformOrderNumber?: string;
  platformCreatedAt?: string;
  platformCancelled?: boolean;
  /** e.g. `paid` */
  platformFinancialStatus?: string;
  /** e.g. `shipped` */
  platformFulfillmentStatus?: string;
  email?: string;
  source?: string;
  storeId?: number;
  storeUrl?: string;
  warehouseTitles?: string[];
  createdAt?: string;
  updatedAt?: string;
  note?: string | null;
  currency?: string;
  subtotalPrice?: number;
  totalTax?: number;
  totalPrice?: number;
  shippingAddress?: OmsAddress | null;
  orderStatus?: OmsOrderStatus | null;
  lineItems?: OmsLineItem[];
  orderAudits?: OmsOrderAudit[];
};

export type OmsAddress = {
  id?: string;
  fullAddress?: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  address1?: string;
  address2?: string;
  city?: string;
  province?: string;
  provinceCode?: string;
  zip?: string;
  country?: string;
  countryCode?: string;
};

export type OmsOrderStatus = {
  id?: string;
  /** e.g. `complete` */
  status?: string;
  cancelled?: boolean | null;
  fulfilled?: boolean;
  navExported?: boolean;
  updatedAt?: string;
};

export type OmsLineItem = {
  id?: string;
  /** SFCC product id. */
  sku: string;
  name?: string;
  title?: string;
  quantity: number;
  status?: string;
  /** Unit price. */
  price?: number;
  /** Discount for the whole line. */
  totalDiscount?: number;
  fulfillableQuantity?: number;
  lineItemDetail?: {
    /** NAV order line number (`10000`, `20000`, ...): `order_line_number` in "release_from_nav". */
    orderLineNumber?: string | null;
    processingType?: string | null;
    productType?: string | null;
    /** `print` for printed products (`printableattribute: true` in "release_from_nav"). */
    productionType?: string | null;
  } | null;
  components?: {
    componentType?: string;
    componentSku?: string;
    subProduct?: string;
    phoneModel?: string | null;
    finish?: string | null;
    imageId?: string | null;
  }[];
};

export type OmsOrderAudit = {
  status?: string;
  subStatus?: string | null;
  action?: string;
  createdAt?: string;
};

/** `syncMissingOrder` mutation result. `orderId` is the OMS id used by the order actions. */
export type OmsSyncMissingOrderResult = {
  success: boolean;
  message?: string | null;
  orderId?: number | null;
  orderName?: string | null;
  syncStatus?: string | null;
};

/** Actions of the `performOrderAction` mutation, in the order the flow runs them. */
export type OmsOrderAction =
  | 'split'
  | 'create_in_nav'
  | 'release_from_nav'
  | 'cancel_order'
  | 'manual_fulfillment'
  | 'refund_line_items'
  | 'cancel_line_items';

/** What `cancel_line_items` was asked to cancel, so the check knows what to expect. */
export type OmsLineCancelRequest = {
  /** OMS line item ids sent in `line_items`. */
  lineItemIds: string[];
  /** SKUs (SFCC product ids) of those lines. */
  skus: string[];
};

/** What `refund_line_items` was asked to refund, so later checks know what to expect. */
export type OmsRefundRequest = {
  type: 'full' | 'partial';
  /** OMS line item ids sent in `line_items`. */
  lineItemIds: string[];
  /** SKUs (SFCC product ids) of those lines. */
  skus: string[];
  refundShipping: boolean;
  /** OMS message when the shipping could not be refunded. */
  shippingNote?: string;
  reason: string;
};

/** `performOrderAction` mutation result. */
export type OmsOrderActionResult = {
  success: boolean;
  message?: string | null;
  orderId?: number | null;
};
