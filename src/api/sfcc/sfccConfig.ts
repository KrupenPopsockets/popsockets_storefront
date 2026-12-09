import { env, envNumber, missingEnv } from '../common/apiConfig';

/**
 * SFCC SCAPI settings, read from `environments/<project>/.env.<environment>`.
 * They are the variables of the "SFCC SCAPI" Postman collection:
 *
 * | Env variable               | Postman variable        | Notes                                          |
 * | -------------------------- | ----------------------- | ---------------------------------------------- |
 * | SFCC_SCAPI_CLIENT_ID       | private_client_id       | Account Manager API client (required)          |
 * | SFCC_SCAPI_CLIENT_SECRET   | private_client_secret   | required                                       |
 * | SFCC_SHORT_CODE            | shortCode               | required                                       |
 * | SFCC_TENANT_ID             | (inside the scope)      | e.g. abcd_stg (required)                       |
 * | SFCC_ORGANIZATION_ID       | organizationId          | default `f_ecom_<SFCC_TENANT_ID>`              |
 * | SFCC_SITE_ID               | siteId                  | default `AMER`                                 |
 * | SFCC_SCAPI_SCOPE           | scope                   | default `SALESFORCE_COMMERCE_API:<tenant> sfcc.orders sfcc.jobs.rw` |
 * | SFCC_EXPORT_TIMEOUT_MS     | -                       | wait for exportStatus = exported (default 15 min) |
 * | SFCC_ORDER_JOB_ID          | (in the job URL)        | job run after the order is placed (default `AdyenProcessCustomObjects`) |
 * | SFCC_JOB_POLL_INTERVAL_MS  | -                       | wait between job status checks (default 5 s)   |
 * | SFCC_JOB_TIMEOUT_MS        | -                       | wait for the job to finish (default 5 min)     |
 * | SFCC_FULFILLMENT_TIMEOUT_MS | -                      | wait for shippingStatus = shipped after the OMS fulfillment (default 5 min) |
 * | SFCC_REFUND_TIMEOUT_MS    | -                       | wait for SFCC to show the OMS refund (default 5 min) |
 * | SFCC_FULFILLMENT_POLL_INTERVAL_MS | -                | wait between those checks (default 10 s)       |
 */
export class SfccSettings {
  static readonly REQUIRED = [
    'SFCC_SCAPI_CLIENT_ID',
    'SFCC_SCAPI_CLIENT_SECRET',
    'SFCC_SHORT_CODE',
    'SFCC_TENANT_ID',
  ];

  /** Required variables that are not set. */
  static get missing(): string[] {
    return missingEnv(SfccSettings.REQUIRED);
  }

  static get clientId(): string {
    return env('SFCC_SCAPI_CLIENT_ID') ?? '';
  }

  static get clientSecret(): string {
    return env('SFCC_SCAPI_CLIENT_SECRET') ?? '';
  }

  static get tokenUrl(): string {
    return (
      env('SFCC_ACCOUNT_MANAGER_URL') ?? 'https://account.demandware.com/dwsso/oauth2/access_token'
    );
  }

  /** `sfcc.orders` reads orders; `sfcc.jobs.rw` runs the order job. */
  static get scope(): string {
    return (
      env('SFCC_SCAPI_SCOPE') ??
      `SALESFORCE_COMMERCE_API:${env('SFCC_TENANT_ID') ?? ''} sfcc.orders sfcc.jobs.rw`
    );
  }

  /** Job run after the order is placed, before the OMS steps (Postman "Job Execution"). */
  static get orderJobId(): string {
    return env('SFCC_ORDER_JOB_ID') ?? 'AdyenProcessCustomObjects';
  }

  static get jobPollIntervalMs(): number {
    return envNumber('SFCC_JOB_POLL_INTERVAL_MS', 5_000);
  }

  static get jobTimeoutMs(): number {
    return envNumber('SFCC_JOB_TIMEOUT_MS', 5 * 60_000);
  }

  static get organizationId(): string {
    return env('SFCC_ORGANIZATION_ID') ?? `f_ecom_${env('SFCC_TENANT_ID') ?? ''}`;
  }

  static get siteId(): string {
    return env('SFCC_SITE_ID') ?? 'AMER';
  }

  /** `https://<shortCode>.api.commercecloud.salesforce.com` */
  static get apiBaseUrl(): string {
    return `https://${env('SFCC_SHORT_CODE') ?? ''}.api.commercecloud.salesforce.com`;
  }

  static get exportTimeoutMs(): number {
    return envNumber('SFCC_EXPORT_TIMEOUT_MS', 15 * 60_000);
  }

  /** How long to wait, after the OMS fulfillment, for SFCC to show the order shipped. */
  static get fulfillmentTimeoutMs(): number {
    return envNumber('SFCC_FULFILLMENT_TIMEOUT_MS', 5 * 60_000);
  }

  /** How long to wait, after the OMS refund, for SFCC to show it. */
  static get refundTimeoutMs(): number {
    return envNumber('SFCC_REFUND_TIMEOUT_MS', 5 * 60_000);
  }

  static get fulfillmentPollIntervalMs(): number {
    return envNumber('SFCC_FULFILLMENT_POLL_INTERVAL_MS', 10_000);
  }
}
