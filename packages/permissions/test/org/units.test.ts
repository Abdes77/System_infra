// The org unit store (design part 12, 2.5 and 5.4): every refusal writes nothing, a tenant sees
// only its own units, each save is one audited change, and the closure table stays exactly the
// closure of `parent_id` through random creates and moves and through concurrent moves.
import { getTenantDb, type TenantDb, type TestTenant, WAREHOUSE_UNSET } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { ORG_DEPTH_MAX, ORG_UNIT_KINDS, type OrgUnit, type OrgUnitInput } from '../../src/index.ts';
import { listOrgUnits, OrgConflictError, saveOrgUnit } from '../../src/server/index.ts';
import { closureAdd, closureMove, parentFactsOf } from '../../src/server/org.ts';
import { actorOf, errorOf, issuesIn } from '../contract/support.ts';

const ADMIN = '018f3c00-0000-7000-8000-0000000000ad';
const actor = actorOf(ADMIN);

const unitInput = (over: Partial<OrgUnitInput> = {}): OrgUnitInput => ({
  parentId: null,
  kind: 'team',
  name: { en: 'Unit' },
  ...over,
});
const create = (db: TenantDb, over: Partial<OrgUnitInput> = {}): Promise<OrgUnit> =>
  saveOrgUnit(db, actor, unitInput(over));
/** An update of `unit` with its current version; `over` changes what it names. */
const update = (db: TenantDb, unit: OrgUnit, over: Partial<OrgUnitInput> = {}) =>
  saveOrgUnit(db, actor, { ...unit, ...over });

interface TreeState {
  parents: Map<string, string | null>;
  closure: string[];
}

/** The units and the closure rows of the tenant, read in one query. */
async function readTree(db: TenantDb): Promise<TreeState> {
  const [row] = await db.read((tx) =>
    tx.query<{ units: [string, string | null][] | null; closure: string[] | null }>(
      `select
         (select json_agg(json_build_array(id, parent_id)) from tenant.org_units
           where tenant_id = $1::uuid) as units,
         (select json_agg(ancestor_id || '>' || descendant_id || ':' || depth)
            from tenant.org_unit_closure where tenant_id = $1::uuid) as closure`,
      [tx.tenantId],
    ),
  );
  return {
    parents: new Map(row?.units ?? []),
    closure: [...(row?.closure ?? [])].sort(),
  };
}

/**
 * The closure recomputed from `parent_id` alone. Fails on a cycle or a missing parent. Answers
 * the rows (`ancestor>descendant:depth`, sorted) and the deepest level.
 */
function recompute(parents: Map<string, string | null>): { rows: string[]; maxLevel: number } {
  const rows: string[] = [];
  let maxLevel = 0;
  for (const id of parents.keys()) {
    let at: string | null = id;
    let depth = 0;
    const seen = new Set<string>();
    while (at !== null) {
      if (seen.has(at)) throw new Error(`cycle through ${at}`);
      if (!parents.has(at)) throw new Error(`unit ${id} has an unknown ancestor ${at}`);
      seen.add(at);
      rows.push(`${at}>${id}:${depth}`);
      at = parents.get(at) ?? null;
      depth += 1;
    }
    maxLevel = Math.max(maxLevel, depth);
  }
  return { rows: rows.sort(), maxLevel };
}

/** The stored closure equals the recomputation; no cycle, no level over the maximum. */
async function expectExactClosure(db: TenantDb): Promise<Map<string, string | null>> {
  const tree = await readTree(db);
  const expected = recompute(tree.parents);
  expect(tree.closure).toEqual(expected.rows);
  expect(expected.maxLevel).toBeLessThanOrEqual(ORG_DEPTH_MAX);
  return tree.parents;
}

