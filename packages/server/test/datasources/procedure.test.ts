// `dataSources.rows` through the request path (T09FS03, design part 9, 2.40, 2.41, 4.6): the rows,
// who is refused and that every refusal of a right is one answer, the params, the codes of the
// outside system, a role taken away while the rows are in memory, the size, the quota and the stages.
import type { DataSourceBody } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { callLeft, rowsCache, setSourceRows } from '../../src/datasources/index.ts';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { LIMITED_ROLE } from '../procedures/support.ts';
import { withoutIds } from '../without-ids.ts';
import { DOWN_HOST, HOST, type OutsideServer, startServer, tag } from './support.ts';
import {
  actor,
  issuesOf,
  KEY,
  onRows,
  type RowsReply,
  type SourceWorkspace,
  sourceObject,
  sourceWorkspace,
} from './workspace.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const word = tag();
const TOKEN = `tok-planted-procedure-${word}`;
const PATH_WORD = `planted-path-${word}`;
const VALUE_WORD = `planted-value-${word}`;
const DOWN = `planted_down_${word}`;
const GONE = `planted_gone_${word}`;
const DISABLED = `planted_disabled_${word}`;

const S = {
  typed: newId(),
  params: newId(),
  limited: newId(),
  codes: newId(),
  kept: newId(),
  down: newId(),
  hang: newId(),
  gone: newId(),
  disabled: newId(),
  forbidden: newId(),
};
const uncached = { cacheSeconds: 0 };
const column = (key: string, type: DataSourceBody['columns'][number]['type']) => ({
  key,
  name: { en: key },
  type,
  from: `/${key}`,
});
const TYPED = [
  column('number', 'text'),
  column('total', 'number'),
  column('paid', 'boolean'),
  column('day', 'date'),
  column('at', 'datetime'),
];

let out: OutsideServer;
let w: SourceWorkspace;
/** A tenant with a data source of its own. */
let other: SourceWorkspace;
const OTHER_SOURCE = newId();
const wasCache = setSourceRows(rowsCache());

beforeAll(async () => {
  out = await startServer();
  w = await sourceWorkspace([
    sourceObject(S.typed, { ...uncached, columns: TYPED }),
    sourceObject(S.params, {
      ...uncached,
      input: { method: 'GET', path: '/items/{{param:customer}}', query: { q: '{{param:since}}' } },
      params: [
        { name: 'customer', type: 'text', required: true },
        { name: 'since', type: 'date' },
        { name: 'least', type: 'number' },
        { name: 'open', type: 'boolean' },
      ],
    }),
    sourceObject(S.limited, { roles: [LIMITED_ROLE] }),
    sourceObject(S.codes, {
      ...uncached,
      input: { method: 'GET', path: `/${PATH_WORD}`, query: { q: '{{param:q}}' } },
      params: [{ name: 'q', type: 'text' }],
    }),
    sourceObject(S.kept),
    sourceObject(S.down, { ...uncached, connectionKey: DOWN }),
    sourceObject(S.hang, { ...uncached, input: { method: 'GET', path: '/hang' } }),
    sourceObject(S.gone, { ...uncached, connectionKey: GONE }),
    sourceObject(S.disabled, { ...uncached, connectionKey: DISABLED }),
    sourceObject(S.forbidden, { ...uncached, input: { method: 'DELETE', path: '/items' } }),
  ]);
  other = await sourceWorkspace([sourceObject(OTHER_SOURCE)]);
  await w.connect({ secrets: { token: TOKEN } });
  await w.connect({ key: DOWN, host: DOWN_HOST });
  const disabled = await w.connect({ key: DISABLED });
  await onRows(
    w.ws.tenantId,
    `update tenant.integration_connections set status = 'disabled'
      where tenant_id = $1::uuid and id = $2::uuid`,
    [disabled],
  );
  await other.connect();
}, 180_000);

beforeEach(() => {
  out.json({ items: [{ number: 'A-1' }] });
});

afterAll(async () => {
  setSourceRows(wasCache);
  resetLoaderCaches();
  await out?.close();
});

const sales = () => w.ws.members.sales;
const limited = () => w.ws.members.limited;
const refusedWith = (reply: RowsReply, issues: unknown, label: string) => {
  expect(reply.status, `${label} ${reply.text}`).toBe(422);
  expect(reply.data, label).toMatchObject({ code: 'VALIDATION' });
  expect(issuesOf(reply), label).toEqual(issues);
};

