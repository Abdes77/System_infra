// The rollback that refuses (Q48.805; configuration.md §7.15; design part 48, D2): no version is gone
// back to while a module or a pack that would leave, or be lowered, has data there is no place for.
// In both stores, with the same answers.
import { commitChange, type TenantDb, type TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { insertRawRecord, recordTablesOf } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { countStatements } from '../../../server/test/support/statements.ts';
import type { ConfigDoc, LayerManifest, Pin, RawLayer } from '../../src/contract.ts';
import { effectiveConfig, toSchemaView } from '../../src/index.ts';
import {
  commitVersion,
  getPublished,
  LAYER_COUNT_MAX,
  type LayerData,
  LayerHasDataError,
  leavingLayersWithData,
  listVersions,
  rollback,
} from '../../src/server/index.ts';
import {
  conflict,
  invalid,
  purgeTenants,
  refuses,
  staffActor,
  type Tenant,
  tenantWith,
  traceOf,
} from '../contract/helpers.ts';
import {
  changed,
  emptyBase,
  objectOf,
  ownSamples,
  packLayer,
  pinOf,
  publishLayer,
} from './publish.ts';

const EMPTY: ConfigDoc = { schemaVersion: 2, objects: [] };
const tail = newId().replaceAll('-', '').slice(-10);
const { alpha, beta, pack } = ownSamples();
if (!pack.pack) throw new Error('no pack');
// biome-ignore lint/suspicious/noExplicitAny: a test reaches into any JSON to change it.
const manifestOf = (raw: RawLayer) => raw.manifest as any;
const objectsOf = (raw: RawLayer): object[] => (raw.doc as ConfigDoc).objects;

const typeObject = (id: string, key: string) => ({
  ...{ id, kind: 'record_type', key, rev: 1 },
  body: { name: { en: key }, pluralName: { en: key }, storage: 'json' },
});
const fieldObject = (id: string, key: string, typeId: string, type = 'text') => ({
  ...{ id, kind: 'field', key, rev: 1 },
  body: { typeId, type, name: { en: key }, order: 10 },
});

/** A module of its own with the type `typeId`, which has one text field. */
function moduleOf(key: string, rank: number, typeId: string, fieldId: string): RawLayer {
  const templateId = newId();
  const name = { en: `Module ${key}` };
  return {
    ...{ templateId, version: 1, kind: 'module', key: `${key}_${tail}`, pack: null },
    doc: {
      schemaVersion: 2,
      objects: [typeObject(typeId, key), fieldObject(fieldId, `${key}_text`, typeId)] as never,
    },
    manifest: {
      ...(alpha.manifest as LayerManifest),
      ...{ id: templateId, key: `${key}_${tail}`, name, rank, requires: {}, roles: [], when: {} },
      ...{ types: { [typeId]: 'thing' }, options: {}, extensible: {}, tables: [], words: false },
    },
  };
}

const [start, laterBase] = (() => {
  const base = emptyBase();
  const typeId = newId();
  const later = changed(base, 2, (copy) => {
    objectsOf(copy).push(typeObject(typeId, 'base_thing'));
  });
  return [base, later];
})();
const BASE_THING = objectOf(laterBase, 'base_thing').id as string;

const [THING, THING_TEXT, NEW_TYPE, NEW_FIELD] = [newId(), newId(), newId(), newId()];
const plain = moduleOf('plain', 20, THING, THING_TEXT);
/** The next version of `plain`: one more type, one more field on the type it had. */
const plain2 = changed(plain, 2, (copy) => {
  objectsOf(copy).push(
    typeObject(NEW_TYPE, 'plain_new'),
    fieldObject(NEW_FIELD, 'plain_more', THING, 'longText'),
  );
  manifestOf(copy).types[NEW_TYPE] = 'new_thing';
});

const ROWED_TYPE = newId();
const rowed = moduleOf('rowed', 21, ROWED_TYPE, newId());
manifestOf(rowed).tables = ['user_groups'];

/** Its second type is there only while `plain` is. */
const [TIED_TYPE, TIED_ALWAYS] = [newId(), newId()];
const tied = moduleOf('tied', 22, TIED_ALWAYS, newId());
objectsOf(tied).push(typeObject(TIED_TYPE, 'tied_more'));
manifestOf(tied).types[TIED_TYPE] = 'tied_thing';
manifestOf(tied).when = { [TIED_TYPE]: [plain.key] };

/** Its records are rows of a table of their own; the next version has one more column of it. */
const [TYPED_TYPE, TYPED_TEXT, TYPED_NUMBER] = [newId(), newId(), newId()];
const typed = moduleOf('typed', 23, TYPED_TYPE, TYPED_TEXT);
Object.assign(objectOf(typed, 'typed').body, { storage: 'table', table: 'rt_sample' });
Object.assign(objectOf(typed, 'typed_text').body, { column: 'c_text' });
manifestOf(typed).tables = ['rt_sample'];
const typed2 = changed(typed, 2, (copy) => {
  const more = fieldObject(TYPED_NUMBER, 'typed_number', TYPED_TYPE, 'number');
  objectsOf(copy).push({ ...more, body: { ...more.body, column: 'c_numeric' } });
});

const UNIT = objectOf(alpha, 'alpha_unit').id as string;
const CLASS = objectOf(alpha, 'alpha_class').id as string;
const unitClass = pack.pack.unit?.classes[0];
if (!unitClass) throw new Error('the sample pack has no class');
const packField = objectsOf(pack).find(
  (o) => (o as { body: { typeId: string; type: string } }).body.typeId === UNIT,
) as { id: string; body: { type: string } };
/** The next version of the pack: one more class. */
const pack2 = changed(pack, 2, (copy) => {
  // biome-ignore lint/suspicious/noExplicitAny: a test reaches into any JSON to change it.
  (copy.pack as any).unit.classes.push({ ...structuredClone(unitClass), key: 'mach_later' });
});
/** Another pack; the fields of two packs have one key, so it has none. */
const other = packLayer(pack.pack, `other_${tail}`, [alpha, beta]);
other.doc = EMPTY;

const layers = [
  start,
  laterBase,
  plain,
  plain2,
  rowed,
  tied,
  typed,
  typed2,
  alpha,
  pack,
  pack2,
  other,
];
const schema = toSchemaView(
  effectiveConfig({ layers: [laterBase, alpha, plain2, rowed, tied, typed2, pack2], doc: EMPTY }),
);

beforeAll(async () => {
  for (const raw of layers) await publishLayer(raw);
});
afterAll(() => purgeTenants());

const pins = (...raws: RawLayer[]): Pin[] => raws.map(pinOf);
/** One record as it is given; what a person saved. */
const save = (t: { db: TenantDb }, typeId: string, values: object = {}, deleted = false) =>
  insertRawRecord(t.db, typeId, values as never, {
    schema,
    ...(deleted ? { deletedAt: '2026-12-01T00:00:00.000Z' } : {}),
  });

/** Written as erp_admin with raw SQL, for the company; it stays. */
const write = (t: Tenant, text: string, params: unknown[] = []) =>
  inTenant('admin', t.target, t.tenantId, (c) => c.query(text, [t.tenantId, ...params]), true);
const addGroup = (t: Tenant) =>
  write(
    t,
    `insert into tenant.user_groups (tenant_id, id, key, name) values ($1, $2, 'a', '{"en":"A"}')`,
    [newId()],
  );

/** What `rollback` is refused with, its issues whole; fails when it is not refused so. */
async function hidden(run: () => Promise<unknown>): Promise<LayerData[]> {
  const error = await run().then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(LayerHasDataError);
  return (error as LayerHasDataError).issues.map(({ path, code, message, ...layer }) => {
    expect([path, code, message]).toEqual([`pins.${layer.key}`, 'layer_has_data', undefined]);
    return layer;
  });
}
const found = (raw: RawLayer, count: number | null, lowered = false): LayerData => ({
  ...{ key: raw.key, name: raw.pack?.name ?? manifestOf(raw).name },
  ...{ kind: raw.kind as LayerData['kind'], count },
  ...(lowered ? { lowered: true as const } : {}),
});

type Query = TenantReadTx['query'];
const COUNTS = 'count(*)::int as n';
/**
 * A company's handle whose reads go through `query`, and after each look at the data (a read that
 * counted) through `after`; the writes of the handle stay as they are.
 */
function watch(
  db: TenantDb,
  { query, after }: { query?: (run: Query) => Query; after?: (look: number) => Promise<void> },
): { looks: () => number } {
  const { read } = db;
  let looks = 0;
  db.read = async (fn) => {
    let counted = false;
    const answer = await read((tx) => {
      const run: Query = (text, params) => {
        if (text.includes(COUNTS)) counted = true;
        return tx.query(text, params);
      };
      return fn({ ...tx, query: query ? query(run) : run });
    });
    if (counted) {
      looks += 1;
      await after?.(looks);
    }
    return answer;
  };
  return { looks: () => looks };
}

describe.each([1, 2] as const)('rollback in storage %i', (storage) => {
  /** A company with these lists of layers as its versions 1, 2, … */
  async function company(...versions: RawLayer[][]): Promise<Tenant> {
    const [first = [], ...later] = versions;
    const t = await tenantWith(EMPTY, pins(...first), storage);
    for (const [i, raws] of later.entries()) await upgrade(t, i + 1, raws);
    return t;
  }
  const upgrade = (t: Tenant, expectedVersion: number, raws: RawLayer[]) =>
    commitVersion(t.db, staffActor, {
      ...{ source: 'upgrade', expectedVersion, pins: pins(...raws), doc: EMPTY },
    });
  const back = (t: Tenant, toVersion = 1, rest: object = {}) =>
    rollback(t.db, staffActor, { toVersion, ...rest });

  /** Refused with these layers, and nothing is written. */
  async function refusesFor(t: Tenant, ...expected: LayerData[]): Promise<void> {
    const before = [await listVersions(t.db), await traceOf(t)];
    expect(await hidden(() => back(t))).toEqual(expected);
    expect([await listVersions(t.db), await traceOf(t)]).toEqual(before);
  }
  /** Goes back to version 1 and has its pins. */
  async function goesBack(t: Tenant, to: RawLayer[]): Promise<void> {
    const version = ((await getPublished(t.db))?.version ?? 0) + 1;
    expect(await back(t)).toMatchObject({ version, source: 'rollback', pins: pins(...to) });
    expect(await getPublished(t.db)).toMatchObject({ version, pins: pins(...to) });
  }

  it(`refused: storage ${storage} one record`, async () => {
    const t = await company([start], [start, plain]);
    await save(t, THING);
    await refusesFor(t, found(plain, 1));
  });

  it(`refused: storage ${storage} one deleted record`, async () => {
    const t = await company([start], [start, plain]);
    await save(t, THING, {}, true);
    await refusesFor(t, found(plain, 1));
    await save(t, THING);
    await refusesFor(t, found(plain, 2));
  });

  it(`refused: storage ${storage} a row in a table`, async () => {
    const t = await company([start], [start, rowed]);
    await addGroup(t);
    await refusesFor(t, found(rowed, 1));
  });

  it(`refused: storage ${storage} a unit of a class`, async () => {
    const t = await company([start, alpha], [start, alpha, pack]);
    await save(t, UNIT, { [CLASS]: unitClass.key });
    await save(t, UNIT, { [CLASS]: 'other' });
    await save(t, UNIT);
    await refusesFor(t, found(pack, 1));
  });

  it(`refused: storage ${storage} a value of a pack's field`, async () => {
    const t = await company([start, alpha], [start, alpha, pack]);
    // One unit with both counts once.
    await save(t, UNIT, { [packField.id]: 'a value' });
    await save(t, UNIT, { [packField.id]: 'a value', [CLASS]: unitClass.key });
    await save(t, UNIT);
    await refusesFor(t, found(pack, 2));
  });

  it(`refused: storage ${storage} two layers`, async () => {
    const t = await company([start], [start, alpha, plain, rowed, pack]);
    await save(t, UNIT, { [CLASS]: unitClass.key });
    await save(t, UNIT);
    await save(t, THING);
    await refusesFor(t, found(alpha, 2), found(plain, 1), found(pack, 1));
  });

  it(`refused: storage ${storage} a limit of the statement`, async () => {
    const t = await company([start], [start, plain]);
    const limits: number[] = [];
    // The real limit of the server ends the statement; only its length is another one here.
    watch(t.db, {
      query: (run) => async (text, params) => {
        if (text.includes(COUNTS)) return run('select pg_sleep(5)');
        if (!text.includes(`set_config('statement_timeout', $1, true)`)) return run(text, params);
        limits.push(Number.parseInt(String(params?.[0]), 10));
        return run(text, ['40ms']);
      },
    });
    await refusesFor(t, found(plain, null));
    expect(Math.max(...limits)).toBeLessThanOrEqual(4_000);
    expect(Math.min(...limits)).toBeGreaterThan(3_000);
  });

  it(`refused: storage ${storage} a record saved between the two looks`, async () => {
    const t = await company([start], [start, plain]);
    const { looks } = watch(t.db, {
      after: async () => {
        await save(t, THING);
      },
    });
    await refusesFor(t, found(plain, null));
    expect(looks()).toBe(1);
  });

  it(`refused: storage ${storage} another error stays an error`, async () => {
    const t = await company([start], [start, plain]);
    const before = await traceOf(t);
    watch(t.db, {
      query: (run) => (text, params) =>
        run(text.includes(COUNTS) ? 'select 1/0' : text, text.includes(COUNTS) ? [] : params),
    });
    await expect(back(t)).rejects.toMatchObject({ code: '22012' });
    expect(await traceOf(t)).toEqual(before);
  });

  it(`refused: storage ${storage} a lowered module whose new type has a record`, async () => {
    const t = await company([start, plain], [start, plain2]);
    await save(t, THING, { [THING_TEXT]: 'stays in sight' });
    await save(t, NEW_TYPE);
    await refusesFor(t, found(plain, 1, true));
  });

  it(`refused: storage ${storage} a lowered module whose new field has a value`, async () => {
    const t = await company([start, plain], [start, plain2]);
    await save(t, THING, { [NEW_FIELD]: 'a long text' });
    await save(t, THING, { [NEW_FIELD]: 'another one' }, true);
    await save(t, THING, { [THING_TEXT]: 'stays in sight' });
    await refusesFor(t, found(plain, 2, true));
  });

  it(`refused: storage ${storage} a lowered pack whose new class has a unit`, async () => {
    const t = await company([start, alpha, pack], [start, alpha, pack2]);
    await save(t, UNIT, { [CLASS]: unitClass.key });
    await save(t, UNIT, { [CLASS]: 'mach_later' });
    await refusesFor(t, found(pack, 1, true));
  });

  it(`refused: storage ${storage} a version published between the full reads and the lock`, async () => {
    const t = await company([start], [start, plain]);
    await save(t, UNIT);
    // The first look finds nothing of `plain`; then `alpha` comes, which has data.
    const { looks } = watch(t.db, {
      after: async (look) => {
        if (look === 1) await upgrade(t, 2, [start, alpha, plain]);
      },
    });
    expect(await hidden(() => back(t))).toEqual([found(alpha, 1)]);
    // One look at `plain`, then one at each of the two.
    expect(looks()).toBe(3);
    expect(await getPublished(t.db)).toMatchObject({ version: 3 });
  });

  it(`refused: storage ${storage} a unit of a class saved between the looks, by the index`, async () => {
    const t = await company([start, alpha], [start, alpha, pack]);
    const { index } = await recordTablesOf(t.db);
    watch(t.db, {
      after: async () => {
        const { id } = await save(t, UNIT, { [CLASS]: unitClass.key });
        await commitChange(t.db, {
          ...{ actor: staffActor, action: 'test.index', object: { kind: 'test', id } },
          ...{ authorize: async () => {}, validate: async () => {}, audit: () => ({}) },
          apply: async (tx) => {
            const field = [t.tenantId, UNIT, CLASS];
            await tx.query(
              `insert into tenant.record_index_fields (tenant_id, type_id, field_id, ready)
               values ($1, $2, $3, true)`,
              field,
            );
            await tx.query(
              `insert into ${index} (tenant_id, type_id, field_id, record_id, v_text)
               values ($1, $2, $3, $4, $5)`,
              [...field, id, unitClass.key],
            );
          },
          events: () => [{ topic: 'test.index', payload: {} }],
        });
      },
    });
    await refusesFor(t, found(pack, null));
  });

  it(`refused: storage ${storage} a type that is there only with the module that leaves`, async () => {
    const t = await company([start, tied], [start, plain, tied]);
    await save(t, TIED_ALWAYS);
    await goesBack(t, [start, tied]);
    await upgrade(t, 3, [start, plain, tied]);
    await save(t, TIED_TYPE);
    await refusesFor(t, found(tied, 1, true));
  });

  it(`refused: storage ${storage} a type in a table of its own`, async () => {
    const t = await company([start], [start, typed], [start, typed2]);
    // A row of a type nobody brings is no record of the module.
    await write(t, 'insert into tenant.rt_sample (tenant_id, id, type_id) values ($1, $2, $3)', [
      ...[newId(), newId()],
    ]);
    await goesBack(t, [start]);
    await upgrade(t, 4, [start, typed]);
    await upgrade(t, 5, [start, typed2]);
    await save(t, TYPED_TYPE, { [TYPED_TEXT]: 'stays in sight' });
    // Without a value in the new column only the module as a whole has data.
    await refusesFor(t, found(typed, 1));
    expect(await back(t, 5)).toMatchObject({ version: 7, pins: pins(start, typed) });
    await upgrade(t, 7, [start, typed2]);
    await save(t, TYPED_TYPE, { [TYPED_NUMBER]: 0 }, true);
    expect(await hidden(() => back(t, 7))).toEqual([found(typed, 1, true)]);
    await refusesFor(t, found(typed, 2));
  });

  it(`order: storage ${storage} what is refused before and after it`, async () => {
    const t = await company([start], [start, plain]);
    await save(t, THING);
    const note = 'x'.repeat(501);
    await refuses(() => back(t, 1, { expectedVersion: 1, note }), conflict('stale_base'));
    await refuses(() => back(t, 2, { note }), invalid(['toVersion', 'unknown_version']));
    await refuses(() => back(t, 1, { note }), invalid(['note', 'too_long']));
    let asked = 0;
    const check = async () => {
      asked += 1;
    };
    const run = () => rollback(t.db, staffActor, { toVersion: 1, expectedVersion: 2 }, check);
    expect(await hidden(run)).toEqual([found(plain, 1)]);
    expect(asked).toBe(0);
    // The caller's check is asked once, however often the change began anew.
    await write(t, `delete from ${(await recordTablesOf(t.db)).records} where tenant_id = $1`);
    expect(await run()).toMatchObject({ version: 3 });
    expect(asked).toBe(1);
  });

  it(`again: storage ${storage} three looks at most`, async () => {
    const t = await company([start], [start, plain]);
    const { looks } = watch(t.db, {
      after: async (look) => {
        await upgrade(t, look + 1, [start, plain]);
      },
    });
    await refuses(() => back(t), conflict('stale_base'));
    expect(looks()).toBe(3);
    expect(await getPublished(t.db)).toMatchObject({ version: 5, source: 'upgrade' });
  });

  it(`allowed: storage ${storage} no data`, async () => {
    const t = await company([start], [start, alpha, plain, rowed, pack]);
    await goesBack(t, [start]);
  });

  it(`allowed: storage ${storage} only the active pack changes`, async () => {
    const t = await company([start, alpha, other, pack], [start, alpha, pack, other]);
    await save(t, UNIT, { [CLASS]: unitClass.key, [packField.id]: 'a value' });
    const { looks } = watch(t.db, {});
    await goesBack(t, [start, alpha, other, pack]);
    expect(looks()).toBe(0);
  });

  it(`allowed: storage ${storage} data of another company`, async () => {
    const versions = [[start], [start, alpha, plain, rowed, pack]];
    const [t, theirs] = [await company(...versions), await company(...versions)];
    await save(theirs, THING);
    await save(theirs, UNIT, { [CLASS]: unitClass.key, [packField.id]: 'a value' });
    await addGroup(theirs);
    await goesBack(t, [start]);
    await refusesFor(theirs, found(alpha, 1), found(plain, 1), found(rowed, 1), found(pack, 1));
  });

  it(`allowed: storage ${storage} no pin leaves and no question is asked`, async () => {
    const all = [start, alpha, plain, rowed, pack];
    const [bare, full] = [await company([start], [start]), await company(all, all)];
    await save(full, THING);
    const sent: number[] = [];
    for (const t of [bare, full]) {
      // Once before, so that what a process keeps is there for both.
      await back(t);
      sent.push(
        await countStatements(async () => {
          await back(t);
        }),
      );
    }
    expect(sent[0]).toBeGreaterThan(5);
    expect(sent[1]).toBe(sent[0]);
  });

  it(`allowed: storage ${storage} a lowered module without data in what is new`, async () => {
    const t = await company([start, plain], [start, plain2]);
    await save(t, THING, { [THING_TEXT]: 'stays in sight' });
    await goesBack(t, [start, plain]);
  });

  it(`allowed: storage ${storage} a lowered base, as today`, async () => {
    const t = await company([start, plain], [laterBase, plain]);
    await save(t, BASE_THING);
    await save(t, THING);
    const { looks } = watch(t.db, {});
    await goesBack(t, [start, plain]);
    expect(looks()).toBe(0);
  });
});

describe('leavingLayersWithData', () => {
  it('stops counting after a thousand', async () => {
    const t = await tenantWith(EMPTY, pins(start, plain), 2);
    const { records } = await recordTablesOf(t.db);
    const many = (n: number) =>
      write(
        t,
        `insert into ${records} (tenant_id, id, type_id, version, data, created_at, updated_at)
         select $1, gen_random_uuid(), $2, 1, '{}', now(), now() from generate_series(1, $3)`,
        [THING, n],
      );
    const counts = async () =>
      (await leavingLayersWithData(t.db, pins(start, plain), pins(start), { mode: 'full' })).map(
        ({ count }) => count,
      );
    await many(LAYER_COUNT_MAX);
    expect(await counts()).toEqual([LAYER_COUNT_MAX]);
    await many(500);
    expect(await counts()).toEqual([LAYER_COUNT_MAX + 1]);
  });

  it('is an error for a table that is none of ours', async () => {
    const strange = moduleOf('strange', 30, newId(), newId());
    manifestOf(strange).tables = ['user_groups" where false --'];
    await publishLayer(strange);
    const t = await tenantWith(EMPTY, pins(start, strange), 2);
    const ask = leavingLayersWithData(t.db, pins(start, strange), pins(start), { mode: 'full' });
    await expect(ask).rejects.toThrow('unknown table');
  });
});
