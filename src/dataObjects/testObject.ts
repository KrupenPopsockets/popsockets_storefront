import { AddressObject } from './addressObject';
import { CartObject } from './cartObject';
import { OrderObject } from './orderObject';
import { PaymentObject } from './paymentObject';
import { ProductObject } from './productObject';
import { UserObject } from './userObject';

export class TestObject {
  private _productObject: Map<string, ProductObject> = new Map();

  private _projectName: string = process.env.PROJECTNAME || 'popsockets';

  private _isRegisteredUser: boolean = false;
  private _isMobileDevice: boolean = false;

  private _cartObject: CartObject = new CartObject();
  private _userObject: UserObject = new UserObject();
  private _shippingAddressObject: AddressObject = new AddressObject();
  private _billingAddressObject: AddressObject = new AddressObject();
  private _isBillingSameAsShipping: boolean = true;
  private _paymentObject = new PaymentObject();

  private _isCouponApplied: boolean = false;
  private _couponCode: string | null = null;

  private _isGiftCardProduct: boolean = false;

  private _isClickAndCollect: boolean = false;
  private _isPaypal: boolean = false;

  private _currency: string = 'USD';
  private _currencySymbol: string = '$';
  private _orderObject: OrderObject = new OrderObject();
  private _isShippingLevelDiscountApplied: boolean = false;
  private _isOrderLevelDiscountApplied: boolean = false;
  private _isProductLevelDiscountApplied: boolean = false;

  public get projectName(): string {
    return this._projectName;
  }

  public set projectName(value: string) {
    this._projectName = value;
  }
  public get productObject(): Map<string, ProductObject> {
    return this._productObject;
  }

  public set productObject(value: Map<string, ProductObject>) {
    this._productObject = value;
  }

  public get isRegisteredUser() {
    return this._isRegisteredUser;
  }

  public set isRegisteredUser(value: boolean) {
    this._isRegisteredUser = value;
  }

  public get isMobileDevice() {
    return this._isMobileDevice;
  }

  public set isMobileDevice(value: boolean) {
    this._isMobileDevice = value;
  }

  public get cartObject() {
    return this._cartObject;
  }

  public get userObject(): UserObject {
    return this._userObject;
  }

  public set userObject(value: UserObject) {
    this._userObject = value;
  }

  public get isCouponApplied(): boolean {
    return this._isCouponApplied;
  }

  public set isCouponApplied(value: boolean) {
    this._isCouponApplied = value;
  }

  public get couponCode(): string | null {
    return this._couponCode;
  }

  public set couponCode(value: string) {
    this._couponCode = value;
  }

  public get giftCardProduct(): boolean {
    return this._isGiftCardProduct;
  }

  public set giftCardProduct(value: boolean) {
    this._isGiftCardProduct = value;
  }

  public get isClickAndCollect(): boolean {
    return this._isClickAndCollect;
  }

  public set isClickAndCollect(value: boolean) {
    this._isClickAndCollect = value;
  }

  public get isPaypal(): boolean {
    return this._isPaypal;
  }

  public set isPaypal(value: boolean) {
    this._isPaypal = value;
  }

  public get currency(): string {
    return this._currency;
  }

  public set currency(value: string) {
    this._currency = value;
  }

  public get currencySymbol(): string {
    return this._currencySymbol;
  }

  public set currencySymbol(value: string) {
    this._currencySymbol = value;
  }

  public get shippingAddressObject(): AddressObject {
    return this._shippingAddressObject;
  }

  public set shippingAddressObject(value: AddressObject) {
    this._shippingAddressObject = value;
  }

  public get billingAddressObject(): AddressObject {
    return this._billingAddressObject;
  }

  public set billingAddressObject(value: AddressObject) {
    this._billingAddressObject = value;
  }

  public get isBillingSameAsShipping(): boolean {
    return this._isBillingSameAsShipping;
  }

  public set isBillingSameAsShipping(value: boolean) {
    this._isBillingSameAsShipping = value;
    if (value) {
      this.billingAddressObject = this.shippingAddressObject;
    }
  }

  public get paymentObject(): PaymentObject {
    return this._paymentObject;
  }

  public set paymentObject(value: PaymentObject) {
    this._paymentObject = value;
  }

  public get orderObject(): OrderObject {
    return this._orderObject;
  }

  public set orderObject(value: OrderObject) {
    this._orderObject = value;
  }

  public get orderLevelDiscount(): boolean {
    return this._isOrderLevelDiscountApplied;
  }
  public set shippingLevelDiscount(value: boolean) {
    this._isShippingLevelDiscountApplied = value;
  }
  public get shippingLevelDiscount(): boolean {
    return this._isShippingLevelDiscountApplied;
  }
  public set orderLevelDiscount(value: boolean) {
    this._isOrderLevelDiscountApplied = value;
  }

  public get productLevelDiscount(): boolean {
    return this._isProductLevelDiscountApplied;
  }

  public set productLevelDiscount(value: boolean) {
    this._isProductLevelDiscountApplied = value;
  }
}
