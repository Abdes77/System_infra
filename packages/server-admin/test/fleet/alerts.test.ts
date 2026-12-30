// T11DS03: the alert engine (design 2.21, contract section 5). Rules of this file only (codes
// `test_<suffix>_...`), subjects of this file only (fresh uuids and `t11d_<suffix>` ids, no tenant
// is created), configuration through `deps.env`, and an injected sender that records each message
// and sends it through the real `sendEmail` (the fake inbox, read with `readFakeInboxSince`).
// Open, update, resolve; acknowledged stays open; a resolved key comes back as a new row; four
// evaluators of one key at once give one open row; a throwing rule resolves nothing; a restricted
// evaluation keeps to its tenants and skips a platform rule; a param that is undeclared or does not
// fit its kind writes nothing; an unknown code gets the generic text; the email goes once per
// alert and address, never for `info`, never without `ALERT_EMAILS`, again after a failure, with
// the link `/alerts?id=<id>`, as platform mail without a tenant.
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { readFakeInboxSince, sendEmail } from '@erp/server/adapters';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  type AlertCondition,
  type AlertParamKind,
  type AlertRule,
  type AlertSeverity,
  type AlertSubjectKind,
  acknowledgeAlert,
  alertEmails,
  defineAlertRule,
  evaluateRules,
  getAlert,
  listAlerts,
  raiseAlert,
  resolveAlert,
} from '../../src/fleet/alerts.ts';
import { alertText } from '../../src/fleet/text.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const CODE = `test_${SUFFIX}`;
const NOW = new Date('2026-12-17T10:00:00.000Z');
const later = (minutes: number): Date => new Date(NOW.getTime() + minutes * 60_000);
const OPS = [`t11d-alerts-a-${SUFFIX}@example.test`, `t11d-alerts-b-${SUFFIX}@example.test`];
const ENV = { ALERT_EMAILS: ` ${OPS[0]?.toUpperCase()}, not an address ,${OPS[1]},${OPS[0]}` };

afterAll(async () => {
  await withConn('admin', 'platform', (c) =>
    c.query(`delete from platform.alerts where rule like $1`, [`${CODE}%`]),
  );
});

/** A rule of this file whose conditions the test sets through `set`. */
function testRule(
  name: string,
  opts: {
    severity?: AlertSeverity;
    subjectKind?: AlertSubjectKind;
    params?: Record<string, AlertParamKind>;
  } = {},
) {
  let conditions: AlertCondition[] | Error = [];
  let calls = 0;
  const rule = defineAlertRule({
    code: `${CODE}_${name}`,
    severity: opts.severity ?? 'warning',
    subjectKind: opts.subjectKind ?? 'platform',
    everySeconds: 60,
    params: opts.params ?? { open: 'count' },
    async evaluate() {
      calls++;
      if (conditions instanceof Error) throw conditions;
      return conditions;
    },
  });
  return {
    rule,
    set: (next: AlertCondition[] | Error) => {
      conditions = next;
    },
    calls: () => calls,
  };
}

/** The rows of one rule, oldest first. */
const rowsOf = (rule: AlertRule) =>
  withConn('admin', 'platform', (c) =>
    c.query<{ id: string; key: string; resolved_at: Date | null; notified_at: Date | null }>(
      `select id::text as id, key, resolved_at, notified_at from platform.alerts
        where rule = $1 order by first_seen_at, id`,
      [rule.code],
    ),
  );

/**
 * A sender that records each message and sends it as `sendEmail` does, with a usage writer that
 * records every `emails_sent` item it would write; it can be made to fail for every address or
 * for one.
 */
function recordingSender() {
  const sent: Parameters<typeof sendEmail>[0][] = [];
  const usage: unknown[] = [];
  let failing: boolean | string = false;
  const send: typeof sendEmail = async (message, options) => {
    if (failing === true || failing === message.to) throw new Error('provider unreachable');
    sent.push(message);
    return sendEmail(message, {
      ...options,
      usage: async (items) => {
        usage.push(...items);
      },
    });
  };
  return {
    send,
    sent,
    usage,
    fail: (on: boolean | string) => {
      failing = on;
    },
  };
}

