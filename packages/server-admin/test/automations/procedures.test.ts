// `automations.*` through the staff API (TSI1S10, autobuild/archive/TSI1/steps/TSI1-contract.md section F): who
// may call what, the six reads, the three writes with every refusal, ten calls at once, and what a
// tenant's next run does after a change. In a platform database of its own: `list` answers every
// automation there is, and the switch for all would change the runs of other tests. The tenants of
// the round trip lie in the run's tenant database.
import {
  type AutomationDetail,
  type AutomationEvent,
  type AutomationSummary,
  type AutomationSwitch,
  type AutomationVersionHead,
  STAFF_ROLES,
} from '@erp/api-contract-admin';
import type { AutomationDef } from '@erp/automations';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { AUTOMATION_DEFINITIONS, contentSha256 } from '@erp/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  registerAutomation,
  resetAutomationsForTests,
  withVersion,
} from '../../../server/src/automations/index.ts';
import { insertEvent } from '../../src/automations/store.ts';
import { setAutomationDefinitionsForTests } from '../../src/procedures/automations.ts';
import { deleteTenant } from '../../src/procedures/delete.ts';
import { type AdminTestApp, adminTestApp } from '../../src/testing.ts';
import {
  createScratchPlatform,
  SCRATCH_TIMEOUT_MS,
  type ScratchPlatform,
} from '../staff-roles/scratch.ts';
import {
  auditOf,
  build,
  FIVE,
  newKey,
  ownConnection,
  put,
  query,
  rowOf,
  setState,
  textInUse,
  tick,
  ticks,
  versionOf,
  versionsOf,
  write,
} from './support.ts';

const STAFF = newId();
const STAFF_NAME = 'Ada Lind';
const ZERO = '00000000-0000-0000-0000-000000000000';
const READER = 'automations-reader';
const ROLES: Record<string, readonly string[]> = {
  owner: STAFF_ROLES.owner,
  support: STAFF_ROLES.support,
  [READER]: ['automations.read'],
};

let scratch: ScratchPlatform;
let owner: AdminTestApp;

const appOf = (roleKey: string | null): AdminTestApp =>
  adminTestApp({
    session: roleKey === null ? null : { staffId: STAFF, roleKey, secondFactor: true },
    rolePermissions: (key) => ROLES[key] ?? [],
  });

beforeAll(async () => {
  scratch = createScratchPlatform('automationapi');
  useScratch();
  await withConn('migrator', 'platform', (c) =>
    c.query(`insert into staff."user" (id, name, email, role_key) values ($1, $2, $3, 'owner')`, [
      STAFF,
      STAFF_NAME,
      'ada@staff.test',
    ]),
  );
}, SCRATCH_TIMEOUT_MS);
function useScratch(): void {
  for (const [name, url] of Object.entries(scratch.env)) {
    if (name.includes('_PLATFORM_')) vi.stubEnv(name, url);
  }
}
beforeEach(() => {
  useScratch();
  owner = appOf('owner');
});
afterEach(() => {
  setAutomationDefinitionsForTests(null);
  resetAutomationsForTests();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  // Their rows in the shared tenant database: no platform row there leads to them.
  for (const tenantId of tenants) await purgeTenant(tenantId);
  scratch?.drop();
}, SCRATCH_TIMEOUT_MS);

const tenants: string[] = [];
async function newTenant(status: 'active' | 'closed' = 'active'): Promise<string> {
  const { tenantId } = await createTestTenant({ status });
  tenants.push(tenantId);
  return tenantId;
}

// ---------- calls ----------

const call = (name: string, input?: unknown) => owner.call(`automations.${name}`, input);
/** The output of a call that must succeed. */
async function ok<T>(name: string, input?: unknown): Promise<T> {
  const { status, data } = await call(name, input);
  expect(status, `${name}: ${JSON.stringify(data)}`).toBe(200);
  return data as T;
}
const NOT_FOUND = { status: 404, code: 'NOT_FOUND', data: undefined };
const conflict = (reason: string) => ({ status: 409, code: 'CONFLICT', data: { reason } });
const invalid = (...issues: [path: string, code: string][]) => ({
  status: 422,
  code: 'VALIDATION',
  data: { issues: issues.map(([path, code]) => ({ path, code })) },
});
const answerOf = ({ status, data }: { status: number; data: unknown }) => {
  const body = data as { code?: string; data?: unknown };
  return { status, code: body.code, data: body.data };
};
/** Everything a write may touch, with one audit row for each. */
const written = async () =>
  JSON.stringify([
    await query('select * from platform.automations order by key'),
    await query('select * from platform.automation_versions order by key, number'),
    await query('select * from platform.automation_switches order by scope, key, tenant_id'),
    await query('select id from platform.automation_events order by id'),
    await query('select id from platform.staff_audit order by id'),
  ]);
/** What a refused call answers; nothing is written, no audit row either. */
async function refused(name: string, input: unknown) {
  const before = await written();
  const answer = answerOf(await call(name, input));
  expect(await written(), `${name} ${JSON.stringify(answer)}`).toBe(before);
  return answer;
}

// ---------- automations ----------

/** "This build" has these automations. */
const deployed = (...defs: AutomationDef[]) => setAutomationDefinitionsForTests(defs);

/** A key whose base `A` is version 1 and in use; this build has it. */
async function started() {
  const key = newKey();
  const a = build(key, 'A');
  await tick(a, 0);
  deployed(a);
  return { key, a };
}
/** With versions 2 (`S`, in use) and 3 (`T`, only written) of staff. */
async function changed() {
  const { key, a } = await started();
  await write(key, { prompt: 'S' });
  await write(key, { prompt: 'T' });
  await put(key, 2);
  return { key, a };
}
const get = (key: string, number?: number) =>
  ok<AutomationDetail>('get', { key, ...(number === undefined ? {} : { number }) });
const revOf = async (key: string) => (await rowOf(key)).rev;
const back = async (key: string, number: number, over: object = {}) => ({
  key,
  number,
  rev: await revOf(key),
  reason: 'It was better',
  ...over,
});
const putBack = async (key: string, number: number, over: object = {}) =>
  ok<{ key: string; inUse: number; previous: number | null; rev: number }>(
    'putBack',
    await back(key, number, over),
  );
