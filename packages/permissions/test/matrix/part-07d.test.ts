// The computed-field permission matrix of part 07, track T07D (docs/design/part-07.md section 5,
// "K2 cases"; 2.21, 2.25; autobuild/SPEC.md Q7.74; KPI K2 beside the frozen
// `../contract/matrix.test.ts`). Hidden is inherited at one point (`effectivePolicy`): with an
// input hidden from the role, the computed field over it is absent everywhere and a filter, sort
// or grouping on it is `unknown_field`; a read-only input changes nothing. The cases are the
// input field's mode {visible, hidden, read-only} by the computed field's mode {`save`, `read`,
// `job`} by the operation {`get`, `list`, filter, sort, `totals`, `records.computed`, CSV export,
// search, history, `formulas.plans`, `config.resolved`, workflow publish check} by the storage
// setting, and beside them: a `via` path to records the role may not read gives empty and
// `partial`, a `via` or `job` field over a type the role may not read is hidden, a default applies
// to a field the creator may not write, and `recompute` and a recalculation keep every other
// field of the row unchanged.
//
// Each storage setting has one tenant and one configuration stack: the record type `R` (on the
// storage setting; `rt_sample` for `table`), the type `U` (json), and one role per input mode.
// The schema the store gets is `toSchemaView` of that stack, so `config.resolved` and the store
// read the same definitions. Roles go through `buildAccessPolicy`, stores through
// `createRecordStore`, records are made through a `systemPolicy()` store; `records.computed`,
// `records.exportCsv`, `records.search`, `formulas.plans` and `config.resolved` are the server's
// procedures, called with the access the request path builds (`accessFor`: the effective policy,
// the store, the resolved configuration); the publish check is `workflowPublishIssues`. Nothing
// is stubbed.

import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import {
  createRecordStore,
  type Expr,
  type RecordRow,
  type RecordStore,
  recalcComputed,
  type SchemaView,
} from '@erp/records';
import { formulaHash, plansOf } from '@erp/records/formula/server';
import { effectivePolicy } from '@erp/records/model';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type ConfigInput,
  type ConfigObject,
  type ConfigStack,
  effectiveConfig,
  type ResolvedConfig,
  resolveConfig,
  rolesOf,
  toSchemaView,
} from '../../../config/src/index.ts';
import { config as configProcedures } from '../../../server/src/procedures/config.ts';
import { csvProcedures, parseCsv } from '../../../server/src/procedures/csv.ts';
import { formulas as formulaProcedures } from '../../../server/src/procedures/formulas.ts';
import { records as recordProcedures } from '../../../server/src/procedures/records.ts';
import { searchProcedures } from '../../../server/src/procedures/search.ts';
import {
  publishedHolder,
  WORKFLOWS_ACTIVE_DEFAULT,
  workflowPublishIssues,
} from '../../../server/src/workflows/publish-check.ts';
import { buildAccessPolicy } from '../../src/index.ts';
import { actorOf, issuesIn, STORAGES, USER } from '../contract/support.ts';

type Storage = (typeof STORAGES)[number];

const INPUT_MODES = ['visible', 'hidden', 'read-only'] as const;
const COMPUTED_MODES = ['save', 'read', 'job'] as const;
type ComputedMode = (typeof COMPUTED_MODES)[number];
const OPERATIONS = [
  'get',
  'list',
  'filter',
  'sort',
  'totals',
  'records.computed',
  'CSV export',
  'search',
  'history',
  'formulas.plans',
  'config.resolved',
  'workflow publish check',
] as const;
type Operation = (typeof OPERATIONS)[number];

const CASES = INPUT_MODES.flatMap((input) =>
  COMPUTED_MODES.flatMap((mode) => OPERATIONS.map((operation) => ({ input, mode, operation }))),
);
/** The cases beside the grid, per storage setting. */
const EXTRA_CASES = 4;

