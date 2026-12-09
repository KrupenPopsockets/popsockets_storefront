import fs from 'fs';
import path from 'path';
import fsp from 'fs/promises';
import { test as base } from '@playwright/test';
import {
  CloudTestPlatformFactory,
  Constants,
  CookieManager,
  TestDataManager,
} from 'popsocket_base';
import { TestObject } from '../dataObjects/testObject';
import { BrowseFlow } from '../flows/browseFlow';
import { ProductDetailsFlow } from '../flows/productDetailsFlow';
import { CheckoutFlow } from '../flows/checkoutFlow';
import { OrderConfirmationFlow } from '../flows/orderConfirmationFlow';
import { StorefrontApiFlow } from '../flows/storefrontApiFlow';
import { SfccOrderFlow } from '../flows/sfccOrderFlow';
import { OmsOrderFlow } from '../flows/omsOrderFlow';
import { NavOrderFlow } from '../flows/navOrderFlow';
import { StorefrontApiClient } from '../api/sfcc/storefrontApiClient';
import { SfccAuthClient } from '../api/sfcc/sfccAuthClient';
import { SfccOrderApiClient } from '../api/sfcc/sfccOrderApiClient';
import { SfccJobApiClient } from '../api/sfcc/sfccJobApiClient';
import { OmsOrderApiClient } from '../api/oms/omsOrderApiClient';
import { NavOrderApiClient } from '../api/nav/navOrderApiClient';
import { env, QA_USER_AGENT } from '../api/common/apiConfig';

type FlowFixtures = {
  testObject: TestObject;
  browseFlow: BrowseFlow;
  pdpFlow: ProductDetailsFlow;
  checkoutFlow: CheckoutFlow;
  orderConfirmationFlow: OrderConfirmationFlow;
  storefrontApiFlow: StorefrontApiFlow;
  sfccOrderFlow: SfccOrderFlow;
  omsOrderFlow: OmsOrderFlow;
  navOrderFlow: NavOrderFlow;
};

/** Analytics / marketing hosts blocked to keep runs fast and stable (same list as the C# suite). */
const BLOCKED_THIRD_PARTY_HOSTS = [
  'googletagmanager.com',
  'google-analytics.com',
  'clarity.ms',
  'cloudflareinsights.com',
  'cdn.gladly.com',
  'richpanel.com',
  'static.klaviyo.com',
  'static-tracking.klaviyo.com',
  'analytics.tiktok.com',
  'connect.facebook.net',
  'ct.pinterest.com',
  's.pinimg.com',
  'bat.bing.com',
  'res4.applovin.com',
  'cdn.attn.tv',
  'doubleclick.net',
];

