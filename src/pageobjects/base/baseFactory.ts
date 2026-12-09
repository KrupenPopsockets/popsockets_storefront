import { Page } from '@playwright/test';
import { TestObject } from '../../dataObjects/testObject';
import { PageObjectType } from '../../utils/pageFactory';

export interface BaseFactory {
  getPageInstances(page: Page, testObject: TestObject): PageObjectType;
}