const eventsOf = async (key: string) =>
  (await ok<{ items: AutomationEvent[] }>('events', { key })).items;
const switchRows = (tenantId: string) =>
  query('select * from platform.automation_switches where tenant_id = $1::uuid', [tenantId]);

const MALFORMED = ['', 'knowledge', 'Knowledge.extract', 'a\u0000.b', `a.${'x'.repeat(59)}`];
const OFF = { freeze: false, base: false, rev: 0, setBy: null, setByName: null, at: null };
const ISO = expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);

describe('who may call what', () => {
  const READS: [string, unknown][] = [
    ['list', undefined],
    ['tenantSwitches', { tenantId: newId() }],
    ['get', { key: 'nobody.knows' }],
    ['versions', { key: 'nobody.knows' }],
    ['differences', { key: 'nobody.knows', number: 1 }],
    ['events', {}],
  ];
  const WRITES: [string, unknown][] = [
    ['write', { key: 'nobody.knows', basedOn: 1, content: {} }],
    ['putBack', { key: 'nobody.knows', number: 1, rev: 0, reason: 'to see who may' }],
    ['switch', { scope: 'automation', key: 'nobody.knows', base: true, rev: 0 }],
  ];
  const rows = async () =>
    (
      await scratch.admin.query(
        `select 1 from platform.staff_audit union all select 1 from platform.automation_switches
          union all select 1 from platform.automation_events`,
      )
    ).length;

  it.each<[string | null, number, number]>([
    ['owner', 0, 0],
    [READER, 0, 403],
    ['support', 403, 403],
    [null, 401, 401],
  ])('%s: the reads answer %i, the writes %i (0: passes the gate)', async (role, read, write) => {
    const app = appOf(role);
    const before = await rows();
    for (const [calls, refusal] of [
      [READS, read],
      [WRITES, write],
    ] as const) {
      for (const [name, input] of calls) {
        const { status, data } = await app.call(`automations.${name}`, input);
        // Past the gate: an answer, or that there is no such thing.
        if (refusal === 0) expect([200, 404], `${name}: ${JSON.stringify(data)}`).toContain(status);
        else expect(status, name).toBe(refusal);
      }
    }
    expect(await rows()).toBe(before);
  });
});

describe('list', () => {
  it('works when the tick has never run: what this build has, not registered', async () => {
    const [def] = AUTOMATION_DEFINITIONS;
    expect(await ok('list')).toEqual({
      all: OFF,
      items: [
        {
          key: def?.key,
          inCode: true,
          registered: false,
          inUse: null,
          previous: null,
          isBase: false,
          freeze: false,
          base: false,
          switch: OFF,
          replacedAt: null,
          rev: 0,
          lastEvent: null,
        },
      ],
    });
  });

  it('names what is in use, the one before, the last event and who did it', async () => {
    const { key, a } = await started();
    const other = build(newKey(), 'never seen');
    deployed(a, other);
    const read = async (k: string) => {
      const { items } = await ok<{ items: AutomationSummary[] }>('list');
      const keys = items.map((i) => i.key);
      expect(keys).toEqual([...keys].sort());
      expect(new Set(keys).size).toBe(keys.length);
      return items.find((i) => i.key === k);
    };
    expect(await read(key)).toMatchObject({
      inCode: true,
      registered: true,
      inUse: { number: 1, origin: 'code', state: 'in_use', setAside: false, createdByName: null },
      previous: null,
      isBase: true,
      replacedAt: ISO,
      rev: 1,
      lastEvent: { event: 'registered', number: 1, staffName: null },
    });
    const { number } = await ok<{ number: number }>('write', {
      key,
      basedOn: 1,
      content: { prompt: 'S' },
    });
    await put(key, number);
    await putBack(key, 1);
    await putBack(key, number);
    expect(await read(key)).toMatchObject({
      inUse: { number: 2, origin: 'staff', createdBy: STAFF, createdByName: STAFF_NAME },
      previous: { number: 1, setAside: true },
      isBase: false,
      rev: 4,
      lastEvent: { event: 'put_back', number: 2, at: ISO, staffName: STAFF_NAME },
    });
    // Not registered, yet its switch and what happened to it are there.
    await ok('switch', { scope: 'automation', key: other.key, freeze: true, rev: 0 });
    expect(await read(other.key)).toMatchObject({
      registered: false,
      inUse: null,
      freeze: true,
      base: false,
      switch: { freeze: true, base: false, rev: 1, setBy: STAFF, setByName: STAFF_NAME, at: ISO },
      lastEvent: { event: 'switched', number: null, staffName: STAFF_NAME },
    });
    // Another build brought it: it can be read, not written.
    deployed(other);
    expect(await read(key)).toMatchObject({ inCode: false, registered: true, isBase: false });
    expect(await get(key)).toMatchObject({
      unit: null,
      parts: [],
      acts: [],
      version: { number: 2, content: { prompt: 'S' } },
    });
    expect(await refused('write', { key, basedOn: 1, content: { prompt: 'U' } })).toEqual(
      conflict('other_format'),
    );
    expect(await refused('putBack', await back(key, 1))).toEqual(conflict('other_format'));
  });
});

