import { Page } from '@playwright/test';
import { CategoryPageAbs } from '../base/categoryPageAbs';

export class CategoryPagePopSockets extends CategoryPageAbs {
  constructor(page: Page) {
    super(page);
  }
}