/** The short key of the computed field of each mode. */
const KEY: Record<ComputedMode, string> = { save: 'm_sv', read: 'm_rd', job: 'm_jb' };
/** Its value on the case's record `T` (input "gamma", pointing at `S`, input "alpha"). */
const VALUE: Record<ComputedMode, string> = { save: 'gammasv', read: 'gammard', job: 'alphajb' };
const FEATURES = ['core', 'records.formulas', 'records.csv', 'records.search', 'records.history'];
const TEMPLATE = '0190f715-0000-7000-8000-00000000d000';

it('the matrix of part 07d has at least 120 cases (design part 07, section 5)', () => {
  expect(STORAGES.length * (CASES.length + EXTRA_CASES)).toBeGreaterThanOrEqual(120);
});

/** The ids and the configuration stack of one storage setting. */
function worldOf(storage: Storage) {
  const R = newId();
  const U = newId();
  const f = {
    title: newId(),
    inp: newId(),
    sv: newId(),
    rd: newId(),
    ref: newId(),
    jb: newId(),
    refU: newId(),
    viaU: newId(),
    jbU: newId(),
    dflt: newId(),
    uLabel: newId(),
  };
  const role = { visible: newId(), hidden: newId(), 'read-only': newId(), noU: newId() };
  const name = (en: string) => ({ en });
  let order = 0;
  const field = (
    id: string,
    typeId: string,
    key: string,
    body: Record<string, unknown>,
  ): ConfigObject =>
    ({
      id,
      kind: 'field',
      key,
      rev: 1,
      body: { typeId, name: name(key), order: ++order, ...body },
    }) as ConfigObject;
  const table = storage === 'table';
  const all = { allow: true };
  const seenOnly = {
    allow: true,
    when: { v: 1, root: { op: 'eq', left: { field: f.uLabel }, right: { value: 'seen' } } },
  };
  const roleOf = (id: string, key: string, rRule: Record<string, unknown>, uRule?: unknown) =>
    ({
      id,
      kind: 'role',
      key,
      rev: 1,
      body: {
        name: name(key),
        grants: { customize: true },
        rules: { [R]: rRule, ...(uRule === undefined ? {} : { [U]: { read: uRule } }) },
      },
    }) as ConfigObject;
  const write = { read: all, create: all, update: all, delete: all };
  const objects: ConfigObject[] = [
    {
      id: R,
      kind: 'record_type',
      key: `m7d_${storage}`,
      rev: 1,
      body: {
        name: name('Matrix'),
        pluralName: name('Matrices'),
        storage,
        ...(table ? { table: 'rt_sample' } : {}),
        labelFieldId: f.title,
      },
    } as ConfigObject,
    {
      id: U,
      kind: 'record_type',
      key: `m7d_u_${storage}`,
      rev: 1,
      body: {
        name: name('Target'),
        pluralName: name('Targets'),
        storage: 'json',
        labelFieldId: f.uLabel,
      },
    } as ConfigObject,
    field(f.title, R, 'm_title', { type: 'text' }),
    field(f.inp, R, 'm_inp', { type: 'text', ...(table ? { column: 'c_text' } : {}) }),
    field(f.sv, R, KEY.save, { type: 'text', computed: { formula: 'm_inp & "sv"' } }),
    field(f.rd, R, KEY.read, {
      type: 'text',
      computed: { formula: 'm_inp & "rd" & IF(YEAR(TODAY()) > 0, "", "?")' },
    }),
    field(f.ref, R, 'm_ref', {
      type: 'reference',
      targetTypeId: R,
      indexed: true,
      ...(table ? { column: 'c_uuid' } : {}),
    }),
    field(f.jb, R, KEY.job, {
      type: 'text',
      computed: { formula: 'm_ref.m_inp & "jb"', stored: true },
    }),
    field(f.refU, R, 'm_ref_u', { type: 'reference', targetTypeId: U, indexed: true }),
    field(f.viaU, R, 'm_via_u', { type: 'text', computed: { formula: 'm_ref_u.u_label' } }),
    field(f.jbU, R, 'm_jb_u', {
      type: 'text',
      computed: { formula: 'm_ref_u.u_label & "ju"', stored: true },
    }),
    field(f.dflt, R, 'm_dflt', { type: 'text', defaultValue: { formula: '"d-" & m_title' } }),
    field(f.uLabel, U, 'u_label', { type: 'text' }),
    roleOf(role.visible, 'm_visible', write, seenOnly),
    roleOf(role.hidden, 'm_hidden', { ...write, fields: { [f.inp]: 'hidden' } }, seenOnly),
    // The read-only role is also the creator of the extra case who may not write the default.
    roleOf(
      role['read-only'],
      'm_read_only',
      { ...write, fields: { [f.inp]: 'readonly', [f.dflt]: 'readonly' } },
      seenOnly,
    ),
    roleOf(role.noU, 'm_no_u', write),
  ];
  const stack: ConfigStack = {
    layers: [{ templateId: TEMPLATE, version: 1, doc: { schemaVersion: 2, objects } }],
    doc: { schemaVersion: 2, objects: [] },
  };
  const schema = toSchemaView(effectiveConfig(stack));
  return { R, U, f, role, stack, schema };
}