describe('get', () => {
  it('answers the definition and one version: the one asked for, in use, or the newest', async () => {
    const { key, a } = await changed();
    const inUse = await get(key);
    expect(inUse).toMatchObject({
      key,
      unit: 'case',
      parts: a.parts,
      figures: a.figures,
      limits: [],
      acts: ['store'],
      tenantsSwitched: 0,
    });
    expect(inUse.version).toEqual({
      number: 2,
      origin: 'staff',
      state: 'in_use',
      setAside: false,
      parent: 1,
      format: 1,
      sha256: contentSha256({ prompt: 'S' }),
      createdBy: null,
      createdByName: null,
      createdAt: ISO,
      content: { prompt: 'S' },
    });
    expect((await get(key, 3)).version).toMatchObject({ number: 3, content: { prompt: 'T' } });
    const resting = newKey();
    await query('insert into platform.automations (key) values ($1)', [resting]);
    deployed(build(resting, 'A'));
    expect((await get(resting)).version).toBeNull();
    await write(resting, { prompt: 'one' });
    await write(resting, { prompt: 'two' });
    expect((await get(resting)).version?.number).toBe(2);
  });

  it('answers the product’s own definition, with all its limits and figures', async () => {
    setAutomationDefinitionsForTests(null);
    const [def] = AUTOMATION_DEFINITIONS;
    const { parts, limits, figures, acts, unit } = await get(def?.key as string);
    expect({ parts, limits, figures, acts, unit }).toEqual({
      parts: def?.parts,
      limits: def?.limits,
      figures: def?.figures,
      acts: def?.acts,
      unit: def?.unit,
    });
  });

  it('counts the tenants whose switch is on, for this automation or for all', async () => {
    const { key } = await started();
    const [one, two, three, off] = await Promise.all([1, 2, 3, 4].map(() => newTenant()));
    const other = newKey();
    await query('insert into platform.automations (key) values ($1)', [other]);
    for (const input of [
      { tenantId: one, key, base: true },
      { tenantId: one, freeze: true },
      { tenantId: two, freeze: true },
      { tenantId: three, key: other, base: true },
      { tenantId: off, key, base: false },
    ]) {
      await ok('switch', { scope: 'tenant', rev: 0, ...input });
    }
    expect((await get(key)).tenantsSwitched).toBe(2);
    await ok('switch', { scope: 'tenant', tenantId: two, freeze: false, rev: 1 });
    expect((await get(key)).tenantsSwitched).toBe(1);
  });

  it.each(['get', 'versions', 'events'])(
    '%s: an unknown key is NOT_FOUND, a malformed one is refused',
    async (name) => {
      expect(await refused(name, { key: newKey() })).toEqual(NOT_FOUND);
      for (const key of MALFORMED) {
        expect(await refused(name, { key })).toEqual(invalid(['key', 'invalid_key']));
      }
    },
  );

  it('an unknown version is NOT_FOUND', async () => {
    const { key } = await started();
    expect(await refused('get', { key, number: 9 })).toEqual(NOT_FOUND);
    expect(await refused('differences', { key, number: 9 })).toEqual(NOT_FOUND);
    expect(await refused('differences', { key, number: 1, against: 9 })).toEqual(NOT_FOUND);
  });
});

describe('the pages', () => {
  type Page<T> = { items: T[]; nextCursor: string | null };
  /** Every page of `limit`; `between` runs after the first one. */
  async function walk<T>(name: string, input: object, limit: number, between = async () => {}) {
    const found: T[] = [];
    let cursor: string | null = null;
    do {
      const page: Page<T> = await ok(name, { ...input, limit, ...(cursor ? { cursor } : {}) });
      expect(page.items.length).toBeLessThanOrEqual(limit);
      if (found.length === 0) await between();
      found.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor !== null);
    return found;
  }

  it('versions: newest first, without a gap or a double, also while one is written', async () => {
    const { key } = await started();
    for (let n = 2; n <= 7; n += 1) await write(key, { prompt: `text ${n}` });
    for (const limit of [1, 2, 3, 6, 7, 100]) {
      const found = await walk<AutomationVersionHead>('versions', { key }, limit);
      expect(
        found.map((v) => v.number),
        `limit ${limit}`,
      ).toEqual([7, 6, 5, 4, 3, 2, 1]);
    }
    const during = await walk<AutomationVersionHead>('versions', { key }, 3, async () => {
      await write(key, { prompt: 'text 8' });
    });
    expect(during.map((v) => v.number)).toEqual([7, 6, 5, 4, 3, 2, 1]);
    expect(during[0]).not.toHaveProperty('content');
    expect((await ok<Page<unknown>>('versions', { key })).nextCursor).toBeNull();
    const newest = await ok<Page<AutomationVersionHead>>('versions', { key, limit: 1 });
    expect(newest.items[0]?.number).toBe(8);
  });

  it('events: newest first, also many of one moment, by key and by version', async () => {
    const { key } = await started();
    const other = newKey();
    // One transaction, so all of them have the same time.
    await scratch.admin.transaction(async (tx) => {
      for (let n = 1; n <= 7; n += 1) {
        await insertEvent(tx, { key, number: (n % 2) + 1, event: 'code_ready' });
        await insertEvent(tx, { key: other, event: 'code_ready' });
      }
    });
    const stored = await query<{ id: string }>(
      'select id::text as id from platform.automation_events where key = $1 order by at desc, id desc',
      [key],
    );
    expect(stored).toHaveLength(8);
    for (const limit of [1, 3, 4, 8, 100]) {
      const found = await walk<AutomationEvent>('events', { key }, limit);
      expect(
        found.map((e) => e.id),
        `limit ${limit}`,
      ).toEqual(stored.map((e) => e.id));
    }
    const second = await walk<AutomationEvent>('events', { key, number: 2 }, 2);
    expect(second).toHaveLength(4);
    expect(second.every((e) => e.number === 2 && e.key === key)).toBe(true);
    const all = await walk<AutomationEvent>('events', {}, 5);
    const count = await query('select 1 from platform.automation_events');
    expect(new Set(all.map((e) => e.id)).size).toBe(count.length);
    expect(all).toHaveLength(count.length);
  });

  it('a cursor that is not ours and a number without a key are refused', async () => {
    const { key } = await started();
    const cursor = (value: unknown) =>
      Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
    const at = '2026-12-24T08:00:00.000000Z';
    for (const bad of [
      '',
      'x',
      cursor(null),
      cursor({ n: 0 }),
      cursor({ n: 2 ** 31 }),
      cursor([1]),
    ])
      expect(await refused('versions', { key, cursor: bad })).toEqual(
        invalid(['cursor', 'invalid_cursor']),
      );
    for (const bad of [
      '',
      cursor({ n: 1 }),
      cursor({ c: at, i: 'x' }),
      cursor({ c: 'x', i: STAFF }),
    ])
      expect(await refused('events', { cursor: bad })).toEqual(
        invalid(['cursor', 'invalid_cursor']),
      );
    expect(await refused('events', { number: 1 })).toEqual(invalid(['number', 'needs_key']));
  });
});

