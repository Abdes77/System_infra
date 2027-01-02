// The check `quota-count` on a small server of the test's own: each form that passes the counter of
// records, each that does not, and what only looks like a call.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const CHECK = resolve(dirname(fileURLToPath(import.meta.url)), '../quota-count.mjs');
const QUOTAS = `
export const RECORDS_COUNT = defineQuota({ key: 'records.count', metric: 'records', period: 'now' });
export const STORAGE_BYTES = defineQuota({
  key: 'storage.bytes', // its own comment
  metric: 'storage_bytes',
});
export const API_CALLS = defineQuota({ key: FAIR_USE.apiCallsMonth.key, metric: 'api' });
export const SAME = defineQuota({ key: FAIR_USE.recordsCount.key, metric: 'records' });
export async function checkQuota(ctx, key, add = 1) {
  const refusal = await quotaRefusal(ctx, key, add);
}
`;

let root = '';
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'quota-count-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** Runs the check on these files of `packages/server/src`; the findings, none when it passes. */
function findings(files: Record<string, string>): string[] {
  for (const [rel, text] of Object.entries({ 'limits/quota.ts': QUOTAS, ...files })) {
    const file = join(root, 'packages/server/src', rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  const run = spawnSync('node', [CHECK, root], { encoding: 'utf8' });
  const lines = run.stderr.split('\n').slice(1).filter(Boolean);
  expect(run.status, run.stdout + run.stderr).toBe(lines.length > 0 ? 1 : 0);
  return lines.map((line) => line.trim().replace('packages/server/src/', ''));
}
const site = (text: string) => findings({ 'site.ts': text });

describe('a question for the quota of records', () => {
  it.each([
    ['a counter in the literal', "quotaRefusal({ tenantId, count: live(id) }, 'records.count');"],
    ['a counter by its name alone', "checkQuota({ tenantId, count }, 'records.count', rows);"],
    [
      'beside spread members',
      'quotaRefusal({ ...quota, count: liveRecordsOf(tenant.id) }, meta.quota);',
    ],
    [
      'a const of the file, the nearest one',
      "const q = { tenantId };\nfunction a() {\n  const q = { tenantId, count: live(id) };\n  return quotaRefusal(q, 'records.count');\n}",
    ],
    ['the key of another quota', 'checkQuota({ tenantId }, STORAGE_BYTES.key, size);'],
    ['the key of a quota named by its limit', 'quotaRefusal(quota, API_CALLS.key);'],
    ['another literal key', "quotaRefusal({ tenantId }, 'ai.tokens_month');"],
    [
      'a call in a comment',
      "// quotaRefusal({ tenantId }, 'records.count')\n/* checkQuota(a, b) */",
    ],
    ['a call in a text', 'const s = "quotaRefusal({}, key)";\nconst t = `checkQuota(a, b)`;'],
    [
      'after a regular expression with a quote',
      "const r = text.replace(/['\"`]/g, '');\nquotaRefusal({ count }, 'records.count');",
    ],
  ])('passes: %s', (_what, text) => {
    expect(site(text)).toEqual([]);
  });

  const MISSING = "asks for 'records.count' without `count`";
  const UNKNOWN = 'asks for a key not known from the source without `count`';
  it.each([
    ['the literal key', "quotaRefusal({ tenantId, limits }, 'records.count');", MISSING],
    ['the constant', 'checkQuota({ tenantId }, RECORDS_COUNT.key);', MISSING],
    ['another constant that is it', 'checkQuota({ tenantId }, SAME.key);', MISSING],
    ['the key of the limit', 'checkQuota({ tenantId }, FAIR_USE.recordsCount.key);', MISSING],
    ['a variable', 'quotaRefusal({ tenantId }, key);', UNKNOWN],
    ['the key of a procedure', 'quotaRefusal({ tenantId }, meta.quota);', UNKNOWN],
    ['a constant nobody defines', 'quotaRefusal({ tenantId }, OTHER.key);', UNKNOWN],
    ['a const without it', "const q = { limits };\nquotaRefusal(q, 'records.count');", MISSING],
    ['a parameter', "const f = (q) => quotaRefusal(q, 'records.count');", MISSING],
    [
      'a counter that is undefined',
      "quotaRefusal({ count: undefined }, 'records.count');",
      MISSING,
    ],
    ['one deeper in', "quotaRefusal({ cache: { count } }, 'records.count');", MISSING],
    ['inside a template', "const s = `${await quotaRefusal({ a }, 'records.count')}`;", MISSING],
  ])('fails: %s', (_what, text, why) => {
    const found = site(text);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(why);
  });
});

describe('a create of the two stores that write with no member behind them', () => {
  const asks =
    'async function f(store) {\n  await askForRecords(id);\n  await store.create(a, b);\n}';
  const not = 'async function f(store) {\n  await store.create(a, b);\n}';

  it('passes when it asks first, and in every other folder', () => {
    expect(findings({ 'inbox/a.ts': asks, 'schedule/deep/b.ts': asks, 'print/c.ts': not })).toEqual(
      [],
    );
  });

  it('fails when it does not ask, asks after it, or another function asks', () => {
    const after =
      'async function f(s) {\n  await s.store.create(a, b);\n  await askForRecords(id);\n}';
    const found = findings({
      'inbox/a.ts': not,
      'inbox/b.ts': after,
      'schedule/c.ts': `${asks}\n${not.replace('function f', 'function g')}`,
    });
    expect(found).toEqual([
      'inbox/a.ts:2: a record is created without `askForRecords`',
      'inbox/b.ts:2: a record is created without `askForRecords`',
      'schedule/c.ts:6: a record is created without `askForRecords`',
    ]);
  });
});

it('fails on a tree without the server', () => {
  const run = spawnSync('node', [CHECK, root], { encoding: 'utf8' });
  expect(run.status).toBe(1);
});
