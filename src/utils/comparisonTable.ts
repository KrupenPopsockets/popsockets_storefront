import { test, expect } from '@playwright/test';

type Row = { area: string; field: string; expected: string; actual: string; result: string };

/**
 * Expected-vs-actual checks that soft-assert and also collect a table for the report.
 * Every check in code is one row in the attachment, so the report shows what was compared,
 * not only what failed.
 *
 *   const table = new ComparisonTable('SFCC');
 *   table.equals('Customer', 'Email', actual.email, expected.email);
 *   await table.attach('SFCC order 123 - expected vs SFCC');
 */
export class ComparisonTable {
  private readonly rows: Row[] = [];
  private readonly notes: string[] = [];
  /** Column header for the actual values, e.g. `SFCC`. */
  private readonly actualLabel: string;

  constructor(actualLabel: string) {
    this.actualLabel = actualLabel;
  }

  get failedCount(): number {
    return this.rows.filter((row) => row.result === 'FAIL').length;
  }

  /** Strict equality (`toBe`). */
  equals(area: string, field: string, actual: unknown, expected: unknown): boolean {
    const passed = actual === expected;
    expect.soft(actual, `${area} - ${field}`).toBe(expected);
    return this.add(area, field, expected, actual, passed);
  }

  /** Money values: equal to 2 decimal places. */
  closeTo(area: string, field: string, actual: number | undefined, expected: number): boolean {
    const passed = actual !== undefined && Math.abs(actual - expected) < 0.005;
    expect.soft(actual, `${area} - ${field}`).toBeCloseTo(expected, 2);
    return this.add(area, field, expected, actual, passed);
  }

  /** Any other rule; `expectedText` describes the rule in the table, e.g. `> 0`. */
  satisfies(
    area: string,
    field: string,
    actual: unknown,
    expectedText: string,
    passed: boolean,
  ): boolean {
    expect
      .soft(passed, `${area} - ${field}: expected ${expectedText}, got ${format(actual)}`)
      .toBe(true);
    return this.add(area, field, expectedText, actual, passed);
  }

  /** A value worth seeing in the table that is not checked. */
  info(area: string, field: string, actual: unknown): void {
    this.rows.push({ area, field, expected: '', actual: format(actual), result: 'INFO' });
  }

  /** Full-length text printed under the table (cells are cut at 45 characters), e.g. API messages. */
  note(label: string, text: string): void {
    this.notes.push(`${label}: ${text}`);
  }

  /** Attaches the table as plain text, so it shows inline in the HTML report. */
  async attach(name: string): Promise<void> {
    const checks = this.rows.filter((row) => row.result !== 'INFO');
    const summary = `${checks.length - this.failedCount} of ${checks.length} checks passed`;
    const header: Row = {
      area: 'Area',
      field: 'Field',
      expected: 'Expected',
      actual: this.actualLabel,
      result: 'Result',
    };
    const all = [header, ...this.rows];
    const widths = (['area', 'field', 'expected', 'actual'] as const).map((key) =>
      Math.min(Math.max(...all.map((row) => row[key].length)), 45),
    );
    const line = (row: Row) =>
      [row.area, row.field, row.expected, row.actual]
        .map((cell, i) => truncate(cell, widths[i]).padEnd(widths[i]))
        .concat(row.result)
        .join(' | ');
    const divider = widths
      .map((width) => '-'.repeat(width))
      .concat('------')
      .join('-+-');
    const notes = this.notes.length ? ['', ...this.notes] : [];
    const body = [summary, '', line(header), divider, ...this.rows.map(line), ...notes].join('\n');
    await test.info().attach(name, { body, contentType: 'text/plain' });
  }

  private add(
    area: string,
    field: string,
    expected: unknown,
    actual: unknown,
    passed: boolean,
  ): boolean {
    this.rows.push({
      area,
      field,
      expected: format(expected),
      actual: format(actual),
      result: passed ? 'PASS' : 'FAIL',
    });
    return passed;
  }
}

function format(value: unknown): string {
  if (value === undefined || value === null || value === '') return '-';
  if (Array.isArray(value)) return value.length ? value.map(format).join(', ') : '(none)';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value) ?? '-';
}

function truncate(text: string, width: number): string {
  return text.length > width ? `${text.slice(0, width - 1)}…` : text;
}