describe('differences', () => {
  it('against the version in use, or another one, part by part', async () => {
    const { key } = await changed();
    expect(await ok('differences', { key, number: 3 })).toEqual({
      number: 3,
      against: 2,
      comparable: true,
      changes: [{ part: 'prompt', before: 'S', after: 'T' }],
    });
    expect(await ok('differences', { key, number: 1, against: 3 })).toMatchObject({
      against: 3,
      changes: [{ part: 'prompt', before: 'T', after: 'A' }],
    });
    expect(await ok('differences', { key, number: 2 })).toMatchObject({
      comparable: true,
      changes: [],
    });
  });

  it('versions of different formats, or with other parts, are not comparable', async () => {
    const { key } = await started();
    await write(key, { prompt: 'S', tone: 'kind' }, { format: 2 });
    await write(key, { prompt: 'S', tone: 'kind' });
    for (const number of [2, 3]) {
      expect(await ok('differences', { key, number })).toEqual({
        number,
        against: 1,
        comparable: false,
        changes: [],
      });
    }
  });
});

describe('write', () => {
  const VERSION = { number: 2, origin: 'staff', state: 'written', parent: 1, setAside: false };

  it('stores a version that is not in use, with an event and an audit row without the text', async () => {
    const { key } = await started();
    const input = { key, basedOn: 1, content: { prompt: 'secret words' } };
    const answer = await ok<object>('write', input);
    expect(answer).toEqual({
      ...VERSION,
      format: 1,
      sha256: contentSha256(input.content),
      createdBy: STAFF,
      createdByName: null,
      createdAt: ISO,
      existed: false,
    });
    expect(await rowOf(key)).toMatchObject({ in_use: 1, previous: null, rev: 1 });
    expect((await eventsOf(key))[0]).toEqual({
      id: expect.any(String),
      key,
      number: 2,
      from: null,
      event: 'written',
      code: null,
      reason: null,
      scope: null,
      staffId: STAFF,
      staffName: STAFF_NAME,
      at: ISO,
    });
    // Again: the row that is there, no second event, and still an audit row of the call.
    expect(await ok('write', input)).toEqual({ ...answer, existed: true });
    expect(await eventsOf(key)).toHaveLength(2);
    const audit = (await auditOf(key)).slice(1);
    expect(audit).toMatchObject([
      {
        staff_id: STAFF,
        action: 'automations.write',
        detail: { input: { key, basedOn: 1, content: '[redacted]' }, number: 2, existed: false },
      },
      { action: 'automations.write', detail: { number: 2, existed: true } },
    ]);
    expect(JSON.stringify(audit)).not.toContain('secret');
  });

  it('the text of the code answers the version of the code', async () => {
    const { key } = await started();
    expect(await ok('write', { key, basedOn: 1, content: { prompt: 'A' } })).toMatchObject({
      number: 1,
      origin: 'code',
      state: 'in_use',
      existed: true,
    });
  });

  it('refuses what the kernel refuses, with the part and the code, never the text', async () => {
    const { key } = await started();
    const input = (content: object) => ({ key, basedOn: 1, content });
    for (const [content, ...issues] of [
      [{}, ['content.prompt', 'missing_part']],
      [{ prompt: 7 }, ['content.prompt', 'wrong_kind']],
      [{ prompt: 'x'.repeat(201) }, ['content.prompt', 'too_long']],
      [{ prompt: 'a\u0000b' }, ['content.prompt', 'invisible']],
      [{ prompt: 'a\ud800b' }, ['content.prompt', 'invisible']],
      [{ prompt: 'x', extra: 'y' }, ['content.extra', 'unknown_part']],
      [
        { prompt: 'see www.example.com or write to a@b.example' },
        ['content.prompt', 'link'],
        ['content.prompt', 'email'],
      ],
      [{ prompt: 'x'.repeat(70_000) }, ['content', 'too_large'], ['content.prompt', 'too_long']],
    ] as [object, ...[string, string][]][]) {
      expect(await refused('write', input(content))).toEqual(invalid(...issues));
    }
  });

  it('refuses an unknown key, one that is not registered, and an unknown version', async () => {
    const { key } = await started();
    const content = { prompt: 'S' };
    const next = build(newKey(), 'A');
    deployed(build(key, 'A'), next);
    for (const unknown of [newKey(), next.key]) {
      expect(await refused('write', { key: unknown, basedOn: 1, content })).toEqual(NOT_FOUND);
    }
    for (const malformed of MALFORMED) {
      expect(await refused('write', { key: malformed, basedOn: 1, content })).toEqual(
        invalid(['key', 'invalid_key']),
      );
    }
    expect(await refused('write', { key, basedOn: 2, content })).toEqual(
      invalid(['basedOn', 'unknown_version']),
    );
  });

  it('ten at once: one content is one version and one event, ten contents are ten', async () => {
    const { key } = await started();
    const ten = (text: (i: number) => string) =>
      Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          ok<{ number: number; existed: boolean }>('write', {
            key,
            basedOn: 1,
            content: { prompt: text(i) },
          }),
        ),
      );
    const same = await ten(() => 'S');
    expect(same.filter((v) => !v.existed)).toHaveLength(1);
    expect(new Set(same.map((v) => v.number))).toEqual(new Set([2]));
    expect(await eventsOf(key)).toHaveLength(2);
    expect(await auditOf(key)).toHaveLength(11);
    const different = await ten((i) => `text ${i}`);
    expect(different.map((v) => v.number).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 10 }, (_, i) => i + 3),
    );
    expect(await eventsOf(key)).toHaveLength(12);
  });
});

