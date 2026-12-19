import { defineConfig, devices, Geolocation } from '@playwright/test';
import dotenv from 'dotenv';

// Defaults so `npx playwright test` works without extra setup.
process.env.PROJECTNAME ??= 'popsockets';
process.env.ENVIRONMENT ??= 'staging';

// Load the env file before anything from popsocket_base reads process.env.
dotenv.config({
  path: `./environments/${process.env.PROJECTNAME}/.env.${process.env.ENVIRONMENT}`,
  quiet: true,
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { GeolocationUtils, HttpAuthUtils } =
  require('popsocket_base') as typeof import('popsocket_base');

const _geolocationData = GeolocationUtils.getGeoLocationData() as Geolocation | null;
const _httpAuthData = HttpAuthUtils.getHttpBasicAuthCredentials();

/** API specs run once in the `API` project, not once per browser project. */
const API_SPECS = '**/tests/api/**/*.spec.ts';

export default defineConfig({
  testDir: './tests',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 2,
  timeout: 200 * 1000,
  expect: {
    timeout: 30 * 1000,
  },
  // In CI the JSON results feed the GitHub job summary (.github/scripts/write-summary.mjs).
  reporter: process.env.CI
    ? [['html', { open: 'never' }], ['list'], ['json', { outputFile: 'reports/results.json' }]]
    : 'html',
  use: {
    baseURL: process.env.URL,
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
    screenshot: 'only-on-failure',
    headless: process.env.CI ? true : false,
    ...(_geolocationData ? { geolocation: _geolocationData, permissions: ['geolocation'] } : {}),
    ...(_httpAuthData ? { httpCredentials: _httpAuthData } : {}),
    ignoreHTTPSErrors: true,
    actionTimeout: 45 * 1000,
    navigationTimeout: 60 * 1000,
  },

  projects: [
    {
      name: 'Desktop_Chrome',
      testIgnore: API_SPECS,
      use: { ...devices['Desktop Chrome'], browserName: 'chromium' },
    },
    // {
    //   name: 'Mobile_Safari',
    //   testIgnore: API_SPECS,
    //   use: { ...devices['iPhone 14 Pro Max'], browserName: 'webkit', isMobile: true },
    // },
    {
      // No browser: specs under tests/api call the storefront controllers directly.
      name: 'API',
      testMatch: API_SPECS,
      // A retry would place a second real order.
      retries: 0,
      // API traces record request headers (OMS Bearer token, SFCC credentials); keep them out of
      // CI report artifacts.
      use: { trace: process.env.CI ? 'off' : 'retain-on-failure' },
    },
  ],
});