describe('defineAlertRule', () => {
  it('refuses a definition that is not a rule', () => {
    const base = {
      code: `${CODE}_def`,
      severity: 'warning' as const,
      subjectKind: 'platform' as const,
      everySeconds: 60,
      params: {},
      evaluate: async () => [],
    };
    expect(defineAlertRule(base).code).toBe(`${CODE}_def`);
    expect(() => defineAlertRule({ ...base, code: 'Bad Code' })).toThrow(TypeError);
    expect(() => defineAlertRule({ ...base, severity: 'loud' as AlertSeverity })).toThrow(
      TypeError,
    );
    expect(() => defineAlertRule({ ...base, everySeconds: 0 })).toThrow(TypeError);
    expect(() => defineAlertRule({ ...base, params: { note: 'text' as AlertParamKind } })).toThrow(
      TypeError,
    );
    expect(() => defineAlertRule({ ...base, params: { kind: [] } })).toThrow(TypeError);
    // Only a rule about databases speaks for some of them.
    expect(() => defineAlertRule({ ...base, speaksFor: () => [] })).toThrow(TypeError);
  });
});

describe('reconcile', () => {
  it('opens a new key, updates an open one, and resolves a key the rule no longer returns', async () => {
    const r = testRule('life');
    r.set([
      { key: `${r.rule.code}:one`, subjectId: null, params: { open: 1 } },
      { key: `${r.rule.code}:two`, subjectId: null, params: { open: 2 } },
    ]);
    expect(await evaluateRules({ rules: [r.rule], now: NOW })).toEqual({
      opened: 2,
      updated: 0,
      resolved: 0,
      emailed: 0,
    });
    const [one, two] = await rowsOf(r.rule);
    const first = await getAlert(one?.id ?? '');
    expect(first).toMatchObject({
      key: `${r.rule.code}:one`,
      rule: r.rule.code,
      code: r.rule.code,
      severity: 'warning',
      subjectKind: 'platform',
      subjectId: null,
      params: { open: 1 },
      firstSeenAt: NOW.toISOString(),
      lastSeenAt: NOW.toISOString(),
      resolvedAt: null,
      acknowledgedAt: null,
      notifiedAt: null,
    });
    // An unknown code gets the generic text naming the code.
    expect(first?.title).toBe(alertText(r.rule.code, {}).title);
    expect(first?.title).toContain(r.rule.code);
    expect(first?.body).toContain(r.rule.code);

    r.set([{ key: `${r.rule.code}:one`, subjectId: null, params: { open: 5 } }]);
    expect(await evaluateRules({ rules: [r.rule], now: later(5) })).toEqual({
      opened: 0,
      updated: 1,
      resolved: 1,
      emailed: 0,
    });
    expect(await getAlert(one?.id ?? '')).toMatchObject({
      params: { open: 5 },
      firstSeenAt: NOW.toISOString(),
      lastSeenAt: later(5).toISOString(),
      resolvedAt: null,
    });
    expect((await getAlert(two?.id ?? ''))?.resolvedAt).toBe(later(5).toISOString());

    expect(await resolveAlert(`${r.rule.code}:one`, { now: later(6) })).toBe(true);
    expect(await resolveAlert(`${r.rule.code}:one`, { now: later(6) })).toBe(false);
    expect((await rowsOf(r.rule)).every((row) => row.resolved_at !== null)).toBe(true);
  });

  it('keeps an acknowledged alert open until resolved and opens a new row when it comes back', async () => {
    const r = testRule('ack');
    const key = `${r.rule.code}:x`;
    r.set([{ key, subjectId: null, params: { open: 1 } }]);
    await evaluateRules({ rules: [r.rule], now: NOW });
    const [row] = await rowsOf(r.rule);
    const staff = newId();
    const acked = await acknowledgeAlert(row?.id ?? '', staff, { now: later(1) });
    expect(acked).toMatchObject({ acknowledgedAt: later(1).toISOString(), acknowledgedBy: staff });
    // Acknowledged again: unchanged.
    expect(await acknowledgeAlert(row?.id ?? '', newId(), { now: later(2) })).toEqual(acked);

    expect(await evaluateRules({ rules: [r.rule], now: later(3) })).toMatchObject({
      opened: 0,
      updated: 1,
      resolved: 0,
    });
    expect(await getAlert(row?.id ?? '')).toMatchObject({
      resolvedAt: null,
      acknowledgedBy: staff,
      lastSeenAt: later(3).toISOString(),
    });

    r.set([]);
    expect((await evaluateRules({ rules: [r.rule], now: later(4) })).resolved).toBe(1);
    const resolved = await getAlert(row?.id ?? '');
    expect(resolved?.resolvedAt).toBe(later(4).toISOString());
    // A resolved alert is not acknowledged again: returned as it is.
    expect(await acknowledgeAlert(row?.id ?? '', newId(), { now: later(5) })).toEqual(resolved);

    r.set([{ key, subjectId: null, params: { open: 2 } }]);
    expect((await evaluateRules({ rules: [r.rule], now: later(6) })).opened).toBe(1);
    const rows = await rowsOf(r.rule);
    expect(rows).toHaveLength(2);
    expect(rows[1]?.id).not.toBe(row?.id);
    expect(rows[1]?.resolved_at).toBeNull();
    expect(await getAlert(rows[1]?.id ?? '')).toMatchObject({
      acknowledgedAt: null,
      firstSeenAt: later(6).toISOString(),
    });
    expect(await getAlert(newId())).toBeNull();
    expect(await acknowledgeAlert('not-an-id', newId(), { now: NOW })).toBeNull();
  });

  it('opens a key once when four evaluators raise it at the same time', async () => {
    const r = testRule('race', { severity: 'info' });
    r.set([{ key: `${r.rule.code}:k`, subjectId: null, params: { open: 1 } }]);
    const results = await Promise.all(
      [0, 1, 2, 3].map(() => evaluateRules({ rules: [r.rule], now: NOW })),
    );
    expect(results.reduce((n, x) => n + x.opened, 0)).toBe(1);
    expect(results.reduce((n, x) => n + x.updated, 0)).toBe(3);
    const raised = await Promise.all(
      [0, 1, 2].map(() =>
        raiseAlert(
          r.rule,
          { key: `${r.rule.code}:k`, subjectId: null, params: { open: 2 } },
          {
            now: later(1),
          },
        ),
      ),
    );
    expect(raised.every((x) => !x.opened)).toBe(true);
    const rows = await rowsOf(r.rule);
    expect(rows).toHaveLength(1);
    expect(raised.every((x) => x.alert.id === rows[0]?.id)).toBe(true);
  });

  it('resolves nothing for a rule that throws, or that returns a condition that does not fit', async () => {
    const r = testRule('throws');
    r.set([{ key: `${r.rule.code}:a`, subjectId: null, params: { open: 1 } }]);
    await evaluateRules({ rules: [r.rule], now: NOW });
    r.set(new Error('the rule failed'));
    expect(await evaluateRules({ rules: [r.rule], now: later(1) })).toEqual({
      opened: 0,
      updated: 0,
      resolved: 0,
      emailed: 0,
    });
    r.set([
      { key: `${r.rule.code}:b`, subjectId: null, params: { open: 1 } },
      { key: `${r.rule.code}:c`, subjectId: null, params: { open: 'many' } },
    ]);
    expect(await evaluateRules({ rules: [r.rule], now: later(2) })).toMatchObject({
      opened: 0,
      resolved: 0,
    });
    const rows = await rowsOf(r.rule);
    expect(rows.map((row) => [row.key, row.resolved_at])).toEqual([[`${r.rule.code}:a`, null]]);
  });

  it('keeps a restricted evaluation to its tenants and skips a platform rule', async () => {
    const [a, b] = [newId(), newId()];
    const t = testRule('tenant', { subjectKind: 'tenant', params: { tenantId: 'uuid' } });
    const p = testRule('platform');
    const d = testRule('database', {
      subjectKind: 'database',
      params: { databaseId: 'databaseId' },
    });
    const cond = (id: string): AlertCondition => ({
      key: `${t.rule.code}:${id}`,
      subjectId: id,
      params: { tenantId: id },
    });
    t.set([cond(a), cond(b)]);
    p.set([{ key: p.rule.code, subjectId: null, params: { open: 1 } }]);
    d.set([
      {
        key: `${d.rule.code}:t11d_${SUFFIX}`,
        subjectId: `t11d_${SUFFIX}`,
        params: { databaseId: `t11d_${SUFFIX}` },
      },
    ]);
    // Unrestricted: every rule runs (only this file's rules are passed).
    expect((await evaluateRules({ rules: [t.rule, p.rule, d.rule], now: NOW })).opened).toBe(4);

    t.set([]);
    p.set([]);
    d.set([]);
    const restricted = await evaluateRules({
      rules: [t.rule, p.rule, d.rule],
      now: later(1),
      tenantIds: [a],
    });
    expect(restricted.resolved).toBe(1);
    expect(p.calls()).toBe(1);
    expect(d.calls()).toBe(1);
    const tenantRows = await rowsOf(t.rule);
    expect(tenantRows.find((row) => row.key.endsWith(a))?.resolved_at).not.toBeNull();
    expect(tenantRows.find((row) => row.key.endsWith(b))?.resolved_at).toBeNull();
    expect((await rowsOf(p.rule))[0]?.resolved_at).toBeNull();
    expect((await rowsOf(d.rule))[0]?.resolved_at).toBeNull();

    // A condition outside the restriction is not raised; a platform rule runs with includePlatform.
    t.set([cond(b), cond(newId())]);
    const again = await evaluateRules({
      rules: [t.rule, p.rule],
      now: later(2),
      tenantIds: [a],
      includePlatform: true,
    });
    expect(again).toMatchObject({ opened: 0, updated: 0, resolved: 1 });
    expect(p.calls()).toBe(2);
    expect((await rowsOf(t.rule)).length).toBe(2);
    expect((await rowsOf(p.rule))[0]?.resolved_at).not.toBeNull();
  });

  it('of a rule that speaks for some databases touches only theirs, within the restriction', async () => {
    const [one, two, three] = ['one', 'two', 'three'].map((name) => `t12h_${SUFFIX}_${name}`);
    const all = [one, two, three] as string[];
    let own: string[] | Error = all;
    let found = all;
    const asked: (readonly string[] | undefined)[] = [];
    const rule = defineAlertRule({
      code: `${CODE}_own`,
      severity: 'info',
      subjectKind: 'database',
      everySeconds: 60,
      params: {},
      speaksFor: async () => {
        if (own instanceof Error) throw own;
        return own;
      },
      async evaluate({ databaseIds }) {
        asked.push(databaseIds);
        return found.map((id) => ({ key: `${CODE}_own:${id}`, subjectId: id, params: {} }));
      },
    });
    const evaluate = (databaseIds?: string[]) =>
      evaluateRules({ rules: [rule], now: new Date(), ...(databaseIds ? { databaseIds } : {}) });
    expect(await evaluate()).toMatchObject({ opened: 3 });
    // Nothing is true any more: only what it speaks for is closed.
    found = [];
    own = [one as string, two as string];
    expect(await evaluate([two as string, three as string])).toMatchObject({ resolved: 1 });
    expect(asked).toEqual([all, [two]]);
    for (const none of [[], new Error('cannot say')]) {
      own = none;
      expect(await evaluate()).toMatchObject({ opened: 0, updated: 0, resolved: 0 });
    }
    expect(asked).toHaveLength(2);
    const open = (await rowsOf(rule)).filter((row) => row.resolved_at === null);
    expect(open.map((row) => row.key).sort()).toEqual(
      [`${CODE}_own:${one}`, `${CODE}_own:${three}`].sort(),
    );
  });
});