describe('putBack', () => {
  it('puts a kept version in use, with its reason in the event and the audit row', async () => {
    const { key } = await changed();
    const answer = await putBack(key, 1, { reason: '  Prices were missing \u0000 ' });
    expect(answer).toEqual({ key, inUse: 1, previous: 2, rev: 3 });
    expect(await rowOf(key)).toMatchObject({ in_use: 1, previous: 2, rev: 3 });
    expect(await versionOf(key, 1)).toMatchObject({ state: 'in_use', set_aside: false });
    expect(await versionOf(key, 2)).toMatchObject({ state: 'kept', set_aside: false });
    expect((await eventsOf(key))[0]).toMatchObject({
      event: 'put_back',
      number: 1,
      from: 2,
      reason: 'Prices were missing',
      staffId: STAFF,
      staffName: STAFF_NAME,
    });
    const audit = (await auditOf(key)).slice(1);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      staff_id: STAFF,
      action: 'automations.putBack',
      detail: { from: 2, to: 1, reason: 'Prices were missing' },
    });
  });

  it('refuses what it must, and nothing is written', async () => {
    const { key } = await changed();
    const ask = async (number: number, over: object = {}) =>
      refused('putBack', await back(key, number, over));
    expect(await ask(9)).toEqual(NOT_FOUND);
    expect(await refused('putBack', { ...(await back(key, 1)), key: newKey() })).toEqual(NOT_FOUND);
    expect(await refused('putBack', { ...(await back(key, 1)), key: 'x' })).toEqual(
      invalid(['key', 'invalid_key']),
    );
    for (const rev of [0, 1, 3]) expect(await ask(1, { rev })).toEqual(conflict('stale'));
    expect(await ask(2)).toEqual(conflict('already_in_use'));
    for (const [reason, code] of [
      ['', 'required'],
      ['  \u0000 ', 'required'],
      [' no ', 'too_short'],
      ['x'.repeat(501), 'too_long'],
    ] as const) {
      expect(await ask(1, { reason })).toEqual(invalid(['reason', code]));
    }
    for (const state of [
      'written',
      'checking',
      'refused',
      'ready',
      'trial',
      'no_better',
      'undecided',
      'waits_for_staff',
    ]) {
      await setState(key, 3, state);
      expect(await ask(3), state).toEqual(conflict('not_used_before'));
      expect(await ask(3, { confirm: true }), state).toEqual(conflict('not_used_before'));
    }
    await setState(key, 3, 'returned');
    expect(await ask(3)).toEqual(conflict('needs_confirm'));
    expect(await ask(3, { confirm: false })).toEqual(conflict('needs_confirm'));
  });

  it('a returned version comes back when that is confirmed', async () => {
    const { key } = await changed();
    await setState(key, 1, 'returned');
    expect(await putBack(key, 1, { confirm: true })).toMatchObject({ inUse: 1 });
    expect((await versionOf(key, 1)).state).toBe('in_use');
  });

  it('refuses another format, and a content that today’s check refuses', async () => {
    const { key, a } = await changed();
    deployed(build(key, 'A', { format: 2, samePartsAsOne: true }));
    expect(await refused('putBack', await back(key, 1))).toEqual(conflict('other_format'));
    deployed({ ...a, parts: [{ key: 'prompt', purpose: 'x', kind: 'text', maxChars: 0 }] });
    expect(await refused('putBack', await back(key, 1))).toEqual(conflict('other_format'));
    deployed(a);
    await putBack(key, 1);
  });

  it('takes reasons of 3 and of 500 characters, of any script', async () => {
    const { key } = await changed();
    await putBack(key, 1, { reason: 'bad' });
    const long = '\u0001'.repeat(100) + '語'.repeat(400);
    await putBack(key, 2, { reason: long });
    expect((await eventsOf(key))[0]?.reason).toBe(long);
  });

  it('ten at once: one wins, nine are stale', async () => {
    const { key } = await changed();
    await setState(key, 3, 'kept');
    const inputs = await Promise.all(
      Array.from({ length: 10 }, (_, i) => back(key, i % 2 === 0 ? 1 : 3)),
    );
    const answers = await Promise.all(inputs.map((input) => call('putBack', input)));
    expect(answers.filter((a) => a.status === 200)).toHaveLength(1);
    for (const a of answers.filter((x) => x.status !== 200)) {
      expect(answerOf(a)).toEqual(conflict('stale'));
    }
    expect(await revOf(key)).toBe(3);
    expect((await eventsOf(key)).filter((e) => e.event === 'put_back')).toHaveLength(1);
    expect(await auditOf(key)).toHaveLength(2);
  });

  it('staff and the tick at once: one move wins, and staff never lose to a later tick', async () => {
    const won = { staff: 0, tick: 0 };
    for (let round = 0; round < 12; round += 1) {
      const key = newKey();
      await tick(build(key, 'A'), 0);
      const b = build(key, 'B');
      await ticks(b, 1000, 1000 + FIVE);
      const c = build(key, 'C');
      deployed(c);
      await tick(c, 2000);
      const input = await back(key, 1);
      // C would come into use with this tick.
      const [answer] = await Promise.all([
        round % 2 === 0
          ? call('putBack', input)
          : new Promise((go) => setTimeout(go, round / 2)).then(() => call('putBack', input)),
        tick(c, 2000 + FIVE),
      ]);
      expect(await revOf(key)).toBe(3);
      await ticks(c, 2030 + FIVE, 2030 + 2 * FIVE);
      expect(await revOf(key)).toBe(3);
      if (answer.status === 200) {
        won.staff += 1;
        expect(await textInUse(key)).toBe('A');
      } else {
        won.tick += 1;
        expect(answerOf(answer)).toEqual(conflict('stale'));
        expect(await textInUse(key)).toBe('C');
      }
    }
    expect(won.staff + won.tick).toBe(12);
  });
});