async function setLimits(limits: Record<string, number>): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update set limits = $2::jsonb`,
      [w.ws.tenantId, JSON.stringify(limits)],
    ),
  );
}

describe('the rows', () => {
  it('F3-01 rows, columns and fetchedAt of a member with no grant', async () => {
    out.json({
      items: [
        { number: 'A-1', total: '12.5', paid: true, day: '2026-02-03T10:00:00Z', at: '2026-02-03' },
        { number: 7, total: 'x', day: '2026-02-30' },
      ],
    });
    const from = Date.now();
    const reply = await w.app().rows(sales(), S.typed);
    expect(reply.status, reply.text).toBe(200);
    const { fetchedAt, ...rest } = reply.data;
    expect(rest).toEqual({
      columns: TYPED.map(({ key, name, type }) => ({ key, name, type })),
      rows: [
        ['A-1', 12.5, true, '2026-02-03', '2026-02-03T00:00:00.000Z'],
        ['7', null, null, null, null],
      ],
      truncated: false,
      cached: false,
    });
    expect(fetchedAt).toBe(new Date(fetchedAt).toISOString());
    expect(Date.parse(fetchedAt)).toBeGreaterThanOrEqual(from);
    expect(Date.parse(fetchedAt)).toBeLessThanOrEqual(Date.now());
  });

  it('F3-06 500 rows at most, and whether there were more', async () => {
    const items = Array.from({ length: 501 }, (_, i) => ({ number: `n${i}` }));
    out.json({ items });
    const cut = await w.app().rows(sales(), S.typed);
    expect(cut.data.rows).toHaveLength(500);
    expect(cut.data.rows.at(-1)?.[0]).toBe('n499');
    expect(cut.data.truncated).toBe(true);
    out.json({ items: items.slice(0, 500) });
    const whole = await w.app().rows(sales(), S.typed);
    expect(whole.data.rows).toHaveLength(500);
    expect(whole.data.truncated).toBe(false);
  });
});

describe('who is refused', () => {
  it('F3-02 one identical NOT_FOUND for every data source the member does not have', async () => {
    const before = out.requests.length;
    const app = w.app();
    const refusals: Record<string, RowsReply> = {
      unknown: await app.rows(sales(), newId()),
      'no id at all': await app.rows(sales(), 'x'),
      'another role': await app.rows(sales(), S.limited),
      'another tenant': await app.rows(sales(), OTHER_SOURCE),
      // Params that would be refused are not looked at before the right is.
      'another role, wrong params': await app.rows(sales(), S.limited, { nope: 1 }),
    };
    try {
      await overrideFeatures(w.ws.tenantId, { 'datasources.core': false });
      refusals['the feature off'] = await w.app().rows(sales(), S.typed);
      await overrideFeatures(w.ws.tenantId, { 'datasources.core': true, 'connectors.http': false });
      refusals["the connector's key off"] = await w.app().rows(sales(), S.typed);
    } finally {
      await overrideFeatures(w.ws.tenantId, { 'datasources.core': true, 'connectors.http': true });
    }
    expect(out.requests.length, 'nothing was called').toBe(before);
    const first = refusals.unknown as RowsReply;
    for (const [label, reply] of Object.entries(refusals)) {
      expect(reply.status, label).toBe(404);
      expect(reply.data, label).toEqual(first.data);
      // The request path writes an empty `meta` beside every refusal of its own, for any procedure.
      if (label !== 'the feature off') expect(reply.text, label).toBe(first.text);
    }
    // Each of them is there for someone.
    expect((await w.app().rows(limited(), S.limited)).status).toBe(200);
    expect((await w.app().rows(sales(), S.typed)).status).toBe(200);
    expect((await other.app().rows(other.ws.members.sales, OTHER_SOURCE)).status).toBe(200);
  });

  it('F3-05 a role taken away ends the access although the rows are in memory', async () => {
    // The app with the role cache of production (30 s), dropped as another process would find it.
    const app = w.app({ roles: undefined as never });
    const mover = w.ws.mover;
    await setUserRoles(w.ws.db, actor, mover.userId, [LIMITED_ROLE]);
    resetLoaderCaches();
    expect((await app.rows(mover, S.limited)).status).toBe(200);
    expect((await app.rows(mover, S.limited)).data.cached).toBe(true);
    await setUserRoles(w.ws.db, actor, mover.userId, []);
    resetLoaderCaches();
    const before = out.requests.length;
    expect((await app.rows(mover, S.limited)).status).toBe(404);
    // Control: the rows are still in memory, for who holds the role.
    expect((await app.rows(limited(), S.limited)).data.cached).toBe(true);
    expect(out.requests.length).toBe(before);
  });
});

describe('the params', () => {
  it('F3-03 every refusal names its param, and nothing is called', async () => {
    const before = out.requests.length;
    const app = w.app();
    const at = (name: string, code = 'invalid_param') => [{ path: `params.${name}`, code }];
    const ok = { customer: 'c1' };
    const refusals: [string, unknown, unknown][] = [
      ['no params', undefined, at('customer', 'param_missing')],
      ['a required one null', { customer: null }, at('customer', 'param_missing')],
      ['an unknown name', { ...ok, nope: 'x' }, at('nope')],
      ['an unknown name with null', { ...ok, nope: null }, at('nope')],
      ['a name every object has', { ...ok, constructor: 'x' }, at('constructor')],
      ['a number for a text', { customer: 1 }, at('customer')],
      ['a text for a number', { ...ok, least: '1' }, at('least')],
      ['a text for a boolean', { ...ok, open: 'true' }, at('open')],
      ['a number for a date', { ...ok, since: 20260101 }, at('since')],
      ['a day that does not exist', { ...ok, since: '2026-02-30' }, at('since')],
      ['a date with a time', { ...ok, since: '2026-02-03T00:00:00Z' }, at('since')],
      ['an empty date', { ...ok, since: '' }, at('since')],
      [
        'two at once',
        { nope: 1, open: 1 },
        [...at('nope'), ...at('customer', 'param_missing'), ...at('open')],
      ],
    ];
    for (const [label, params, issues] of refusals) {
      refusedWith(await app.rows(sales(), S.params, params), issues, label);
    }
    // What the contract refuses: a value that is no value, a text too long, too many params.
    const many = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`p${i}`, 1]));
    for (const params of [{ customer: {} }, { customer: 'x'.repeat(501) }, many, []]) {
      expect((await app.rows(sales(), S.params, params)).status).toBe(400);
    }
    // A text that cannot stand where the input names it is the kind's refusal.
    refusedWith(
      await app.rows(sales(), S.params, { customer: '../admin' }),
      [{ path: 'dataSource', code: 'invalid_param' }],
      'a text that is more than a path segment',
    );
    expect(out.requests.length).toBe(before);
    expect(app.counted('datasource_calls'), 'no refusal counts as a call').toBe(0);

    const good = { customer: 'x'.repeat(500), since: '2028-02-29', least: 1.5, open: false };
    expect((await app.rows(sales(), S.params, good)).status).toBe(200);
    expect(out.requests.at(-1)?.path).toBe(`/v1/items/${good.customer}`);
    expect(out.requests.at(-1)?.query).toEqual({ q: '2028-02-29' });
    expect((await app.rows(sales(), S.params, { ...ok, since: null })).status).toBe(200);
  });
});

describe('the outside system', () => {
  it('F3-04 its failures are a code at dataSource and tell nothing of the connection', async () => {
    const app = w.app();
    const json = { 'content-type': 'application/json' };
    const cases: [string, string, () => void, string, number][] = [
      ['status 500', S.codes, () => out.answer({ status: 500 }), 'upstream_status', 1],
      ['a redirect', S.codes, () => out.answer({ status: 302 }), 'upstream_status', 1],
      ['no JSON', S.codes, () => out.answer({ status: 200, body: '<p>' }), 'upstream_invalid', 1],
      ['no list', S.codes, () => out.json({ items: 1 }), 'upstream_invalid', 1],
      [
        'too large',
        S.codes,
        () => out.answer({ status: 200, headers: json, body: ' '.repeat(5_300_000) }),
        'too_large',
        1,
      ],
      ['a dropped socket', S.down, () => {}, 'connect_failed', 1],
      ['no answer', S.hang, () => out.answer({ hang: true }), 'timeout', 1],
      ['no connection', S.gone, () => {}, 'connection_missing', 0],
      ['a disabled connection', S.disabled, () => {}, 'connection_disabled', 0],
      ['an operation that writes', S.forbidden, () => {}, 'operation_not_allowed', 0],
    ];
    for (const [label, id, set, code, calls] of cases) {
      set();
      const counted = app.counted('datasource_calls');
      const reply = await app.rows(sales(), id, id === S.codes ? { q: VALUE_WORD } : {});
      refusedWith(reply, [{ path: 'dataSource', code }], label);
      expect(app.counted('datasource_calls') - counted, `${label}: calls`).toBe(calls);
      for (const secret of [KEY, DOWN, GONE, DISABLED, HOST, DOWN_HOST, PATH_WORD, VALUE_WORD]) {
        expect(`${reply.headers}\n${reply.text}`, label).not.toContain(secret);
      }
      expect(reply.text, label).not.toContain('tok-planted');
      expect(reply.text, `${label}: the operation`).not.toContain('request');
      expect(withoutIds(reply.text), `${label}: a status`).not.toMatch(/500|302/);
    }
    // Control: the params and the path were in the request.
    expect(
      out.requests.some((r) => r.path === `/v1/${PATH_WORD}` && r.query.q === VALUE_WORD),
    ).toBe(true);
  });

  it('F3-04 which codes come after a call has left', () => {
    const left = ['upstream_status', 'upstream_invalid', 'too_large', 'timeout', 'tls'];
    for (const code of [...left, 'connect_failed']) expect(callLeft(code), code).toBe(true);
    const refused = ['connection_missing', 'invalid_param', 'host_blocked', 'dns_failed'];
    for (const code of [...refused, 'constructor']) expect(callLeft(code), code).toBe(false);
  });
});

describe('the quota and the stages', () => {
  it('F3-07 enforce refuses at the limit without a call; a hit is never counted', async () => {
    const read = async () => [];
    const was = setQuotaUsage(quotaUsageCache({ read }));
    try {
      await setLimits({ 'datasources.calls_month': 2, 'limits.enforce': 1 });
      const app = w.app();
      setSourceRows(rowsCache());
      expect((await app.rows(sales(), S.kept)).data.cached).toBe(false);
      expect(app.counted('datasource_calls')).toBe(1);
      expect((await app.rows(sales(), S.kept)).data.cached).toBe(true);
      expect(app.counted('datasource_calls'), 'a hit').toBe(1);
      out.answer({ status: 500 });
      expect((await app.rows(sales(), S.typed)).status).toBe(422);
      expect(app.counted('datasource_calls'), 'whatever it answers').toBe(2);

      const before = out.requests.length;
      const refused = await app.rows(sales(), S.typed);
      expect(refused.status).toBe(402);
      expect(refused.data).toMatchObject({
        code: 'QUOTA_EXCEEDED',
        data: { key: 'datasources.calls_month', used: 2, limit: 2 },
      });
      expect(out.requests.length).toBe(before);
      expect(app.counted('datasource_calls')).toBe(2);
    } finally {
      setQuotaUsage(was);
      await setLimits({});
    }
  });

  it('F3-07 observe answers past the limit and counts over.datasources.calls_month', async () => {
    const was = setQuotaUsage(quotaUsageCache({ read: async () => [] }));
    try {
      await setLimits({ 'datasources.calls_month': 1, 'limits.enforce': 0 });
      const app = w.app();
      expect((await app.rows(sales(), S.typed)).status).toBe(200);
      expect(app.counted('over.datasources.calls_month')).toBe(0);
      expect((await app.rows(sales(), S.typed)).status).toBe(200);
      expect(app.counted('over.datasources.calls_month')).toBe(1);
      expect(app.counted('datasource_calls')).toBe(2);
    } finally {
      setQuotaUsage(was);
      await setLimits({});
    }
  });

  it('F3-08 the stage restricted answers, shut refuses', async () => {
    const overdue = (days: number | null) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
           values ($1::uuid, now() - make_interval(days => $2::int), now())
           on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
          [w.ws.tenantId, days],
        ),
      );
    try {
      await overdue(15);
      expect((await w.app().rows(sales(), S.typed)).status).toBe(200);
      await overdue(31);
      const before = out.requests.length;
      const shut = await w.app().rows(sales(), S.typed);
      expect(shut.status).toBe(402);
      expect(shut.data).toMatchObject({ code: 'TENANT_LOCKED' });
      expect(out.requests.length).toBe(before);
    } finally {
      await overdue(null);
    }
  });
});
