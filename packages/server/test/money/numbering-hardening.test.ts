// The hardening pass of the counters of numbered fields (step T14NS03; docs/design/part-14.md 4.6 and
// section 5, reviewer item 9; docs/THREAT_MODEL.md TE-7), through the API as a careless or hostile
// admin: scopes and values that are none, raises to the highest value, raises, creates and changes
// of a company at once, and what becomes of the counters when the pattern, the company, the workspace
// or its data change. A refusal is a 4xx that leaves the counters, the audit log and the events as
// they were. `year token`, `codes` and `restore` show limits the design admits, with their remedy;
// `formula` shows one without. The rules themselves are tested in numbering.test.ts.
//
// A workspace is built once for the refusals, which change nothing, else per case; no case relies on
// another.
import {
  applyDraftOps,
  getDraft,
  listVersions,
  publish,
  resetLoaderCaches,
} from '@erp/config/server';
import type { Change, TenantDb, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, pollUntil, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { testApp } from '../../src/testing.ts';
import {
  addEntity,
  addScopes,
  BILL,
  callsOf,
  F,
  inTenant,
  may,
  type Numbering,
  type NumberWorkspace,
  numberBody,
  numberWorkspace,
  OPTIONS,
  type RefusalJson,
  seedActor,
  storedCounters,
} from './numbering-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** A change to hold open after its `validate`: with the locks that takes, before it writes. */
const probe = vi.hoisted(() => ({
  hold: null as null | { action: string; run: (pid: number) => Promise<void> },
}));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>) => {
      const hold = probe.hold;
      if (hold === null || hold.action !== change.action) return real.commitChange(db, change);
      probe.hold = null;
      return real.commitChange(db, {
        ...change,
        validate: async (tx: TenantWriteTx) => {
          await change.validate(tx);
          const [row] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
          await hold.run(Number(row?.pid));
        },
      });
    },
  };
});
afterEach(() => {
  probe.hold = null;
});

const app = testApp();
const { bill, call, customer, list, ok, raise } = callsOf(app);

const FISCAL: Numbering = { pattern: '{ENTITY}-{FY}-{seq:3}', per: 'company', date: true };
/** The most a caller may set (design 4.6). */
const MOST = 999_999_999_999;
const DATE = '2026-08-01';
const FEATURES = ['money.numbering', 'money.entities', 'records.csv'];

interface Bill {
  id: string;
  version: number;
  values: Record<string, unknown>;
}

/** A workspace whose bills have the one number `numbering`, and its company `ACME`. */
async function space(numbering: Numbering, company: { month?: number; isDefault?: boolean } = {}) {
  const id = newId();
  const ws = await numberWorkspace({ numbers: { x_no: { id, numbering } }, features: FEATURES });
  return { ws, id, acme: await addEntity(ws, 'ACME', company) };
}

/** Every counter of the workspace, and how much its changes left in the audit log and the outbox. */
async function traces(ws: NumberWorkspace) {
  const counters = await inTenant(
    ws,
    `select field_id::text as field, scope, next_value::text as next
       from tenant.record_counter_scopes
     union all select field_id::text, null, next_value::text from tenant.record_counters
      order by 1, 2`,
  );
  const [written] = await inTenant(
    ws,
    `select (select count(*)::int from tenant.audit_log) as audit,
            (select count(*)::int from tenant.audit_log_v2) as audit_v2,
            (select count(*)::int from tenant.outbox) as events,
            (select count(*)::int from tenant.outbox_v2) as events_v2`,
  );
  return { counters, written };
}

/** The listed counters of 2026, the year of `DATE`; beside them stands that of the year of the run. */
const listedOf2026 = async (ws: NumberWorkspace) =>
  (await list(ws)).counters.filter((c) => /^$|^(FY)?2026/.test(c.scope));

const issuesOf = (res: { data: RefusalJson }) =>
  res.data.data?.issues?.map((i) => [i.path, i.code]);
/** `run` answers `status` with these issues and writes nothing. */
async function refused(
  ws: NumberWorkspace,
  run: () => Promise<{ status: number; data: RefusalJson }>,
  status: number,
  issues: [string, string][] | undefined,
  what: string,
) {
  const before = await traces(ws);
  const res = await run();
  expect(res.status, `${what} ${JSON.stringify(res.data)}`).toBe(status);
  if (issues) expect(issuesOf(res), what).toEqual(issues);
  expect(await traces(ws), what).toEqual(before);
  return res;
}
const INVALID: [string, string][] = [['scope', 'invalid_scope']];

const create = (ws: NumberWorkspace, values: Record<string, unknown>, more: object = {}) =>
  call<Bill & RefusalJson>(ws, ws.admin, 'records.create', {
    typeId: BILL,
    values: { [F.title]: 'Bill', [F.date]: DATE, ...values },
    ...more,
  });
interface Entity {
  id: string;
  version: number;
  fiscalYearStartMonth: number;
}
const entityOf = async (ws: NumberWorkspace, id: string) =>
  (await ok<{ entities: Entity[] }>(ws, ws.admin, 'money.entities.list')).entities.find(
    (e) => e.id === id,
  ) as Entity;
const update = async (ws: NumberWorkspace, id: string, patch: object) =>
  call<Entity & RefusalJson>(ws, ws.admin, 'money.entities.update', {
    id,
    expectedVersion: (await entityOf(ws, id)).version,
    patch,
  });
const updated = async (ws: NumberWorkspace, id: string, patch: object) => {
  const res = await update(ws, id, patch);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
};