describe('params', () => {
  const r = testRule('params', {
    params: {
      tenantId: 'uuid',
      day: 'day',
      month: 'month',
      at: 'time',
      open: 'count',
      share: 'number',
      databaseId: 'databaseId',
      reason: ['errors_high', 'inactive'],
    },
  });
  const good = {
    tenantId: newId(),
    day: '2026-12-17',
    month: '2026-11',
    at: '2026-12-17T10:00:00.000Z',
    open: 3,
    share: 0.25,
    databaseId: 'main',
    reason: 'inactive',
  };

  it('writes a condition whose params fit their kinds', async () => {
    const { alert, opened } = await raiseAlert(
      r.rule,
      { key: `${r.rule.code}:good`, subjectId: null, params: good },
      { now: NOW },
    );
    expect(opened).toBe(true);
    expect(alert.params).toEqual(good);
  });

  it('refuses an undeclared param or one that does not fit its kind, and writes nothing', async () => {
    const bad: [string, Record<string, unknown>][] = [
      ['undeclared', { note: 'hello' }],
      ['free text in a closed list', { reason: 'the tenant is gone' }],
      ['a slug for a uuid', { tenantId: 'acme-corp' }],
      ['an e-mail address for a database id', { databaseId: 'a@example.test' }],
      ['an object', { open: { n: 1 } }],
      ['a numeric text for a count', { open: '3' }],
      ['a negative count', { open: -1 }],
      ['a fraction for a count', { open: 1.5 }],
      ['infinity', { share: Number.POSITIVE_INFINITY }],
      ['a day that is not one', { day: '2026-02-30' }],
      ['a month that is not one', { month: '2026-13' }],
      ['a time without a zone', { at: '2026-12-17 10:00' }],
      ['text in a time', { at: 'yesterday' }],
    ];
    for (const [label, params] of bad) {
      const key = `${r.rule.code}:bad`;
      await expect(
        raiseAlert(r.rule, { key, subjectId: null, params: params as never }, { now: NOW }),
        label,
      ).rejects.toThrow(TypeError);
    }
    // A key of another rule, a subject that is not an id, a code that is not a code.
    for (const condition of [
      { key: 'other_rule:x', subjectId: null, params: {} },
      { key: `${r.rule.code}:has space`, subjectId: null, params: {} },
      { key: `${r.rule.code}:s`, subjectId: 'not an id', params: {} },
      { key: `${r.rule.code}:c`, subjectId: null, params: {}, code: 'Not A Code' },
    ]) {
      await expect(raiseAlert(r.rule, condition, { now: NOW })).rejects.toThrow(TypeError);
    }
    expect((await rowsOf(r.rule)).map((row) => row.key)).toEqual([`${r.rule.code}:good`]);
  });
});

