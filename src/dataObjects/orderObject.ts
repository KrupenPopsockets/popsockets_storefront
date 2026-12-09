import { AddressObject } from './addressObject';
import { CartObject } from './cartObject';
import { PaymentObject } from './paymentObject';
import { ProductObject } from './productObject';
import { UserObject } from './userObject';

export class OrderObject {
  private _orderNumber: string = '';
  private _productObject: Map<string, ProductObject> = new Map();
  private _shippingAddressObject: AddressObject = new AddressObject();
  private _billingAddressObject: AddressObject = new AddressObject();
  private _isBillingSameAsShipping: boolean = true;
  private _cartObject: CartObject = new CartObject();
  private _userObject: UserObject = new UserObject();
  private _paymentObject = new PaymentObject();
  private _couponCode: string | null = null;
  private _isPaypal: boolean = false;

  public get orderNumber(): string {
    return this._orderNumber;
  }

  public get isBillingSameAsShipping(): boolean {
    return this._isBillingSameAsShipping;
  }

  public set orderNumber(value: string) {
    this._orderNumber = value;
  }

  public get productObject(): Map<string, ProductObject> {
    return this._productObject;
  }

  public set productObject(value: Map<string, ProductObject>) {
    this._productObject = value;
  }

  public get cartObject(): CartObject {
    return this._cartObject;
  }

  public set cartObject(value: CartObject) {
    this._cartObject = value;
  }

  public get userObject(): UserObject {
    return this._userObject;
  }

  public set userObject(value: UserObject) {
    this._userObject = value;
  }

  public get couponCode(): string | null {
    return this._couponCode;
  }

  public set couponCode(value: string) {
    this._couponCode = value;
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
  public get paymentObject(): PaymentObject {
    return this._paymentObject;
  }

  public set paymentObject(value: PaymentObject) {
    this._paymentObject = value;
  }
  public get isPaypal(): boolean {
    return this._isPaypal;
  }

  public set isPaypal(value: boolean) {
    this._isPaypal = value;
  }
}