/** Publishes these draft operations; the next request reads the new configuration. */
async function publishOps(ws: NumberWorkspace, ops: object[]) {
  const draft = await getDraft(ws.db);
  const view = await applyDraftOps(ws.db, seedActor, {
    expectedRev: draft?.rev ?? 0,
    ops: ops as never,
  });
  const versions = await listVersions(ws.db);
  await publish(ws.db, seedActor, {
    baseVersion: Math.max(...versions.map((v) => v.version)),
    expectedRev: view.rev,
  });
  resetLoaderCaches();
}
const renumber = (id: string, key: string, numbering: Numbering) => ({
  op: 'update',
  id,
  body: numberBody(key, numbering),
});

describe('scopes that are none', () => {
  const N = {
    plain: newId(),
    all: newId(),
    year: newId(),
    month: newId(),
    fiscal: newId(),
    choice: newId(),
    customer: newId(),
  };
  let ws: NumberWorkspace;
  let acme = '';
  let known = '';
  beforeAll(async () => {
    ws = await numberWorkspace({
      numbers: {
        x_no_plain: { id: N.plain, numbering: {} },
        x_no_all: { id: N.all, numbering: { pattern: '{seq}' } },
        x_no_year: { id: N.year, numbering: { pattern: '{YYYY}{seq}', date: true } },
        x_no_month: { id: N.month, numbering: { pattern: '{YYYY}{MM}{seq}', date: true } },
        x_no_fiscal: { id: N.fiscal, numbering: FISCAL },
        x_no_choice: { id: N.choice, numbering: { pattern: '{seq}', per: 'kind' } },
        x_no_customer: { id: N.customer, numbering: { pattern: '{seq}', per: 'customer' } },
      },
    });
    acme = await addEntity(ws, 'ACME');
    known = await customer(ws, 'known');
    // Every counter has a row, so a scope read too loosely would find one to move.
    const made = await create(ws, {
      [F.company]: acme,
      [F.kind]: OPTIONS.sale,
      [F.customer]: known,
    });
    expect(made.status, JSON.stringify(made.data)).toBe(200);
  }, 120_000);

  /** The scope each field's counter is kept under, which is the control. */
  const real = (): [string, string][] => [
    [N.plain, ''],
    [N.all, '|'],
    [N.year, '2026|'],
    [N.month, '2026-08|'],
    [N.fiscal, `FY2026|${acme}`],
    [N.choice, `|${OPTIONS.sale}`],
    [N.customer, `|${known}`],
  ];
  /** `wrong` of every field's own scope. */
  const each = (wrong: (scope: string) => string[]) => (): [string, string][] =>
    real().flatMap(([id, scope]) => wrong(scope).map((s): [string, string] => [id, s]));

  it.each<[string, () => [string, string][]]>([
    [
      'spaces',
      each((s) => [
        ` ${s}`,
        `${s} `,
        `${s}\t`,
        `${s}\n`,
        `${s}\u00a0`,
        s.replace('|', ' | ') || '  ',
        ' ',
      ]),
    ],
    ['a second |', each((s) => [`${s}|`, `|${s}|`, `${s}|${s}`, `${s}||`])],
    ['a NUL character', each((s) => ['\u0000', `${s}\u0000`, `\u0000${s}`, `${s}\u0000|`])],
    ['half a surrogate pair', each((s) => ['\ud800', `${s}\ud800`, `\udc00${s}`, `${s}|\ud83d`])],
    [
      '10,000 characters',
      each((s) => [
        '9'.repeat(10_000),
        '|'.repeat(10_000),
        `${s}${'a'.repeat(10_000)}`,
        `${'0'.repeat(10_000)}${s}`,
        `${s}${' '.repeat(10_000)}`,
      ]),
    ],
    [
      'the wildcards % and _',
      () => [
        ...each((s) => ['%', '%|%', `${s}%`, '_', `${s}_`])(),
        [N.year, '____|'],
        [N.year, '202_|'],
        [N.month, '2026-__|'],
        [N.fiscal, `FY%|${acme}`],
        [N.fiscal, `FY____|${acme}`],
        [N.fiscal, 'FY2026|%'],
        [N.fiscal, `FY2026|${acme.slice(0, -1)}_`],
        [N.choice, '|%'],
        [N.customer, `|${known.slice(0, -1)}%`],
      ],
    ],
    [
      'month 13',
      () => ['2026-13', '2026-00', '2026-8', '2026-008', '2026-99'].map((p) => [N.month, `${p}|`]),
    ],
    ['FY0000', () => ['FY0000', 'FY0001', 'FY9999'].map((p) => [N.fiscal, `${p}|${acme}`])],
    [
      'FY12',
      () =>
        ['FY12', 'FY', 'FY026', 'FY20260', 'fy2026', 'FY-026'].map((p) => [
          N.fiscal,
          `${p}|${acme}`,
        ]),
    ],
    [
      'a period of another kind',
      () => [
        ...['2026|', '2026-08|', `FY2026|${acme}`].map((s): [string, string] => [N.plain, s]),
        ...['2026|', '2026-08|', 'FY2026|'].map((s): [string, string] => [N.all, s]),
        ...['2026-08|', 'FY2026|', '|'].map((s): [string, string] => [N.year, s]),
        ...['2026|', 'FY2026|', '|'].map((s): [string, string] => [N.month, s]),
        ...['2026', '2026-08', ''].map((p): [string, string] => [N.fiscal, `${p}|${acme}`]),
        [N.choice, `2026|${OPTIONS.sale}`],
        [N.customer, `2026|${known}`],
      ],
    ],
    [
      'an id in upper case',
      () => [
        [N.fiscal, `FY2026|${acme.toUpperCase()}`],
        [N.choice, `|${OPTIONS.sale.toUpperCase()}`],
        [N.customer, `|${known.toUpperCase()}`],
      ],
    ],
    [
      'an id of another kind of object',
      () => [
        [N.fiscal, `FY2026|${known}`],
        [N.choice, `|${acme}`],
        [N.customer, `|${acme}`],
        [N.customer, `|${OPTIONS.sale}`],
        [N.year, `2026|${acme}`],
      ],
    ],
  ])('hardening scope: %s is invalid_scope and changes nothing', async (_what, scopes) => {
    const before = await traces(ws);
    const bodies = new Set<string>();
    for (const [fieldId, scope] of scopes()) {
      const what = JSON.stringify(scope.slice(0, 80));
      const res = await raise(ws, { fieldId, scope, next: 900 });
      expect([res.status, issuesOf(res)], what).toEqual([422, INVALID]);
      bodies.add(JSON.stringify(res.data));
    }
    expect(bodies.size, 'one answer for all').toBe(1);
    expect(await traces(ws)).toEqual(before);
  });

  it('hardening scope: the scopes those are made from are taken (the control)', async () => {
    for (const [fieldId, scope] of real()) {
      const { [scope]: now = 0 } = await storedCounters(ws, fieldId);
      expect(now, scope).toBeGreaterThan(1);
      expect((await raise(ws, { fieldId, scope, next: now + 1 })).status, scope).toBe(200);
      expect(await storedCounters(ws, fieldId)).toEqual({ [scope]: now + 1 });
    }
  });
});

