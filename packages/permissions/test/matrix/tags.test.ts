// The tag matrix (design part 12, 2.12 and 5.3; docs/contracts/permissions.md §1.4; KPI K2 beside
// the frozen `../contract/matrix.test.ts`). Every role set of `tags-oracle.ts` goes through
// `expandTagRules` with the schema the configuration gives (`toSchemaView`, where a computed field
// gets the tags of its inputs) and `buildAccessPolicy`. First the policy itself is compared with
// the suite's own model, without a database; then `get`, `list` with a filter, `update` and
// `create` run through the record store on both storage settings. Records are made and read back
// through a `systemPolicy()` store.
import { isDeepStrictEqual } from 'node:util';
import {
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import {
  createRecordStore,
  type Expr,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  recalcComputed,
  reconcileComputed,
  type SchemaView,
  type Values,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type ConfigObject,
  type ConfigStack,
  effectiveConfig,
  toSchemaView,
} from '../../../config/src/index.ts';
import { type AccessPolicy, buildAccessPolicy, expandTagRules } from '../../src/index.ts';
import { roleSets } from '../contract/matrix-oracle.ts';
import { actorOf, OTHER, USER } from '../contract/support.ts';
import {
  COMPUTED_ON_SAVE,
  CONTACT_KEYS,
  type ContactKey,
  CREATED,
  declaredSchema,
  FILTERED,
  type GetOutcome,
  idOf,
  type ListOutcome,
  type ModelRow,
  PATCHES,
  RECORD_KEYS,
  RECORDS,
  type RoleSet,
  type SaveOutcome,
  STORAGES,
  tagModel,
  tagRoleSets,
  typesOf,
  UPDATED,
} from './tags-oracle.ts';

/** Records written per round while seeding. */
const SEED_ROUND = 8;
const TEMPLATE = '0190dc00-0000-7000-8000-00000000d000';

/** The declared schema as a tenant's configuration gives it to the store. */
function configured(declared: SchemaView): SchemaView {
  let order = 0;
  const objects = declared.types.flatMap(({ id, key, fields, ...type }) => [
    {
      id,
      kind: 'record_type',
      key,
      rev: 1,
      body: { name: { en: key }, pluralName: { en: key }, ...type },
    },
    ...fields.map(({ id: fieldId, key: fieldKey, options, ...def }) => ({
      id: fieldId,
      kind: 'field',
      key: fieldKey,
      rev: 1,
      body: {
        typeId: id,
        name: { en: fieldKey },
        order: ++order,
        ...def,
        ...(options ? { options: options.map((o) => ({ id: o.id, label: { en: o.id } })) } : {}),
      },
    })),
  ]) as unknown as ConfigObject[];
  const stack: ConfigStack = {
    layers: [{ templateId: TEMPLATE, version: 1, doc: { schemaVersion: 2, objects } }],
    doc: { schemaVersion: 2, objects: [] },
  };
  return toSchemaView(effectiveConfig(stack));
}

/** What a refusal is in the words of the oracle; any other error is thrown on. */
function refusal(e: unknown): 'forbidden' | 'not_found' | 'refused' {
  if (e instanceof ForbiddenError) return 'forbidden';
  if (e instanceof NotFoundError) return 'not_found';
  if (
    e instanceof ValidationError &&
    e.issues.length === 1 &&
    e.issues[0]?.path === 'filter' &&
    e.issues[0].code === 'unknown_field'
  ) {
    return 'refused';
  }
  throw e;
}

describe.each(STORAGES)('tag matrix on %s storage', (storage) => {
  // The oracle reads the schema as declared, the code the one the configuration made of it.
  const types = typesOf(declaredSchema(storage));
  const schema = configured(declaredSchema(storage));
  const { company, contact } = types;
  const sets = tagRoleSets(types, roleSets(contact));
  const policies = new Map<string, AccessPolicy>();
  const policyOf = (set: RoleSet): AccessPolicy => {
    const policy =
      policies.get(set.name) ?? buildAccessPolicy(expandTagRules(set.roles, schema), { id: USER });
    policies.set(set.name, policy);
    return policy;
  };

  describe('the policy', () => {
    it.each(sets)('$name: hides and locks what the model says (part 12, 2.12)', (set) => {
      const model = tagModel(types, set.roles);
      const policy = policyOf(set);
      const fields = (typeId: string) => {
        const { hidden = [], readonly = [] } = policy.types[typeId] ?? {};
        return { hidden, readonly };
      };
      expect({ company: fields(company.id), contact: fields(contact.id) }).toEqual({
        company: model.fieldsOfPolicy('company'),
        contact: model.fieldsOfPolicy('contact'),
      });
    });
  });

  describe('through the store', () => {
    let tenant: TestTenant;
    let db: TenantDb;
    let companyId: string;
    const cases = sets.filter((set) => set.store);
    /** The records the reading cases share; each set has one of its own to save. */
    const shared = {} as Record<(typeof RECORD_KEYS)[number], string>;
    const own = new Map<string, string>();

    const store = (policy: AccessPolicy, actor = USER): RecordStore =>
      createRecordStore({ db, schema, policy, actor: actorOf(actor) });
    const sys = (actor = USER) => store(systemPolicy(), actor);
    const as = (set: RoleSet) => store(policyOf(set));
    const stored = (id: string) => sys().get(contact.id, id);
    const real = (values: ModelRow['values']): Values =>
      Object.fromEntries(
        Object.entries(values).map(([key, value]) => [idOf(contact, key), value]),
      ) as Values;
    const seed = async (record: (typeof RECORD_KEYS)[number]): Promise<string> => {
      const { mine, values } = RECORDS[record];
      const made = await sys(mine ? USER : OTHER).create(contact.id, {
        values: { ...real(values), [idOf(contact, 'company')]: companyId },
      });
      return made.id;
    };

    beforeAll(async () => {
      tenant = await createTestTenant();
      db = getTenantDb(tenant.tenantId);
      // The stored computed fields are ready before there is a record.
      const ctx = { db, schema, requestId: 'tag-matrix' };
      await reconcileComputed(ctx);
      for (let more = true, i = 0; more && i < 10; i++) {
        ({ more } = await recalcComputed(ctx, { typeId: contact.id, limit: 100 }));
      }
      const values = { [idOf(company, 'name')]: 'A company', [idOf(company, 'limit')]: 12 };
      companyId = (await sys().create(company.id, { values })).id;
      for (const record of RECORD_KEYS) shared[record] = await seed(record);
      await sys().recompute(contact.id, Object.values(shared));
      // What the cases below must not see is there: every field but those a seed leaves out.
      const row = await stored(shared['own todo']);
      expect(CONTACT_KEYS.filter((k) => row?.values[idOf(contact, k)] === undefined)).toEqual([]);
    }, 60_000);
    afterAll(async () => {
      if (tenant) await purgeTenant(tenant.tenantId);
    });

    // The reading cases run first, while the tenant holds the shared records only.
    describe('reading', () => {
      it.each(cases)('$name: get (part 12, 5.3)', async (set) => {
        const model = tagModel(types, set.roles);
        for (const record of ['own todo', 'their done'] as const) {
          const seen: GetOutcome | string = await as(set)
            .get(contact.id, shared[record])
            .then(
              (row) =>
                row === null
                  ? ('absent' as const)
                  : {
                      shown: CONTACT_KEYS.filter((k) =>
                        Object.hasOwn(row.values, idOf(contact, k)),
                      ),
                    },
              refusal,
            );
          expect({ record, seen }).toEqual({ record, seen: model.get(record) });
        }
      });

      it.each(cases)('$name: list with a filter on each field (part 12, 5.3)', async (set) => {
        const model = tagModel(types, set.roles);
        const listed = async (field: ContactKey): Promise<ListOutcome | string> => {
          const empty = { op: 'empty', arg: { field: idOf(contact, field) } };
          const filter = { v: 1, root: { op: 'not', arg: empty } } as Expr;
          return as(set)
            .list({ typeId: contact.id, filter })
            .then(({ rows }) => {
              const ids = rows.map((r) => r.id);
              return RECORD_KEYS.filter((k) => ids.includes(shared[k]));
            }, refusal);
        };
        const seen = await Promise.all(FILTERED.map(listed));
        expect(Object.fromEntries(FILTERED.map((k, i) => [k, seen[i]]))).toEqual(
          Object.fromEntries(FILTERED.map((k) => [k, model.list(k)])),
        );
      });
    });

    describe('writing', () => {
      beforeAll(async () => {
        for (let i = 0; i < cases.length; i += SEED_ROUND) {
          await Promise.all(
            cases.slice(i, i + SEED_ROUND).map(async (set) => {
              own.set(set.name, await seed(UPDATED));
            }),
          );
        }
      }, 60_000);

      /** Each submitted field of a row: the value sent, the one before, or none. */
      const states = (
        sent: ModelRow['values'],
        row: RecordRow | null,
        before: RecordRow | null,
      ): Record<string, string> =>
        Object.fromEntries(
          Object.entries(sent).map(([key, value]) => {
            const now = row?.values[idOf(contact, key)];
            if (now === undefined) return [key, 'none'];
            if (isDeepStrictEqual(now, value)) return [key, 'new'];
            const was = before?.values[idOf(contact, key)];
            return [key, isDeepStrictEqual(now, was) ? 'old' : 'another value'];
          }),
        );
      const answer = (sent: ModelRow['values'], row: RecordRow, before: RecordRow | null) => ({
        returned: states(sent, row, before),
        computed: COMPUTED_ON_SAVE.filter((k) => Object.hasOwn(row.values, idOf(contact, k))),
      });

      it.each(cases)('$name: update (part 12, 5.3)', async (set) => {
        const id = own.get(set.name) as string;
        const seen: unknown[] = [];
        let before = (await stored(id)) as RecordRow;
        for (const patch of PATCHES) {
          const outcome = await as(set)
            .update(contact.id, id, { expectedVersion: before.version, values: real(patch) })
            .then((row) => answer(patch, row, before), refusal);
          const after = await stored(id);
          if (typeof outcome === 'string') {
            seen.push(isDeepStrictEqual(after, before) ? outcome : `${outcome}, yet changed`);
          } else seen.push({ ...outcome, stored: states(patch, after, before) });
          before = after as RecordRow;
        }
        const expected: SaveOutcome[] = tagModel(types, set.roles).update();
        expect(seen).toEqual(expected);
      });

      it.each(cases)('$name: create (part 12, 5.3)', async (set) => {
        const id = newId();
        const outcome = await as(set)
          .create(contact.id, { id, values: real(CREATED) })
          .then((row) => answer(CREATED, row, null), refusal);
        const row = await stored(id);
        let seen: unknown = { ...(outcome as object), stored: states(CREATED, row, null) };
        if (typeof outcome === 'string') seen = row === null ? outcome : `${outcome}, yet stored`;
        expect(seen).toEqual(tagModel(types, set.roles).create());
      });
    });
  });
});
