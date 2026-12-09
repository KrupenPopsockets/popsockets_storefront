/** Sent as User-Agent on every API call (and to Adyen), so QA traffic can be filtered in the logs. */
export const QA_USER_AGENT = 'QA-Storefront/1.0 (Playwright; guest checkout)';

/** Trimmed env value, or `undefined` when unset or blank. */
export function env(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

export function envNumber(name: string, fallback: number): number {
  const value = Number(env(name));
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** Comma-separated env value as a list; empty when unset. */
export function envList(name: string): string[] {
  return (env(name) ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Names from `names` that are not set. */
export function missingEnv(names: string[]): string[] {
  return names.filter((name) => !env(name));
}

/** Replaces `{key}` placeholders; values are URL-encoded. */
export function fillTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (placeholder, key: string) =>
    key in values ? encodeURIComponent(values[key]) : placeholder,
  );
}

/** Reads a dot path such as `status.code` from a JSON body. */
export function getField(body: any, path: string): any {
  let value: any = body;
  for (const key of path.split('.')) value = value?.[key];
  return value;
}
