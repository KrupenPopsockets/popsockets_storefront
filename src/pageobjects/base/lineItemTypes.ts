/** Product line item as shown in mini cart, cart page, checkout summary and order confirmation. */
export type LineItemDetails = {
  pid: string;
  productName: string;
  quantity: number;
  salesPrice: number;
  /** Price before a promotion ("Price reduced from $40 to $20") - undefined when not discounted */
  originalPrice?: number;
};