describe.each(STORAGES)('computed field permission matrix of part 07d on %s storage', (storage) => {
  const { R, U, f, role, stack, schema } = worldOf(storage);
  const fieldOf: Record<ComputedMode, string> = { save: f.sv, read: f.rd, job: f.jb };
  const input: ConfigInput = { ...stack, features: FEATURES };
  let tenant: TestTenant;
  let db: TenantDb;
  /** The records: `S` (input "alpha"), `T` (input "gamma", pointing at `S`), `V1` and `V2`
   * pointing at a target the visible role may not read and at one it may. */
  const rec = { S: '', T: '', V1: '', V2: '', W1: '', W2: '' };

  const sys = (over: SchemaView = schema): RecordStore =>
    createRecordStore({ db, schema: over, policy: systemPolicy(), actor: actorOf(USER) });

  /** The access the request path builds for the role (`accessFor`), on `over`. */
  function accessOf(roleId: string, over: SchemaView = schema) {
    const roles = rolesOf(effectiveConfig(stack), [roleId]);
    const built = buildAccessPolicy(roles, { id: USER });
    const policy = effectivePolicy(built, over);
    const store = createRecordStore({ db, schema: over, policy, actor: actorOf(USER) });
    const resolved: ResolvedConfig = resolveConfig(input, [roleId], { id: USER });
    const context = {
      requestId: `part-07d-${newId()}`,
      scope: 'tenant',
      host: 'part07d.erp.test',
      tenant: {
        id: tenant.tenantId,
        name: 'Part 07D',
        subdomain: 'part07d',
        host: 'part07d.erp.test',
        databaseId: 'unused',
        region: 'unused',
        branding: {},
      },
      user: { id: USER, email: 'person@example.test', name: 'Person' },
      actor: actorOf(USER),
      headers: new Headers(),
      auth: undefined,
      features: FEATURES,
      limits: {},
      db,
      session: { user: { id: USER } },
      runtime: { features: FEATURES, billing: { stage: 'active' } },
      config: resolved,
      schema: over,
      policy,
      store,
      configVersion: 1,
      grants: resolved.grants,
    };
    // The procedure with the access the request path gives (as part 10a calls `print.preview`).
    const call = (
      procedure: { callable: (options: never) => (i?: never) => Promise<unknown> },
      i?: unknown,
    ) => procedure.callable({ context } as never)(i as never);
    return { store, policy, call };
  }

  /** Runs `sql` as the table owner, under the tenant's row security. */
  const asOwner = <T>(sql: string, params: unknown[]): Promise<T[]> =>
    withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      const rows = await c.query<T & Record<string, unknown>>(sql, params);
      await c.query('commit');
      return rows as T[];
    });
  /** The row of `tenant.computed_fields` of a stored field: `state` with the formula's hash. */
  const setState = async (fieldId: string, state: 'filling' | 'ready', over = schema) => {
    const hash = formulaHash(plansOf(over), fieldId);
    if (hash === undefined) throw new Error(`no stored formula ${fieldId}`);
    await asOwner(
      `insert into tenant.computed_fields (tenant_id, field_id, type_id, formula_hash, state)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5)
       on conflict (tenant_id, field_id) do update
         set formula_hash = excluded.formula_hash, state = excluded.state, cursor = null,
             done = 0, total = null, error = null`,
      [tenant.tenantId, fieldId, R, hash, state],
    );
  };

  beforeAll(async () => {
    // The plans are what the rows say.
    const modes = plansOf(schema).types.get(R)?.computed;
    expect([f.sv, f.rd, f.jb, f.viaU, f.jbU].map((id) => modes?.get(id)?.mode)).toEqual([
      'save',
      'read',
      'job',
      'read',
      'job',
    ]);
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    for (const id of [f.sv, f.jb, f.jbU]) await setState(id, 'ready');
    const s = sys();
    const u1 = await s.create(U, { values: { [f.uLabel]: 'unseen' } });
    const u2 = await s.create(U, { values: { [f.uLabel]: 'seen' } });
    const make = async (values: Record<string, unknown>) =>
      (await s.create(R, { values: values as never })).id;
    rec.S = await make({ [f.title]: 's', [f.inp]: 'alpha' });
    rec.T = await make({ [f.title]: 't', [f.inp]: 'gamma', [f.ref]: rec.S });
    rec.V1 = await make({ [f.title]: 'v1', [f.inp]: 'v', [f.refU]: u1.id });
    rec.V2 = await make({ [f.title]: 'v2', [f.inp]: 'v', [f.refU]: u2.id });
    rec.W1 = await make({ [f.title]: 'w1', [f.inp]: 'wone' });
    rec.W2 = await make({ [f.title]: 'w2', [f.inp]: 'wtwo', [f.ref]: rec.W1 });
    await s.recompute(R, [rec.S, rec.T, rec.V1, rec.V2, rec.W1, rec.W2]);
    const t = await s.get(R, rec.T);
    expect([t?.values[f.sv], t?.values[f.jb]]).toEqual([VALUE.save, VALUE.job]);
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  const eqExpr = (field: string, value: string): Expr => ({
    v: 1,
    root: { op: 'eq', left: { field }, right: { value } },
  });
  /** The issue codes the promise rejects with; `answered` when it does not reject. */
  const codesOf = async (p: Promise<unknown>): Promise<unknown> => {
    try {
      await p;
      return 'answered';
    } catch (e) {
      const issues = issuesIn(e);
      return Array.isArray(issues) ? issues.map((i: { code: string }) => i.code) : e;
    }
  };
  /** Whether any of `rows` carries the field. */
  const carries = (rows: (RecordRow | null)[], fieldId: string) =>
    rows.some((r) => r !== null && Object.hasOwn(r.values, fieldId));

  it.each(CASES)(
    'input $input, computed $mode, $operation',
    async ({ input: mode, mode: cm, operation }) => {
      const C = fieldOf[cm];
      const hidden = mode === 'hidden';
      // The field exists for the role: its input is not hidden.
      const shown = !hidden;
      // SQL may use it: stored, and shown.
      const stored = shown && cm !== 'read';
      const person = accessOf(role[mode]);
      const { store } = person;
      // The policy is real: the input is hidden or read-only as the role says, and the computed
      // field with it.
      const p = person.policy.types[R];
      expect(p?.hidden.includes(f.inp)).toBe(hidden);
      expect(p?.readonly.includes(f.inp)).toBe(mode === 'read-only');
      expect(p?.hidden.includes(C)).toBe(hidden);

      switch (operation as Operation) {
        case 'get': {
          const row = await store.get(R, rec.T);
          expect(row?.id).toBe(rec.T);
          expect(row?.values[f.title]).toBe('t');
          expect(row?.values[C]).toBe(stored ? VALUE[cm] : undefined);
          expect(Object.hasOwn(row?.values ?? {}, C)).toBe(stored);
          break;
        }
        case 'list': {
          const { rows } = await store.list({ typeId: R });
          expect(rows.map((r) => r.id)).toContain(rec.T);
          expect(rows.find((r) => r.id === rec.T)?.values[C]).toBe(stored ? VALUE[cm] : undefined);
          expect(carries(rows, C)).toBe(stored);
          break;
        }
        case 'filter': {
          const answer = store.list({ typeId: R, filter: eqExpr(C, VALUE[cm]) });
          if (stored) expect((await answer).rows.map((r) => r.id)).toEqual([rec.T]);
          else expect(await codesOf(answer)).toEqual(['unknown_field']);
          break;
        }
        case 'sort': {
          const answer = store.list({ typeId: R, sort: [{ field: C, dir: 'desc' }] });
          if (stored) {
            const { rows } = await answer;
            expect(rows.map((r) => r.id)).toContain(rec.T);
            const values = rows.map((r) => r.values[C]).filter((v) => typeof v === 'string');
            expect(values).toEqual([...values].sort().reverse());
          } else {
            expect(await codesOf(answer)).toEqual(['unknown_field']);
          }
          break;
        }
        case 'totals': {
          const answer = store.totals({
            typeId: R,
            groupBy: { field: C },
            measures: [{ fn: 'count' }],
          });
          if (stored) {
            const { groups } = await answer;
            expect(groups).toContainEqual({ key: VALUE[cm], values: [1] });
          } else {
            expect(await codesOf(answer)).toEqual(['unknown_field']);
          }
          break;
        }
        case 'records.computed': {
          if (cm === 'job') {
            // A `job` field is answered only while it is being recalculated: its stored value, stale.
            // A copy of the schema has no cached readiness, so the store reads the row again.
            const copy = structuredClone(schema);
            await setState(f.jb, 'filling', copy);
            try {
              const answer = await accessOf(role[mode], copy).call(recordProcedures.computed, {
                typeId: R,
                ids: [rec.T],
                fieldIds: [C],
              });
              expect(answer).toEqual({
                [rec.T]: shown ? { [C]: { value: VALUE.job, partial: false, stale: true } } : {},
              });
            } finally {
              await setState(f.jb, 'ready', copy);
            }
            break;
          }
          const answer = await person.call(recordProcedures.computed, {
            typeId: R,
            ids: [rec.T],
            fieldIds: [C],
          });
          // A `read` field is computed now; a `save` field is stored, never answered here.
          expect(answer).toEqual({
            [rec.T]: shown && cm === 'read' ? { [C]: { value: VALUE.read, partial: false } } : {},
          });
          if (cm === 'save')
            expect((await store.get(R, rec.T))?.values[C]).toBe(stored ? VALUE.save : undefined);
          break;
        }
        case 'CSV export': {
          const answer = (await person.call(csvProcedures.exportCsv, { typeId: R })) as {
            csv: string;
          };
          const [header = [], ...lines] = parseCsv(answer.csv);
          expect(header).toContain('m_title');
          expect(header.includes(KEY[cm])).toBe(stored);
          const line = lines.find((l) => l[0] === rec.T);
          expect(line?.[header.indexOf('m_title')]).toBe('t');
          if (stored) expect(line?.[header.indexOf(KEY[cm])]).toBe(VALUE[cm]);
          else expect(answer.csv).not.toContain(VALUE[cm]);
          break;
        }
        case 'search': {
          const answer = (await person.call(searchProcedures.search, {
            query: VALUE[cm],
            typeIds: [R],
          })) as { rows: RecordRow[] };
          // A `read` value is stored nowhere, so nothing finds it; a hidden one finds nothing.
          expect(answer.rows.map((r) => r.id)).toEqual(stored ? [rec.T] : []);
          expect(JSON.stringify(answer).includes(VALUE[cm])).toBe(stored);
          // The visible title is found whatever the mode (the index is there).
          const titled = (await person.call(searchProcedures.search, {
            query: 'gamma',
            typeIds: [R],
          })) as { rows: RecordRow[] };
          expect(titled.rows.map((r) => r.id)).toEqual(shown ? [rec.T] : []);
          break;
        }
        case 'history': {
          const { entries } = await store.history(R, rec.T);
          expect(entries.length).toBeGreaterThan(0);
          // A save writes its computed change; a `job` value is no edit; a `read` one is nowhere.
          const named = entries.some((e) => Object.hasOwn(e.changes, C));
          expect(named).toBe(shown && cm === 'save');
          expect(entries.some((e) => Object.hasOwn(e.changes, f.inp))).toBe(shown);
          break;
        }
        case 'formulas.plans': {
          const answer = (await person.call(formulaProcedures.plans)) as {
            types: Record<string, { computed: Record<string, { mode: string }> }>;
          };
          expect(answer.types[R]?.computed[C]?.mode).toBe(shown ? cm : undefined);
          if (hidden) expect(JSON.stringify(answer)).not.toContain(C);
          break;
        }
        case 'config.resolved': {
          const answer = (await person.call(configProcedures.resolved)) as {
            config: ResolvedConfig;
          };
          const type = answer.config.recordTypes.find((t) => t.id === R);
          expect(type?.fields.find((x) => x.id === f.title)?.readonly).toBe(false);
          const listed = type?.fields.find((x) => x.id === C);
          if (shown) expect(listed).toMatchObject({ key: KEY[cm], readonly: true });
          else {
            expect(listed).toBeUndefined();
            expect(JSON.stringify(answer)).not.toContain(C);
          }
          break;
        }
        case 'workflow publish check': {
          const STEP = newId();
          const flow = {
            id: newId(),
            kind: 'workflow',
            key: 'x_w_m7d',
            rev: 1,
            body: {
              name: { en: 'A workflow' },
              enabled: true,
              trigger: {
                kind: 'record',
                typeId: R,
                on: ['created'],
                when: { formula: `${KEY[cm]} = "x"` },
              },
              runAs: { kind: 'trigger' },
              start: STEP,
              steps: [
                {
                  id: STEP,
                  type: 'notify',
                  to: { roles: [role[mode]] },
                  title: { en: '{record}' },
                },
              ],
            },
          } as ConfigObject;
          const found = workflowPublishIssues({
            holder: publishedHolder(stack, [role[mode]], USER, null),
            staff: false,
            activeLimit: WORKFLOWS_ACTIVE_DEFAULT,
            before: stack,
            after: { ...stack, doc: { schemaVersion: 2, objects: [flow] } },
          }).map((i) => [i.path, i.code]);
          expect(found).toEqual(shown ? [] : [[`objects.${flow.id}`, 'invalid_formula']]);
          break;
        }
      }
    },
  );

  it('a via path to records the role may not read gives empty and partial', async () => {
    const person = accessOf(role.visible);
    const answer = await person.call(recordProcedures.computed, {
      typeId: R,
      ids: [rec.V1, rec.V2],
      fieldIds: [f.viaU],
    });
    // The role reads only the target labelled "seen": the other is left out, and both are
    // partial (the read condition may leave something out).
    expect(answer).toEqual({
      [rec.V1]: { [f.viaU]: { value: null, partial: true } },
      [rec.V2]: { [f.viaU]: { value: 'seen', partial: true } },
    });
    // The system reads both, not partial.
    expect(await sys().computed(R, [rec.V1], [f.viaU])).toEqual({
      [rec.V1]: { [f.viaU]: { value: 'unseen', partial: false } },
    });
  });

  it('a via or job field over a type the role may not read is hidden; a job value is computed as the system', async () => {
    const none = accessOf(role.noU);
    expect(none.policy.types[R]?.hidden).toEqual(expect.arrayContaining([f.viaU, f.jbU]));
    expect(
      await none.call(recordProcedures.computed, { typeId: R, ids: [rec.V2], fieldIds: [f.viaU] }),
    ).toEqual({ [rec.V2]: {} });
    const row = await none.store.get(R, rec.V2);
    expect(row?.values[f.title]).toBe('v2');
    expect(Object.hasOwn(row?.values ?? {}, f.jbU)).toBe(false);
    expect(await codesOf(none.store.list({ typeId: R, filter: eqExpr(f.jbU, 'seenju') }))).toEqual([
      'unknown_field',
    ]);
    const resolved = (await none.call(configProcedures.resolved)) as { config: ResolvedConfig };
    const text = JSON.stringify(resolved.config.recordTypes);
    expect(text).not.toContain(f.viaU);
    expect(text).not.toContain(f.jbU);
    const plans = (await none.call(formulaProcedures.plans)) as {
      types: Record<string, { computed: Record<string, unknown> }>;
    };
    expect(Object.keys(plans.types[R]?.computed ?? {}).sort()).toEqual([f.sv, f.rd, f.jb].sort());

    // Control: the role that reads the targets labelled "seen" sees the `job` value the system
    // computed, also over a target it may not read (row conditions are not inherited, 2.25).
    const seen = accessOf(role.visible);
    expect((await seen.store.get(R, rec.V1))?.values[f.jbU]).toBe('unseenju');
    expect(
      (await seen.store.list({ typeId: R, filter: eqExpr(f.jbU, 'seenju') })).rows.map((r) => r.id),
    ).toEqual([rec.V2]);
  });

  it('a default applies to a field the creator may not write', async () => {
    const creator = accessOf(role['read-only']);
    expect(creator.policy.types[R]?.readonly).toContain(f.dflt);
    const made = await creator.store.create(R, { values: { [f.title]: 'made' } });
    expect(made.values[f.dflt]).toBe('d-made');
    expect((await sys().get(R, made.id))?.values[f.dflt]).toBe('d-made');
    // Control: without a default the read-only field stays empty.
    expect(made.values[f.inp] ?? null).toBeNull();
  });

  it('recompute and a recalculation keep every other field of the row unchanged', async () => {
    const s = sys();
    const computed = new Set([f.sv, f.rd, f.jb, f.viaU, f.jbU]);
    const rest = (row: RecordRow | null) => {
      if (row === null) throw new Error('the row is gone');
      const { values, ...system } = row;
      return {
        ...system,
        values: Object.fromEntries(Object.entries(values).filter(([id]) => !computed.has(id))),
      };
    };
    const historyOf = async (id: string) => (await s.history(R, id)).entries;

    // The source changes; `recompute` follows it on the target alone.
    const w1 = await s.get(R, rec.W1);
    await s.update(R, rec.W1, {
      expectedVersion: w1?.version ?? 0,
      values: { [f.inp]: 'wnew' },
    });
    const before = await s.get(R, rec.W2);
    const history = await historyOf(rec.W2);
    expect(before?.values[f.jb]).toBe('wonejb');
    await s.recompute(R, [rec.W2]);
    const after = await s.get(R, rec.W2);
    expect(after?.values[f.jb]).toBe('wnewjb');
    expect(rest(after)).toEqual(rest(before));
    expect(await historyOf(rec.W2)).toEqual(history);

    // A changed formula: the recalculation writes the new `save` values of the whole type.
    const changed: SchemaView = {
      types: schema.types.map((t) =>
        t.id !== R
          ? t
          : {
              ...t,
              fields: t.fields.map((x) =>
                x.id === f.sv ? { ...x, computed: { formula: 'm_inp & "sv2"' } } : x,
              ),
            },
      ),
    };
    const rows = async () => (await s.list({ typeId: R, limit: 100 })).rows;
    const allBefore = await rows();
    await setState(f.sv, 'filling', changed);
    for (let more = true; more; ) {
      ({ more } = await recalcComputed(
        { db, schema: changed, requestId: 'part-07d-recalc' },
        { typeId: R, limit: 500 },
      ));
    }
    const allAfter = await rows();
    expect(allAfter.map((r) => r.id)).toEqual(allBefore.map((r) => r.id));
    for (const row of allAfter) {
      const was = allBefore.find((r) => r.id === row.id) ?? null;
      expect(rest(row), row.id).toEqual(rest(was));
      expect(row.values[f.sv]).toBe(`${row.values[f.inp] ?? ''}sv2`);
      expect(row.values[f.jb] ?? null).toEqual(was?.values[f.jb] ?? null);
    }
    expect(await historyOf(rec.W2)).toEqual(history);
  });
});