describe('values that are no next number', () => {
  let ws: NumberWorkspace;
  let id = '';
  beforeAll(async () => {
    ({ ws, id } = await space({}));
  }, 120_000);

  /** `setNext` with a request body as it stands, which `JSON.stringify` could not write. */
  const sendText = async (body: string) => {
    const res = await app.fetch(
      new Request(`https://${ws.host}/api/rpc/money/numbering/setNext`, {
        method: 'POST',
        headers: {
          origin: `https://${ws.host}`,
          'content-type': 'application/json',
          cookie: ws.admin.session.cookie,
        },
        body,
      }),
    );
    const data = JSON.parse(await res.text()) as { json: RefusalJson };
    return { status: res.status, data: data.json };
  };
  const bodyWith = (next: string, meta = '') =>
    `{"json":{"fieldId":"${id}","scope":"","next":${next}}${meta}}`;

  it.each<[string, unknown[]]>([
    ['0', [0, -0]],
    ['a negative number', [-1, -MOST, Number.MIN_SAFE_INTEGER]],
    ['a fraction', [1.5, 0.1, MOST - 0.5, 1e-7]],
    ['a text', ['5', '', '1e3', '0x10', ' 5', 'DEFAULT']],
    ['above the most', [MOST + 1, 1e13, Number.MAX_SAFE_INTEGER, 1e300]],
    ['no number at all', [null, undefined, true, [5], { value: 5 }]],
  ])('hardening next: %s is refused and changes nothing', async (_what, values) => {
    for (const next of values) {
      const input = { fieldId: id, scope: '', next };
      await refused(ws, () => raise(ws, input), 400, undefined, String(next));
    }
  });

  it('hardening next: a number JSON cannot hold exactly is refused, and is stored as read when it reads as a whole one', async () => {
    for (const next of ['9007199254740993', '1e400', '-1e400', '999999999999.5', '1e-400']) {
      await refused(ws, () => sendText(bodyWith(next)), 400, undefined, next);
    }
    // The transport's own forms of a value JSON has no number for: a bigint and NaN.
    for (const [text, kind] of [
      ['"5"', 0],
      ['"9007199254740993"', 0],
      ['null', 3],
    ] as const) {
      const meta = `,"meta":[[${kind},"next"]]`;
      await refused(ws, () => sendText(bodyWith(text, meta)), 400, undefined, `${text} ${kind}`);
    }
    // More digits than a number has are gone before anything can judge them.
    const { '': now = 1 } = await storedCounters(ws, id);
    const read = await sendText(bodyWith(`${now + 1}.00000000000000000001`));
    expect(read.data, 'the control').toEqual({ fieldId: id, scope: '', nextValue: now + 1 });
  });

  it('hardening next: extra members are refused and change nothing', async () => {
    const good = { fieldId: id, scope: '', next: 700_000 };
    for (const extra of [
      { force: true },
      { tenantId: newId() },
      { typeId: BILL },
      { nextValue: 5 },
      { commandId: newId() },
      { FieldId: id },
      { '': 1 },
    ]) {
      const input = { ...good, ...extra };
      await refused(ws, () => raise(ws, input), 400, undefined, JSON.stringify(extra));
    }
    const proto = `{"json":{"fieldId":"${id}","scope":"","next":700000,"__proto__":{"next":5}}}`;
    await refused(ws, () => sendText(proto), 400, undefined, '__proto__');
  });

  it('hardening next: a repeated call is not_higher and leaves the first one as it is', async () => {
    const { '': now = 1 } = await storedCounters(ws, id);
    const input = { fieldId: id, scope: '', next: now + 10 };
    expect((await raise(ws, input)).status).toBe(200);
    for (let i = 0; i < 3; i++) {
      await refused(ws, () => raise(ws, input), 422, [['next', 'not_higher']], `repeat ${i}`);
    }
    // Sent twice at once, one of them does it.
    const twice = { ...input, next: now + 20 };
    const both = await Promise.all([raise(ws, twice), raise(ws, twice)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 422]);
    expect(await storedCounters(ws, id)).toEqual({ '': now + 20 });
  });
});

