# AGENTS.md

Guidance for AI coding agents working in this repo. Read [README.md](README.md) for setup and run commands; this file covers the conventions and site behaviour you need to change code safely.

## What this repo is

Playwright + TypeScript end-to-end tests for the PopSockets SFCC storefront (US site).
Shared utilities (test data, cookies, HTTP auth, geolocation, cloud platforms, currency/locator helpers) come from the `popsocket_base` package (`github:KrupenPopsockets/popsockets_base`). Do not copy those utilities into this repo; import them.

Current specs:

| Spec                                   | Tag               | Flow                                                                                                                  |
| -------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------- |
| `tests/GuestUserCheckOut.spec.ts`      | `@guestuser`      | PDP → add to cart → mini cart → checkout → guest email → shipping form → payment → order confirmation                 |
| `tests/RegisteredUserCheckOut.spec.ts` | `@registereduser` | PDP → add to cart → mini cart → checkout → log in on the checkout page → saved address → payment → order confirmation |

| `tests/api/GuestUserCheckOutApi.spec.ts` | `@api` `@guestuser` | No browser: session → add to cart → begin checkout → guest email → shipping → Adyen payment → place order → confirmation → SFCC order check → SFCC order job → OMS sync / split / create in NAV / release from NAV → OMS order check |
| `tests/api/RegisteredUserCheckOutApi.spec.ts` | `@api` `@registereduser` | Same as the guest API spec, but logs in (`Account-Login`) after the session starts and has no guest email step |
| `tests/api/GuestUserCancelOrderApi.spec.ts` | `@api` `@guestuser` `@cancelorder` | Guest API checkout through OMS sync / split / create in NAV (no release), then OMS `cancel_order` and a check that the OMS order is cancelled |
| `tests/api/GuestUserPartialCancelOrderApi.spec.ts` | `@api` `@guestuser` `@cancelorder` `@partialcancel` | Guest API checkout with two products (Amex card) through the OMS steps, then OMS `cancel_line_items` for one paid line and a check that only that line is cancelled |
| `tests/api/GuestUserPartialCancelThenFulfillApi.spec.ts` | `@api` `@guestuser` `@cancelorder` `@cancelthenship` | Same steps as the partial cancel spec, with three products (the simple product and variation products 1–2; Amex): OMS `cancel_line_items` for one random paid line, then `manual_fulfillment` of the other two; checks the cancelled line stays cancelled and the rest is fulfilled in the OMS and shipped in SFCC |
| `tests/api/GuestUserPartialCancelFulfillRefundApi.spec.ts` | `@api` `@guestuser` `@cancelorder` `@refund` `@cancelshiprefund` | The partial cancel then fulfill steps (three products; Visa), then OMS `refund_line_items` for one shipped paid line (not the cancelled one, not the shipping) → refund checks in the OMS and SFCC |
| `tests/api/GuestUserFulfillmentApi.spec.ts` | `@api` `@guestuser` `@fulfillment` | Guest API checkout (Amex card) through the OMS steps, then OMS `manual_fulfillment` and checks that the order is fulfilled in the OMS and shipped in SFCC |
| `tests/api/GuestUserFullRefundApi.spec.ts` | `@api` `@guestuser` `@refund` `@fullrefund` | Guest API checkout (Discover card) → OMS steps → fulfillment → OMS `refund_line_items` for every line (+ shipping when allowed) → refund checks in the OMS and SFCC |
| `tests/api/GuestUserPartialRefundApi.spec.ts` | `@api` `@guestuser` `@refund` `@partialrefund` | Same with two products (Visa card); refunds only the first paid line, not the shipping |
| `tests/api/RegisteredUserPartialRefundApi.spec.ts` | `@api` `@registereduser` `@refund` `@partialrefund` | Same as the guest partial refund, but logged in (Mastercard): covers account pricing, the account link and a registered refund |
| `tests/api/BulkOrderPlacementApi.spec.ts` | `@api` `@guestuser` `@bulkorder` | One quick guest API order per SKU in the `bulk_order` list of `product.data.json` (checkout only, no SFCC/OMS/NAV steps); 7 workers in parallel; `ORDER_COUNT` limits the number |
| `tests/api/OrderSyncVerification.spec.ts` | `@api` `@ordersync` | Read-only: for each placed order (or `ORDER_NUMBER`), SFCC order + export → OMS → NAV |

**There is no cart page in scope.** Do not add a cart page object or cart flow; checkout is always reached from the mini cart.

## Commands

```bash
npm run typecheck          # tsc --noEmit
npm run lint               # eslint src tests (strict, type-checked rules)
npm run format             # prettier
npx playwright test        # staging by default
npm run test:guest         # @guestuser
npm run test:registered    # @registereduser
npm run test:api           # API checkout specs (tests/api without @ordersync / @bulkorder, no browser)
npm run test:ordersync     # order sync checks in SFCC / OMS / NAV; ORDER_NUMBER=a,b to pick orders
npm run test:cancel        # @cancelorder: full and partial cancel specs
npm run test:partialcancel # @partialcancel: two products, cancel one line in the OMS
npm run test:cancelthenship # @cancelthenship: three products, cancel one line, ship the other two
npm run test:cancelshiprefund # @cancelshiprefund: three products, cancel one line, ship two, refund one shipped line
npm run test:fulfillment   # @fulfillment: place an order, fulfil it in the OMS, check OMS and SFCC
npm run test:refund        # @refund: full and partial refund specs (place, fulfil, refund)
npm run test:fullrefund    # @fullrefund only
npm run test:partialrefund # @partialrefund: guest and registered partial refund
npm run test:registeredrefund # registered partial refund only
npm run test:bulkorder     # @bulkorder: one guest order per bulk_order SKU, in parallel; ORDER_COUNT=n to limit
ENVIRONMENT=development npx playwright test
```

