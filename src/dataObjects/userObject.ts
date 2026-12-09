import { FakerUtils } from 'popsocket_base';

export class UserObject {
  private _email: string;
  private _firstName: string;
  private _lastName: string;
  private _phoneNumber: string;
  private _fullName: string;

  constructor() {
    const _user = FakerUtils.generateUser();
    this._firstName = _user.firstName;
    this._lastName = _user.lastName;
    this._email = _user.email;
    this._phoneNumber = _user.phoneNumber;
    this._fullName = this._firstName + ' ' + this._lastName;
  }

  get email(): string {
    return this._email;
  }

  set email(email: string) {
    this._email = email;
  }

  get firstName(): string {
    return this._firstName;
  }

  set firstName(firstName: string) {
    this._firstName = firstName;
  }

  get lastName(): string {
    return this._lastName;
  }

  set lastName(lastName: string) {
    this._lastName = lastName;
  }

  get phoneNumber(): string {
    return this._phoneNumber;
  }

  set phoneNumber(phoneNumber: string) {
    this._phoneNumber = phoneNumber;
  }

  get fullName(): string {
    return this._fullName;
  }

  set fullName(value: string) {
    this._fullName = value;
  }
}
