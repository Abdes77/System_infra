// TADMS12a, TADMS25a: the alert rules of the tasks of managed advertising (Q41.1260): each condition at its
// threshold and none below, and the alert it opens, mails and resolves. The tenants and tasks are
// this file's own. Alerts are opened under rule codes of this file only: another file's evaluation
// of the real rules would resolve them.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  restoreProcessEnv,
  withConn,
} from '@erp/db/testing';
import { readFakeInboxSince } from '@erp/server/adapters';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADS_ACCOUNT_TWICE_RULE,
  ADS_DEPOSIT_UNCLEAR_RULE,
  ADS_INVOICE_MISMATCH_RULE,
  ADS_TASK_OLD_RULE,
  ADS_TASK_RULES,
} from '../../src/fleet/ads-task-rules.ts';
import { type AlertRule, defineAlertRule, evaluateRules } from '../../src/fleet/alerts.ts';
import { alertText } from '../../src/fleet/text.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const NOW = new Date('2027-03-01T10:00:00.000Z');
const DAY_MS = 86_400_000;
const before = (ms: number): string => new Date(NOW.getTime() - ms).toISOString();
const SUFFIX = newId().replaceAll('-', '').slice(-10);
const MAIL = `tadms12a-${SUFFIX}@example.test`;
/** A platform's id of an account, which no alert may hold. */
const EXTERNAL = '7111111111111111111';

let a: string;
let b: string;
const orphans: string[] = [];

const sql = (text: string, params: unknown[]) =>
  withConn('admin', 'platform', (c) => c.query<Record<string, unknown>>(text, params));
const clear = () =>
  sql('delete from platform.ads_tasks where tenant_id = any($1::uuid[]) or id = any($2::uuid[])', [
    [a, b],
    orphans,
  ]);

beforeAll(async () => {
  a = (await createTestTenant()).tenantId;
  b = (await createTestTenant()).tenantId;
});
beforeEach(clear);
afterAll(async () => {
  await clear();
  await sql('delete from platform.alerts where rule like $1', [`t12a_${SUFFIX}%`]);
  await purgeTenant(a);
  await purgeTenant(b);
});

type Whom = 'staff' | 'tenant';
/** Puts a task; answers its id. */
async function put(
  tenantId: string | null,
  code: string,
  openedAt: string,
  { whom = 'staff' as Whom, subject = '' } = {},
): Promise<string> {
  await platformApi().ads_task_put('tiktok', tenantId, whom, code, {}, subject, openedAt);
  const [row] = await sql(
    `select id::text as id from platform.ads_tasks
      where tenant_id is not distinct from $1::uuid and code = $2 and subject = $3
        and state = 'open'`,
    [tenantId, code, subject],
  );
  return row?.id as string;
}
const end = (tenantId: string | null, code: string, subject = '') =>
  platformApi().ads_task_end('tiktok', tenantId, code, null, subject, NOW.toISOString());

/** The rule under a code of this file, with the text of the real one. */
const own = (rule: AlertRule): AlertRule => {
  const code = `t12a_${SUFFIX}_${rule.code}`;
  return defineAlertRule({
    ...rule,
    code,
    evaluate: async (ctx) =>
      (await rule.evaluate(ctx)).map((c) => ({
        ...c,
        key: c.key.replace(rule.code, code),
        code: rule.code,
      })),
  });
};
const evaluate = (rule: AlertRule) =>
  evaluateRules({
    rules: [rule],
    now: NOW,
    tenantIds: [a, b],
    includePlatform: true,
    deps: { env: { ALERT_EMAILS: MAIL } },
  });

describe('ads_task_old', () => {
  const ctx = () => ({ now: NOW, tenantIds: [a, b] });

  it('counts the staff tasks open for more than 3 days, in one condition', async () => {
    await put(a, 'trade_check', before(3 * DAY_MS));
    expect(await ADS_TASK_OLD_RULE.evaluate(ctx())).toEqual([]);
    await put(a, 'refused', before(3 * DAY_MS + 1));
    await put(b, 'our_mistake', before(30 * DAY_MS));
    // Asked for again today, but open since then.
    await put(b, 'our_mistake', NOW.toISOString());
    expect(await ADS_TASK_OLD_RULE.evaluate(ctx())).toEqual([
      { key: 'ads_task_old', subjectId: null, params: { count: 2 } },
    ]);
  });

  it("leaves out what is done, and a tenant's own tasks", async () => {
    await put(a, 'refused', before(9 * DAY_MS));
    await end(a, 'refused');
    await put(a, 'page_access', before(9 * DAY_MS), { whom: 'tenant' });
    expect(await ADS_TASK_OLD_RULE.evaluate(ctx())).toEqual([]);
    expect(await ADS_TASK_OLD_RULE.evaluate({ now: NOW, tenantIds: [] })).toEqual([]);
  });

  it('counts the tasks without a tenant too', async () => {
    const all = async () =>
      (await ADS_TASK_OLD_RULE.evaluate({ now: NOW }))[0]?.params.count as number | undefined;
    orphans.push(
      await put(null, 'account_unknown', before(4 * DAY_MS), { subject: `9${Date.now()}` }),
    );
    expect(await all()).toBeGreaterThanOrEqual(1);
  });
});