/** A small pseudo-random generator (mulberry32), so a failing run can be repeated. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('org units and their closure', () => {
  let a: TestTenant;
  let b: TestTenant;
  let dbA: TenantDb;
  let dbB: TenantDb;
  const tenants: TestTenant[] = [];
  const admin = (text: string, params: unknown[] = []) =>
    inTenant('admin', a.target, a.tenantId, (c) => c.query(text, params));
  const trace = async () =>
    (
      await admin(`select (select count(*) from tenant.audit_log)::int as audit,
        (select count(*) from tenant.outbox)::int as outbox,
        (select count(*) from tenant.org_units)::int as units,
        (select count(*) from tenant.org_unit_closure)::int as closure,
        (select coalesce(sum(version), 0)::int from tenant.org_units) as versions`)
    )[0];
  const fresh = async (): Promise<TenantDb> => {
    const t = await createTestTenant();
    tenants.push(t);
    return getTenantDb(t.tenantId);
  };

  // Fixtures of tenant A for the refusals.
  let hq: OrgUnit;
  let plain: OrgUnit;
  let archived: OrgUnit;
  let chain: OrgUnit[];
  let pair: OrgUnit[];
  let ofB: OrgUnit;

  beforeAll(async () => {
    [a, b] = [await createTestTenant(), await createTestTenant()];
    tenants.push(a, b);
    [dbA, dbB] = [getTenantDb(a.tenantId), getTenantDb(b.tenantId)];
    hq = await create(dbA, { kind: 'branch', code: 'HQ', name: { en: 'Head office' } });
    plain = await create(dbA, { kind: 'department', name: { en: 'Plain' } });
    archived = await update(dbA, await create(dbA, { name: { en: 'Old' } }), { archived: true });
    chain = [];
    for (let level = 1; level <= ORG_DEPTH_MAX; level += 1) {
      const parentId = chain.at(-1)?.id ?? null;
      chain.push(await create(dbA, { parentId, name: { en: `Level ${level}` } }));
    }
    const top = await create(dbA, { name: { en: 'Pair top' } });
    pair = [top, await create(dbA, { parentId: top.id, name: { en: 'Pair bottom' } })];
    ofB = await create(dbB, { code: 'HQ', name: { en: 'Unit of B' } });
  });
  afterAll(async () => {
    for (const t of tenants) await purgeTenant(t.tenantId);
  });

  /** An update of the unit, as its editor would send it, with `over` changed. */
  const edit = (unit: OrgUnit | undefined, over: Partial<OrgUnitInput>): OrgUnitInput => {
    if (!unit) throw new Error('no such fixture');
    return { ...unit, ...over };
  };
  const issue = (path: string, code: string) => ({ path, code });
  const name21 = Object.fromEntries(
    Array.from('abcdefghijklmnopqrstu', (letter) => [`x${letter}`, 'Name']),
  );

  const refusals: [string, () => OrgUnitInput, { path: string; code: string }][] = [
    ['an id that is no UUID', () => edit(plain, { id: 'plain' }), issue('id', 'invalid_id')],
    [
      'an id in upper case',
      () => edit(plain, { id: plain.id.toUpperCase() }),
      issue('id', 'invalid_id'),
    ],
    [
      'a parent id that is no UUID',
      () => unitInput({ parentId: 'root' }),
      issue('parentId', 'invalid_id'),
    ],
    ['an unknown kind', () => unitInput({ kind: 'division' }), issue('kind', 'unknown_kind')],
    ['an empty name', () => unitInput({ name: {} }), issue('name', 'invalid_name')],
    ['an empty name text', () => unitInput({ name: { en: '' } }), issue('name', 'invalid_name')],
    [
      'an untrimmed name text',
      () => unitInput({ name: { en: ' Sales' } }),
      issue('name', 'invalid_name'),
    ],
    ['a blank name text', () => unitInput({ name: { en: '   ' } }), issue('name', 'invalid_name')],
    [
      'a bad language key',
      () => unitInput({ name: { EN: 'Sales' } }),
      issue('name', 'invalid_name'),
    ],
    [
      'a name text over 200 characters',
      () => unitInput({ name: { en: 'x'.repeat(201) } }),
      issue('name', 'invalid_name'),
    ],
    ['a name of 21 languages', () => unitInput({ name: name21 }), issue('name', 'invalid_name')],
    [
      'a name that is no object',
      () => unitInput({ name: ['Sales'] as unknown as Record<string, string> }),
      issue('name', 'invalid_name'),
    ],
    [
      'a name text that is no string',
      () => unitInput({ name: { en: 7 } as unknown as Record<string, string> }),
      issue('name', 'invalid_name'),
    ],
    [
      // jsonb cannot hold U+0000: refused here, not by the database.
      'a name text with a NUL character',
      () => unitInput({ name: { en: 'Sa\u0000les' } }),
      issue('name', 'invalid_name'),
    ],
    [
      'a name text with half a surrogate pair',
      () => unitInput({ name: { en: 'Sales \ud83d' } }),
      issue('name', 'invalid_name'),
    ],
    [
      'a name text with half a surrogate pair, on an update',
      () => edit(plain, { name: { en: '\udc00 Sales' } }),
      issue('name', 'invalid_name'),
    ],
    [
      'a code that starts with a dash',
      () => unitInput({ code: '-x' }),
      issue('code', 'invalid_code'),
    ],
    ['a code with a space', () => unitInput({ code: 'a b' }), issue('code', 'invalid_code')],
    [
      'a code of 41 characters',
      () => unitInput({ code: 'a'.repeat(41) }),
      issue('code', 'invalid_code'),
    ],
    ['a code another unit holds', () => unitInput({ code: 'HQ' }), issue('code', 'code_taken')],
    [
      'a code another unit holds, on an update',
      () => edit(plain, { code: 'HQ' }),
      issue('code', 'code_taken'),
    ],
    [
      'an update of a unit that does not exist',
      () => edit(plain, { id: newId() }),
      issue('id', 'unknown_org_unit'),
    ],
    [
      "an update of another tenant's unit",
      () => edit(plain, { id: ofB.id }),
      issue('id', 'unknown_org_unit'),
    ],
    [
      'a parent that does not exist',
      () => unitInput({ parentId: newId() }),
      issue('parentId', 'unknown_org_unit'),
    ],
    [
      'a parent of another tenant',
      () => unitInput({ parentId: ofB.id }),
      issue('parentId', 'unknown_org_unit'),
    ],
    [
      "a move under another tenant's unit",
      () => edit(plain, { parentId: ofB.id }),
      issue('parentId', 'unknown_org_unit'),
    ],
    [
      'a unit as its own parent',
      () => edit(plain, { parentId: plain.id }),
      issue('parentId', 'cycle'),
    ],
    [
      'a move under its own descendant',
      () => edit(chain[0], { parentId: chain[5]?.id }),
      issue('parentId', 'cycle'),
    ],
    [
      'a move under its own child',
      () => edit(pair[0], { parentId: pair[1]?.id }),
      issue('parentId', 'cycle'),
    ],
    [
      'a create below level 12',
      () => unitInput({ parentId: chain[ORG_DEPTH_MAX - 1]?.id }),
      issue('parentId', 'too_deep'),
    ],
    [
      'a move that puts the subtree below level 12',
      () => edit(pair[0], { parentId: chain[ORG_DEPTH_MAX - 2]?.id }),
      issue('parentId', 'too_deep'),
    ],
    [
      'a move of a leaf below level 12',
      () => edit(plain, { parentId: chain[ORG_DEPTH_MAX - 1]?.id }),
      issue('parentId', 'too_deep'),
    ],
    [
      'a create under an archived unit',
      () => unitInput({ parentId: archived.id }),
      issue('parentId', 'archived_org_unit'),
    ],
    [
      'a move under an archived unit',
      () => edit(plain, { parentId: archived.id }),
      issue('parentId', 'archived_org_unit'),
    ],
    [
      'an update without a version',
      () => edit(plain, { version: undefined }),
      issue('version', 'version_required'),
    ],
  ];

  it.each(refusals)('refuses %s and writes nothing', async (_name, input, expected) => {
    const before = await trace();
    const error = await errorOf(() => saveOrgUnit(dbA, actor, input()));
    expect(issuesIn(error)).toEqual([expected]);
    expect(await trace()).toEqual(before);
  });

  describe('the kind of a warehouse', () => {
    /** The settings row of `unitId` in the tenant `t`, as `inventory.warehouses.set` leaves it. */
    const setUp = (t: TestTenant, unitId: string, legalEntityId = newId()) =>
      inTenant(
        'admin',
        t.target,
        t.tenantId,
        (c) =>
          c.query(
            `insert into tenant.inventory_warehouses (tenant_id, org_unit_id, legal_entity_id)
             values ($1::uuid, $2::uuid, $3::uuid)`,
            [t.tenantId, unitId, legalEntityId],
          ),
        true,
      );

    it('is kept once it is set up, beside the other issues; the rest still changes', async () => {
      const unit = await create(dbA, { kind: 'warehouse', code: 'STOCK-1' });
      const parent = await create(dbA);
      const taken = await create(dbA, { code: 'STOCK-2' });
      await setUp(a, unit.id);
      const before = await trace();
      for (const kind of ORG_UNIT_KINDS.filter((k) => k !== 'warehouse')) {
        const refused = await errorOf(() => update(dbA, unit, { kind }));
        expect(issuesIn(refused), kind).toEqual([{ path: 'kind', code: 'warehouse_in_use' }]);
      }
      const both = await errorOf(() =>
        update(dbA, unit, { kind: 'branch', code: taken.code, parentId: unit.id }),
      );
      expect(issuesIn(both)).toEqual([
        { path: 'kind', code: 'warehouse_in_use' },
        { path: 'code', code: 'code_taken' },
        { path: 'parentId', code: 'cycle' },
      ]);
      expect(await trace()).toEqual(before);

      const over = {
        name: { en: 'Renamed' },
        code: 'STOCK-3',
        parentId: parent.id,
        archived: true,
      };
      const changed = await update(dbA, unit, over);
      expect(changed).toEqual({ ...unit, ...over, version: 2 });
      // Archived it keeps its kind too.
      const still = await errorOf(() => update(dbA, changed, { kind: 'team', archived: false }));
      expect(issuesIn(still)).toEqual([{ path: 'kind', code: 'warehouse_in_use' }]);
    });

    it('changes freely while it is not set up, whatever another tenant holds', async () => {
      const unit = await create(dbA, { kind: 'warehouse' });
      // Another warehouse of the tenant, and a row of tenant B that names this very id.
      await setUp(a, (await create(dbA, { kind: 'warehouse' })).id);
      await setUp(b, unit.id);
      const branch = await update(dbA, unit, { kind: 'branch' });
      expect(branch).toEqual({ ...unit, kind: 'branch', version: 2 });
      const back = await update(dbA, branch, { kind: 'warehouse' });
      expect(back).toMatchObject({ kind: 'warehouse', version: 3 });
    });

    it('changes freely when a tenant restore took its settings away and left the empty row', async () => {
      const unit = await create(dbA, { kind: 'warehouse' });
      await setUp(a, unit.id, WAREHOUSE_UNSET);
      const branch = await update(dbA, unit, { kind: 'branch' });
      expect(branch).toEqual({ ...unit, kind: 'branch', version: 2 });
    });

    it('binds only a warehouse: a unit of another kind with a row from before still changes', async () => {
      const unit = await create(dbA, { kind: 'branch' });
      await setUp(a, unit.id);
      const renamed = await update(dbA, unit, { name: { en: 'Old row' } });
      expect(renamed).toEqual({ ...unit, name: { en: 'Old row' }, version: 2 });
      const team = await update(dbA, renamed, { kind: 'team' });
      // Set back to a warehouse, it keeps that kind again.
      const back = await update(dbA, team, { kind: 'warehouse' });
      expect(back).toMatchObject({ kind: 'warehouse', version: 4 });
      const refused = await errorOf(() => update(dbA, back, { kind: 'branch' }));
      expect(issuesIn(refused)).toEqual([{ path: 'kind', code: 'warehouse_in_use' }]);
    });
  });

  it('counts archived units against the limit, and creates below it', async () => {
    const before = await trace();
    const units = Number(before?.units);
    const archivedCount = (await listOrgUnits(dbA)).filter((u) => u.archived).length;
    expect(archivedCount).toBeGreaterThan(0);
    const error = await errorOf(() =>
      saveOrgUnit(dbA, actor, unitInput(), { limits: { 'org.unitsMax': units } }),
    );
    expect(issuesIn(error)).toEqual([{ path: 'id', code: 'out_of_range' }]);
    expect(await trace()).toEqual(before);
    const made = await saveOrgUnit(dbA, actor, unitInput({ name: { en: 'Last one' } }), {
      limits: { 'org.unitsMax': units + 1 },
    });
    expect(made.version).toBe(1);
  });

  it('refuses a stale version with OrgConflictError and writes nothing', async () => {
    const unit = await create(dbA, { name: { en: 'Versioned' } });
    const renamed = await update(dbA, unit, { name: { en: 'Versioned 2' } });
    expect(renamed.version).toBe(2);
    const before = await trace();
    const error = await errorOf(() => update(dbA, unit, { name: { en: 'Lost update' } }));
    expect(error).toBeInstanceOf(OrgConflictError);
    expect(error).toMatchObject({ code: 'CONFLICT', reason: 'stale_version' });
    expect(await trace()).toEqual(before);
  });

  it('maps a code taken in a race (unique index 23505) to code_taken', async () => {
    // Its own tenant: the unit written past the store has no closure row.
    const t = await createTestTenant();
    tenants.push(t);
    const db = getTenantDb(t.tenantId);
    const count = async () =>
      (
        await inTenant('admin', t.target, t.tenantId, (c) =>
          c.query(`select (select count(*) from tenant.audit_log)::int as audit,
            (select count(*) from tenant.outbox)::int as outbox,
            (select count(*) from tenant.org_units)::int as units`),
        )
      )[0];
    let pending: Promise<unknown> = Promise.resolve();
    await inTenant(
      'client',
      t.target,
      t.tenantId,
      async (c) => {
        // An uncommitted unit holds the code: the store's own check cannot see it, and its insert
        // waits on the unique index until this transaction commits.
        await c.query(
          `insert into tenant.org_units (tenant_id, id, kind, code, name)
           values ($1::uuid, $2::uuid, 'team', 'RACE', '{"en":"Race"}'::jsonb)`,
          [t.tenantId, newId()],
        );
        pending = errorOf(() => create(db, { code: 'RACE', name: { en: 'Racer' } }));
        // Commit only once the store's insert waits on this transaction, so the refusal comes
        // from the unique index (23505), not from the store's own check.
        const waiting = async () =>
          (
            await c.query(
              `select exists (select 1 from pg_locks w join pg_locks h
                 on h.locktype = 'transactionid' and h.transactionid = w.transactionid
                 and h.granted and h.pid = pg_backend_pid()
                where w.locktype = 'transactionid' and not w.granted) as waiting`,
            )
          )[0]?.waiting === true;
        const until = Date.now() + 10_000;
        while (!(await waiting())) {
          if (Date.now() > until) throw new Error('the store never waited on the unique index');
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        return null;
      },
      true,
    );
    expect(issuesIn(await pending)).toEqual([{ path: 'code', code: 'code_taken' }]);
    expect(await count()).toEqual({ audit: 0, outbox: 0, units: 1 });
  });

  it("a tenant lists only its own units; another tenant's unit is unknown to it", async () => {
    const listA = await listOrgUnits(dbA);
    const listB = await listOrgUnits(dbB);
    expect(listB).toEqual([ofB]);
    expect(listA.map((u) => u.id)).not.toContain(ofB.id);
    expect(listA.map((u) => u.id)).toEqual(
      expect.arrayContaining([hq.id, plain.id, archived.id, ...chain.map((u) => u.id)]),
    );
    expect(listA.find((u) => u.id === archived.id)).toMatchObject({ archived: true });
    // Same code in two tenants is no conflict.
    expect(hq.code).toBe(ofB.code);
  });

  it('each save is one change: audit { before, after } and the org_unit.changed event', async () => {
    const parent = await create(dbA, { kind: 'branch', name: { en: 'North' } });
    const made = await create(dbA, { code: 'SALES', name: { en: 'Sales' } });
    expect(made).toEqual({
      id: made.id,
      parentId: null,
      kind: 'team',
      code: 'SALES',
      name: { en: 'Sales' },
      archived: false,
      version: 1,
    });
    const renamed = await update(dbA, made, { name: { en: 'Sales', de: 'Vertrieb' } });
    const moved = await update(dbA, renamed, { parentId: parent.id });
    const closed = await update(dbA, moved, { archived: true });
    const reopened = await update(dbA, closed, { archived: false });
    expect(reopened).toEqual({
      ...made,
      parentId: parent.id,
      name: { en: 'Sales', de: 'Vertrieb' },
      version: 5,
    });
    expect(await listOrgUnits(dbA)).toContainEqual(reopened);

    const audit = await admin(
      `select action, object_kind, actor_user_id::text as actor, detail::text
       from tenant.audit_log where object_kind = 'org_unit' and object_id = $1 order by at, id`,
      [made.id],
    );
    const row = { object_kind: 'org_unit', actor: ADMIN };
    expect(audit.map((r) => ({ ...r, detail: JSON.parse(String(r.detail)) }))).toEqual([
      { ...row, action: 'org_unit.create', detail: { before: null, after: made } },
      { ...row, action: 'org_unit.update', detail: { before: made, after: renamed } },
      { ...row, action: 'org_unit.update', detail: { before: renamed, after: moved } },
      { ...row, action: 'org_unit.update', detail: { before: moved, after: closed } },
      { ...row, action: 'org_unit.update', detail: { before: closed, after: reopened } },
    ]);
    expect(closed.archived).toBe(true);
    const events = await admin(
      `select topic, payload::text from tenant.outbox where payload->>'orgUnitId' = $1
       order by created_at, id`,
      [made.id],
    );
    expect(events.map((r) => ({ ...r, payload: JSON.parse(String(r.payload)) }))).toEqual(
      Array.from({ length: 5 }, () => ({
        topic: 'org_unit.changed',
        payload: { orgUnitId: made.id },
      })),
    );
    // Archiving changes no closure row; the closure of tenant A is exact throughout.
    await expectExactClosure(dbA);
  });

  it('keeps the closure exact through 500 random creates and moves', {
    timeout: 30_000,
  }, async () => {
    const SEED = 0x12b502;
    const OPERATIONS = 500;
    const random = mulberry32(SEED);
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
    const db = await fresh();
    const model = new Map<string, OrgUnit>();
    const outcomes: Record<string, number> = {};

    const levelOf = (id: string): number => {
      let level = 0;
      for (let at: string | null = id; at !== null; at = model.get(at)?.parentId ?? null) {
        level += 1;
      }
      return level;
    };
    const subtreeOf = (id: string): string[] =>
      [...model.keys()].filter((other) => {
        for (let at: string | null = other; at !== null; at = model.get(at)?.parentId ?? null) {
          if (at === id) return true;
        }
        return false;
      });
    const deepest = (): string =>
      [...model.keys()].reduce((best, id) => (levelOf(id) > levelOf(best) ? id : best));

    for (let i = 0; i < OPERATIONS; i += 1) {
      try {
        const ids = [...model.keys()];
        let input: OrgUnitInput;
        let expected: string | null = null;
        if (ids.length < 2 || random() < 0.45) {
          const roll = random();
          const parentId =
            ids.length === 0 || roll < 0.15 ? null : roll < 0.35 ? deepest() : pick(ids);
          if (parentId !== null && levelOf(parentId) + 1 > ORG_DEPTH_MAX) expected = 'too_deep';
          input = unitInput({
            parentId,
            kind: pick(ORG_UNIT_KINDS),
            name: { en: `Unit ${i}` },
          });
        } else {
          const unit = model.get(pick(ids)) as OrgUnit;
          const roll = random();
          const others = ids.filter((id) => id !== unit.id);
          const parentId = roll < 0.1 ? null : roll < 0.25 ? deepest() : pick(others);
          const subtree = subtreeOf(unit.id);
          const height = Math.max(...subtree.map((id) => levelOf(id))) - levelOf(unit.id);
          if (parentId !== null && parentId !== unit.parentId) {
            if (subtree.includes(parentId)) expected = 'cycle';
            else if (levelOf(parentId) + 1 + height > ORG_DEPTH_MAX) expected = 'too_deep';
          }
          input = { ...unit, parentId };
        }
        const outcome = await saveOrgUnit(db, actor, input).then(
          (unit) => unit,
          (error: unknown) => error,
        );
        if (expected === null) {
          expect(outcome).toMatchObject({ parentId: input.parentId });
          const unit = outcome as OrgUnit;
          model.set(unit.id, unit);
        } else {
          expect(issuesIn(outcome)).toEqual([{ path: 'parentId', code: expected }]);
        }
        const key = `${input.id ? 'move' : 'create'} ${expected ?? 'ok'}`;
        outcomes[key] = (outcomes[key] ?? 0) + 1;

        // One query per operation: the stored tree and closure against the recomputation.
        const parents = await expectExactClosure(db);
        expect(parents).toEqual(new Map([...model.values()].map((u) => [u.id, u.parentId])));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`closure property failed: seed ${SEED}, operation ${i}: ${message}`, {
          cause: error,
        });
      }
    }
    // The run exercised every path: creates and moves, accepted and refused.
    for (const key of ['create ok', 'create too_deep', 'move ok', 'move cycle', 'move too_deep']) {
      expect(outcomes[key], `${key} in ${JSON.stringify(outcomes)}`).toBeGreaterThan(0);
    }
  });

  it('reads each set of closure rows once per statement, whatever plan the planner picks', async () => {
    // With few rows per tenant in the table's statistics the planner expects one row where a
    // tenant has thousands, and a nested loop over the closure then costs the square of the
    // tenant's rows. Here the join methods that avoid it are switched off: every scan of the
    // closure in the statements of a save must still run at most once.
    const t = await createTestTenant();
    tenants.push(t);
    const db = getTenantDb(t.tenantId);
    const root = await create(db, { name: { en: 'Root' } });
    const path = [root];
    for (let level = 2; level <= 5; level += 1) {
      path.push(await create(db, { parentId: path.at(-1)?.id ?? null, name: { en: `L${level}` } }));
    }
    const moved = await create(db, { parentId: root.id, name: { en: 'Moved' } });
    for (let n = 0; n < 30; n += 1) {
      const leaf = await create(db, { parentId: moved.id, name: { en: `Leaf ${n}` } });
      if (n < 3) await create(db, { parentId: leaf.id, name: { en: `Below ${n}` } });
    }
    const target = path[3] as OrgUnit;
    type Plan = Record<string, unknown> & { Plans?: Plan[] };
    const scans: { node: string; loops: number }[] = [];
    const walk = (plan: Plan): void => {
      if (plan['Relation Name'] === 'org_unit_closure' && plan['Node Type'] !== 'ModifyTable') {
        scans.push({ node: String(plan['Node Type']), loops: Number(plan['Actual Loops']) });
      }
      for (const child of plan.Plans ?? []) walk(child);
    };
    const facts = await inTenant('client', t.target, t.tenantId, async (c) => {
      for (const setting of ['hashjoin', 'mergejoin', 'material', 'seqscan', 'bitmapscan']) {
        await c.query(`select set_config('enable_${setting}', 'off', true)`);
      }
      const explaining = {
        tenantId: t.tenantId,
        query: async <R>(text: string, params?: readonly unknown[]): Promise<R[]> => {
          const [row] = await c.query<{ 'QUERY PLAN': { Plan: Plan }[] }>(
            `explain (analyze, format json) ${text}`,
            params,
          );
          const plan = row?.['QUERY PLAN'][0]?.Plan;
          if (!plan) throw new Error(`no plan for ${text}`);
          walk(plan);
          return [{}] as R[];
        },
      };
      // The checks before a move under a deeper unit, the move, a move to the root, a new unit.
      await parentFactsOf(explaining, moved.id, target.id);
      await closureMove(explaining, moved.id, target.id);
      await closureMove(explaining, moved.id, null);
      await closureAdd(explaining, newId(), moved.id);
      const runner = { tenantId: t.tenantId, query: c.query.bind(c) };
      return parentFactsOf(runner, moved.id, target.id);
    });
    expect(scans.length).toBeGreaterThanOrEqual(10);
    expect(scans.filter((scan) => scan.loops > 1)).toEqual([]);
    // Read back in the same transaction: the subtree of 34 units and one new unit hangs at the
    // root again, and the target is still on level 4.
    expect(facts).toEqual({ archived: false, in_subtree: false, height: 2, level: 4 });
  });

  it('two concurrent moves of A under B and B under A: one is refused as a cycle', async () => {
    const db = await fresh();
    for (let round = 0; round < 5; round += 1) {
      const unitA = await create(db, { name: { en: `A ${round}` } });
      const unitB = await create(db, { name: { en: `B ${round}` } });
      const outcomes = await Promise.all([
        update(db, unitA, { parentId: unitB.id }).then(
          (u) => u,
          (e: unknown) => e,
        ),
        update(db, unitB, { parentId: unitA.id }).then(
          (u) => u,
          (e: unknown) => e,
        ),
      ]);
      const refused = outcomes.filter((o) => !(typeof o === 'object' && o && 'version' in o));
      const saved = outcomes.filter((o) => typeof o === 'object' && o && 'version' in o);
      expect(refused.map(issuesIn)).toEqual([[{ path: 'parentId', code: 'cycle' }]]);
      expect(saved).toHaveLength(1);
      await expectExactClosure(db);
    }
  });

  const settled = <T>(run: Promise<T>): Promise<T | Error> =>
    run.then(
      (value) => value,
      (error: unknown) => (error instanceof Error ? error : new Error(String(error))),
    );
  const refusedIn = (outcomes: unknown[]): Error[] =>
    outcomes.filter((o): o is Error => o instanceof Error);

  it('accepts a name with a whole surrogate pair', async () => {
    const made = await create(dbA, { name: { en: 'Sales \ud83d\ude80' } });
    expect(made.name).toEqual({ en: 'Sales \ud83d\ude80' });
  });

  it('two concurrent moves, each allowed alone but together too deep: one is refused', async () => {
    const db = await fresh();
    const half = ORG_DEPTH_MAX / 2;
    const chainOf = async (length: number, label: string): Promise<OrgUnit[]> => {
      const units: OrgUnit[] = [];
      for (let level = 1; level <= length; level += 1) {
        const parentId = units.at(-1)?.id ?? null;
        units.push(await create(db, { parentId, name: { en: `${label} ${level}` } }));
      }
      return units;
    };
    for (let round = 0; round < 3; round += 1) {
      // X under the last unit of Y puts X's last unit on level 12. Y under Z moves every unit of
      // Y one level down. Either is allowed; after one, the other would reach level 13.
      const x = await chainOf(half, `X${round}`);
      const y = await chainOf(half, `Y${round}`);
      const [z] = await chainOf(1, `Z${round}`);
      const outcomes = await Promise.all([
        settled(update(db, x[0] as OrgUnit, { parentId: y.at(-1)?.id ?? null })),
        settled(update(db, y[0] as OrgUnit, { parentId: z?.id ?? null })),
      ]);
      expect(refusedIn(outcomes).map(issuesIn)).toEqual([[{ path: 'parentId', code: 'too_deep' }]]);
      await expectExactClosure(db);
    }
  });

  it('concurrent creates at the limit: exactly one more unit is made', async () => {
    const db = await fresh();
    for (let round = 1; round <= 3; round += 1) {
      const outcomes = await Promise.all(
        Array.from({ length: 6 }, (_unused, n) =>
          settled(
            saveOrgUnit(db, actor, unitInput({ name: { en: `Unit ${round}.${n}` } }), {
              limits: { 'org.unitsMax': round },
            }),
          ),
        ),
      );
      expect(refusedIn(outcomes).map(issuesIn)).toEqual(
        Array.from({ length: 5 }, () => [{ path: 'id', code: 'out_of_range' }]),
      );
      expect(await listOrgUnits(db)).toHaveLength(round);
    }
  });

  it('two concurrent saves of one unit with the same version: one is a conflict', async () => {
    const db = await fresh();
    for (let round = 0; round < 5; round += 1) {
      const unit = await create(db, { name: { en: `Shared ${round}` } });
      const outcomes = await Promise.all([
        settled(update(db, unit, { name: { en: `First ${round}` } })),
        settled(update(db, unit, { name: { en: `Second ${round}` } })),
      ]);
      const refused = refusedIn(outcomes);
      expect(refused).toHaveLength(1);
      expect(refused[0]).toBeInstanceOf(OrgConflictError);
      const stored = (await listOrgUnits(db)).find((u) => u.id === unit.id);
      expect(stored?.version).toBe(2);
      expect(outcomes).toContainEqual(stored);
    }
  });
});
