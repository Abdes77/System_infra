// `importSchedules.preview` through the request path (T09FS07a, docs/design/part-09.md 2.43, 4.6):
// the mapped cells and that nothing is stored, the calls it counts and the quota, who is refused,
// and what the failures of the outside system tell. The outside system is a local server behind the
// real gate (`../datasources/support.ts`).
import { type ImportDefinition, importDefinitionSchema } from '@erp/api-contract';
import type { ConfigObject } from '@erp/config';
import type { UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, ROLE_PREVIEW_FEATURE } from '../../src/context.ts';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { testApp } from '../../src/testing.ts';
import { DOWN_HOST, HOST, type OutsideServer, startServer, tag } from '../datasources/support.ts';
import { actor, onRows, type SourceWorkspace, sourceWorkspace } from '../datasources/workspace.ts';
import { overrideFeatures } from '../permissions/support.ts';
import type { Member } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const word = tag();
const TOKEN = `tok-planted-preview-${word}`;
const PATH_WORD = `planted-path-${word}`;
const CELL_WORD = `planted-cell-${word}`;
const KEY_WORD = `planted_key_${word}`;
const FEATURES = {
  'imports.scheduled': true,
  'records.csv': true,
  'connectors.core': true,
  'connectors.http': true,
  builder: true,
  [ROLE_PREVIEW_FEATURE]: true,
};

const THING = newId();
const F = { code: newId(), price: newId(), day: newId(), tags: newId(), secret: newId() };
const R = {
  /** The grant and every right on the type. */
  editor: newId(),
  /** The same with `config.publish`, whose previews may be live. */
  publisher: newId(),
  /** The grant, and a field hidden. */
  partly: newId(),
  /** Every right on the type and no grant. */
  writer: newId(),
};

const yes = { allow: true };
const write = { read: yes, create: yes, update: yes };
const object = (id: string, kind: string, key: string, body: unknown) =>
  ({ id, kind, key, rev: 1, body }) as ConfigObject;
const fieldObject = (id: string, key: string, order: number, more: Record<string, unknown>) =>
  object(id, 'field', key, { typeId: THING, name: { en: key }, order, ...more });
const roleObject = (id: string, key: string, grants: Record<string, true>, rule: unknown) =>
  object(id, 'role', key, { name: { en: key }, grants, rules: { [THING]: rule } });
const EDIT = { 'config.edit.workflows': true } as const;
const objects = [
  object(THING, 'record_type', 'x_thing', {
    name: { en: 'Thing' },
    pluralName: { en: 'Things' },
    storage: 'json',
    labelFieldId: F.code,
  }),
  fieldObject(F.code, 'x_code', 1, { type: 'text', indexed: true }),
  fieldObject(F.price, 'x_price', 2, { type: 'money' }),
  fieldObject(F.day, 'x_day', 3, { type: 'date' }),
  fieldObject(F.tags, 'x_tags', 4, {
    type: 'multiChoice',
    options: ['a', 'b'].map((id) => ({ id, label: { en: id } })),
  }),
  fieldObject(F.secret, 'x_secret', 5, { type: 'text' }),
  roleObject(R.editor, 'x_editor', EDIT, write),
  roleObject(R.publisher, 'x_publisher', { ...EDIT, 'config.publish': true }, write),
  roleObject(R.partly, 'x_partly', EDIT, { ...write, fields: { [F.secret]: 'hidden' } }),
  roleObject(R.writer, 'x_writer', {}, write),
];

interface Reply {
  status: number;
  /** The answer, or the error with its `code` and `data`. */
  data: {
    code?: string;
    data?: { issues?: { path: string; code: string }[] };
    columns?: unknown;
    rows?: string[][];
    truncated?: boolean;
  };
  /** The body as sent and the headers. */
  text: string;
}

let out: OutsideServer;
let w: SourceWorkspace;
/** A tenant with a connection of its own. */
let other: SourceWorkspace;
let mover: Member;
let outside: string;
let down: string;
let disabled: string;
let theirs: string;

const hold = (...roles: string[]) => setUserRoles(w.ws.db, actor, mover.userId, roles);