describe.each([
  ['ads_deposit_unclear', ADS_DEPOSIT_UNCLEAR_RULE, 'deposit_unclear', ''],
  ['ads_invoice_mismatch', ADS_INVOICE_MISMATCH_RULE, 'invoice_mismatch', EXTERNAL],
  ['ads_account_twice', ADS_ACCOUNT_TWICE_RULE, 'account_twice', EXTERNAL],
] as const)('%s', (code, rule, task, subject) => {
  it('raises each open task at once, by its id and never by the id of an account', async () => {
    await put(a, 'refused', before(DAY_MS));
    expect(await rule.evaluate({ now: NOW, tenantIds: [a, b] })).toEqual([]);
    const second = await put(b, task, NOW.toISOString(), { subject });
    const first = await put(a, task, before(1), { subject });
    const conditions = await rule.evaluate({ now: NOW, tenantIds: [a, b] });
    expect(conditions).toEqual([
      { key: `${code}:${first}`, subjectId: a, params: { taskId: first, tenantId: a } },
      { key: `${code}:${second}`, subjectId: b, params: { taskId: second, tenantId: b } },
    ]);
    expect(JSON.stringify(conditions)).not.toContain(EXTERNAL);
    expect(await rule.evaluate({ now: NOW, tenantIds: [b] })).toHaveLength(1);
  });

  it('raises one without a tenant, until it has ended', async () => {
    const without = `8${Date.now()}`;
    const id = await put(null, task, NOW.toISOString(), { subject: without });
    orphans.push(id);
    const found = async () => (await rule.evaluate({ now: NOW })).filter((c) => c.key.endsWith(id));
    expect(await found()).toEqual([
      { key: `${code}:${id}`, subjectId: null, params: { taskId: id } },
    ]);
    expect(await end(null, task, without)).toBe(true);
    expect(await found()).toEqual([]);
  });
});

describe('the alerts', () => {
  it.each([
    [ADS_TASK_OLD_RULE, 'trade_check'],
    [ADS_DEPOSIT_UNCLEAR_RULE, 'deposit_unclear'],
    [ADS_INVOICE_MISMATCH_RULE, 'invoice_mismatch'],
    [ADS_ACCOUNT_TWICE_RULE, 'account_twice'],
  ])('$code opens, is mailed once and is resolved when the task has ended', async (real, task) => {
    const rule = own(real);
    const since = Date.now();
    await put(a, task, before(4 * DAY_MS));
    expect(await evaluate(rule)).toEqual({ opened: 1, updated: 0, resolved: 0, emailed: 1 });
    expect(await evaluate(rule)).toEqual({ opened: 0, updated: 1, resolved: 0, emailed: 0 });
    const mails = await readFakeInboxSince(MAIL, since);
    expect(mails).toHaveLength(1);
    expect(JSON.stringify(mails)).not.toMatch(/\{\{|\}\}|undefined/);

    await end(a, task);
    expect(await evaluate(rule)).toEqual({ opened: 0, updated: 0, resolved: 1, emailed: 0 });
    expect(await evaluate(rule)).toEqual({ opened: 0, updated: 0, resolved: 0, emailed: 0 });
  });

  it('one for each account whose invoice does not fit, each mailed, each ending with its task', async () => {
    const rule = own(ADS_INVOICE_MISMATCH_RULE);
    const since = Date.now();
    await put(a, 'invoice_mismatch', before(2), { subject: EXTERNAL });
    expect(await evaluate(rule)).toMatchObject({ opened: 1, emailed: 1 });
    // The next account of the same customer, and the first one compared again.
    await put(a, 'invoice_mismatch', before(1), { subject: '42' });
    await put(a, 'invoice_mismatch', before(1), { subject: EXTERNAL });
    expect(await evaluate(rule)).toEqual({ opened: 1, updated: 1, resolved: 0, emailed: 1 });
    expect(await readFakeInboxSince(MAIL, since)).toHaveLength(2);
    await end(a, 'invoice_mismatch', EXTERNAL);
    expect(await evaluate(rule)).toEqual({ opened: 0, updated: 1, resolved: 1, emailed: 0 });
    await end(a, 'invoice_mismatch', '42');
    expect(await evaluate(rule)).toEqual({ opened: 0, updated: 0, resolved: 1, emailed: 0 });
  });

  it('have a text of their own, whole also for a task without a tenant', () => {
    const params = { count: 1, taskId: newId() };
    for (const { code } of ADS_TASK_RULES) {
      const { title, body } = alertText(code, params);
      expect(title, code).not.toBe(alertText('no_such_rule').title);
      expect(title, code).not.toContain(code);
      expect(`${title} ${body}`, code).not.toMatch(/[{}]/);
    }
    // The title is the subject of the mail: none is empty, and no two alerts share one.
    const titles = ADS_TASK_RULES.map(({ code }) => alertText(code, params).title.trim());
    expect(titles.filter((title) => title.length > 0)).toHaveLength(ADS_TASK_RULES.length);
    expect(new Set(titles).size).toBe(titles.length);
    expect(alertText('ads_invoice_mismatch', params).title).toContain('invoice');
    expect(alertText('ads_task_old', params).body).toContain('3 days: 1.');
    expect(alertText('ads_deposit_unclear', params).body).toContain(params.taskId);
    const invoice = alertText('ads_invoice_mismatch', params).body;
    expect(invoice).toContain(params.taskId);
    expect(invoice).toContain(
      'A country fee and tax are our cost: never book them to the customer.',
    );
  });
});