Run `npm run typecheck` and `npm run lint` after every change; both must be clean.

**Running tests places real orders on staging.** On `production` the specs stop before payment (`Constants.EnvironmentVariables.ENVIRONMENT`), and flow methods `submitCreditCardDetails` / `completeOrder` also return early on production. Keep that guard on any new order-placing step.

Projects in `playwright.config.ts`: `Desktop_Chrome` (chromium) and `Mobile_Safari` (iPhone 14 Pro Max, webkit). The user toggles which one is enabled by commenting it out; don't change that choice unless asked. Every change must work on both.

## Configuration

- `PROJECTNAME` (default `popsockets`) and `ENVIRONMENT` (default `staging`) select:
  - `environments/<PROJECTNAME>/.env.<ENVIRONMENT>` — URL, DOMAIN, HTTP basic auth. Git-ignored; never commit or print their contents.
  - `data/<PROJECTNAME>/<ENVIRONMENT>/*.data.json` — product, address, user, cookies, url_per_region.
- Payment test cards come from `popsocket_base`'s own `payment.data.json`.
- `BLOCK_THIRD_PARTY=false` disables the analytics host blocking in the context fixture.

## Architecture

```
tests/*.spec.ts            → only call flows (fixtures)
src/fixtures/index.ts      → context, page, testObject, pdpFlow, checkoutFlow, orderConfirmationFlow
src/flows/*Flow.ts         → business steps wrapped in test.step(); hold the assertions
src/utils/pageFactory.ts   → PageFactory.getPageInstance() → PageObjectType keyed by PageObject enum
src/pageobjects/base/      → *Abs abstract page objects: locators + small step methods
src/pageobjects/popsockets/→ *PopSockets implementations + PopSocketsFactory
src/dataObjects/           → TestObject (productObject map, cartObject, userObject, shippingAddressObject, paymentObject, ...)
```

Rules:

