import { test } from '@playwright/test';

/** Adds a line to the test's annotations in the HTML report. */
export function annotate(type: string, description: string): void {
  test.info().annotations.push({ type, description });
}

/** Attaches a JSON body (e.g. a raw API response) to the report. */
export async function attachJson(name: string, body: unknown): Promise<void> {
  await test.info().attach(name, {
    body: JSON.stringify(body, null, 2),
    contentType: 'application/json',
  });
}

/** Poll intervals for records that arrive on a delay (OMS / NAV sync). */
export const SYNC_POLL_INTERVALS = [10_000, 20_000, 30_000, 60_000];