describe('switch and tenantSwitches', () => {
  type Tenant = {
    tenant: { id: string; name: string };
    items: (AutomationSwitch & { key: string })[];
  };

  it('a tenant without a row: one switch for all and one for every key of `list`, `rev` 0', async () => {
    const { key, a } = await started();
    const next = build(newKey(), 'A');
    deployed(a, next);
    const tenantId = await newTenant();
    const { items } = await ok<{ items: AutomationSummary[] }>('list');
    const answer = await ok<Tenant>('tenantSwitches', { tenantId });
    expect(answer.tenant).toEqual({ id: tenantId, name: expect.stringMatching(/^Test /) });
    expect(answer.items.map((i) => i.key)).toEqual(['', ...items.map((i) => i.key)]);
    for (const { key: _, ...item } of answer.items) expect(item).toEqual(OFF);
    // Each can be used with what was answered, also the one that is not registered yet.
    for (const at of ['', key, next.key]) {
      const rev = answer.items.find((i) => i.key === at)?.rev;
      await ok('switch', { scope: 'tenant', tenantId, key: at, base: true, rev });
    }
    const after = await ok<Tenant>('tenantSwitches', { tenantId });
    const on = { freeze: false, base: true, rev: 1, setBy: STAFF, setByName: STAFF_NAME, at: ISO };
    for (const item of after.items) {
      expect(item).toEqual({
        key: item.key,
        ...(['', key, next.key].includes(item.key) ? on : OFF),
      });
    }
    // Of this tenant only.
    const other = await ok<Tenant>('tenantSwitches', { tenantId: await newTenant() });
    expect(other.items.every((i) => !i.base && i.rev === 0)).toBe(true);
  });

  it('changes what is named and keeps the rest; the answer carries the id, not the name', async () => {
    const { key } = await started();
    const set = (over: object) => ok('switch', { scope: 'automation', key, ...over });
    expect(await set({ base: true, rev: 0 })).toEqual({
      freeze: false,
      base: true,
      rev: 1,
      setBy: STAFF,
      setByName: null,
      at: ISO,
    });
    expect(await set({ freeze: true, rev: 1 })).toMatchObject({ freeze: true, base: true, rev: 2 });
    expect(await set({ freeze: false, base: false, rev: 2 })).toMatchObject({
      freeze: false,
      base: false,
      rev: 3,
    });
    const events = (await eventsOf(key)).filter((e) => e.event === 'switched');
    expect(events).toHaveLength(3);
    expect(events[0]).toMatchObject({ scope: 'automation', number: null, staffName: STAFF_NAME });
    expect((await auditOf(key)).slice(1)).toHaveLength(3);
  });

  it('the event never names the tenant, the audit row does', async () => {
    const { key } = await started();
    const tenantId = await newTenant();
    const auditRows = () =>
      query<{ target: string; detail: Record<string, unknown> }>(
        `select target, detail from platform.staff_audit
          where detail -> 'input' ->> 'tenantId' = $1 order by id`,
        [tenantId],
      );
    await ok('switch', { scope: 'tenant', tenantId, key, base: true, rev: 0 });
    await ok('switch', { scope: 'tenant', tenantId, freeze: true, rev: 0 });
    expect(await auditRows()).toMatchObject([
      { target: `automation:${key}`, detail: { scope: 'tenant', tenantId, base: true } },
      { target: 'automations', detail: { scope: 'tenant', tenantId, freeze: true, base: false } },
    ]);
    const events = await query<{ key: string; detail: unknown }>(
      `select key, detail from platform.automation_events
        where event = 'switched' order by at desc, id desc limit 2`,
    );
    expect(events).toEqual([
      { key: '', detail: { scope: 'tenant', freeze: true, base: false } },
      { key, detail: { scope: 'tenant', freeze: false, base: true } },
    ]);
    const all = await query('select * from platform.automation_events');
    expect(JSON.stringify(all)).not.toContain(tenantId);
  });

  it('takes exactly the fields of its scope', async () => {
    const { key } = await started();
    const tenantId = await newTenant();
    const ask = (input: object) => refused('switch', { base: true, rev: 0, ...input });
    expect(await ask({ scope: 'all', key })).toEqual(invalid(['key', 'not_allowed']));
    expect(await ask({ scope: 'all', key: '' })).toEqual(invalid(['key', 'not_allowed']));
    expect(await ask({ scope: 'all', tenantId })).toEqual(invalid(['tenantId', 'not_allowed']));
    expect(await ask({ scope: 'automation' })).toEqual(invalid(['key', 'required']));
    expect(await ask({ scope: 'automation', key, tenantId })).toEqual(
      invalid(['tenantId', 'not_allowed']),
    );
    expect(await ask({ scope: 'tenant', key })).toEqual(invalid(['tenantId', 'required']));
    expect(await ask({ scope: 'tenant', tenantId: 'x' })).toEqual(
      invalid(['tenantId', 'invalid_id']),
    );
    expect(await refused('switch', { scope: 'automation', key, rev: 0 })).toEqual(
      invalid(['freeze', 'required']),
    );
    expect(await refused('tenantSwitches', { tenantId: 'x' })).toEqual(
      invalid(['tenantId', 'invalid_id']),
    );
  });

  it('a mistyped key, an unknown tenant and a closed one are NOT_FOUND', async () => {
    const { key } = await started();
    const tenantId = await newTenant();
    const closed = await newTenant('closed');
    const ask = (input: object) => refused('switch', { base: true, rev: 0, ...input });
    for (const wrong of [`${key}x`, newKey()]) {
      expect(await ask({ scope: 'automation', key: wrong })).toEqual(NOT_FOUND);
      expect(await ask({ scope: 'tenant', tenantId, key: wrong })).toEqual(NOT_FOUND);
    }
    for (const malformed of MALFORMED) {
      expect(await ask({ scope: 'automation', key: malformed })).toEqual(
        invalid(['key', 'invalid_key']),
      );
    }
    for (const nobody of [newId(), ZERO, closed]) {
      expect(await ask({ scope: 'tenant', tenantId: nobody, key })).toEqual(NOT_FOUND);
      expect(await refused('tenantSwitches', { tenantId: nobody })).toEqual(NOT_FOUND);
    }
    // In the table and in no code of this build: the emergency switch works.
    deployed();
    await ok('switch', { scope: 'automation', key, base: true, rev: 0 });
  });

  it('a wrong `rev` is stale, with a row and without one', async () => {
    const { key } = await started();
    const ask = (rev: number) => refused('switch', { scope: 'automation', key, base: true, rev });
    expect(await ask(1)).toEqual(conflict('stale'));
    await ok('switch', { scope: 'automation', key, base: true, rev: 0 });
    expect(await ask(0)).toEqual(conflict('stale'));
    expect(await ask(2)).toEqual(conflict('stale'));
  });

  it('ten at once: one wins, nine are stale, for the first row and for a later change', async () => {
    const { key } = await started();
    const tenantId = await newTenant();
    for (const target of [
      { scope: 'automation', key },
      { scope: 'tenant', tenantId, key },
    ]) {
      for (const rev of [0, 1]) {
        const answers = await Promise.all(
          Array.from({ length: 10 }, (_, i) =>
            call('switch', { ...target, freeze: i % 2 === 0, base: true, rev }),
          ),
        );
        const won = answers.filter((a) => a.status === 200);
        expect(won).toHaveLength(1);
        expect(won[0]?.data).toMatchObject({ rev: rev + 1 });
        for (const a of answers.filter((x) => x.status !== 200)) {
          expect(answerOf(a)).toEqual(conflict('stale'));
        }
      }
    }
    expect((await eventsOf(key)).filter((e) => e.event === 'switched')).toHaveLength(4);
    expect(await auditOf(key)).toHaveLength(5);
  });

  it('leaves the tick’s own switch alone, and starts from a row only the tick wrote', async () => {
    const { key } = await started();
    const tenantId = await newTenant();
    await query(
      `insert into platform.automation_switches
         (scope, key, tenant_id, auto_base_for, auto_base_until)
       values ('tenant', $1, $2::uuid, 1, '2026-12-24T10:00:00Z')`,
      [key, tenantId],
    );
    const input = { scope: 'tenant', tenantId, key, freeze: true };
    expect(await ok('switch', { ...input, rev: 0 })).toMatchObject({ base: false, rev: 1 });
    expect(await switchRows(tenantId)).toMatchObject([
      {
        freeze: true,
        base: false,
        auto_base_for: 1,
        auto_base_until: new Date('2026-12-24T10:00:00Z'),
      },
    ]);
  });

  it('does not wait for a tick that holds the automation', async () => {
    const { key } = await started();
    await ownConnection((db) =>
      db.transaction(async (tx) => {
        await tx.query('select 1 from platform.automations where key = $1 for update', [key]);
        await ok('switch', { scope: 'automation', key, base: true, rev: 0 });
      }),
    );
    expect(await eventsOf(key)).toHaveLength(2);
  });

  it('takes the tenant’s row before its switches, so its deletion never locks up with it', async () => {
    const { key } = await started();
    const tenantId = await newTenant();
    const input = { scope: 'tenant', tenantId, key, base: true };
    await ok('switch', { ...input, rev: 0 });
    let answer: ReturnType<typeof call> | undefined;
    await ownConnection((db) =>
      db.transaction(async (tx) => {
        await tx.query('select 1 from platform.tenants where id = $1::uuid for update', [tenantId]);
        answer = call('switch', { ...input, rev: 1 });
        const waiting = () =>
          query(
            `select 1 from pg_stat_activity where datname = current_database()
              and wait_event_type = 'Lock' and query like '%platform.tenants%for update%'`,
          );
        await vi.waitFor(async () => expect(await waiting()).toHaveLength(1), { timeout: 4_000 });
        // As the deletion does next: were the switch's row taken first, this would be a deadlock.
        await tx.query('delete from platform.automation_switches where tenant_id = $1::uuid', [
          tenantId,
        ]);
        await tx.query(`update platform.tenants set status = 'closed' where id = $1::uuid`, [
          tenantId,
        ]);
      }),
    );
    expect(answerOf(await (answer as ReturnType<typeof call>))).toEqual(NOT_FOUND);
    expect(await switchRows(tenantId)).toEqual([]);
  });

  it('a deletion of the tenant and a switch at once end one after the other', async () => {
    const { key } = await started();
    for (let round = 0; round < 5; round += 1) {
      const tenantId = await newTenant();
      const [, ...answers] = await Promise.all([
        deleteTenant(tenantId, undefined, { cancelSubscriptions: false }),
        call('switch', { scope: 'tenant', tenantId, key, base: true, rev: 0 }),
        call('switch', { scope: 'tenant', tenantId, freeze: true, rev: 0 }),
      ]);
      for (const { status, data } of answers) {
        expect([200, 404], JSON.stringify(data)).toContain(status);
      }
      expect(await switchRows(tenantId)).toEqual([]);
    }
  });
});