- **Specs call flows only.** No locators or page objects in specs.
- **Flows call page objects through `this.pageInstance.<key>`**, e.g. `this.pageInstance.checkoutPage.clickLoginBtn()`. Keys come from the `PageObject` enum (note the existing spelling `payementComponent`; don't rename it).
- **Flows own the assertions and the TestObject.** They record what was added (product, price, quantity) in `testObject` and later compare checkout/confirmation values against it.
- **Page objects stay small**: locators in the constructor, one action or read per method, return parsed values (use `CurrencyUtils.removeSymbolFromPrice`).
- Shared locators/behaviour go in the `*Abs` class; brand-specific logic goes in the `*PopSockets` class.
- Adding a page object: add the `*Abs` class (export it from `base/index.ts`), the `*PopSockets` class, a `PageObject` enum value, an entry in `PageObjectType` and in `PopSocketsFactory`.
- Adding a brand: new folder under `src/pageobjects/`, a factory, a `Project` enum value, a case in `PageFactory`, and its `environments/` and `data/` folders.

Test data pattern used in specs:

```ts
const userData: any = TestDataManager.getUserData().getData(TestDataTypes.UserData.VALID);
await checkoutFlow.checkoutAsRegisteredUser(userData.email, userData.password);
```

`getData(key)` returns a random entry from the list; pass a filter object (e.g. `{ cardType: 'mastercard' }`) to narrow it. The registered spec skips when the user entry has no password (production currently has none).

## Flows

Flows live in `src/flows/` and are exposed to specs as fixtures in `src/fixtures/index.ts`.

| Fixture                 | Class                   | Public methods                                                                                                                                                                                                                                                                                                                   |
| ----------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pdpFlow`               | `ProductDetailsFlow`    | `openAndVerifyProductDetailsPage(product)`, `verifyPDPpage()`, `addProductToCart()`, `verifyMiniCart()`, `navigateToCheckoutFromMiniCart()`                                                                                                                                                                                      |
| `checkoutFlow`          | `CheckoutFlow`          | `verifyCheckoutPage()`, `checkoutAsGuestUser(email)`, `checkoutAsRegisteredUser(email, password)`, `submitShippingDetails(address)`, `clickOnContinueToPayment()`, `clickOnContinueToPaymentBtnWithSavedAddress()`, `verifyItemsAndPriceDetails()`, `setPaymentData(card, type)`, `submitCreditCardDetails()`, `completeOrder()` |
| `orderConfirmationFlow` | `OrderConfirmationFlow` | `verifyOrderConfirmation()`                                                                                                                                                                                                                                                                                                      |

Guest checkout order:

```
pdpFlow.openAndVerifyProductDetailsPage → addProductToCart → verifyMiniCart → navigateToCheckoutFromMiniCart
checkoutFlow.verifyCheckoutPage → checkoutAsGuestUser → submitShippingDetails → clickOnContinueToPayment
  → verifyItemsAndPriceDetails → setPaymentData → submitCreditCardDetails → completeOrder
orderConfirmationFlow.verifyOrderConfirmation
```

Registered checkout order:

```
pdpFlow.openAndVerifyProductDetailsPage → addProductToCart → verifyMiniCart → navigateToCheckoutFromMiniCart
checkoutFlow.verifyCheckoutPage → checkoutAsRegisteredUser → clickOnContinueToPaymentBtnWithSavedAddress
  → verifyItemsAndPriceDetails → setPaymentData → submitCreditCardDetails → completeOrder
orderConfirmationFlow.verifyOrderConfirmation
```

## API tests (`tests/api/`, `src/api/`)

API specs place an order through the SFRA storefront controllers, without a browser. The steps and form fields come from the Postman collections in the repo root ("PopForge — SFCC Storefront Checkout · Guest user" and "… · Registered user (Adyen test cards)"); keep them in step when a route changes.

```
tests/api/*.spec.ts              → only call storefrontApiFlow
src/flows/storefrontApiFlow.ts   → business steps in test.step(); assertions; writes testObject
src/api/sfcc/storefrontApiClient.ts → one method per controller; returns parsed JSON / HTML; throws on HTTP or `error: true`
```

| Fixture             | Class               | Public methods                                                                                                                                                                                                                                                                     |
| ------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storefrontApiFlow` | `StorefrontApiFlow` | `startGuestSession()`, `loginAsRegisteredUser(userData)`, `addProductToCart(product, quantity?)`, `beginCheckout()`, `checkoutAsGuestUser(email)`, `submitShippingDetails(address)`, `submitCreditCardDetails(card, billingAddress?)`, `placeOrder()`, `verifyOrderConfirmation()` |

- API specs live in `tests/api/` and run only in the `API` project (`testMatch` in `playwright.config.ts`); the browser projects ignore that folder. Keep `testIgnore: API_SPECS` on every browser project.
- The client is the API equivalent of a page object: no assertions, no test data, one controller per method. The flow takes `(apiClient, testObject)` instead of `(page, testObject)`.
- The fixture creates its own request context per test (own cookie jar = own shopper session) and sends HTTP basic auth up front, because the storefront answers 401 without a Basic challenge.
- Controller path is `<origin of URL>/on/demandware.store/Sites-<SFCC_SITE_ID>-Site/<SFCC_LOCALE>` (defaults `AMER` / `en_US`).
- Every request uses the `QA_USER_AGENT` User-Agent so QA traffic can be filtered in logs.
- Payment sends Adyen `test_<value>` card fields, which only Adyen's TEST environment accepts. `submitCreditCardDetails`, `placeOrder` and `verifyOrderConfirmation` return early on production.
- Billing address: `submitCreditCardDetails(card)` bills to the shipping address; `submitCreditCardDetails(card, billingAddress)` places the order with a different billing address (the `billing` entry in `address.data.json`, read with `getAddressData().getData('billing')`). A billing address can carry its own `firstName` / `lastName`; the shipping address uses the shopper's name.
- CSRF: the token is fetched after the session starts, after login (registered) and again after `Checkout-Begin`.
- Registered checkout: `startGuestSession()` → `loginAsRegisteredUser(userData)` (`Account-Login?isAjax=true` with `loginEmail` / `loginPassword`; a wrong password fails with the storefront's message) → add to cart → begin checkout → shipping → payment, with no `checkoutAsGuestUser` step. Login sets the account's email and name on `testObject.userObject`, so the payment email, shipping name and SFCC/OMS checks use them. Add to cart fails if the account's saved basket held other paid items or more of the same product (left by a run that stopped before placing the order; empty the account's cart, then re-run). Begin checkout fails if the page still says `data-customer-type="guest"`. The spec skips when the user entry has no password (production).
- `placeOrder` stores the order number in `testObject.orderObject` and as an `order` annotation in the report.
- Use a product id that is directly orderable (a simple product or a variant, not a master).

### Order sync checks (SFCC → OMS → NAV)

One folder per back-office system; each holds its client and settings. Clients extend `BaseApiClient`, make no assertions, and return `null` on 404 so flows can poll.

```
src/api/common/   → apiConfig (env helpers, QA_USER_AGENT), BaseApiClient
src/api/sfcc/     → storefrontApiClient (checkout), sfccConfig (SCAPI env settings),
                    sfccAuthClient (Account Manager token), sfccOrderApiClient (SCAPI get order),
                    sfccJobApiClient (SCAPI Jobs: job execution + status), sfccOrderTypes, sfccJobTypes
src/api/oms/      → omsConfig (OMS env settings), omsOrderApiClient (GraphQL, Bearer token: "Get Order by Name",
                    syncMissingOrder, performOrderAction split / create_in_nav / release_from_nav / cancel_order / cancel_line_items / manual_fulfillment / refund_line_items),
                    omsOrderTypes (GraphQL order and mutation result types)
src/api/nav/      → navOrderApiClient (Dynamics NAV OData v4; Basic = NavUserPassword / access key)
src/flows/        → sfccOrderFlow, omsOrderFlow, navOrderFlow (assertions, polling, annotations)
src/utils/placedOrderLedger.ts → orders placed by the API checkout, for later sync checks
```

| Fixture         | Class           | Public methods                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sfccOrderFlow` | `SfccOrderFlow` | `isConfigured`, `exportTimeoutMs`, `verifyOrderInSfcc(order?)` (returns the SFCC order), `waitForOrderExport(orderNo)`, `runOrderJob()`, `verifyOrderFulfilledInSfcc(orderNo?, { cancelled? })`, `verifyOrderRefundedInSfcc(refund, orderNo?)`                                                                                                                                                                                                                                                                                           |
| `omsOrderFlow`  | `OmsOrderFlow`  | `isConfigured`, `processOrderInOms(orderNo?, { release? })`, `verifyOrderInOms(sfccOrder?, placedOrder?)`, `cancelOrderInOms(orderNo?)`, `verifyOrderCancelledInOms(orderNo?)`, `cancelLineItemsInOms(orderNo?, { count? })` (returns an `OmsLineCancelRequest`), `verifyLineItemsCancelledInOms(cancel, orderNo?)`, `fulfillOrderInOms(orderNo?)`, `verifyOrderFulfilledInOms(orderNo?, { cancelled? })`, `refundFullOrderInOms(orderNo?)`, `refundPartialOrderInOms(orderNo?)` (both return an `OmsRefundRequest`), `verifyOrderRefundedInOms(refund, orderNo?)` |
| `navOrderFlow`  | `NavOrderFlow`  | `isConfigured`, `syncTimeoutMs`, `verifyOrderInNav(order)`                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

- The SFCC, OMS and NAV checks are read-only and may run on any environment; `runOrderJob` and `processOrderInOms` change data and skip production.
- The API checkout spec, after placing the order, follows the `SFCC --- SCAPI --- OMS` Postman collection in this order:
  1. `sfccOrderFlow.verifyOrderInSfcc()`: SCAPI get order and compare.
  2. `sfccOrderFlow.runOrderJob()`: "Job Execution" (`POST operation/jobs/v1/.../jobs/<SFCC_ORDER_JOB_ID>/executions`, default `AdyenProcessCustomObjects`, token scope `sfcc.jobs.rw`), then "Job Execution Status" every `SFCC_JOB_POLL_INTERVAL_MS` (5 s) until the status is OK; an error or aborted job fails at once. Job requests are SFCC steps (`src/api/sfcc/`).
  3. `omsOrderFlow.processOrderInOms()`: OMS mutations. "Sync Missing Order" (`syncMissingOrder(orderName: <SFCC orderNo>)`) is called until `syncStatus` is `ALREADY_EXISTS`: the first call answers `SYNCING`, the second comes `OMS_SYNC_FIRST_WAIT_MS` (10 s) later and normally answers `ALREADY_EXISTS` (report: `SYNCING → ALREADY_EXISTS`); after that every `OMS_SYNC_POLL_INTERVAL_MS` (5 s), up to `OMS_SYNC_TIMEOUT_MS` (30 s); that response's `orderId` is the **OMS order id**. It is passed as `orderId` to `performOrderAction` with `split` → `create_in_nav` → `release_from_nav` (arguments `nav_buffer_id` = `OMS_NAV_BUFFER_ID` and `assembly_orders` = one entry per OMS line item from "Get Order by Name": `order_line_number` = line `lineItemDetail.orderLineNumber` (`10000`, `20000`, … — **not** the sku; a sku fails with "could not find line item"), line `quantity`, `lot_number` = `OMS_RELEASE_LOT_NUMBER`, `requested_completion_date` = today, `printableattribute` = `productionType === 'print'` unless `OMS_RELEASE_PRINTABLE` is set; `OMS_RELEASE_FINISHED_GOODS=true` sends `[]`); each must return `success: true`. These are OMS steps (`src/api/oms/`).
  4. `omsOrderFlow.verifyOrderInOms(sfccOrder)`: "Get Order by Name" and compare.
     Steps 2 and 3 change data and return early on production.
- Cancel (`GuestUserCancelOrderApi.spec.ts`, Postman "cancel_order"): after the checkout steps above **without the release** (`processOrderInOms(undefined, { release: false })` stops after create_in_nav: once released, printable items go to PrintStation within a second and the OMS answers `success: false`, "Order has already exported to PrintStation"), `cancelOrderInOms()` waits for the "platform order acknowledged" audit (as fulfillment does; sent earlier the OMS answers "Failed to acknowledge … in platform, unable to cancel"; it is usually there at once) and then sends `performOrderAction(orderId: <OMS id>, action: "cancel_order")` (no arguments; the OMS id from the sync, or from "Get Order by Name") **twice**: the first call starts the cancel and usually answers the GraphQL error `Timeout on PerformOrderAction.success` (recorded, not failed); the second, `OMS_CANCEL_RETRY_WAIT_MS` (3 s) later, must return `success: true` (or "already cancelled") with the cancellation message. Only the second response is reported: `OMS order <no> - cancel requests` (success check plus the full message), an `OMS cancel_order <no>` JSON attachment and an `OMS cancel` annotation; the first call has no step or attachment; it skips production. `verifyOrderCancelledInOms()` then reads "Get Order by Name" every 5 s, up to `OMS_CANCEL_TIMEOUT_MS` (30 s), until `orderStatus.cancelled` is true or the status contains "cancel", and attaches `OMS order <no> - cancellation` (cancelled flag and status checked; OMS id, `platformCancelled` and newest audit as info).
- Registered coverage: post-order OMS actions (cancel, fulfil, refund) do not depend on the shopper type, so they are tested as guest; `RegisteredUserPartialRefundApi.spec.ts` covers the registered case once (account prices, account link, fulfilment and a partial refund). Registered specs share one account and its saved basket, so don't run several of them at the same time.
- Partial cancel (`GuestUserPartialCancelOrderApi.spec.ts`, OMS action `cancel_line_items`; no Postman request or document yet): the spec orders two products; after the checkout and OMS steps, `cancelLineItemsInOms()` waits for the OMS audit "platform order acknowledged" (as the fulfillment does; sent earlier the OMS answers "Failed to cancel line item(s): … (cancelled)" and cancels nothing), then sends `performOrderAction(orderId, "cancel_line_items", { line_items: [<OMS line item id of one paid line, picked with RandomUtils.randomChoice>] })` (the chosen sku is an `OMS partial cancel line` annotation) (**without `line_items` the OMS cancels the whole order** and still answers success); a GraphQL timeout is followed by one more call after `OMS_CANCEL_RETRY_WAIT_MS`; it must return `success: true` and skips production. `verifyLineItemsCancelledInOms(cancel)` polls "Get Order by Name" every 5 s up to `OMS_CANCEL_TIMEOUT_MS` until that line is `cancelled`, and attaches `OMS order <no> - partial cancel`: the line `cancelled`, other paid lines not, `orderStatus.cancelled` not true; statuses and newest audit ("partial order successfully cancelled in SFCC", "line item cancellation received") are info.
- Partial cancel then ship (`GuestUserPartialCancelThenFulfillApi.spec.ts`): the partial cancel spec's steps with three different paid products (the simple product and `variation_product` positions 1 and 2, read with `getData(key, undefined, <position>)`), then fulfillment. `cancelLineItemsInOms(orderNo?, { count })` (default 1) cancels that many random paid lines in one `cancel_line_items` call (`count` must be less than the paid lines, so one is kept; the chosen skus are an `OMS partial cancel lines` annotation) and `verifyLineItemsCancelledInOms` checks them. `fulfillOrderInOms()` always leaves cancelled lines out of `line_item_qty` (annotated `OMS fulfillment lines`). `verifyOrderFulfilledInOms(undefined, { cancelled })` then checks the cancelled lines are still cancelled, the other lines have `fulfillableQuantity` 0 and are not cancelled, `orderStatus.cancelled` is not true and the status has no "fail" (it may mention the cancel). `verifyOrderFulfilledInSfcc(undefined, { cancelled })` checks `shippingStatus` `shipped` as usual and adds each product line's `externalLineItemStatus` as info. `product.data.json` needs at least two `variation_product` entries in every environment. "Paid" lines are `price × quantity − totalDiscount > 0`: free items (Mystery bonus, gift-with-purchase lines) carry a price in the OMS with an equal discount and are never picked. When both `cancel_line_items` calls time out, the step passes with an annotation and `verifyLineItemsCancelledInOms` checks the result (staging cancels within seconds anyway).
- Partial cancel, ship, then refund (`GuestUserPartialCancelFulfillRefundApi.spec.ts`): the partial cancel then ship steps above, then `refundPartialOrderInOms()` → `verifyOrderRefundedInOms(refund)` → `sfccOrderFlow.verifyOrderRefundedInSfcc(refund)`. Refunds never pick a cancelled line (`refundableLines` leaves out quantity 0, refunded and cancelled lines), so the first shipped paid line is refunded and one shipped paid line is kept; the OMS refund table shows the cancelled line as info.
- Fulfillment (`GuestUserFulfillmentApi.spec.ts`, Postman "manual_fulfillment", pays with the Amex test card): after the checkout steps above, `fulfillOrderInOms()` sends `performOrderAction(orderId: <OMS id>, action: "manual_fulfillment", arguments)` with `tracking_number` / `tracking_company` / `tracking_url` (`OMS_FULFILLMENT_TRACKING_*`, Postman defaults), `nav_buffer_id`, `ship_date` = today and `line_item_qty` = **OMS line item `id`** → quantity for every line (from "Get Order by Name"); it skips production. It first waits for the OMS audit **"platform order acknowledged"** (`OMS_ACK_POLL_INTERVAL_MS` 30 s, up to `OMS_ACK_TIMEOUT_MS` 35 min; the OMS acknowledges on its own, right after create_in_nav or on a schedule): a fulfillment sent before that fails with "Failed to acknowledge … in platform", and a retry only answers "Order Fulfillments already exist for this order" without fulfilling, so the call is sent once and must return `success: true` ("already" does not pass). `verifyOrderFulfilledInOms()` reads "Get Order by Name" every 5 s, up to `OMS_FULFILLMENT_TIMEOUT_MS` (60 s), until `orderStatus.fulfilled` is true (or `platformFulfillmentStatus` shipped/fulfilled, or every line has `fulfillableQuantity` 0) and attaches `OMS order <no> - fulfillment` (fulfilled, status not cancelled/failed, each line `fulfillableQuantity` = 0; line status, `platformFulfillmentStatus` and newest audit as info). On staging `platformFulfillmentStatus` stays `not_shipped` after fulfillment, so it is info only. `sfccOrderFlow.verifyOrderFulfilledInSfcc()` then polls SCAPI get order every `SFCC_FULFILLMENT_POLL_INTERVAL_MS` (10 s), up to `SFCC_FULFILLMENT_TIMEOUT_MS` (5 min), until `shippingStatus` is `shipped`, and attaches `SFCC order <no> - fulfillment` (shipping status and order status checked; export status and each shipment's status and tracking number as info).
- Refund (`GuestUserFullRefundApi.spec.ts` / `GuestUserPartialRefundApi.spec.ts`; OMS action `refund_line_items` from `refund_line_items_curl_cases.pdf` in the repo root; the Postman `refund_order` request is still empty): after the fulfillment steps above, `refundFullOrderInOms()` sends `performOrderAction(orderId, "refund_line_items", { line_items: <every OMS line item id, as integers>, refund_reason: OMS_REFUND_REASON_FULL, refund_shipping: OMS_REFUND_SHIPPING (default true) })`; when the OMS answers "Shipping refund is not allowed for this order" (staging orders so far) it is sent again with `refund_shipping: false` and the report says the shipping was not refunded. `refundPartialOrderInOms()` refunds only the first paid line (full quantity; the OMS has no quantity or amount argument) with `refund_shipping: false`; the partial spec orders two products so a paid line is kept. Both must return `success: true`, skip production and return an `OmsRefundRequest` (line ids, skus, shipping) that the spec passes to the checks. `verifyOrderRefundedInOms(refund)` polls "Get Order by Name" every 5 s up to `OMS_REFUND_TIMEOUT_MS` (60 s) until the refunded lines have status `refunded`, and attaches `OMS order <no> - <type> refund`: refunded lines `refunded`, other lines not refunded, a "refund…" audit in the history ("refunded by customer service" → "sfcc line item refund received"); the order status (after a full refund "all line items rejected") and the shipping note are info. `sfccOrderFlow.verifyOrderRefundedInSfcc(refund)` polls SCAPI every 10 s up to `SFCC_REFUND_TIMEOUT_MS` (5 min) until a refund shows (refunded line `externalLineItemStatus` `REFUNDED`, `c_Adyen_eventCode` `REFUND`, or a `…refund…` attribute) and attaches `SFCC order <no> - <type> refund`: refunded lines `REFUNDED`, other paid lines not (partial); status, payment status and Adyen event are info.
- Then the OMS check (`verifyOrderInOms(sfccOrder)` looks the order up once, with no waiting, and fails if OMS does not have it; the order defaults to the one in `testObject`). NAV receives orders later and is checked only in `OrderSyncVerification.spec.ts`, which also re-checks SFCC and OMS for earlier orders (`verifyOrderInOms(sfccOrder, order)`). The SFCC export and NAV flows wait with `expect.poll` up to `*_TIMEOUT_MS`; the OMS check does not wait.
- `StorefrontApiFlow.placeOrder` writes each order to `.order-ledger/placed-orders.<env>.json` (git-ignored; outside `test-results`, which Playwright clears). The sync spec checks unverified orders from the last `ORDER_SYNC_MAX_AGE_DAYS` (7) days, or `ORDER_NUMBER` when set, and marks an order verified once all three systems pass.
- **SFCC** follows the "SFCC SCAPI" Postman collection in the repo root: Account Manager token (`sfcc.orders` scope) → `GET checkout/orders/v1/organizations/{org}/orders/{orderNo}?siteId=`. `verifyOrderInSfcc` then runs one `test.step` per area (status, customer — email, and for a registered order (`loginAsRegisteredUser` sets `testObject.isRegisteredUser`, saved as `registered` on the placed order) `customerInfo.customerNo` must be present; a guest order shows it as info — products, shipping, billing address, totals, payment) with `expect.soft`, so a run reports every mismatch. The table keeps only checked rows (no creation date, confirmation/payment/shipping status, base price, bonus items or payment method); "present" rows are added only when there is no expected value to compare. Expected values come from `PlacedOrderLedger.fromTestObject`: products (id, name, quantity, unit price) from `Product-Variation`, shipping and billing addresses (name, address1/2, city, state, country, postal code) from what was sent, shipping method from shipping, and totals from the SFRA order model in the `SubmitPayment` response. Missing SFCC settings fail the check: verification is required.
- **OMS** follows the "Get Order by Name" request in the `SFCC --- SCAPI --- OMS` Postman collection: `POST <OMS_BASE_URL>/graphql` with `Authorization: Bearer <OMS_API_TOKEN>` and the query `order(name: $name)`. **OMS `name` (and `platformId`) is the SFCC order number (`orderNo`)**; OMS `id` is the OMS's own id, so never look an order up by it. `null` / a "not found" GraphQL error fails the check with "Order <no> is present in the OMS" (no polling, so sync problems show up straight away); any other GraphQL error fails with its message.
- Both specs pass the SFCC order to `verifyOrderInOms`, which compares (one `test.step` per area): order (`name`, `platformId` = order number), status (`platformCancelled`, `orderStatus.cancelled`, `orderStatus.status` must not contain "fail" such as `failed to release from nav`; OMS id, `navExported`, newest audit by `createdAt` and each line's `orderLineNumber` are info rows; other OMS fields stay in the raw JSON only), customer (`email`, `currency`), line items (`sku` = SFCC `productId`, quantity summed over split lines, name with em dash = hyphen, `price × quantity − totalDiscount` = SFCC `priceAfterItemDiscount`, no extra lines), shipping address (`provinceCode` = `stateCode`, `zip` = 5-digit `postalCode`, phone digits) and totals (`subtotalPrice` = `productSubTotal`, `totalTax` = `taxTotal`, `totalPrice` = `orderTotal`). Without an SFCC order it falls back to the ledger values. The report gets `OMS order <no>` (raw JSON) and `OMS order <no> - SFCC vs OMS` (the table).
- OMS and NAV settings that are missing are skipped with an annotation for now. Setting names are listed in `environments/popsockets/.env.example` and in the JSDoc of `SfccSettings`, `OmsSettings` and `NavApiSettings`.
- NAV endpoint paths, the field that holds the SFCC order number, status fields and expected statuses come from env variables (`NAV_ORDER_ID_FIELD`, `NAV_STATUS_FIELD`, ...), so an API change needs no code change.
- Each flow attaches the raw response JSON to the report; use it to find the right field names.
- Order checks go through `ComparisonTable` (`src/utils/comparisonTable.ts`): `equals` / `closeTo` / `satisfies` soft-assert and add a row; `info` adds an unchecked row. The SFCC check attaches three items: `Expected order <no> (placed by test)`, `SFCC order <no>` (raw JSON) and `SFCC order <no> - expected vs SFCC` (the table). Use the same pattern for OMS and NAV.
- NAV Windows (NTLM) auth is not supported by Playwright's request context; use NavUserPassword or a web service access key.

## Flow file rules (`src/flows/*Flow.ts`)

- One class per business area, named `<Area>Flow` in a file named `<area>Flow.ts`.
- Constructor takes `(page: Page, testObject: TestObject)` and sets `this.pageInstance = PageFactory.getPageInstance(this.page, this.testObject)`. Helper components that are not brand-specific (`PopupComponent`, `Loader`) may be created directly.
- Access page objects only through `this.pageInstance.<key>`; never write locators or `page.locator(...)` in a flow.
- Wrap each public method's body in `test.step('<readable step name>', ...)`. Put dynamic values (product id, email) in the step name.
- Flows hold the `expect` assertions; page objects return values for them to check.
- Write to `testObject` whatever later steps need to verify (products, prices, quantities, address, email, payment, cart totals).
- Keep internal helpers `private` (e.g. `setProductDetails`, `updateCartObject`); only methods a spec calls are public.
- Method names describe the user action or check: `addProductToCart`, `verifyMiniCart`, `checkoutAsRegisteredUser`.
- Test data arrives as parameters (typed `any` for JSON data); flows don't read `TestDataManager` themselves.
- Any step that pays or places an order returns early on production.
- Register a new flow as a fixture in `src/fixtures/index.ts` (add it to `FlowFixtures` and to `base.extend`).

## Page file rules (`src/pageobjects/`)

- Every page or component has two files:
  - `base/<name>Abs.ts`: an `abstract class <Name>Abs` with the shared locators and step methods.
  - `popsockets/<name>PopSockets.ts`: `class <Name>PopSockets extends <Name>Abs`, holding PopSockets-specific overrides and implementations of the `abstract` methods.
- Declare locators as `protected` fields and create them in the constructor. Methods use those fields, not inline selectors.
- Selector choice: stable ids or `data-*` attributes first, then specific CSS classes. Avoid text selectors for things that change (prices, promo text).
- Add `.filter({ visible: true })` (and usually `.first()`) to elements rendered for both mobile and desktop.
- One action or one read per method: `fillLoginEmail`, `clickLoginBtn`, `getSubtotalPrice`. Name them `click*`, `fill*`, `select*`, `get*`, `verify*`, `waitFor*`, `is*`.
- `get*` methods return parsed values (`number` via `CurrencyUtils.removeSymbolFromPrice`, trimmed strings, typed objects such as `LineItemDetails`), not locators.
- After an action that triggers a request or reload, wait for its result inside the method (`waitForResponse`, `waitForURL`, `this.loader.waitForLoaderToDisappear()`).
- Use `tapOrClick` for clicks that must work on touch devices; use a JS click only when an overlay blocks the element, and add a comment saying why.
- `verify*` methods may use `expect` to confirm the page is ready; business assertions belong in flows.
- Optional elements (discount rows, saved-address dropdown) return a safe default (`0`, `null`) when absent instead of failing.
- Shared helpers for PopSockets markup go in `popsockets/` (e.g. `lineItemHelper.ts`); generic helpers go in `src/utils/`.
- A new page object must be exported from `base/index.ts`, added to the `PageObject` enum, `PageObjectType` and `PopSocketsFactory`.

## Spec file rules (`tests/*.spec.ts`)

- File name `<Scenario>.spec.ts` in PascalCase (e.g. `GuestUserCheckOut.spec.ts`).
- Import `test` from `'../src/fixtures'`, never from `@playwright/test`. Import `Constants`, `TestDataManager`, `TestDataTypes` from `popsocket_base`.
- One `test.describe` per file, named `<User type> - <Area> - <Final page>`.
- Each `test` has a descriptive title and tags: `{ tag: ['@sanity', '@regression', '@checkout', '@guestuser' | '@registereduser', ...] }`.
- Destructure only the flow fixtures the test uses: `async ({ pdpFlow, checkoutFlow, orderConfirmationFlow }) => { ... }`.
- Set `test.setTimeout(...)` for long checkout tests (the current ones use `220_000`).
- Read all test data at the top of the test with `TestDataManager` (`getProductData`, `getUserData`, `getAddressData`, `getPaymentData`); never hard-code products, addresses, cards or credentials.
- Use `test.skip(condition, reason)` when required data is missing for the environment (e.g. no registered user on production).
- The body is a list of `await <flow>.<method>()` calls grouped by page with a blank line between groups. No locators, page objects, `page.*` calls or raw assertions in specs.
- Wrap payment, place-order and confirmation steps in `if (Constants.EnvironmentVariables.ENVIRONMENT?.toLowerCase() !== 'production') { ... }`.
- Tests must be independent: no shared state between tests and no reliance on run order.

## Code style

- TypeScript strict, `typescript-eslint` `recommendedTypeChecked`, Prettier (`.prettierrc`). Format before finishing.
- Test data from JSON is typed `any` in specs and flows; that is the accepted pattern here.
- Wrap flow steps in `test.step(...)` with readable names; use `test.info().annotations` to record chosen values (shipping method, saved address, promotions).
- Prefer `expect(...)` web-first assertions and `waitForResponse` / `waitForURL` over fixed sleeps. Never add `page.waitForTimeout`.
- Short JSDoc on methods whose reason isn't obvious (why a JS click, why a section is expanded first).

## Site behaviour you must account for

**Mobile / desktop duplicates**

- Many elements (product name, add-to-cart button, order summary, discount rows) are rendered twice, with only one visible. Locators use `.filter({ visible: true })`, usually followed by `.first()`.
- With `a.or(b).first()`, filter **both** sides to visible, or `.first()` may resolve to a hidden element.
- On touch devices `click()` does not trigger some handlers. Use `tapOrClick(locator)` from `src/utils/clickUtils.ts`. It detects touch with `'ontouchstart' in window`, because `navigator.maxTouchPoints` is 0 in emulated WebKit.
- On mobile the checkout order summary is collapsed. `CheckoutPageAbs.expandOrderSummary()` opens it; call it before reading items or totals.

**PDP and mini cart**

- Global-E geo-locates by IP; `cookies.data.json` sets `GlobalE_Data` to US/USD.
- A free bonus product ("Mystery Adhesive PopGrip") is added to every cart; line-item checks skip it.
- Upsell modals appear after add-to-cart, at checkout and after purchase; `PopupComponent` declines them.
- The mini cart Checkout button is covered by a Monetate cross-sell overlay (`#cross-sell-data`), so `MiniCartAbs.clickCheckout()` uses a JS click (`evaluate(el => el.click())`).

**Checkout**

- Guest: the email field `#email-guest` is on the shipping step; there is no separate guest/login gate.
- Registered login happens **on the checkout page**, not the site header: `button.js-login-customer` opens `form#registered-customer` (`#email`, `#password`, `button.submit-customer-login`). Submitting POSTs `CheckoutServices-LoginCustomer`, then the page reloads at `/checkout?stage=shipping`. After login the account email appears in `span.customer-summary-email`.
- Saved addresses: `select[id^='shipmentSelector-']`; address-book entries come after the `- Address Book -` option. Selecting one fills the shipping form, which is read back into `testObject`.
- Guest address 1 uses Smarty autocomplete; pick the suggestion for the expected city and fall back to filling city/state/zip by hand.
- The registered account can have account-only promotions after login (e.g. 50% off, free shipping). The strike-through price is parsed into `LineItemDetails.originalPrice`, and `CheckoutFlow.updateProductPricesAfterLogin()` updates the expected price. Totals are checked as `subtotal − order discount + shipping − shipping discount + tax`.
- A $0 order hides payment methods (only Review Order is shown); `submitCreditCardDetails` skips card entry in that case.
- The registered account's basket persists between runs; a run that fails mid-way can leave items behind and cause quantity mismatches on the next run.

**Payment**

- Adyen card fields are inside iframes; use `locator(...).contentFrame()`, as the existing payment component does.

## Debugging

- `.vscode/launch.json` has debug configs (headed staging run, current spec file, Playwright Inspector via `PWDEBUG`, development).
- Failed runs keep trace, video, screenshot and a `console-errors.log` attachment under `test-results/`; open them with `npm run report` or `npx playwright show-trace`.
- If VS Code shows "Unsafe call of a type that could not be resolved" while `npm run lint` is clean, restart the ESLint server; it is a stale IDE cache, not a code error.

## Do's

- Do run `npm run typecheck`, `npm run lint` and `npm run format` before finishing any change.
- Do verify a changed test on both `Desktop_Chrome` and `Mobile_Safari`.
- Do keep specs to flow calls only, and put assertions in flows.
- Do reach page objects through `this.pageInstance.<key>` and register new ones in `PageObject`, `PageObjectType` and `PopSocketsFactory`.
- Do read test data with `TestDataManager` (e.g. `TestDataManager.getUserData().getData(TestDataTypes.UserData.VALID)`) and add new data to every environment folder that needs it.
- Do filter duplicated elements with `.filter({ visible: true })` and use `tapOrClick` for clicks that must work on touch devices.
- Do record what the test added or chose in `testObject` and compare later pages against it.
- Do wrap flow steps in `test.step(...)` and add annotations for chosen values (shipping method, saved address, promotions).
- Do wait on real signals (`expect`, `waitForResponse`, `waitForURL`, the loader) instead of timeouts.
- Do keep the production guard on every step that places an order.
- Do tag new specs (`@sanity`, `@regression`, `@checkout`, plus a user tag such as `@guestuser` / `@registereduser`) and add an `npm run test:*` script for a new tag.
- Do add a short JSDoc when a workaround isn't obvious (JS click, expanding a section, skipping a bonus product).
- Do update this file and `README.md` when flows, commands or site behaviour change.

## Don'ts

- Don't commit or echo `.env.*` files or credentials from `user.data.json`.
- Don't run order-placing tests against production or remove the production guards.
- Don't add a cart page, header login flow, or hard-coded credentials.
- Don't hard-code environment URLs; use `Constants.EnvironmentVariables.URL` (from the env file).