beforeAll(async () => {
  out = await startServer();
  w = await sourceWorkspace(objects, FEATURES);
  other = await sourceWorkspace([], FEATURES);
  mover = w.ws.mover;
  outside = await w.connect({ key: KEY_WORD, secrets: { token: TOKEN } });
  down = await w.connect({ key: `${KEY_WORD}_down`, host: DOWN_HOST });
  disabled = await w.connect({ key: `${KEY_WORD}_off` });
  await onRows(
    w.ws.tenantId,
    `update tenant.integration_connections set status = 'disabled'
      where tenant_id = $1::uuid and id = $2::uuid`,
    [disabled],
  );
  theirs = await other.connect();
}, 180_000);

beforeEach(async () => {
  await hold(R.editor);
  out.json({ items: [{ code: 'A-1' }] });
});

afterAll(async () => {
  await out?.close();
});

/** A new app: it reads the tenant's features and limits as they are now and keeps what it counts. */
function preview() {
  const usage: UsageItem[] = [];
  const app = testApp({
    roles: createRoleCache({ ttlMs: 0 }),
    now: () => 0,
    usage: async (batch) => {
      usage.push(...batch);
    },
  });
  return {
    counted: (metric = 'datasource_calls') =>
      usage.filter((i) => i.metric === metric).reduce((sum, i) => sum + i.value, 0),
    async call(
      d: unknown,
      headers: Record<string, string> = {},
      who = mover,
      meta: unknown[] = [],
    ): Promise<Reply> {
      const res = await app.fetch(
        new Request(`https://${w.ws.host}/api/rpc/importSchedules/preview`, {
          method: 'POST',
          headers: {
            origin: `https://${w.ws.host}`,
            cookie: who.session.cookie,
            'content-type': 'application/json',
            ...headers,
          },
          body: JSON.stringify({ json: d, meta }),
        }),
      );
      const body = await res.text();
      return {
        status: res.status,
        data: (JSON.parse(body) as { json: Reply['data'] }).json,
        text: `${[...res.headers].map(([n, v]) => `${n}: ${v}`).join('\n')}\n${body}`,
      };
    },
  };
}

const definition = (over: Partial<ImportDefinition> = {}): ImportDefinition => ({
  connectionId: outside,
  operation: 'request',
  input: { method: 'GET', path: '/items' },
  rows: { format: 'json', pointer: '/items' },
  mapping: [{ from: '/code', fieldId: F.code }],
  typeId: THING,
  ...over,
});
const FULL: ImportDefinition['mapping'] = [
  { from: '/code', fieldId: F.code },
  { from: '/price/cents', fieldId: F.price },
  { from: '/price/currency', fieldId: F.price, part: 'currency' },
  { from: '/at', fieldId: F.day },
  { from: '/tags', fieldId: F.tags },
];
const refusedWith = (reply: Reply, issues: unknown, label?: string) => {
  expect(reply.status, `${label} ${reply.text}`).toBe(422);
  expect(reply.data.code, label).toBe('VALIDATION');
  expect(reply.data.data?.issues, label).toEqual(issues);
};

/** The tenant's rows in every table of its data, by table. */
async function counts(): Promise<Record<string, number>> {
  const tables = await onRows(
    w.ws.tenantId,
    `select format('%I.%I', n.nspname, c.relname) as name
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id'
      where n.nspname = 'tenant' and c.relkind in ('r', 'p') and $1::uuid is not null`,
  );
  // One statement for all of them: a session for each table took most of the case's time.
  const rows = await onRows(
    w.ws.tenantId,
    tables
      .map(
        ({ name }) =>
          `select '${name}' as name, count(*)::int as n from ${name} where tenant_id = $1::uuid`,
      )
      .join(' union all '),
  );
  expect(rows).toHaveLength(tables.length);
  return Object.fromEntries(rows.map((r) => [String(r.name), Number(r.n)]));
}

