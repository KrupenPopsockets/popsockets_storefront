// Turns Playwright's JSON report into Markdown for the GitHub job summary: totals, each test's
// result and the order numbers it placed (the `order` annotation from StorefrontApiFlow.placeOrder).
// Usage: node .github/scripts/write-summary.mjs reports/results.json >> "$GITHUB_STEP_SUMMARY"
import fs from 'node:fs';

const file = process.argv[2] ?? 'reports/results.json';
const { ENVIRONMENT = '-', SUITE = '-' } = process.env;
const out = [`## E2E tests: ${SUITE} on ${ENVIRONMENT}`, ''];

if (!fs.existsSync(file)) {
  out.push('No test results: the run stopped before the tests started. See the job log.');
  console.log(out.join('\n'));
  process.exit(0);
}

const report = JSON.parse(fs.readFileSync(file, 'utf8'));
const LABEL = { expected: 'passed', unexpected: 'failed', flaky: 'flaky', skipped: 'skipped' };

// Error text can quote request headers; never print a token.
const clean = (text) =>
  String(text ?? '')
    .replace(/\u001b\[[0-9;]*m/g, '')
    .replace(/(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 ***')
    .split('\n')
    .find((line) => line.trim()) ?? '';
const cell = (text) => text.replace(/\|/g, '\\|').slice(0, 200);

const rows = [];
const walk = (suite) => {
  for (const spec of suite.specs ?? []) {
    for (const t of spec.tests ?? []) {
      const results = t.results ?? [];
      const last = results[results.length - 1];
      const annotations = [
        ...(t.annotations ?? []),
        ...results.flatMap((r) => r.annotations ?? []),
      ];
      const orders = [
        ...new Set(annotations.filter((a) => a.type === 'order').map((a) => a.description)),
      ];
      rows.push({
        title: spec.title,
        file: spec.file ?? suite.file ?? '',
        project: t.projectName,
        status: LABEL[t.status] ?? t.status,
        minutes: ((last?.duration ?? 0) / 60000).toFixed(1),
        orders: orders.join(', '),
        error: clean(last?.errors?.[0]?.message ?? last?.error?.message),
      });
    }
  }
  for (const child of suite.suites ?? []) walk(child);
};
for (const suite of report.suites ?? []) walk(suite);

const stats = report.stats ?? {};
out.push(
  `**${stats.expected ?? 0} passed, ${stats.unexpected ?? 0} failed, ${stats.flaky ?? 0} flaky, ` +
    `${stats.skipped ?? 0} skipped** in ${((stats.duration ?? 0) / 60000).toFixed(1)} min`,
  '',
  '| Result | Test | Project | Orders | Minutes |',
  '| --- | --- | --- | --- | --- |',
  ...rows.map(
    (r) =>
      `| ${r.status} | ${cell(`${r.file} - ${r.title}`)} | ${r.project} | ${r.orders || '-'} | ${r.minutes} |`,
  ),
);

const failed = rows.filter((r) => r.status === 'failed' && r.error);
if (failed.length) {
  out.push('', '### Failures', '');
  for (const r of failed) out.push(`- **${cell(r.title)}**: ${cell(r.error)}`);
}
out.push(
  '',
  'Full report: download the `playwright-report-…` artifact below and open `index.html`.',
);
console.log(out.join('\n'));