describe('the highest value', () => {
  it('hardening most: creates after a raise to the most count on, right and unique, and nothing sets it back', async () => {
    const N = { plain: newId(), fiscal: newId() };
    const ws = await numberWorkspace({
      numbers: {
        x_no_plain: { id: N.plain, numbering: { prefix: 'B', digits: 3 } },
        x_no_fiscal: { id: N.fiscal, numbering: FISCAL },
      },
    });
    const acme = await addEntity(ws, 'ACME');
    const scopes: [string, string][] = [
      [N.plain, ''],
      [N.fiscal, `FY2026|${acme}`],
    ];
    for (const [fieldId, scope] of scopes) {
      expect((await raise(ws, { fieldId, scope, next: MOST })).status).toBe(200);
    }
    const made = await Promise.all(
      Array.from({ length: 5 }, () => create(ws, { [F.company]: acme })),
    );
    expect(made.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    const numbers = [
      '999999999999',
      '1000000000000',
      '1000000000001',
      '1000000000002',
      '1000000000003',
    ].sort();
    const taken = (id: string) => made.map((r) => r.data.values[id]).sort();
    expect(taken(N.plain)).toEqual(numbers.map((n) => `B${n}`));
    expect(taken(N.fiscal)).toEqual(numbers.map((n) => `ACME-2026-${n}`));

    const counters = await listedOf2026(ws);
    expect(new Map(counters.map((c) => [c.fieldId, [c.nextValue, c.sample]]))).toEqual(
      new Map([
        [N.plain, [MOST + 5, 'B1000000000004']],
        [N.fiscal, [MOST + 5, 'ACME-2026-1000000000004']],
      ]),
    );
    for (const [fieldId, scope] of scopes) {
      const to = (next: number) => () => raise(ws, { fieldId, scope, next });
      await refused(ws, to(MOST), 422, [['next', 'not_higher']], 'the most again');
      await refused(ws, to(MOST + 6), 400, undefined, 'above the most');
    }
  });
});

describe('changes at once', () => {
  /** Bills with two fiscal numbers, one per company and one per payer, and two companies. */
  const twoCompanies = async () => {
    // Numbers are taken in the order of the field ids: the company's first.
    const [first = '', second = ''] = [newId(), newId()].sort();
    const N = { company: first, payer: second };
    const ws = await numberWorkspace({
      numbers: {
        x_company_no: { id: N.company, numbering: FISCAL },
        x_payer_no: { id: N.payer, numbering: { ...FISCAL, per: 'payer' } },
      },
      payerRequired: true,
      features: FEATURES,
    });
    const one = await addEntity(ws, 'ONE', { isDefault: true });
    const two = await addEntity(ws, 'TWO');
    const make = (company: string, payer: string) =>
      create(ws, { [F.company]: company, [F.payer]: payer });
    return { ws, N, one, two, make };
  };

  it('hardening race: a create that holds the old default company and waits for the new one lets setDefault end first', async () => {
    const { ws, N, one, two, make } = await twoCompanies();
    // setDefault has locked TWO and not yet written ONE; the create holds ONE and waits for TWO.
    let made: ReturnType<typeof make> | undefined;
    probe.hold = {
      action: 'money.entity.default',
      run: async (pid) => {
        made = make(one, two);
        await pollUntil(async () => {
          const waiting = await inTenant(
            ws,
            'select 1 from pg_stat_activity where $1::int = any(pg_blocking_pids(pid)) limit 1',
            [pid],
          );
          return waiting.length > 0;
        });
      },
    };
    const moved = await call(ws, ws.admin, 'money.entities.setDefault', { id: two });
    expect(moved.status, JSON.stringify(moved.data)).toBe(200);
    const bill = await made;
    expect(bill?.status, JSON.stringify(bill?.data)).toBe(200);
    expect(bill?.data.values).toMatchObject({
      [N.company]: 'ONE-2026-001',
      [N.payer]: 'TWO-2026-001',
    });
  });

  it('hardening race: raises, creates and changes of the company at once: no number twice, and one fiscal year start for all', async () => {
    const { ws, id } = await space(FISCAL);
    for (let round = 0; round < 6; round++) {
      const code = `R${round}`;
      const entity = await addEntity(ws, code);
      // Started in another order each round, so the change of the month comes early and late.
      const work: (() => Promise<{ kind: string; status: number; data: unknown }>)[] = [
        ...Array.from({ length: 6 }, () => async () => ({
          kind: 'create',
          ...(await create(ws, { [F.company]: entity })),
        })),
        ...[20, 40].map((next) => async () => ({
          kind: 'raise',
          ...(await raise(ws, { fieldId: id, scope: `FY2027|${entity}`, next })),
        })),
      ];
      const change = async () => ({
        kind: 'month',
        ...(await call(ws, ws.admin, 'money.entities.update', {
          id: entity,
          expectedVersion: 1,
          patch: { fiscalYearStartMonth: 7 },
        })),
      });
      work.splice(round % 3 === 0 ? 0 : round, 0, change);
      const done = await Promise.all(work.map((start) => start()));

      const month = (await entityOf(ws, entity)).fiscalYearStartMonth;
      const [moved] = done.filter((d) => d.kind === 'month');
      expect(moved?.status, JSON.stringify(moved?.data)).toBe(month === 7 ? 200 : 422);
      if (month === 1) {
        expect(issuesOf(moved as { data: RefusalJson })).toEqual([
          ['fiscalYearStartMonth', 'locked'],
        ]);
      }
      const made = done.filter((d) => d.kind === 'create');
      expect(made.map((d) => d.status)).toEqual(made.map(() => 200));
      const numbers = made.map((d) => String((d.data as Bill).values[id]));
      expect(new Set(numbers).size, numbers.join(' ')).toBe(6);
      // The lock: no number was counted by the month before the change beside one after it.
      const label = month === 7 ? 'FY2027' : 'FY2026';
      for (const number of numbers) expect(number).toContain(`${code}-${label.slice(2)}-`);
      for (const d of done.filter((x) => x.kind === 'raise' && x.status !== 200)) {
        expect(issuesOf(d as { data: RefusalJson })).toEqual([['next', 'not_higher']]);
      }
      const { [`${label}|${entity}`]: end = 0 } = await storedCounters(ws, id);
      expect(end).toBeGreaterThan(Math.max(...numbers.map((n) => Number(n.split('-')[2]))));
      // From here on the month stays, whichever came first.
      await refused(
        ws,
        () => update(ws, entity, { fiscalYearStartMonth: month === 7 ? 1 : 7 }),
        422,
        [['fiscalYearStartMonth', 'locked']],
        code,
      );
    }
  });

  it('hardening race: creates with two fiscal numbers per two companies beside setDefault of either: no deadlock and no number twice', async () => {
    const { ws, N, one, two, make } = await twoCompanies();
    // Two streams of creates that lock the companies in either order, until the defaults are done.
    let busy = true;
    const stream = async (company: string, payer: string) => {
      const made: Awaited<ReturnType<typeof make>>[] = [];
      while (busy) made.push(...(await Promise.all([make(company, payer), make(payer, company)])));
      return made;
    };
    const defaults = async () => {
      const done = [];
      try {
        for (let i = 0; i < 12; i++) {
          const id = i % 2 === 0 ? two : one;
          done.push(
            await call<Entity & { isDefault?: boolean }>(
              ws,
              ws.admin,
              'money.entities.setDefault',
              { id },
            ),
          );
        }
      } finally {
        busy = false;
      }
      return done;
    };
    const [moved, ...streams] = await Promise.all([defaults(), stream(one, two), stream(two, one)]);
    // A deadlock is a server error of one of the two.
    expect(moved.map((r) => r.status)).toEqual(moved.map(() => 200));
    expect(moved.every((r) => r.data.isDefault === true)).toBe(true);
    const made = streams.flat();
    expect(made.map((r) => r.status)).toEqual(made.map(() => 200));
    expect(made.length).toBeGreaterThanOrEqual(8);
    for (const field of [N.company, N.payer]) {
      const numbers = made.map((r) => String(r.data.values[field]));
      expect(new Set(numbers).size, 'no number twice').toBe(made.length);
      // Each company was named as often as the other in each field, and none was skipped.
      expect(await storedCounters(ws, field)).toEqual({
        [`FY2026|${one}`]: made.length / 2 + 1,
        [`FY2026|${two}`]: made.length / 2 + 1,
      });
    }
  });
});

describe('a pattern that was changed', () => {
  it('hardening publish: the scopes of an earlier pattern or per field are not listed and cannot be raised', async () => {
    const ids = Object.fromEntries(
      ['month', 'fiscal', 'company', 'alone', 'plain', 'dated'].map((key) => [key, newId()]),
    ) as Record<'month' | 'fiscal' | 'company' | 'alone' | 'plain' | 'dated', string>;
    const before: Record<keyof typeof ids, Numbering> = {
      month: { pattern: '{YYYY}-{seq}', date: true },
      fiscal: { pattern: '{ENTITY}-{YYYY}-{seq}', per: 'company', date: true },
      company: { pattern: '{seq}', per: 'customer' },
      alone: { pattern: '{seq}', per: 'customer' },
      plain: { pattern: '{YYYY}-{seq}', date: true },
      dated: { prefix: 'D' },
    };
    const after: Record<keyof typeof ids, Numbering> = {
      month: { pattern: '{YYYY}{MM}-{seq}', date: true },
      fiscal: FISCAL,
      company: { pattern: '{seq}', per: 'company' },
      alone: { pattern: '{seq}' },
      plain: { prefix: 'P' },
      dated: { pattern: '{YYYY}-{seq}', date: true },
    };
    const keys = Object.keys(ids) as (keyof typeof ids)[];
    const ws = await numberWorkspace({
      numbers: Object.fromEntries(
        keys.map((key) => [`x_no_${key}`, { id: ids[key], numbering: before[key] }]),
      ),
      features: FEATURES,
    });
    const acme = await addEntity(ws, 'ACME');
    const payer = await customer(ws, 'payer');
    const values = { [F.company]: acme, [F.customer]: payer };
    expect((await create(ws, values)).status).toBe(200);
    const old = {
      month: '2026|',
      fiscal: `2026|${acme}`,
      company: `|${payer}`,
      alone: `|${payer}`,
      plain: '2026|',
      dated: '',
    };
    for (const key of keys)
      expect(await storedCounters(ws, ids[key]), key).toEqual({ [old[key]]: 2 });

    await publishOps(
      ws,
      keys.map((key) => renumber(ids[key], `x_no_${key}`, after[key])),
    );
    const now = {
      month: '2026-08|',
      fiscal: `FY2026|${acme}`,
      company: `|${acme}`,
      alone: '|',
      plain: '',
      dated: '2026|',
    };
    const listed = async () => (await list(ws)).counters.map((c) => `${c.fieldId} ${c.scope}`);
    for (const key of keys) {
      expect(await listed(), key).not.toContain(`${ids[key]} ${old[key]}`);
      const input = { fieldId: ids[key], scope: old[key], next: 900 };
      await refused(ws, () => raise(ws, input), 422, INVALID, key);
    }
    // The control: the next create counts in the new scopes, which are listed and raised.
    expect((await create(ws, values)).status).toBe(200);
    for (const key of keys) {
      expect(await storedCounters(ws, ids[key]), key).toEqual({ [old[key]]: 2, [now[key]]: 2 });
      expect(await listed(), key).toContain(`${ids[key]} ${now[key]}`);
      const raised = await raise(ws, { fieldId: ids[key], scope: now[key], next: 900 });
      expect(raised.status, key).toBe(200);
    }
  });

  it('hardening publish: a field that is no longer numbered has no counters, and goes on where it was when it is numbered again', async () => {
    const { ws, id, acme } = await space(FISCAL);
    const scope = `FY2026|${acme}`;
    expect((await raise(ws, { fieldId: id, scope, next: 41 })).status).toBe(200);
    const { autoNumber: _, ...text } = numberBody('x_no', FISCAL);
    await publishOps(ws, [{ op: 'update', id, body: text }]);
    expect(await list(ws)).toEqual({ counters: [], more: false });
    const bodies = [];
    for (const [fieldId, at] of [
      [id, scope],
      [id, ''],
      [newId(), scope],
    ] as const) {
      const input = { fieldId, scope: at, next: 900 };
      const res = await refused(ws, () => raise(ws, input), 404, undefined, at);
      bodies.push(JSON.stringify(res.data));
    }
    expect(new Set(bodies).size, 'the answer of an unknown field').toBe(1);
    // The counter of numbers already printed still holds the month of the company.
    await refused(
      ws,
      () => update(ws, acme, { fiscalYearStartMonth: 7 }),
      422,
      [['fiscalYearStartMonth', 'locked']],
      'the month',
    );
    await publishOps(ws, [renumber(id, 'x_no', FISCAL)]);
    expect(await bill(ws, { [F.company]: acme, [F.date]: DATE }, id)).toBe('ACME-2026-041');
  });
});

describe('a calendar year changed to the fiscal year', () => {
  /** Two bills by `{YYYY}`, then the pattern has `{FY}`; the company's year starts in January. */
  const switched = async () => {
    const pattern = (year: string) => ({
      pattern: `INV-{ENTITY}-${year}-{seq:6}`,
      per: 'company' as const,
      date: true,
    });
    const { ws, id, acme } = await space(pattern('{YYYY}'));
    const next = () => bill(ws, { [F.company]: acme, [F.date]: DATE }, id);
    expect([await next(), await next()]).toEqual(['INV-ACME-2026-000001', 'INV-ACME-2026-000002']);
    await publishOps(ws, [renumber(id, 'x_no', pattern('{FY}'))]);
    return { ws, id, scope: `FY2026|${acme}`, next };
  };

  it('hardening year token: the new counter starts at 1, so the next create repeats a printed number (known)', async () => {
    const { ws, scope, next } = await switched();
    // The list shows it before it happens.
    expect((await list(ws)).counters).toMatchObject([
      { scope: expect.stringContaining('FY'), nextValue: 1 },
    ]);
    expect(await next()).toBe('INV-ACME-2026-000001');
    const [counter] = await listedOf2026(ws);
    expect(counter).toMatchObject({ scope, nextValue: 2 });
  });

  it('hardening year token: raised right after the publish and before the next create, no number is repeated', async () => {
    const { ws, id, scope, next } = await switched();
    expect((await raise(ws, { fieldId: id, scope, next: 3 })).status).toBe(200);
    expect([await next(), await next()]).toEqual(['INV-ACME-2026-000003', 'INV-ACME-2026-000004']);
  });
});

describe('a company that is archived, renamed or put back', () => {
  const archive = (ws: NumberWorkspace, id: string, archived: boolean) =>
    ok(ws, ws.admin, 'money.entities.setArchived', { id, archived });

  it('hardening archived: an archived company as per: its counter is listed and can be raised, no create takes a number', async () => {
    const { ws, id, acme } = await space(FISCAL);
    const idle = await addEntity(ws, 'IDLE', { archived: true });
    const values = { [F.company]: acme, [F.date]: DATE };
    expect(await bill(ws, values, id)).toBe('ACME-2026-001');
    await archive(ws, acme, true);
    const scope = `FY2026|${acme}`;
    // One that never had a counter is not offered one; it can still be raised, as any company.
    expect((await list(ws)).counters.map((c) => [c.scope, c.sample])).toEqual([
      [scope, 'ACME-2026-002'],
    ]);
    expect((await raise(ws, { fieldId: id, scope, next: 10 })).status).toBe(200);
    const unused = { fieldId: id, scope: `FY2026|${idle}`, next: 5 };
    expect((await raise(ws, unused)).status).toBe(200);
    for (const company of [acme, idle]) {
      const make = () => create(ws, { [F.company]: company });
      await refused(ws, make, 422, [[F.company, 'archived_entity']], 'a create');
    }
    await archive(ws, acme, false);
    expect(await bill(ws, values, id)).toBe('ACME-2026-010');
  });

  it('hardening codes: two companies that swapped codes keep their own counters, so a printed number can come again', async () => {
    const { ws, id, acme } = await space(FISCAL);
    const other = await addEntity(ws, 'OTHER');
    const next = (company: string) => bill(ws, { [F.company]: company, [F.date]: DATE }, id);
    expect([await next(acme), await next(acme), await next(other)]).toEqual([
      'ACME-2026-001',
      'ACME-2026-002',
      'OTHER-2026-001',
    ]);
    // Never two companies with one code, so the swap goes over a third one.
    const taken = await update(ws, acme, { code: 'OTHER' });
    expect([taken.status, (taken.data as { data?: unknown }).data]).toEqual([
      409,
      { reason: 'code_taken' },
    ]);
    await updated(ws, acme, { code: 'SWAP' });
    await updated(ws, other, { code: 'ACME' });
    await updated(ws, acme, { code: 'OTHER' });
    const samples = async () =>
      new Map((await listedOf2026(ws)).map((c) => [c.scope, c.sample] as const));
    expect(await samples()).toEqual(
      new Map([
        [`FY2026|${acme}`, 'OTHER-2026-003'],
        [`FY2026|${other}`, 'ACME-2026-002'],
      ]),
    );
    // The number `ACME-2026-002` is printed a second time, for the other company.
    expect(await next(other)).toBe('ACME-2026-002');
    // The remedy: raise each above what was printed with the code it has now.
    const above = { fieldId: id, scope: `FY2026|${other}`, next: 100 };
    expect((await raise(ws, above)).status).toBe(200);
    expect([await next(other), await next(acme)]).toEqual(['ACME-2026-100', 'OTHER-2026-003']);
  });

  it('hardening restore: an old start month beside fiscal counters is locked, and the two ways out work', async () => {
    const { ws, id, acme } = await space(FISCAL, { month: 7, isDefault: true });
    const next = (company: string) => bill(ws, { [F.company]: company, [F.date]: DATE }, id);
    expect(await next(acme)).toBe('ACME-2027-001');
    /** What a restore of the workspace leaves: the company as it was, the counters as they are. */
    const restoredTo = (month: number) =>
      inTenant(
        ws,
        `update tenant.legal_entities set fiscal_year_start_month = $2::int where id = $1::uuid`,
        [acme, month],
      );
    await restoredTo(1);
    await refused(
      ws,
      () => update(ws, acme, { fiscalYearStartMonth: 7 }),
      422,
      [['fiscalYearStartMonth', 'locked']],
      'the month',
    );
    // Until it is put right the numbers follow the old month, in a series of their own.
    expect(await next(acme)).toBe('ACME-2026-001');
    expect(await storedCounters(ws, id)).toEqual({ [`FY2027|${acme}`]: 2, [`FY2026|${acme}`]: 2 });

    // One way out: a new company with the right month; the old one is archived.
    const made = await ok<Entity>(ws, ws.admin, 'money.entities.create', {
      code: 'ACME2',
      name: 'Acme',
      baseCurrency: 'EUR',
      fiscalYearStartMonth: 7,
    });
    await ok(ws, ws.admin, 'money.entities.setDefault', { id: made.id });
    await archive(ws, acme, true);
    expect(await next(made.id)).toBe('ACME2-2027-001');
    // The other: a restore to a moment after the month was set. The series goes on.
    await archive(ws, acme, false);
    await restoredTo(7);
    expect(await next(acme)).toBe('ACME-2027-002');
  });
});

describe('other ways in', () => {
  it('hardening stage: in the read-only billing stage the counters are listed and none is raised', async () => {
    const { ws, id, acme } = await space(FISCAL);
    const input = { fieldId: id, scope: `FY2026|${acme}`, next: 9 };
    expect((await raise(ws, input)).status).toBe(200);
    // Read-only starts 14 days after the payment was due.
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
         values ($1::uuid, now() - interval '15 days', now())
         on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
        [ws.tenantId],
      ),
    );
    // An app keeps a workspace's stage for a while, so the calls after it go through a new one.
    const later = callsOf(testApp());
    const { counters } = await later.list(ws);
    expect(counters.find((c) => c.scope === input.scope)?.nextValue).toBe(9);
    const higher = { ...input, next: 10 };
    const res = await refused(ws, () => later.raise(ws, higher), 402, undefined, 'a raise');
    expect(res.data.code).toBe('TENANT_READ_ONLY');
  });

  interface Report {
    created: number;
    failed: number;
    errors: { row: number; field: string | null; message: string }[];
  }
  const load = (ws: NumberWorkspace, rows: string[], dryRun = false) =>
    ok<Report>(ws, ws.admin, 'records.importCsv', {
      typeId: BILL,
      mode: 'create',
      dryRun,
      csv: ['x_title,x_date,x_company', ...rows, ''].join('\r\n'),
    });
  /** The number of every bill by its title. */
  const numbersOf = async (ws: NumberWorkspace, id: string) => {
    const { rows } = await ok<{ rows: Bill[] }>(ws, ws.admin, 'records.list', { typeId: BILL });
    return Object.fromEntries(rows.map((r) => [r.values[F.title], r.values[id]]));
  };

  it('hardening import: every row of a file takes its number in the scope of its own company and date', async () => {
    const { ws, id, acme } = await space(FISCAL);
    const july = await addEntity(ws, 'JULY', { month: 7 });
    await addScopes(ws, id, { [`FY2026|${acme}`]: 30 });
    const rows = [
      'a,2026-06-30,ACME',
      'b,2026-07-01,ACME',
      `c,2026-06-30,${july}`,
      'd,2026-07-01,JULY',
      'e,2027-06-30,july',
    ];
    const before = await traces(ws);
    expect(await load(ws, rows, true)).toMatchObject({ failed: 0 });
    expect(await traces(ws), 'a dry run takes no number').toEqual(before);
    expect(await load(ws, rows)).toMatchObject({ created: 5, failed: 0 });
    expect(await numbersOf(ws, id)).toEqual({
      a: 'ACME-2026-030',
      b: 'ACME-2026-031',
      c: 'JULY-2026-001',
      d: 'JULY-2027-001',
      e: 'JULY-2027-002',
    });
    expect(await storedCounters(ws, id)).toEqual({
      [`FY2026|${acme}`]: 32,
      [`FY2026|${july}`]: 2,
      [`FY2027|${july}`]: 3,
    });
  });

  it('hardening import: a row dated before the year 2 is an error of that row, and takes no number', async () => {
    const { ws, id, acme } = await space(FISCAL);
    const report = await load(ws, ['a,2026-08-01,ACME', 'b,0001-12-31,ACME', 'c,2026-08-02,ACME']);
    expect(report).toMatchObject({
      created: 2,
      failed: 1,
      errors: [{ row: 3, field: null, message: 'out_of_range' }],
    });
    expect(await numbersOf(ws, id)).toEqual({ a: 'ACME-2026-001', c: 'ACME-2026-002' });
    expect(await storedCounters(ws, id)).toEqual({ [`FY2026|${acme}`]: 3 });
    // The same day by hand is the same refusal; the first day that has a fiscal year is numbered.
    const on = (day: string) => () => create(ws, { [F.company]: acme, [F.date]: day });
    await refused(ws, on('0001-12-31'), 422, [['', 'out_of_range']], 'a create');
    expect((await on('0002-01-01')()).data.values[id]).toBe('ACME-0002-001');
  });

  it('hardening formula: a default formula of a company the creator may not write: a required one refuses the create, an optional one counts by what it gives', async () => {
    const N = { required: newId(), optional: newId() };
    const picked = newId();
    const creator = (mode: 'readonly' | 'hidden') => ({
      customize: false,
      rules: { [BILL]: { ...may, fields: { [F.company]: mode, [F.payer]: mode } } },
    });
    const ws = await numberWorkspace({
      numbers: {
        x_company_no: { id: N.required, numbering: FISCAL },
        x_payer_no: { id: N.optional, numbering: { pattern: '{seq:3}', per: 'payer' } },
      },
      roles: { readonly: creator('readonly'), hidden: creator('hidden') },
    });
    const main = await addEntity(ws, 'MAIN', { isDefault: true });
    const other = await addEntity(ws, 'OTHER');
    await addScopes(ws, N.optional, { [`|${main}`]: 100, [`|${other}`]: 500 });
    /** The body of a company field that takes the id in `x_picked`, which every creator writes. */
    const fromPicked = (key: string, more: object = {}) => ({
      typeId: BILL,
      type: 'legalEntity',
      name: { en: key },
      order: 10,
      defaultValue: { formula: 'x_picked' },
      ...more,
    });
    await publishOps(ws, [
      {
        op: 'add',
        object: {
          id: picked,
          kind: 'field',
          key: 'x_picked',
          body: { typeId: BILL, type: 'user', name: { en: 'x_picked' }, order: 5 },
        },
      },
    ]);
    await publishOps(ws, [{ op: 'update', id: F.payer, body: fromPicked('x_payer') }]);
    const send = (key: string) =>
      call<Bill & RefusalJson>(ws, ws.members[key] as NumberWorkspace['admin'], 'records.create', {
        typeId: BILL,
        values: { [F.title]: 'Bill', [F.date]: DATE, [picked]: other },
      });

    // Optional (known): the admin's formula reads the creator's value, so it chooses the series. The
    // required company beside it, which has no formula, stays the default one.
    for (const [i, key] of ['readonly', 'hidden'].entries()) {
      const made = await send(key);
      expect(made.status, JSON.stringify(made.data)).toBe(200);
      expect(await storedCounters(ws, N.optional)).toEqual({
        [`|${main}`]: 100,
        [`|${other}`]: 501 + i,
      });
      expect(await storedCounters(ws, N.required)).toEqual({ [`FY2026|${main}`]: 2 + i });
      if (key === 'hidden') {
        for (const id of [F.company, F.payer, N.required, N.optional]) {
          expect(made.data.values).not.toHaveProperty(id);
        }
      }
    }

    // Required, as every pattern with a company or fiscal year needs it: the create is refused.
    await publishOps(ws, [
      { op: 'update', id: F.company, body: fromPicked('x_company', { required: true }) },
    ]);
    for (const key of ['readonly', 'hidden']) {
      const res = await refused(ws, () => send(key), 403, undefined, key);
      expect(res.data.code).toBe('FORBIDDEN');
      expect(JSON.stringify(res.data)).not.toContain(F.company);
    }
  });

  it('hardening command: a create sent again with its commandId is the same bill with the one number', async () => {
    const { ws, id, acme } = await space(FISCAL);
    const command = { id: newId(), commandId: newId() };
    const send = () => create(ws, { [F.company]: acme }, command);
    const first = await send();
    expect(first.data.values[id], JSON.stringify(first.data)).toBe('ACME-2026-001');
    const before = await traces(ws);
    for (const again of [await send(), await send()]) expect(again).toEqual(first);
    expect(await traces(ws)).toEqual(before);
    // The control: another command takes the next number.
    expect(await bill(ws, { [F.company]: acme, [F.date]: DATE }, id)).toBe('ACME-2026-002');
  });
});