describe('listAlerts', () => {
  it('orders critical first, then the latest seen, and pages with a cursor', async () => {
    const tenant = newId();
    const w = testRule('listw', { params: { tenantId: 'uuid' } });
    const c = testRule('listc', { severity: 'critical', params: { tenantId: 'uuid' } });
    w.set(
      [1, 2, 3].map((n) => ({
        key: `${w.rule.code}:${n}`,
        subjectId: null,
        params: { tenantId: tenant },
      })),
    );
    c.set([{ key: c.rule.code, subjectId: null, params: { tenantId: tenant } }]);
    await evaluateRules({ rules: [w.rule], now: NOW });
    await evaluateRules({ rules: [c.rule], now: later(-10) });
    w.set([
      { key: `${w.rule.code}:2`, subjectId: null, params: { tenantId: tenant } },
      ...[1, 3].map((n) => ({
        key: `${w.rule.code}:${n}`,
        subjectId: null,
        params: { tenantId: tenant },
      })),
    ]);
    await evaluateRules({ rules: [w.rule], now: later(1) });

    const first = await listAlerts({ tenantId: tenant, limit: 2 });
    expect(first.items.map((a) => a.severity)).toEqual(['critical', 'warning']);
    expect(first.nextCursor).not.toBeNull();
    const second = await listAlerts({ tenantId: tenant, limit: 2, cursor: first.nextCursor });
    expect(second.nextCursor).toBeNull();
    const all = [...first.items, ...second.items];
    expect(all).toHaveLength(4);
    expect(new Set(all.map((a) => a.id)).size).toBe(4);
    const warnings = all.filter((a) => a.severity === 'warning');
    // Same last seen: by id.
    expect(warnings.map((a) => a.id)).toEqual([...warnings.map((a) => a.id)].sort());

    expect((await listAlerts({ tenantId: tenant, severity: 'critical' })).items).toHaveLength(1);
    expect((await listAlerts({ tenantId: tenant, state: 'resolved' })).items).toHaveLength(0);
    await expect(listAlerts({ cursor: 'not-a-cursor' })).rejects.toThrow(TypeError);
    await expect(listAlerts({ limit: 101 })).rejects.toThrow(TypeError);
  });
});

