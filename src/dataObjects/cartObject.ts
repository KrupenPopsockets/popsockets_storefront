export class CartObject {
  private _subTotal: number = 0.0;
  private _salesTax: number = 0.0;
  private _shippingCost: number = 0.0;
  private _orderDiscount: number = 0.0;
  private _shippingDiscount: number = 0.0;
  private _grandTotal: number = 0.0;
  private _shippingMethodId: string = '';
  get shippingMethodId(): string {
    return this._shippingMethodId;
  }
  set shippingMethodId(value: string) {
    this._shippingMethodId = value;
  }
  get subTotal(): number {
    return this._subTotal;
  }
  set subTotal(value: number) {
    this._subTotal = value;
  }
  get salesTax(): number {
    return this._salesTax;
  }
  set salesTax(value: number) {
    this._salesTax = value;
  }
  get shippingCost(): number {
    return this._shippingCost;
  }
  set shippingCost(value: number) {
    this._shippingCost = value;
  }
  get grandTotal(): number {
    return this._grandTotal;
  }
  set grandTotal(value: number) {
    this._grandTotal = value;
  }
  get orderDiscount(): number {
    return this._orderDiscount;
  }
  set orderDiscount(value: number) {
    this._orderDiscount = value;
  }

  get shippingDiscount(): number {
    return this._shippingDiscount;
  }
  set shippingDiscount(value: number) {
    this._shippingDiscount = value;
  }
}
