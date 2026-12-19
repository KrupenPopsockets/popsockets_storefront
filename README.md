# PopSockets Storefront – Web Automation

Playwright + TypeScript tests for the PopSockets SFCC storefront (US site).
Shared utilities (test data, cookies, HTTP auth, cloud platforms) come from
[`popsocket_base`](https://github.com/KrupenPopsockets/popsockets_base).

## Setup

```bash
npm install
npx playwright install chromium
cp environments/popsockets/.env.example environments/popsockets/.env.staging   # then fill in HTTP auth
```

## Running

```bash
npx playwright test                       # staging by default
ENVIRONMENT=development npx playwright test
npm run test:guest                        # only @guestuser tests
npm run test:api                          # API checkout tests only (guest + registered, no browser)
npm run test:ordersync                    # check placed orders in SFCC, OMS and NAV (read-only)
ORDER_NUMBER=00012345 npm run test:ordersync   # check specific orders (comma-separated)
npm run test:cancel                       # place an order, then cancel it in the OMS (full + partial)
npm run test:partialcancel                # two products, cancel one line in the OMS
npm run test:cancelthenship               # three products, cancel one line, ship the other two
npm run test:cancelshiprefund             # three products, cancel one line, ship two, refund one shipped line
npm run test:fulfillment                  # place an order (Amex), fulfil it in the OMS, check OMS and SFCC
npm run test:registeredrefund             # registered: place, fulfil, partial refund
npm run test:refund                       # full + partial refund: place, fulfil, refund, check OMS and SFCC
npm run test:bulkorder                    # one guest order per bulk_order SKU (7), in parallel
npm run test:headed                       # watch it in a browser
npm run report                            # open the HTML report
```

`PROJECTNAME` (default `popsockets`) and `ENVIRONMENT` (default `staging`) select
`environments/<PROJECTNAME>/.env.<ENVIRONMENT>` and `data/<PROJECTNAME>/<ENVIRONMENT>/`.

On `production` the tests stop before placing an order.

## Running in GitHub Actions

Workflow `.github/workflows/e2e-tests.yml`, started by hand: **Actions → E2E tests → Run workflow**.

| Input        | Use                                                                                                                                                  |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Environment  | `staging` or `development` (production is not offered: the specs place real orders)                                                                  |
| Suite        | an `npm run test:<suite>` script (`api`, `cancel`, `fulfillment`, `refund`, …), `browser-guest` / `browser-registered` (Desktop_Chrome), or `custom` |
| Spec         | `custom`: a spec file or folder, e.g. `tests/api/GuestUserFulfillmentApi.spec.ts` or `tests/api`                                                     |
| Grep         | `custom`: a tag or title, e.g. `@partialcancel`                                                                                                      |
| Project      | `custom`: `API` or `Desktop_Chrome`                                                                                                                  |
| Order count  | `bulkorder`: sets `ORDER_COUNT`                                                                                                                      |
| Order number | `ordersync`: sets `ORDER_NUMBER` (required in CI: a CI run has no order ledger from earlier runs)                                                    |

Results:

- The run page shows a summary: totals, each test's result, the order numbers placed and the first line of each failure.
- The full HTML report is the `playwright-report-<env>-<suite>-<run>` artifact (kept 14 days): download, unzip, open `index.html`.

One-time setup, per environment (**Settings → Environments → `staging` / `development`**):

- `ENV_FILE` secret: the whole contents of `environments/popsockets/.env.<env>`.
- `USER_DATA_JSON` secret: the contents of `data/popsockets/<env>/user.data.json` (see `data/popsockets/user.data.example.json`).

The workflow writes both files before the tests run.

CI behaviour (`CI=true`):

- Runs for the same environment are queued, never parallel: they would clash on the SFCC order job and on the registered account's basket.
- The `API` project has no retries (a retry places a second order) and no traces (they would carry request headers such as the OMS token).
- The job stops after 90 minutes.

## Structure

```
├── environments/popsockets/       # .env.<environment>: URL, DOMAIN, HTTP auth, SFCC/OMS/NAV API creds (git-ignored; keys in .env.example)
├── data/popsockets/<environment>/ # product, address, user, cookies, url_per_region test data
├── src/
│   ├── api/
│   │   ├── common/                # Shared HTTP base client, env helpers
│   │   ├── sfcc/                  # Storefront checkout client (guest + registered login) + SCAPI order lookup and jobs
│   │   ├── oms/                   # OMS GraphQL: get order by name, sync, split, create in / release from NAV
│   │   └── nav/                   # Dynamics NAV OData order lookup
│   ├── dataObjects/               # TestObject, ProductObject, CartObject, OrderObject, ...
│   ├── fixtures/                  # Playwright fixtures: context, page, testObject, flows
│   ├── flows/                     # Business steps used by the specs (pdp + mini cart, checkout, order confirmation)
│   ├── pageobjects/
│   │   ├── base/                  # Abstract page objects with shared locators
│   │   └── popsockets/            # PopSockets implementations + PopSocketsFactory
│   └── utils/                     # PageFactory, PageObject and Project enums
└── tests/                         # Spec files (tests/api = API specs, run in the API project)
```

Specs only call **flows**. Flows get page objects from `PageFactory`, which picks the
implementation for `PROJECTNAME`. To add a site/brand, add a folder under `src/pageobjects/`,
a factory, a `Project` enum value and its `environments/` + `data/` folders.

## Site notes

- **Country:** Global-E geo-locates by IP. `cookies.data.json` sets `GlobalE_Data` to US / USD so
  the US store is used from any location.
- **Bonus product:** a free "Mystery Adhesive PopGrip" is added to every cart; line item checks skip it.
- **Checkout:** no login/guest step – the guest email is on the shipping form. Address 1 uses Smarty
  autocomplete; the suggestion for the expected city is picked.
- **Payment:** Adyen card fields are in iframes. Test cards come from `popsocket_base`'s `payment.data.json`.
- **Upsells:** add-to-cart, checkout and post-purchase upsell modals are declined automatically.
- Analytics/marketing hosts are blocked in the context fixture (`BLOCK_THIRD_PARTY=false` to disable).
