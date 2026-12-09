export class PaymentObject {
  private _paymentType: 'card' | 'paypal' | undefined;
  private _creditCardNumber: string = '';
  private _creditCardExpiryMonth: string = '';
  private _creditCardExpiryYear: string = '';
  private _creditCardType: string = '';
  private _creditCardCvv: string = '';

  get paymentType(): 'card' | 'paypal' {
    return this._paymentType ? this._paymentType : 'card';
  }
  set paymentType(value: 'card' | 'paypal') {
    this._paymentType = value;
  }

  get creditCardNumber(): string {
    return this._creditCardNumber;
  }
  set creditCardNumber(value: string) {
    this._creditCardNumber = value;
  }

  get creditCardExpiryMonth(): string {
    return this._creditCardExpiryMonth;
  }
  set creditCardExpiryMonth(value: string) {
    this._creditCardExpiryMonth = value;
  }

  get creditCardExpiryYear(): string {
    return this._creditCardExpiryYear;
  }
  set creditCardExpiryYear(value: string) {
    this._creditCardExpiryYear = value;
  }

  get creditCardType(): string {
    return this._creditCardType;
  }
  set creditCardType(value: string) {
    this._creditCardType = value;
  }

  get creditCardCvv(): string {
    return this._creditCardCvv;
  }
  set creditCardCvv(value: string) {
    this._creditCardCvv = value;
  }
}