describe('the rows', () => {
  it('F7a-05 the cells as the import would read them, and nothing written', async () => {
    out.json({
      items: [
        {
          code: 'A-1',
          price: { cents: 1050, currency: 'SEK' },
          at: '2026-02-03T23:30:00-08:00',
          tags: ['a', 'b'],
        },
        { code: 7, price: null, at: 'soon', tags: { a: 1 } },
        { code: 'nul\u0000 and half\ud800' },
      ],
    });
    const before = await counts();
    const app = preview();
    const reply = await app.call(definition({ mapping: FULL, matchFieldId: F.code }));
    expect(reply.status, reply.text).toBe(200);
    expect(reply.data).toEqual({
      columns: [
        { fieldId: F.code },
        { fieldId: F.price },
        { fieldId: F.price, part: 'currency' },
        { fieldId: F.day },
        { fieldId: F.tags },
      ],
      rows: [
        ['A-1', '1050', 'SEK', '2026-02-03', 'a|b'],
        ['7', '', '', 'soon', '{"a":1}'],
        ['nul and half', '', '', '', ''],
      ],
      truncated: false,
    });

    // One call record with its audit row and its event; every other table is as it was, those of
    // imports, schedules and records among them.
    const after = await counts();
    for (const name of ['tenant.imports', 'tenant.import_chunks', 'tenant.import_schedules']) {
      expect(before[name], name).toBe(0);
    }
    const changed = Object.keys(after).filter((name) => after[name] !== before[name]);
    expect(changed.sort()).toEqual(['tenant.audit_log', 'tenant.connector_calls', 'tenant.outbox']);
    expect(after['tenant.connector_calls']).toBe((before['tenant.connector_calls'] ?? 0) + 1);
    const [call] = await onRows(
      w.ws.tenantId,
      `select source from tenant.connector_calls where tenant_id = $1::uuid
        order by id desc limit 1`,
    );
    expect(call?.source).toBe('import');
  });

  it('CSV: the cells of the preview are the texts themselves, without the quotes of an export', async () => {
    const texts = ['-5', '+46 70', "'=1", '\u00a0=1', 'a;=1'];
    out.json({ items: texts.map((code) => ({ code })) });
    const reply = await preview().call(definition());
    expect(reply.data.rows).toEqual(texts.map((text) => [text]));
  });

  it('F7a-05 20 rows at most, and whether there were more; the same of a CSV answer', async () => {
    const app = preview();
    const items = Array.from({ length: 21 }, (_, i) => ({ code: `n${i}` }));
    out.json({ items });
    const cut = await app.call(definition());
    expect(cut.data.rows).toEqual(items.slice(0, 20).map((i) => [i.code]));
    expect(cut.data.truncated).toBe(true);
    out.json({ items: items.slice(0, 20) });
    const whole = await app.call(definition());
    expect(whole.data.rows).toHaveLength(20);
    expect(whole.data.truncated).toBe(false);

    const lines = items.map((i) => `${i.code},"1,5"`);
    out.answer({ status: 200, body: ['Code,Other', ...lines].join('\r\n') });
    const csv = await app.call(
      definition({
        rows: { format: 'csv' },
        mapping: [
          { from: 'Other', fieldId: F.secret },
          { from: 'Code', fieldId: F.code },
        ],
      }),
    );
    expect(csv.data.rows).toEqual(items.slice(0, 20).map((i) => ['1,5', i.code]));
    expect(csv.data.truncated).toBe(true);
  });

  it('F7a-04 the cells of a row with a NUL character or half a pair can be stored', async () => {
    const code = 'nul\u0000 and half\ud800';
    const store = (cells: unknown) =>
      onRows(w.ws.tenantId, 'select $1::uuid as t, $2::text::jsonb as lines', [
        JSON.stringify([{ cells }]),
      ]);
    // Control: as they came, the database refuses the whole statement.
    await expect(store([code])).rejects.toThrow();
    out.json({ items: [{ code }] });
    const { data } = await preview().call(definition());
    expect((await store(data.rows?.[0]))[0]?.lines).toEqual([{ cells: ['nul and half'] }]);
  });

  it('F7a-01 the size of an input is the one the check of the table counts', async () => {
    const numbers = [0, -1.5, 1e20, 1e21, -1.25e21, 1.7976931348623157e308, 1e-7, -1.5e-7, 5e-324];
    const input = { a: '', n: { 'å"\n': numbers, l: [true, null, [], {}] } };
    const sizeOf = async (value: unknown) => {
      const [row] = await onRows(
        w.ws.tenantId,
        'select $1::uuid as t, octet_length($2::text::jsonb::text) as n',
        [JSON.stringify(value)],
      );
      return Number(row?.n);
    };
    const room = 16_384 - (await sizeOf(input));
    const most = { ...input, a: 'x'.repeat(room) };
    expect(await sizeOf(most)).toBe(16_384);
    const accepts = (value: unknown) =>
      importDefinitionSchema.safeParse({ ...definition(), input: value }).success;
    expect(accepts(most)).toBe(true);
    expect(accepts({ ...input, a: 'x'.repeat(room + 1) })).toBe(false);
  });
});