describe('a round trip with the engine', () => {
  let one: string;
  let two: string;
  beforeAll(async () => {
    useScratch();
    one = await newTenant();
    two = await newTenant();
  });

  /** The next run of a tenant in a process that has the build `def`: its version and its text. */
  async function run(def: AutomationDef, tenantId = one): Promise<[number, unknown]> {
    resetAutomationsForTests();
    registerAutomation(def, { results: async () => [] });
    return withVersion(
      { tenantId, key: def.key, unit: newId(), signal: new AbortController().signal },
      async (v) => {
        await commitChange(getTenantDb(tenantId), {
          actor: { userId: null, staffId: null, requestId: 'test' },
          action: 'test.automation',
          object: { kind: 'test', id: 'x' },
          authorize: async () => {},
          validate: async () => {},
          apply: (tx) => v.noteRun(tx, { ok: true }),
          audit: () => ({}),
          events: () => [{ topic: 'test.automation', payload: {} }],
        });
        return [v.number, v.content.prompt] as [number, unknown];
      },
    );
  }
  /** Ten ticks of a build, two minutes apart; answers the texts that were in use. */
  async function tenTicks(def: AutomationDef, from: number): Promise<unknown[]> {
    const seen = new Set<unknown>();
    for (let i = 0; i < 10; i += 1) {
      await tick(def, from + i * 120);
      seen.add(await textInUse(def.key));
    }
    return [...seen];
  }

  it('what is written does not run; what is put back runs at once', async () => {
    const { key, a } = await started();
    expect(await run(a)).toEqual([1, 'A']);
    await ok('write', { key, basedOn: 1, content: { prompt: 'S' } });
    expect(await run(a)).toEqual([1, 'A']);
    await put(key, 2);
    expect(await run(a)).toEqual([2, 'S']);
    await putBack(key, 1);
    expect(await run(a)).toEqual([1, 'A']);
    await putBack(key, 2);
    expect(await run(a)).toEqual([2, 'S']);
    const units = await getTenantDb(one).read((tx) =>
      tx.query<{ number: number; runs: number }>(
        `select number, sum(runs)::int as runs from tenant.automation_units
          where tenant_id = $1::uuid and key = $2 group by number order by number`,
        [tx.tenantId, key],
      ),
    );
    expect(units).toEqual([
      { number: 1, runs: 3 },
      { number: 2, runs: 2 },
    ]);
  });

  it('the switch `base` holds from the next run on, for whom it names and nobody else', async () => {
    const first = await changed();
    const second = await changed();
    const builds = [first.a, second.a];
    deployed(...builds);
    /** Tenant one and two with the first automation, then with the second: does the base run? */
    const base = async () => {
      const found: boolean[] = [];
      for (const def of builds) {
        for (const tenantId of [one, two]) {
          const [number, text] = await run(def, tenantId);
          expect([
            [0, 'A'],
            [2, 'S'],
          ]).toContainEqual([number, text]);
          found.push(number === 0);
        }
      }
      return found;
    };
    const none = [false, false, false, false];
    expect(await base()).toEqual(none);
    for (const [target, expected] of [
      [{ scope: 'tenant', tenantId: one, key: first.key }, [true, false, false, false]],
      [{ scope: 'tenant', tenantId: one }, [true, false, true, false]],
      [{ scope: 'automation', key: first.key }, [true, true, false, false]],
      [{ scope: 'all' }, [true, true, true, true]],
    ] as const) {
      await ok('switch', { ...target, base: true, rev: 0 });
      expect(await base(), JSON.stringify(target)).toEqual(expected);
      await ok('switch', { ...target, base: false, rev: 1 });
      expect(await base(), JSON.stringify(target)).toEqual(none);
    }
    await ok('switch', { scope: 'all', freeze: true, rev: 2 });
    const { all, items } = await ok<{ all: AutomationSwitch; items: AutomationSummary[] }>('list');
    expect(all).toMatchObject({ freeze: true, base: false, rev: 3, setByName: STAFF_NAME });
    expect(items.every((i) => i.freeze)).toBe(true);
    expect(items.find((i) => i.key === first.key)).toMatchObject({
      base: false,
      switch: { freeze: false, rev: 2 },
    });
    await ok('switch', { scope: 'all', freeze: false, rev: 3 });
  });

  it('put back over a version of the code: ten ticks do not move it, and runs follow it', async () => {
    const { key } = await started();
    const b = build(key, 'B');
    await ticks(b, 1000, 1000 + FIVE);
    deployed(b);
    expect(await run(b)).toEqual([2, 'B']);
    await putBack(key, 1);
    expect(await versionOf(key, 2)).toMatchObject({ state: 'kept', set_aside: true });
    expect(await run(b)).toEqual([1, 'A']);
    expect(await tenTicks(b, 2000)).toEqual(['A']);
    expect(await run(b)).toEqual([1, 'A']);
    // The mark goes when it comes into use again.
    await putBack(key, 2);
    expect((await versionOf(key, 2)).set_aside).toBe(false);
    expect(await run(b)).toEqual([2, 'B']);
  });

  it('put back over a base whose row staff wrote first: the same', async () => {
    const { key } = await started();
    await ok('write', { key, basedOn: 1, content: { prompt: 'S' } });
    const s = build(key, 'S');
    await ticks(s, 1000, 1000 + FIVE);
    deployed(s);
    expect(await run(s)).toEqual([2, 'S']);
    await putBack(key, 1);
    expect(await run(s)).toEqual([1, 'A']);
    expect(await tenTicks(s, 2000)).toEqual(['A']);
    expect(await run(s)).toEqual([1, 'A']);
  });

  /** Staff's S is in use over the code's A while the base B of a new build waits. */
  it.each<[string, (b: AutomationDef, a: AutomationDef) => Promise<unknown>]>([
    [
      'seen by a tick, this build has it',
      async (b) => {
        await tick(b, 1000);
        deployed(b);
      },
    ],
    [
      'seen by a tick of another build, not in this one',
      async (b, a) => {
        await tick(b, 1000);
        deployed(a);
      },
    ],
    [
      'made a version once, and last seen was another build',
      async (b, a) => {
        await tick(b, 1000);
        await tick(a, 1030);
        deployed(b);
      },
    ],
    ['brought by this build, seen by no tick yet', async (b) => deployed(b)],
    [
      'written by staff before it was deployed',
      async (b) => {
        await ok('write', { key: b.key, basedOn: 1, content: b.base });
        deployed(b);
      },
    ],
  ])('a base that waits does not undo a put-back: %s', async (_, wait) => {
    const { key, a } = await started();
    await ok('write', { key, basedOn: 1, content: { prompt: 'S' } });
    await put(key, 2);
    const b = build(key, 'B');
    await wait(b, a);
    await putBack(key, 1);
    expect(await versionsOf(key)).toMatchObject([
      { number: 1, state: 'in_use', set_aside: false },
      { number: 2, state: 'kept', set_aside: false },
      { number: 3, state: 'ready', set_aside: true, content: { prompt: 'B' } },
    ]);
    expect(await run(b)).toEqual([1, 'A']);
    expect(await tenTicks(b, 2000)).toEqual(['A']);
    expect(await run(b)).toEqual([1, 'A']);
    expect((await eventsOf(key)).filter((e) => e.event === 'code_ready').length).toBeLessThan(2);
    // Staff can still choose it: it was deployed.
    deployed(b);
    await putBack(key, 3);
    expect(await run(b)).toEqual([3, 'B']);
    expect(await tenTicks(b, 5000)).toEqual(['B']);
    // And a base deployed later comes into use as always.
    const c = build(key, 'C');
    await ticks(c, 8000, 8000 + FIVE);
    expect(await run(c)).toEqual([4, 'C']);
  });

  it('a base deployed after a put-back comes into use though the one that waited stays out', async () => {
    const { key } = await started();
    await write(key, { prompt: 'S' });
    await put(key, 2);
    const b = build(key, 'B');
    await tick(b, 1000);
    deployed(b);
    await putBack(key, 1);
    await ticks(build(key, 'C'), 2000, 2000 + FIVE);
    expect(await textInUse(key)).toBe('C');
  });

  it('a text of staff put back leaves the waiting base as it is, and stays', async () => {
    const { key } = await changed();
    await putBack(key, 1);
    const b = build(key, 'B');
    await tick(b, 1000);
    deployed(b);
    await putBack(key, 2);
    expect(await versionOf(key, 4)).toMatchObject({ state: 'ready', set_aside: false });
    expect(await tenTicks(b, 1030)).toEqual(['S']);
    expect(await refused('putBack', await back(key, 4))).toEqual(conflict('not_used_before'));
  });

  it('finds the base the last tick saw among many versions', async () => {
    const { key, a } = await started();
    await write(key, { prompt: 'S' });
    await put(key, 2);
    await tick(build(key, 'B'), 1000);
    for (let i = 0; i < 120; i += 1) await write(key, { prompt: `text ${i}` });
    deployed(a);
    await putBack(key, 1);
    expect(await versionOf(key, 3)).toMatchObject({ content: { prompt: 'B' }, set_aside: true });
    expect((await versionsOf(key)).filter((v) => v.set_aside)).toHaveLength(1);
  });
});
