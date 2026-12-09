export class AddressObject {
  private _firstName: string | undefined;
  private _lastName: string | undefined;
  private _phone: string | undefined;
  private _addressName: string | undefined;
  private _address1: string | undefined;
  private _address2: string | undefined;
  private _city: string | undefined;
  private _stateCode: string | undefined;
  private _country: string | undefined;
  private _postalcode: string | undefined;

  get firstName(): string {
    return this._firstName ? this._firstName : '';
  }

  set firstName(value: string) {
    this._firstName = value;
  }

  get lastName(): string {
    return this._lastName ? this._lastName : '';
  }

  set lastName(value: string) {
    this._lastName = value;
  }

  get phone(): string {
    return this._phone ? this._phone : '';
  }

  set phone(value: string) {
    this._phone = value;
  }

  get addressName(): string {
    return this._addressName ? this._addressName : '';
  }

  set addressName(value: string) {
    this._addressName = value;
  }
  get address1(): string {
    return this._address1 ? this._address1 : '';
  }

  set address1(value: string) {
    this._address1 = value;
  }

  get address2(): string {
    return this._address2 ? this._address2 : '';
  }

  set address2(value: string) {
    this._address2 = value;
  }

  get city(): string {
    return this._city ? this._city : '';
  }

  set city(value: string) {
    this._city = value;
  }

  get stateCode(): string {
    return this._stateCode ? this._stateCode : '';
  }

  set stateCode(value: string) {
    this._stateCode = value;
  }

  get country(): string {
    return this._country ? this._country : '';
  }

  set country(value: string) {
    this._country = value;
  }

  get postalcode(): string {
    return this._postalcode ? this._postalcode : '';
  }

  set postalcode(value: string) {
    this._postalcode = value;
  }
}
