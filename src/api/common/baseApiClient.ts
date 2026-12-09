import { APIRequestContext, APIResponse } from '@playwright/test';

/**
 * Shared HTTP handling for the back-office clients (SFCC Data API, OMS, NAV).
 * Like the storefront client: one method per endpoint, no assertions, throws on HTTP errors.
 */
export abstract class BaseApiClient {
  protected readonly request: APIRequestContext;
  /** Used in error messages, e.g. `OMS`. */
  protected readonly systemName: string;

  protected constructor(request: APIRequestContext, systemName: string) {
    this.request = request;
    this.systemName = systemName;
  }

  /** Throws with the status and the start of the body, which usually names the problem. */
  protected async assertHttpOk(response: APIResponse, step: string): Promise<void> {
    if (response.ok()) return;
    const status = response.status();
    const body = (await response.text().catch(() => '')).slice(0, 300);
    const hint =
      status === 401 || status === 403
        ? ` - ${this.systemName} credentials are missing, wrong, or lack access`
        : '';
    throw new Error(`${this.systemName} ${step}: HTTP ${status}${hint}${body ? `\n${body}` : ''}`);
  }

  protected async readJson(response: APIResponse, step: string): Promise<any> {
    await this.assertHttpOk(response, step);
    try {
      return await response.json();
    } catch {
      throw new Error(`${this.systemName} ${step}: expected JSON, got something else`);
    }
  }

  /** Same as `readJson`, but a 404 returns `null` so callers can poll until the record exists. */
  protected async readJsonOrNull(response: APIResponse, step: string): Promise<any> {
    if (response.status() === 404) return null;
    return this.readJson(response, step);
  }
}
