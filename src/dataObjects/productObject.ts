export class ProductObject {
  private _pid: string = '';
  private _productName: string = '';
  private _productColor: string = '';
  private _productSize: string = '';
  private _fitType: string = '';
  private _salesPrice: number = 0.0;
  private _quantity: number = 0;
  private _listPrice: number = 0.0;

  get pid(): string {
    return this._pid;
  }

  set pid(value: string) {
    this._pid = value;
  }

  get productName(): string {
    return this._productName;
  }

  set productName(value: string) {
    this._productName = value;
  }

  get productColor(): string {
    return this._productColor;
  }

  set productColor(value: string) {
    this._productColor = value;
  }

  get productSize(): string {
    return this._productSize?.split(' ')[0];
  }

  set productSize(value: string) {
    this._productSize = value;
  }

  get fitType(): string {
    return this._fitType;
  }

  set fitType(value: string) {
    this._fitType = value;
  }

  get salesPrice(): number {
    return this._salesPrice;
  }

  set salesPrice(value: number) {
    this._salesPrice = value;
  }

  get quantity(): number {
    return this._quantity;
  }

  set quantity(value: number) {
    this._quantity = value;
  }

  get listPrice(): number {
    return this._listPrice;
  }

  set listPrice(value: number) {
    this._listPrice = value;
  }
}

export class ProductSetObject {
  private _pid: string = '';
  private _productName: string = '';
  private _productColor: string = '';
  private _productSize: string = '';
  private _fitType: string = '';
  private _salesPrice: number = 0.0;
  private _quantity: number = 0;
  private _listPrice: number = 0.0;

  get pid(): string {
    return this._pid;
  }

  set pid(value: string) {
    this._pid = value;
  }

  get productName(): string {
    return this._productName;
  }

  set productName(value: string) {
    this._productName = value;
  }

  get productColor(): string {
    return this._productColor;
  }

  set productColor(value: string) {
    this._productColor = value;
  }

  get productSize(): string {
    return this._productSize?.split(' ')[0];
  }

  set productSize(value: string) {
    this._productSize = value;
  }

  get fitType(): string {
    return this._fitType;
  }

  set fitType(value: string) {
    this._fitType = value;
  }

  get salesPrice(): number {
    return this._salesPrice;
  }

  set salesPrice(value: number) {
    this._salesPrice = value;
  }

  get quantity(): number {
    return this._quantity;
  }

  set quantity(value: number) {
    this._quantity = value;
  }

  get listPrice(): number {
    return this._listPrice;
  }

  set listPrice(value: number) {
    this._listPrice = value;
  }
}