export const test = base.extend<FlowFixtures>({
  context: async (
    {
      browser,
      httpCredentials,
      viewport,
      userAgent,
      deviceScaleFactor,
      isMobile,
      hasTouch,
      locale,
      timezoneId,
      geolocation,
      permissions,
      ignoreHTTPSErrors,
      baseURL,
    },
    use,
    testInfo,
  ) => {
    const testPlatform = CloudTestPlatformFactory.getInstance(testInfo);
    const context = testPlatform
      ? await testPlatform.getContext()
      : await browser.newContext({
          httpCredentials,
          viewport,
          userAgent,
          deviceScaleFactor,
          isMobile,
          hasTouch,
          locale,
          timezoneId,
          geolocation,
          permissions,
          ignoreHTTPSErrors,
          baseURL,
          recordVideo: { dir: path.join(testInfo.outputDir, 'videos') },
        });

    await CookieManager.setCookies(context, TestDataManager.getCookiesData());
    if (process.env.BLOCK_THIRD_PARTY !== 'false') {
      await context.route('**/*', (route) =>
        BLOCKED_THIRD_PARTY_HOSTS.some((host) => route.request().url().includes(host))
          ? route.abort()
          : route.continue(),
      );
    }
    await use(context);
    await context.close();
  },

  page: async ({ context }, use, testInfo) => {
    const page = await context.newPage();
    const logs: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        logs.push(
          `type="${msg.type()}" message="${msg.text()}" request_url="${page.url()}" resource_url="${msg.location().url}"`,
        );
      }
    });

    await use(page);

    const testPlatform = CloudTestPlatformFactory.getInstance(testInfo);
    if (testPlatform) {
      await testPlatform.updateTestStatus(page);
    }

    const logFile = path.join(testInfo.outputDir, 'console-errors.log');
    fs.mkdirSync(testInfo.outputDir, { recursive: true });
    fs.writeFileSync(logFile, logs.join('\n'), { flag: 'w' });
    testInfo.attachments.push({ name: 'Console Errors', path: logFile, contentType: 'text/plain' });

    await page.close();
    const video = await page.video()?.path();
    if (testInfo.status !== testInfo.expectedStatus && video && fs.existsSync(video)) {
      await testInfo.attach('video', {
        body: await fsp.readFile(video),
        contentType: 'video/webm',
      });
    }
  },

  // Playwright requires object destructuring for the fixtures argument
  // eslint-disable-next-line no-empty-pattern
  testObject: async ({}, use, testInfo) => {
    const testObject = new TestObject();
    if (testInfo.project.use.isMobile) {
      testObject.isMobileDevice = true;
    }
    await use(testObject);
  },

  browseFlow: async ({ page, testObject }, use) => {
    await use(new BrowseFlow(page, testObject));
  },

  pdpFlow: async ({ page, testObject }, use) => {
    await use(new ProductDetailsFlow(page, testObject));
  },

  checkoutFlow: async ({ page, testObject }, use) => {
    await use(new CheckoutFlow(page, testObject));
  },

  orderConfirmationFlow: async ({ page, testObject }, use) => {
    await use(new OrderConfirmationFlow(page, testObject));
  },

  /**
   * API flow with its own request context (own cookie jar = own shopper session); no browser is opened.
   * SFCC_SITE_ID / SFCC_LOCALE override the controller path (defaults: AMER / en_US).
   */
  storefrontApiFlow: async (
    { playwright, httpCredentials, ignoreHTTPSErrors, testObject },
    use,
  ) => {
    const storefrontUrl = Constants.EnvironmentVariables.URL;
    if (!storefrontUrl) throw new Error('URL is not set in the environment file');
    const siteId = process.env.SFCC_SITE_ID ?? 'AMER';
    const locale = process.env.SFCC_LOCALE ?? 'en_US';
    const origin = new URL(storefrontUrl).origin;
    const requestContext = await playwright.request.newContext({
      // The storefront answers 401 without a Basic challenge, so the credentials are sent up front.
      httpCredentials: httpCredentials ? { ...httpCredentials, origin, send: 'always' } : undefined,
      ignoreHTTPSErrors,
      userAgent: QA_USER_AGENT,
    });
    const apiClient = new StorefrontApiClient(
      requestContext,
      `${origin}/on/demandware.store/Sites-${siteId}-Site/${locale}`,
    );
    await use(new StorefrontApiFlow(apiClient, testObject));
    await requestContext.dispose();
  },

  /** SFCC order lookup (SCAPI). Bearer token only; no storefront basic auth. */
  sfccOrderFlow: async ({ playwright, ignoreHTTPSErrors, testObject }, use) => {
    const requestContext = await playwright.request.newContext({
      ignoreHTTPSErrors,
      userAgent: QA_USER_AGENT,
    });
    await use(
      new SfccOrderFlow(
        new SfccAuthClient(requestContext),
        new SfccOrderApiClient(requestContext),
        new SfccJobApiClient(requestContext),
        testObject,
      ),
    );
    await requestContext.dispose();
  },

  omsOrderFlow: async ({ playwright, ignoreHTTPSErrors, testObject }, use) => {
    const requestContext = await playwright.request.newContext({
      ignoreHTTPSErrors,
      userAgent: QA_USER_AGENT,
    });
    await use(new OmsOrderFlow(new OmsOrderApiClient(requestContext), testObject));
    await requestContext.dispose();
  },

  /** NAV web services use NavUserPassword (Basic) auth; credentials are sent up front. */
  navOrderFlow: async ({ playwright, ignoreHTTPSErrors }, use) => {
    const baseUrl = env('NAV_BASE_URL');
    const username = env('NAV_USERNAME');
    const password = env('NAV_PASSWORD');
    const requestContext = await playwright.request.newContext({
      ignoreHTTPSErrors,
      userAgent: QA_USER_AGENT,
      httpCredentials:
        baseUrl && username && password
          ? { username, password, origin: new URL(baseUrl).origin, send: 'always' }
          : undefined,
    });
    await use(new NavOrderFlow(new NavOrderApiClient(requestContext)));
    await requestContext.dispose();
  },
});

export { expect } from '@playwright/test';