describe('email', () => {
  it('reads ALERT_EMAILS trimmed, in lower case, distinct, without implausible entries', () => {
    expect(alertEmails(ENV)).toEqual(OPS);
    expect(alertEmails({})).toEqual([]);
    expect(alertEmails({ ALERT_EMAILS: ' , ' })).toEqual([]);
  });

  it('sends one message per address for a new critical alert, once, as platform mail with its link', async () => {
    const r = testRule('mail', { severity: 'critical' });
    const info = testRule('mailinfo', { severity: 'info' });
    const sender = recordingSender();
    r.set([{ key: r.rule.code, subjectId: null, params: { open: 1 } }]);
    info.set([{ key: info.rule.code, subjectId: null, params: { open: 1 } }]);
    const since = Date.now();
    const deps = { env: ENV, send: sender.send };
    const result = await evaluateRules({ rules: [r.rule, info.rule], now: NOW, deps });
    expect(result).toMatchObject({ opened: 2, emailed: 2 });
    const [row] = await rowsOf(r.rule);
    const alert = await getAlert(row?.id ?? '');
    expect(alert?.notifiedAt).toBe(NOW.toISOString());
    expect((await rowsOf(info.rule))[0]?.notified_at).toBeNull();

    expect(sender.sent.map((m) => [m.to, m.idempotencyKey])).toEqual([
      [OPS[0], `alert:${alert?.id}:0`],
      [OPS[1], `alert:${alert?.id}:1`],
    ]);
    for (const m of sender.sent) {
      expect(m.platform).toBe(true);
      expect(m.tenantId).toBeUndefined();
      expect(m.tenant).toBeUndefined();
      expect(m.subject).toBe(alert?.title);
    }
    for (const to of OPS) {
      const inbox = await readFakeInboxSince(to, since);
      expect(inbox).toHaveLength(1);
      expect(inbox[0]?.tenantId).toBeNull();
      expect(inbox[0]?.html).toContain(`/alerts?id=${alert?.id}`);
      expect(inbox[0]?.text).toContain(`/alerts?id=${alert?.id}`);
      expect(inbox[0]?.text).toContain(alert?.body);
    }

    // Platform mail: no `emails_sent` item for any tenant.
    expect(sender.usage).toEqual([]);

    // A second evaluation of the open alert sends nothing more.
    expect((await evaluateRules({ rules: [r.rule, info.rule], now: later(1), deps })).emailed).toBe(
      0,
    );
    expect(sender.sent).toHaveLength(2);
    for (const to of OPS) expect(await readFakeInboxSince(to, since)).toHaveLength(1);
  });

  it('sends nothing without ALERT_EMAILS and fails nothing', async () => {
    const r = testRule('nomail', { severity: 'critical' });
    const sender = recordingSender();
    r.set([{ key: r.rule.code, subjectId: null, params: { open: 1 } }]);
    const result = await evaluateRules({
      rules: [r.rule],
      now: NOW,
      deps: { env: {}, send: sender.send },
    });
    expect(result).toMatchObject({ opened: 1, emailed: 0 });
    expect(sender.sent).toHaveLength(0);
    expect((await rowsOf(r.rule))[0]?.notified_at).toBeNull();
  });

  it('leaves notified_at null after a failed send and sends once the sender works', async () => {
    const r = testRule('retry', { severity: 'warning' });
    const sender = recordingSender();
    const deps = { env: ENV, send: sender.send };
    r.set([{ key: r.rule.code, subjectId: null, params: { open: 1 } }]);
    sender.fail(true);
    expect(await evaluateRules({ rules: [r.rule], now: NOW, deps })).toMatchObject({
      opened: 1,
      emailed: 0,
    });
    expect((await rowsOf(r.rule))[0]?.notified_at).toBeNull();

    sender.fail(false);
    const since = Date.now();
    expect(await evaluateRules({ rules: [r.rule], now: later(1), deps })).toMatchObject({
      updated: 1,
      emailed: 2,
    });
    const [row] = await rowsOf(r.rule);
    expect(row?.notified_at).not.toBeNull();
    expect(sender.sent.map((m) => m.idempotencyKey)).toEqual([
      `alert:${row?.id}:0`,
      `alert:${row?.id}:1`,
    ]);
    for (const to of OPS) expect(await readFakeInboxSince(to, since)).toHaveLength(1);
    expect((await evaluateRules({ rules: [r.rule], now: later(2), deps })).emailed).toBe(0);
  });

  it('after a send that failed for one address, retries and still delivers once per address', async () => {
    const r = testRule('partial', { severity: 'critical' });
    const sender = recordingSender();
    const deps = { env: ENV, send: sender.send };
    r.set([{ key: r.rule.code, subjectId: null, params: { open: 1 } }]);
    const since = Date.now();
    sender.fail(OPS[1] ?? '');
    expect(await evaluateRules({ rules: [r.rule], now: NOW, deps })).toMatchObject({
      opened: 1,
      emailed: 1,
    });
    expect((await rowsOf(r.rule))[0]?.notified_at).toBeNull();

    sender.fail(false);
    expect((await evaluateRules({ rules: [r.rule], now: later(1), deps })).emailed).toBe(2);
    const [row] = await rowsOf(r.rule);
    expect(row?.notified_at).not.toBeNull();
    // The first address was sent again under the same key: the provider keeps it to one message.
    expect(sender.sent.map((m) => m.idempotencyKey)).toEqual([
      `alert:${row?.id}:0`,
      `alert:${row?.id}:0`,
      `alert:${row?.id}:1`,
    ]);
    for (const to of OPS) expect(await readFakeInboxSince(to, since)).toHaveLength(1);
    expect(sender.usage).toEqual([]);
  });
});
