import { Page } from '@playwright/test';
import { HomePageAbs } from '../base/homePageAbs';

export class HomePagePopSockets extends HomePageAbs {
  constructor(page: Page) {
    super(page);
  }
}