describe('the calls it counts', () => {
  it('F7a-06 one for a call that left, whatever it answered; none for a refused definition', async () => {
    const app = preview();
    expect((await app.call(definition())).status).toBe(200);
    expect(app.counted()).toBe(1);
    out.answer({ status: 500 });
    expect((await app.call(definition())).status).toBe(422);
    expect(app.counted()).toBe(2);

    const before = out.requests.length;
    const refusals: [Partial<ImportDefinition>, string][] = [
      [{ typeId: newId() }, 'typeId'],
      [{ connectionId: disabled }, 'connectionId'],
      [{ input: { method: 'DELETE' } }, 'operation'],
      // Judged sound and refused before the call: a path the connector does not take.
      [{ input: { method: 'GET', path: '/../x' } }, 'rows'],
    ];
    for (const [over, path] of refusals) {
      const reply = await app.call(definition(over));
      expect(reply.data.data?.issues?.map((i) => i.path)).toEqual([path]);
    }
    expect((await app.call({ ...definition(), more: 1 })).status).toBe(400);
    // `meta` of the RPC protocol makes a URL of the text: no JSON, so no input that can be stored.
    const url = `https://a.example/${'x'.repeat(20_000)}`;
    const posted = definition({ input: { method: 'POST', body: { url } } });
    expect((await app.call(posted, {}, mover, [[4, 'input', 'body', 'url']])).status).toBe(400);
    expect(out.requests.length).toBe(before);
    expect(app.counted()).toBe(2);
  });

  it('F7a-06 at the limit 402 in enforce, without a call', async () => {
    const setLimits = (limits: Record<string, number>) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
           on conflict (tenant_id) do update set limits = $2::jsonb`,
          [w.ws.tenantId, JSON.stringify(limits)],
        ),
      );
    const was = setQuotaUsage(quotaUsageCache({ read: async () => [] }));
    try {
      await setLimits({ 'datasources.calls_month': 1, 'limits.enforce': 1 });
      const app = preview();
      expect((await app.call(definition())).status).toBe(200);
      const before = out.requests.length;
      const refused = await app.call(definition());
      expect(refused.status).toBe(402);
      expect(refused.data).toMatchObject({
        code: 'QUOTA_EXCEEDED',
        data: { key: 'datasources.calls_month', used: 1, limit: 1 },
      });
      expect(out.requests.length).toBe(before);
      expect(app.counted()).toBe(1);
    } finally {
      setQuotaUsage(was);
      await setLimits({});
    }
  });
});

describe('who is refused', () => {
  it('F7a-07 no grant, no feature, no records.csv', async () => {
    const before = out.requests.length;
    await hold(R.writer);
    const noGrant = await preview().call(definition());
    expect([noGrant.status, noGrant.data.code]).toEqual([403, 'FORBIDDEN']);
    await hold(R.editor);
    try {
      await overrideFeatures(w.ws.tenantId, { ...FEATURES, 'imports.scheduled': false });
      const off = await preview().call(definition());
      expect([off.status, off.data.code]).toEqual([404, 'NOT_FOUND']);
      await overrideFeatures(w.ws.tenantId, { ...FEATURES, 'records.csv': false });
      refusedWith(await preview().call(definition()), [{ path: 'feature', code: 'feature_off' }]);
    } finally {
      await overrideFeatures(w.ws.tenantId, FEATURES);
    }
    expect(out.requests.length).toBe(before);
    expect((await preview().call(definition())).status, 'control').toBe(200);
  });

  it('F7a-07 every builder preview is FORBIDDEN, whoever asks', async () => {
    const app = preview();
    const before = out.requests.length;
    for (const role of [R.editor, R.publisher]) {
      await hold(role);
      for (const headers of [
        { [PREVIEW_HEADER]: '1' },
        { [PREVIEW_HEADER]: 'live' },
        { [PREVIEW_HEADER]: 'live', [PREVIEW_ROLES_HEADER]: R.writer },
      ]) {
        const reply = await app.call(definition(), headers);
        expect([reply.status, reply.data.code]).toEqual([403, 'FORBIDDEN']);
        // Before the definition is judged: it tells nothing of it.
        const wrong = await app.call(definition({ typeId: newId() }), headers);
        expect(wrong.data).toEqual(reply.data);
      }
    }
    expect(out.requests.length).toBe(before);
    // A header that asks for no preview is ignored, as everywhere.
    expect((await app.call(definition(), { [PREVIEW_HEADER]: 'x' })).status).toBe(200);
  });

  it('F7a-07 a hidden field answers as one that does not exist, with the rights of now', async () => {
    const app = preview();
    const mapped = (fieldId: string) => definition({ mapping: [{ from: '/code', fieldId }] });
    expect((await app.call(mapped(F.secret))).status).toBe(200);
    await hold(R.partly);
    const before = out.requests.length;
    const hidden = await app.call(mapped(F.secret));
    refusedWith(hidden, [{ path: 'mapping.0.fieldId', code: 'unknown_field' }]);
    expect((await app.call(mapped(newId()))).data).toEqual(hidden.data);
    expect(out.requests.length).toBe(before);
  });
});

describe('what a failure tells', () => {
  it('F7a-08 the code at rows; no host, key, path, secret or cell', async () => {
    const app = preview();
    const planted = { code: CELL_WORD, token: TOKEN };
    const cases: [string, string, Partial<ImportDefinition>, () => void][] = [
      [
        'status 500',
        'upstream_status',
        {},
        () => out.answer({ status: 500, body: JSON.stringify(planted) }),
      ],
      ['a redirect', 'upstream_status', {}, () => out.answer({ status: 302 })],
      [
        'no JSON',
        'upstream_invalid',
        {},
        () => out.answer({ status: 200, body: `<p>${CELL_WORD} ${TOKEN}` }),
      ],
      ['no list', 'upstream_invalid', {}, () => out.json({ items: CELL_WORD })],
      ['a row that is none', 'upstream_invalid', {}, () => out.json({ items: [CELL_WORD] })],
      [
        'too large',
        'too_large',
        {},
        () => out.answer({ status: 200, body: CELL_WORD.padEnd(5_300_000) }),
      ],
      ['a dropped socket', 'connect_failed', { connectionId: down }, () => {}],
      [
        'no answer',
        'timeout',
        { input: { method: 'GET', path: '/hang' } },
        () => out.answer({ hang: true }),
      ],
    ];
    for (const [label, code, over, set] of cases) {
      set();
      const reply = await app.call(
        definition({ input: { method: 'GET', path: `/${PATH_WORD}` }, ...over }),
      );
      refusedWith(reply, [{ path: 'rows', code }], label);
      for (const secret of [HOST, DOWN_HOST, KEY_WORD, PATH_WORD, CELL_WORD, 'tok-planted']) {
        expect(reply.text, label).not.toContain(secret);
      }
    }
    // Control: the path and the secret were in the request, and a secret in a cell is cleaned.
    expect(out.requests.some((r) => r.path === `/v1/${PATH_WORD}`)).toBe(true);
    out.json({ items: [{ code: `${CELL_WORD} ${TOKEN}` }] });
    const answered = await app.call(definition());
    expect(answered.data.rows?.[0]?.[0]).toContain(CELL_WORD);
    expect(answered.text).not.toContain(TOKEN);
  });

  it("F7a-08 another tenant's connection is one that does not exist", async () => {
    const app = preview();
    const before = out.requests.length;
    const reply = await app.call(definition({ connectionId: theirs }));
    refusedWith(reply, [{ path: 'connectionId', code: 'unknown_connection' }]);
    expect((await app.call(definition({ connectionId: newId() }))).data).toEqual(reply.data);
    refusedWith(await app.call(definition({ connectionId: disabled })), [
      { path: 'connectionId', code: 'connection_disabled' },
    ]);
    expect(out.requests.length).toBe(before);
    expect(app.counted()).toBe(0);
  });
});
