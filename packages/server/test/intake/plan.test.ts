// What a person may import into, and checking and saving a plan (TIMPS1S07; docs/design/part-40-core.md
// 4.3 and 5.2; docs/design/part-40.md 14.3; autobuild/SPEC.md Q40.107): `targetsFor` for each type of
// field, every code of an issue through `intake.plan.save`, what a save writes and refuses, and what
// `intake.plan.get` says of a plan that was saved. That nothing of a hidden field can be learned is
// `isolation/intake-cases/plan.ts`; that the targets are what the record store accepts,
// `packages/permissions/test/matrix/part-40.test.ts`.
import type { ConfigObject } from '@erp/config';
import type { Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import type * as Intake from '@erp/intake';
import {
  applyPlan,
  detectColumns,
  type IntakePlan,
  loadDictionary,
  type OpenItem,
  type PlanField,
  type PlanObject,
  planIssues,
  proposePlan,
  type SourceTable,
  type TargetType,
  type Transform,
} from '@erp/intake';
import {
  FIELD_TYPES,
  type FieldDef,
  type FieldTypeKey,
  type RecordTypeDef,
  type TypePolicy,
} from '@erp/records';
import { typedTableOf } from '@erp/records/model';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { invoiceSchema } from '../../../records/test/documents/support.ts';
import { checkPlan, needsOf } from '../../src/intake/plan.ts';
import { savePlan, stillOpen } from '../../src/intake/store.ts';
import { type TargetAccess, targetsFor } from '../../src/intake/targets.ts';
import { crmWorkspace, DEAL, type Workspace } from '../procedures/support.ts';
import { addRun, call, logOf, type Reply, refusalOf, sql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** The package itself; one test lets `planIssues` say nothing. */
vi.mock('@erp/intake', async (importOriginal) => {
  const real = await importOriginal<typeof Intake>();
  return { ...real, planIssues: vi.fn(real.planIssues) };
});

// ---------- the workspace ----------

const DEAL_NO = newId();
const extra = [
  {
    id: DEAL_NO,
    kind: 'field',
    key: 'x_number',
    rev: 1,
    body: {
      typeId: DEAL,
      type: 'text',
      name: { en: 'Number', sv: 'Nummer' },
      order: 900,
      autoNumber: { prefix: 'D-' },
    },
  },
] as ConfigObject[];

let ws: Workspace;
beforeAll(async () => {
  ws = await crmWorkspace('standard', extra);
  await grantTenantFeature(ws.tenantId, 'intake.core');
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set limits = '{"intake.projects": 1000}'
        where tenant_id = $1::uuid`,
      [ws.tenantId],
    ),
  );
}, 120_000);

const ok = (reply: Reply): Reply['data'] => {
  expect(reply.status, JSON.stringify(reply.data)).toBe(200);
  return reply.data;
};
const as = (path: string, input: unknown, who: keyof Workspace['members'] = 'admin') =>
  call(ws, ws.members[who].session, `intake.${path}`, input);
const actor = () => ({ userId: ws.members.admin.userId, staffId: null, requestId: 'plan-test' });

type Tables = Record<string, string[]>;
/** Tables of a project as a collect leaves them, without their rows; the ones there were go. */
async function stage(projectId: string, tables: Tables, state = 'ready'): Promise<void> {
  await sql(
    ws,
    'delete from tenant.intake_objects where tenant_id = $1::uuid and project_id = $2::uuid',
    [projectId],
  );
  for (const [i, [key, columns]] of Object.entries(tables).entries()) {
    await sql(
      ws,
      `insert into tenant.intake_objects
         (tenant_id, project_id, object_no, object_key, name, columns, signature, rows, profiles, state)
       values ($1::uuid, $2::uuid, $3::int, $4, $4, $5::jsonb, '', 1, '[]', $6)`,
      [projectId, i + 1, key, JSON.stringify(columns), state],
    );
  }
}
const make = async (tables: Tables, who: keyof Workspace['members'] = 'admin'): Promise<string> => {
  const { projectId } = ok(await as('projects.create', { name: 'Old system' }, who));
  await stage(projectId, tables);
  return projectId;
};
const get = async (projectId: string, who?: keyof Workspace['members']) =>
  ok(await as('plan.get', { projectId }, who));
const save = (projectId: string, plan: unknown, expectedVersion = 0) =>
  as('plan.save', { projectId, expectedVersion, plan });
const rowOf = async (projectId: string) =>
  (
    await sql(
      ws,
      `select plan, plan_open as open, plan_to_ask as "toAsk", version,
              preview_run_id::text as preview from tenant.intake_projects
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId],
    )
  )[0] as { plan: IntakePlan | null; open: OpenItem[]; toAsk: Json[]; version: number } & {
    preview: string | null;
  };

// ---------- plans ----------

const TEXT: Transform = { kind: 'text' };
const field = (
  to: string | PlanField['to'],
  from: string | PlanField['from'],
  transform: Transform = TEXT,
): PlanField => ({
  to: typeof to === 'string' ? { fieldKey: to } : to,
  from: typeof from === 'string' ? { column: from } : from,
  transform,
  onError: 'skip_value',
});
const object = (
  source: string,
  target: string | PlanObject['target'],
  fields: PlanField[],
  more: Partial<PlanObject> = {},
): PlanObject => ({
  source,
  target: typeof target === 'string' ? { typeKey: target } : target,
  match: { by: 'link' },
  fields,
  ...more,
});
const planOf = (...objects: PlanObject[]): IntakePlan => ({ version: 1, objects });
const reference = (to: string): Transform => ({ kind: 'reference', object: to, by: 'sourceId' });
const choice = (map: Record<string, object>): Transform =>
  ({ kind: 'choice', map, other: 'empty' }) as Transform;

const NOTHING = { types: 0, fields: 0, options: 0 };

// ---------- the targets ----------

describe('targetsFor', () => {
  const yes = { allow: true };
  const no = { allow: false };
  const all: TypePolicy = {
    read: yes,
    create: yes,
    update: yes,
    delete: yes,
    hidden: [],
    readonly: [],
  };
  const typeOf = (id: string, fields: Partial<FieldDef>[] = []) => ({
    id,
    key: `${id}_key`,
    storage: 'json' as const,
    fields: fields.map((f) => ({ id: `f_${f.key}`, type: 'text' as const, ...f }) as FieldDef),
  });
  const access = (
    types: ReturnType<typeof typeOf>[],
    rules: Record<string, Partial<TypePolicy>>,
    recordTypes: unknown[] = [],
  ): TargetAccess => ({
    schema: { types },
    policy: {
      types: Object.fromEntries(
        Object.entries(rules).map(([id, rule]) => [id, { ...all, ...rule }]),
      ),
    },
    config: { recordTypes } as unknown as TargetAccess['config'],
  });

  it('gives a field of each type of the record model, but not one a plan cannot name', () => {
    const left = Object.fromEntries(
      Object.keys(FIELD_TYPES).map((type) => {
        const [target] = targetsFor(
          access([typeOf('t', [{ key: 'x', type: type as FieldTypeKey }])], { t: {} }),
        );
        return [type, target?.fields[0]?.type ?? null];
      }),
    );
    expect(left).toEqual({
      text: 'text',
      longText: 'longText',
      number: 'number',
      money: 'money',
      date: 'date',
      dateTime: 'dateTime',
      boolean: 'boolean',
      choice: 'choice',
      multiChoice: 'multiChoice',
      reference: 'reference',
      user: 'user',
      email: 'email',
      phone: 'phone',
      url: 'url',
      multiReference: 'multiReference',
      attachment: 'attachment',
      orgUnit: 'orgUnit',
      legalEntity: null,
    });
  });

  it('says of a field what a plan needs to know, with the labels of every language', () => {
    const type = typeOf('t', [
      { key: 'plain', required: true, indexed: true },
      { key: 'computed', computed: { formula: '1' } },
      { key: 'numbered', autoNumber: {} },
      { key: 'fixed' },
      { key: 'secret' },
      { key: 'kind', type: 'choice', options: [{ id: 'a' }, { id: 'b' }] },
    ]);
    const shown = {
      id: 't',
      name: { en: 'Thing', sv: 'Sak' },
      pluralName: { en: 'Things', sv: 'Sak' },
      fields: [
        { id: 'f_plain', name: { en: 'Plain', sv: 'Vanlig', de: 'Plain' } },
        {
          id: 'f_kind',
          name: { en: 'Kind' },
          options: [{ id: 'a', label: { en: 'First', sv: 'Den första' } }],
        },
      ],
    };
    const more = { required: false, writable: false, indexed: false, type: 'text', labels: [] };
    expect(
      targetsFor(access([type], { t: { hidden: ['f_secret'], readonly: ['f_fixed'] } }, [shown])),
    ).toEqual([
      {
        key: 't_key',
        labels: ['Thing', 'Sak', 'Things'],
        fields: [
          {
            key: 'plain',
            labels: ['Plain', 'Vanlig'],
            type: 'text',
            required: true,
            writable: true,
            indexed: true,
          },
          { ...more, key: 'computed' },
          { ...more, key: 'numbered' },
          { ...more, key: 'fixed' },
          {
            ...more,
            key: 'kind',
            type: 'choice',
            labels: ['Kind'],
            writable: true,
            options: [
              { id: 'a', labels: ['First', 'Den första'] },
              { id: 'b', labels: [] },
            ],
          },
        ],
      },
    ]);
  });

  it('gives the types the person may create or update, and names no other one', () => {
    const types = ['both', 'create', 'update', 'blind', 'read', 'none'].map((id) =>
      typeOf(id, [
        { key: 'to_both', type: 'reference', targetTypeId: 'both' },
        { key: 'to_create', type: 'multiReference', targetTypeId: 'create' },
        { key: 'to_read', type: 'reference', targetTypeId: 'read' },
        { key: 'to_none', type: 'reference', targetTypeId: 'none' },
      ]),
    );
    const targets = targetsFor(
      access(types, {
        both: {},
        // May not be read: so a field its roles hide is called read-only by the policy.
        create: { read: no, update: no, readonly: ['f_to_read'] },
        update: { create: no, update: { allow: true, when: { v: 1, root: {} as never } } },
        // An update of what may not be read finds no record, whoever holds the right.
        blind: { read: no, create: no },
        read: { create: no, update: no },
      }),
    );
    expect(targets.map(({ key }) => key)).toEqual(['both_key', 'create_key', 'update_key']);
    const [both, create] = targets;
    expect(both?.fields.map(({ key, referenceTo }) => [key, referenceTo])).toEqual([
      ['to_both', 'both_key'],
      ['to_create', undefined],
      ['to_read', undefined],
      ['to_none', undefined],
    ]);
    expect(both?.fields[1]).not.toHaveProperty('referenceTo');
    expect(create?.fields.map(({ key }) => key)).toEqual(['to_both', 'to_create', 'to_none']);
    // Nothing at all without a rule, and everything for a policy of all types.
    expect(targetsFor(access(types, {}))).toEqual([]);
    const system = { ...access(types, {}), policy: { types: {}, all } };
    expect(targetsFor(system)).toHaveLength(6);
  });

  it('gives no type whose rows the system makes, and no field the system writes as writable', () => {
    const { types } = invoiceSchema();
    const targets = targetsFor({
      schema: { types },
      policy: { types: {}, all },
      config: { recordTypes: [] } as unknown as TargetAccess['config'],
    });
    const system = types.filter((type) => typedTableOf(type)?.rows === 'system');
    expect(system.map(({ table }) => table)).toEqual(['rt_invoice_tax']);
    expect(targets.map(({ key }) => key)).toEqual(
      types.filter((type) => !system.includes(type)).map(({ key }) => key),
    );
    const invoice = types.find(({ table }) => table === 'rt_invoice') as RecordTypeDef;
    const writable = new Map(
      targets
        .find(({ key }) => key === invoice.key)
        ?.fields.map((field) => [field.key, field.writable]),
    );
    const fieldOn = (column: string) => invoice.fields.find((f) => f.column === column)?.key ?? '';
    for (const column of ['status', 'total']) {
      expect(writable.get(fieldOn(column)), column).toBe(false);
    }
    expect([...writable.values()]).toContain(true);
  });
});

// ---------- what is refused ----------

describe('intake.plan.save refuses', () => {
  const NAME = field('name', 'Name');
  const TABLES: Tables = { deals: ['Id', 'Name', 'Firm', 'Stage'], firms: ['Id', 'Name', 'Best'] };
  let projectId: string;
  beforeAll(async () => {
    projectId = await make(TABLES);
  });
  const deals = (...fields: PlanField[]) => planOf(object('deals', 'deal', fields));
  const firms = (...fields: PlanField[]) =>
    object('firms', 'company', [NAME, ...fields], { sourceId: 'Id' });
  const newField = (key: string, type: 'text' | 'reference' = 'text', label = key) => ({
    newField: { key, type, label },
  });

  /** Each code once: a plan, and the lines of the refusal. */
  const CASES: Record<string, [plan: IntakePlan, issues: string[]]> = {
    unknown_source: [planOf(object('gone', 'deal', [NAME])), ['objects.0.source']],
    duplicate_source: [
      planOf(object('firms', 'company', [NAME]), object('firms', 'company', [NAME])),
      ['objects.1.source'],
    ],
    unknown_column: [deals(field('name', 'Gone')), ['objects.0.fields.0.from.column']],
    unknown_type: [planOf(object('deals', 'gone', [])), ['objects.0.target.typeKey']],
    unknown_field: [deals(field('gone', 'Name')), ['objects.0.fields.0.to.fieldKey']],
    duplicate_target: [deals(NAME, NAME), ['objects.0.fields.1.to.fieldKey']],
    field_not_writable: [deals(field('x_number', 'Id')), ['objects.0.fields.0.to.fieldKey']],
    transform_not_for_type: [
      deals(field('probability', 'Id')),
      ['objects.0.fields.0.transform.kind'],
    ],
    unknown_option: [
      deals(
        field('stage', 'Stage', choice({ Won: { optionId: 'won' }, 'Ada L': { optionId: 'x' } })),
      ),
      ['objects.0.fields.0.transform.map.1.optionId'],
    ],
    bad_format: [
      deals(field('expected_close', 'Id', { kind: 'date', format: 'nonsense' })),
      ['objects.0.fields.0.transform.format'],
    ],
    bad_zone: [
      planOf(
        object('firms', 'contact', [
          field('last_contacted', 'Id', {
            kind: 'dateTime',
            format: 'yyyy-MM-dd HH:mm',
            zone: 'Mars/Base',
          }),
        ]),
      ),
      ['objects.0.fields.0.transform.zone'],
    ],
    unknown_currency: [
      deals(field('amount', 'Id', { kind: 'money', decimal: '.', currency: { fixed: 'kr' } })),
      ['objects.0.fields.0.transform.currency.fixed'],
    ],
    unknown_reference_object: [
      deals(field('company', 'Firm', reference('gone'))),
      ['objects.0.fields.0.transform.object'],
    ],
    reference_type_mismatch: [
      planOf(object('deals', 'deal', [field('contact', 'Firm', reference('firms'))]), firms()),
      ['objects.0.fields.0.transform.object'],
    ],
    reference_cycle: [
      planOf(
        object('deals', 'deal', [field('company', 'Firm', reference('firms'))], { sourceId: 'Id' }),
        firms(field(newField('best', 'reference'), 'Best', reference('deals'))),
      ),
      ['objects.0.fields.0.transform.object', 'objects.1.fields.1.transform.object'],
    ],
    match_field_unknown: [
      planOf(object('deals', 'deal', [NAME], { match: { by: 'field', fieldKey: 'gone' } })),
      ['objects.0.match.fieldKey', 'objects.0.match.by match_by_field_not_ready'],
    ],
    match_field_not_indexed: [
      planOf(object('deals', 'deal', [NAME], { match: { by: 'field', fieldKey: 'name' } })),
      ['objects.0.match.fieldKey', 'objects.0.match.by match_by_field_not_ready'],
    ],
    match_by_field_not_ready: [
      planOf(
        object('deals', 'deal', [field('stage', 'Stage', choice({}))], {
          match: { by: 'field', fieldKey: 'stage' },
        }),
      ),
      ['objects.0.match.by'],
    ],
    too_large: [
      deals(field(newField('long', 'text', 'x'.repeat(201)), 'Id')),
      ['objects.0.fields.0.to.newField.label'],
    ],
    invalid_shape: [
      { version: 1, objects: [{ source: 'deals' }] } as unknown as IntakePlan,
      ['objects.0.target', 'objects.0.match', 'objects.0.fields'],
    ],
  };
  it.each(Object.entries(CASES))('%s', async (code, [plan, lines]) => {
    const { status, data } = await save(projectId, plan);
    expect({ status, code: data.code }).toEqual({ status: 422, code: 'VALIDATION' });
    expect(data.data).toEqual({
      issues: lines.map((line) => {
        const [path, other = code] = line.split(' ');
        return { path, code: other };
      }),
    });
  });

  it('nothing of it was saved', async () => {
    expect(await rowOf(projectId)).toEqual({
      plan: null,
      open: [],
      toAsk: [],
      version: 0,
      preview: null,
    });
    expect((await logOf(ws, projectId)).filter(({ name }) => name.includes('plan'))).toEqual([]);
  });

  it('a source text no answer can carry, by its number: the choice is not lost in silence', async () => {
    const map = JSON.parse('{"Won":{"optionId":"won"},"__proto__":{"optionId":"lost"}}');
    const plan = planOf(object('deals', 'deal', [field('stage', 'Lost', choice(map))]));
    const path = 'objects.0.fields.0.transform.map.1';
    const stage = plan.objects[0]?.fields[0];
    if (stage) stage.from = { column: 'Name' };
    expect(refusalOf(await save(projectId, plan))).toBe(`VALIDATION ${path}:invalid_shape`);
    expect((await rowOf(projectId)).plan).toBeNull();
  });

  it('every error of a plan at once, and no warning among them', async () => {
    const plan = planOf(
      object('deals', 'deal', [field('gone', 'Name'), field('x_number', 'Lost')]),
      object('gone', 'nothing', []),
    );
    expect(refusalOf(await save(projectId, plan))).toBe(
      'VALIDATION objects.0.fields.0.to.fieldKey:unknown_field ' +
        'objects.0.fields.1.to.fieldKey:field_not_writable ' +
        'objects.0.fields.1.from.column:unknown_column ' +
        'objects.1.source:unknown_source objects.1.target.typeKey:unknown_type',
    );
  });

  it('a cycle that only the order of loading finds', () => {
    vi.mocked(planIssues).mockReturnValueOnce([]);
    const [plan] = CASES.reference_cycle as [IntakePlan, string[]];
    const { issues } = checkPlan({ plan, objects: [], targets: [] });
    expect(new Set(issues.map(({ code }) => code))).toEqual(new Set(['reference_cycle']));
    vi.mocked(planIssues).mockReturnValueOnce([]);
    // A reference to a table loaded before, or to itself, is none.
    const fine = planOf(
      object('a', 'x', [field('one', 'A', reference('b')), field('two', 'A', reference('a'))]),
      object('b', 'x', []),
    );
    expect(checkPlan({ plan: fine, objects: [], targets: [] }).issues).toEqual([]);
  });

  it('a text of a cell nowhere: not in the refusal, a log line, an audit entry or an event', async () => {
    const secret = 'Ada Lovelace';
    const written: string[] = [];
    const spies = [
      ...(['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
        vi.spyOn(console, level).mockImplementation((...args) => {
          written.push(args.map(String).join(' '));
        }),
      ),
      ...[process.stdout, process.stderr].map((stream) =>
        vi.spyOn(stream, 'write').mockImplementation((text) => {
          written.push(String(text));
          return true;
        }),
      ),
    ];
    const maps: [Record<string, unknown>, string][] = [
      [{ a: { optionId: 'won' }, [secret]: { nonsense: 1 } }, 'map.1:invalid_shape'],
      [{ [secret]: { newOption: 'x'.repeat(201) } }, 'map.0.newOption:too_large'],
      [{ [`${secret}\0`]: { optionId: 'won' } }, 'map.0:invalid_shape'],
      [{ [secret]: { newOption: 'half \ud800' } }, 'map.0.newOption:invalid_shape'],
      [{ [secret]: { optionId: 'none' } }, 'map.0.optionId:unknown_option'],
    ];
    try {
      for (const [map, line] of maps) {
        const plan = deals(field('stage', 'Stage', choice(map as Record<string, object>)));
        const refused = await save(projectId, plan);
        expect(refusalOf(refused)).toBe(`VALIDATION objects.0.fields.0.transform.${line}`);
        expect(JSON.stringify(refused)).not.toContain('Ada');
      }
      const good = deals(field('stage', 'Stage', choice({ [secret]: { newOption: secret } })));
      const other = await make(TABLES);
      ok(await save(other, good));
      expect(JSON.stringify(await rowOf(other))).toContain(secret);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    expect(written.join('\n')).not.toContain('Ada');
    expect(JSON.stringify(await logOf(ws))).not.toContain('Ada');
  });

  it('a member the plan does not have, one too many of something, and no plan', async () => {
    const bad = deals(NAME) as unknown as Record<string, unknown>;
    expect(refusalOf(await save(projectId, { ...bad, extra: 1 }))).toBe(
      'VALIDATION :invalid_shape',
    );
    const columns = Array.from({ length: 21 }, () => 'Name');
    expect(refusalOf(await save(projectId, deals(field('name', { columns, join: ' ' }))))).toBe(
      'VALIDATION objects.0.fields.0.from.columns:too_large',
    );
    // The outside is the contract's: such a call never reaches the check.
    for (const plan of [
      null,
      { version: 2, objects: [] },
      { version: 1, objects: Array(51).fill({}) },
    ]) {
      expect((await save(projectId, plan)).status, JSON.stringify(plan)).toBe(400);
    }
    expect(checkPlan({ plan: null, objects: [], targets: [] })).toEqual({
      plan: null,
      issues: [{ path: '', code: 'invalid_shape', level: 'error' }],
    });
  });

  it('a plan made to be slow or to break the check, in a moment', () => {
    const many = (n: number, entry: unknown) =>
      Object.fromEntries(
        Array(n)
          .fill(entry)
          .map((e, i) => [`k${i}`, e]),
      );
    const withMap = (map: Record<string, unknown>) =>
      deals(field('stage', 'Stage', choice(map as Record<string, object>)));
    const fields = Array(200_000).fill(1);
    const plans: [unknown, string | undefined, number][] = [
      [withMap(many(100_000, 1)), 'too_large', 1],
      [withMap(many(40_000, 1)), 'invalid_shape', 40_000],
      [{ version: 1, objects: [{ ...deals().objects[0], fields }] }, 'too_large', 1],
      [{ version: 1n, objects: [] }, 'invalid_shape', 1],
      [undefined, 'invalid_shape', 1],
    ];
    const started = performance.now();
    for (const [plan, code, count] of plans) {
      const { plan: none, issues } = checkPlan({ plan, objects: [], targets: [] });
      expect([none, issues[0]?.code, issues.length]).toEqual([null, code, count]);
    }
    expect(performance.now() - started).toBeLessThan(5000);
  });

  it('first the state of the project, then the version, then the plan', async () => {
    const id = await make(TABLES);
    const wrong = planOf(object('gone', 'gone', []));
    expect(refusalOf(await save(id, wrong, 7))).toBe('CONFLICT version');
    const run = await addRun(ws, { projectId: id, kind: 'collect', state: 'paused' });
    expect(refusalOf(await save(id, wrong, 7))).toBe('CONFLICT run_active');
    await sql(
      ws,
      `update tenant.intake_runs set state = 'done' where tenant_id = $1::uuid and id = $2::uuid`,
      [run],
    );
    expect(refusalOf(await save(id, wrong))).toMatch(/^VALIDATION/);
    ok(await as('projects.update', { projectId: id, state: 'closed' }));
    expect(refusalOf(await save(id, deals(NAME)))).toBe('CONFLICT project_closed');
    expect((await get(id)).planVersion).toBe(0);
  });
});

// ---------- what is saved ----------

describe('intake.plan.save and intake.plan.get', () => {
  it('before the first plan: the tables without a type, and what the person may import into', async () => {
    const projectId = await make({ people: ['Name'] });
    const { targets, ...answer } = await get(projectId);
    expect(answer).toEqual({
      checks: [],
      plan: null,
      planVersion: 0,
      tables: [{ table: 'people', target: null }],
      open: [],
      stillToAsk: [],
      issues: [],
      needs: NOTHING,
    });
    const company = targets.find(({ key }: TargetType) => key === 'company');
    expect(company).toMatchObject({ labels: ['Company', 'Companies'] });
    const deal = targets.find(({ key }: TargetType) => key === 'deal');
    expect(deal.fields.find(({ key }: { key: string }) => key === 'x_number')).toEqual({
      key: 'x_number',
      labels: ['Number', 'Nummer'],
      type: 'text',
      required: false,
      writable: false,
      indexed: false,
    });
    // A person who only reads may import into nothing.
    expect((await get(await make({ people: ['Name'] }, 'viewer'), 'viewer')).targets).toEqual([]);
  });

  it('saves a plan: its version, no preview any more, and what it needs that is not there', async () => {
    const projectId = await make({ deals: ['Name', 'Stage', 'Paid'], pets: ['Pet'], more: ['X'] });
    const run = await addRun(ws, { projectId, kind: 'preview', state: 'done' });
    await sql(
      ws,
      `update tenant.intake_projects set preview_run_id = $3::uuid, touched_at = now() - interval '1 day'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId, run],
    );
    const newField = { newField: { key: 'paid', type: 'choice', label: 'Paid' } } as const;
    const stage = choice({
      Won: { optionId: 'won' },
      Maybe: { newOption: 'Maybe' },
      maybe: { newOption: ' maybe' },
      Later: { newOption: 'Later' },
    });
    const pet = { newType: { key: 'pet', label: 'Pet' } };
    const petName = { newField: { key: 'pet', type: 'text', label: 'Pet' } } as const;
    const plan = planOf(
      object('deals', 'deal', [
        field('name', 'Name'),
        field('stage', 'Stage', stage),
        field(newField, 'Paid', choice({ yes: { newOption: 'Maybe' } })),
      ]),
      object('pets', pet, [field(petName, 'Pet')]),
    );
    const saved = ok(await save(projectId, plan));
    expect(saved).toMatchObject({
      plan,
      planVersion: 1,
      tables: [
        { table: 'deals', target: { typeKey: 'deal' } },
        { table: 'pets', target: pet },
        { table: 'more', target: null },
      ],
      issues: [],
      needs: { types: 1, fields: 2, options: 3 },
    });
    expect(await get(projectId)).toEqual(saved);
    expect(await rowOf(projectId)).toMatchObject({ plan, version: 1, preview: null });
    const [touched] = await sql<{ fresh: boolean }>(
      ws,
      `select touched_at > now() - interval '1 hour' as fresh from tenant.intake_projects
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId],
    );
    expect(touched).toEqual({ fresh: true });
    const log = (await logOf(ws, projectId)).slice(-2);
    expect(log).toEqual(
      expect.arrayContaining([
        {
          log: 'audit',
          name: 'intake.plan.save',
          object: `intake_project ${projectId}`,
          // Of the tables `deals` and `pets` everything is new: two types and the use of four columns.
          detail: { projectId, planVersion: 1, settled: 6 },
        },
        { log: 'event', name: 'intake.project.changed', object: null, detail: { projectId } },
      ]),
    );
    // A warning stops nothing, and is told.
    const less = ok(await save(projectId, planOf(object('deals', 'deal', [])), 1));
    expect(less.planVersion).toBe(2);
    expect(less.issues).toEqual([
      { path: 'objects.0.target.name', code: 'required_not_mapped', level: 'warning' },
      { path: 'objects.0.target.stage', code: 'required_not_mapped', level: 'warning' },
      ...[0, 1, 2].map((n) => ({
        path: `objects.0.columns.${n}`,
        code: 'column_not_used',
        level: 'warning',
      })),
    ]);
  });

  it('names of the prototype in a map of choices: from the save to the value of a row', async () => {
    const id = await make({ deals: ['Id', 'Stage'] });
    const names = ['constructor', 'toString', 'valueOf', 'hasOwnProperty'];
    const map = Object.fromEntries(
      names.map((name, i) => [name, i % 2 ? { newOption: name } : { optionId: 'won' }]),
    );
    const plan = planOf(object('deals', 'deal', [field('stage', 'Stage', choice(map))]));
    expect(ok(await save(id, plan)).plan).toEqual(plan);
    const stored = (await rowOf(id)).plan?.objects[0] as PlanObject;
    expect(
      names.map((name) => applyPlan(stored, ['Id', 'Stage'], ['1', name]).values.stage),
    ).toEqual(names.map((name) => ({ option: map[name] })));
    const other = applyPlan(stored, ['Id', 'Stage'], ['1', 'isPrototypeOf']);
    expect([other.values.stage, other.issues]).toEqual([undefined, []]);
  });

  it('of two saves at once one is kept, and the other is told', async () => {
    const projectId = await make({ deals: ['Name', 'Title'] });
    const plans = ['Name', 'Title'].map((column) =>
      planOf(object('deals', 'deal', [field('name', column)])),
    );
    const answers = await Promise.all(plans.map((plan) => save(projectId, plan)));
    expect(answers.map(refusalOf).sort()).toEqual(['CONFLICT version', 'answered']);
    const won = plans[answers.findIndex(({ status }) => status === 200)];
    expect(await rowOf(projectId)).toMatchObject({ plan: won, version: 1 });
  });

  it('holds a saved plan against the tables and the rights of now', async () => {
    const projectId = await make({ deals: ['Name', 'Sum'], old: ['Name'] });
    const money: Transform = { kind: 'money', decimal: '.', currency: { fixed: 'SEK' } };
    const plan = planOf(
      object('deals', 'deal', [field('name', 'Name'), field('amount', 'Sum', money)]),
      object('old', 'company', [field('name', 'Name')]),
    );
    ok(await save(projectId, plan));
    await stage(projectId, { deals: ['Name', 'Total'] });
    const errors = async (who?: 'limited') =>
      (await get(projectId, who)).issues
        .filter(({ level }: { level: string }) => level === 'error')
        .map(({ path, code }: { path: string; code: string }) => `${path} ${code}`);
    const gone = [
      'objects.0.fields.1.from.column unknown_column',
      'objects.1.source unknown_source',
    ];
    expect(await errors()).toEqual(gone);
    // The same for a table that is only out of date.
    await stage(projectId, { deals: ['Name', 'Sum'] }, 'stale');
    expect((await get(projectId)).tables).toEqual([]);
    expect(await errors()).toEqual(['objects.0.source unknown_source', gone[1]]);
    // A person who sees no amounts and may import no companies.
    await stage(projectId, { deals: ['Name', 'Sum'], old: ['Name'] });
    await sql(
      ws,
      `update tenant.intake_projects set owner_user_id = $3::uuid
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId, ws.members.limited.userId],
    );
    expect(await errors('limited')).toEqual([
      'objects.0.fields.1.to.fieldKey unknown_field',
      'objects.1.target.typeKey unknown_type',
    ]);
    const { targets } = await get(projectId, 'limited');
    expect(targets.map(({ key }: TargetType) => key)).toEqual(['deal']);
    expect(targets[0].fields.map(({ key }: { key: string }) => key)).not.toContain('amount');
  });

  it('takes 500 columns, and a plan of exactly the largest size', async () => {
    const columns = Array.from({ length: 500 }, (_, i) => `Column ${i + 1}`);
    const projectId = await make({ wide: columns });
    const fields = columns
      .slice(0, 200)
      .map((column, i) =>
        field({ newField: { key: `f_${i}`, type: 'text', label: column } }, column),
      );
    const wide = ok(await save(projectId, planOf(object('wide', 'company', fields))));
    expect(wide.needs).toEqual({ ...NOTHING, fields: 200 });
    expect(wide.issues.map(({ code }: { code: string }) => code)).toEqual([
      'required_not_mapped',
      ...Array(300).fill('column_not_used'),
    ]);

    const padded = (constant: string) =>
      planOf(object('wide', 'company', [field('address', { constant })]));
    const room = 524_288 - JSON.stringify(padded('')).length;
    expect(refusalOf(await save(projectId, padded('x'.repeat(room + 1)), 1))).toBe(
      'VALIDATION :too_large',
    );
    expect(ok(await save(projectId, padded('x'.repeat(room)), 1)).planVersion).toBe(2);
  });
});

// ---------- what is open ----------

describe('what a proposal left open', () => {
  const cells = (columns: Record<string, string[]>): SourceTable['rows'] => {
    const lists = Object.values(columns);
    return (lists[0] ?? []).map((_, r) => lists.map((list) => list[r] ?? null));
  };
  /**
   * The tables staged, and what the rules of the package make of them, saved as a job would. The stage
   * of a deal has the concept that the bindings of the template will give it (TIMPP).
   */
  async function proposed(tables: Record<string, Record<string, string[]>>, toAsk: Json[] = []) {
    const projectId = await make(
      Object.fromEntries(Object.entries(tables).map(([name, c]) => [name, Object.keys(c)])),
    );
    const { targets } = (await get(projectId)) as { targets: TargetType[] };
    const deal = targets.find(({ key }) => key === 'deal')?.fields;
    Object.assign(deal?.find(({ key }) => key === 'stage') ?? {}, {
      concepts: ['record.status'],
    });
    const { plan, open } = proposePlan({
      tables: Object.entries(tables).map(([name, columns]) => {
        const table: SourceTable = { name, columns: Object.keys(columns), rows: cells(columns) };
        return { table, profiles: detectColumns(table) };
      }),
      targets,
      dictionary: loadDictionary(['en', 'sv']),
      hints: { allowNewFields: true, defaultCurrency: 'SEK' },
    });
    const input = { projectId, expectedVersion: 0, plan, open, toAsk };
    expect(await savePlan(ws.db, actor(), input)).toBe(1);
    return { projectId, plan, open };
  }

  it('shows the type of every table, also when nothing is open', async () => {
    // Taken for sales, though it may as well be a list of invoices: so a person has to see it.
    const { projectId, open } = await proposed({
      list: {
        Name: ['Ek', 'Lund', 'Berg'],
        Status: ['Won', 'Lost', 'Won'],
        Amount: ['100.50', '200.75', '300.25'],
      },
    });
    expect(open).toEqual([]);
    const answer = await get(projectId);
    expect(answer.open).toEqual([]);
    expect(answer.tables).toEqual([{ table: 'list', target: { typeKey: 'deal' } }]);
    expect(answer.issues.filter(({ level }: { level: string }) => level === 'error')).toEqual([]);
  });

  it('says what is open of tables nobody has seen, until the plan settles it', async () => {
    const toAsk = [{ table: 'people', from: 0, type: true }, { any: ['thing'] }];
    const people = {
      'First name': ['Ada', 'Bo', 'Cy'],
      'Last name': ['Ek', 'Lund', 'Berg'],
      Email: ['ada@example.com', 'bo@example.com', 'cy@example.com'],
      'Works at': ['Acme', 'Acme', 'Bolt'],
      Company: ['Acme', 'Acme', 'Bolt'],
      Joined: ['01/02/2024', '03/04/2024', '05/06/2024'],
    };
    const odd = { Zork: ['a b', 'c d', 'e f'], Blip: ['q r', 's t', 'u v'] };
    const { projectId, plan, open } = await proposed({ people, odd }, toAsk);
    const kinds = open.map((item) =>
      'column' in item ? `${item.kind} ${item.column}` : item.kind,
    );
    expect(kinds).toEqual(['reference_unresolved Company', 'date_order Joined', 'type_unknown']);
    const answer = await get(projectId);
    expect(answer).toMatchObject({
      open,
      stillToAsk: toAsk,
      tables: [
        { table: 'people', target: { typeKey: 'contact' } },
        { table: 'odd', target: null },
      ],
    });

    // Saved again as it is, it answers no question.
    const again = ok(await save(projectId, plan, 1));
    expect(again).toMatchObject({ planVersion: 2, open, stillToAsk: toAsk });

    // The type of the other table and the column: the date is still read by the guess.
    const next = structuredClone(plan);
    next.objects.push(object('odd', 'company', [field('name', 'Zork')]));
    next.objects[0]?.fields.push(field('job_title', 'Company'));
    const settled = ok(await save(projectId, next, 2));
    expect(settled.open).toEqual([{ kind: 'date_order', table: 'people', column: 'Joined' }]);
    expect(settled.stillToAsk).toEqual(toAsk);

    // With the last answer nothing is left to ask about either.
    const last = structuredClone(next);
    const joined = last.objects[0]?.fields.find(({ transform }) => transform.kind === 'date');
    expect(joined?.transform).toMatchObject({ kind: 'date' });
    Object.assign(joined?.transform ?? {}, { format: 'dd.MM.yyyy' });
    expect(ok(await save(projectId, last, 3))).toMatchObject({ open: [], stillToAsk: [] });
    expect(await rowOf(projectId)).toMatchObject({ open: [], toAsk: [], version: 4 });
  });

  it('asks nothing about a table whose file was removed, and asks again when it is back', async () => {
    const toAsk = [{ table: 'odd' }];
    const odd = { Zork: ['a b', 'c d', 'e f'], Blip: ['q r', 's t', 'u v'] };
    const people = { 'First name': ['Ada', 'Bo', 'Cy'], Email: ['a@x.se', 'b@x.se', 'c@x.se'] };
    const { projectId, plan, open } = await proposed({ people, odd }, toAsk);
    const asked = { kind: 'type_unknown', table: 'odd' };
    expect(open).toContainEqual(asked);
    // As `files.remove` leaves it: the table stays, out of date, and a plan that names it is refused.
    const setState = (state: string) =>
      sql(
        ws,
        `update tenant.intake_objects set state = $3
          where tenant_id = $1::uuid and project_id = $2::uuid and object_key = 'odd'`,
        [projectId, state],
      );
    await setState('stale');
    expect((await get(projectId)).open).not.toContainEqual(asked);
    await setState('ready');
    expect(await get(projectId)).toMatchObject({ open, stillToAsk: toAsk });
    // A plan saved without the table leaves nothing to ask about it, nor to ask the model.
    await setState('stale');
    const answer = ok(await save(projectId, plan, 1));
    expect(answer).toMatchObject({ open: [], stillToAsk: [] });
    expect(await rowOf(projectId)).toMatchObject({ open: [], toAsk: [] });
  });

  it('is settled by any use of the column in its own table, and gone with the table', () => {
    const ask = (column: string): OpenItem => ({ kind: 'column_unmatched', table: 'a', column });
    const open = ['Id', 'Cur', 'Part', 'There', 'Free', 'Lost'].map(ask);
    const money: Transform = { kind: 'money', decimal: '.', currency: { column: 'Cur' } };
    const joined = { columns: ['Part', 'Sum'], join: ' ' };
    const byColumn: Transform = { kind: 'reference', object: 'a', by: { column: 'There' } };
    const plan = planOf(
      object('a', 'x', [field('sum', 'Sum', money), field('t', joined)], { sourceId: 'Id' }),
      object('b', 'x', [field('r', 'Free', byColumn)]),
    );
    const tables = [{ key: 'a', columns: ['Id', 'Cur', 'Part', 'Sum', 'There', 'Free'] }];
    expect(stillOpen(open, plan, null, tables)).toEqual([ask('There'), ask('Free')]);
    expect(stillOpen(open, plan, null, [])).toEqual([]);
    expect(needsOf(null)).toEqual(NOTHING);
  });

  it('savePlan of a job writes what it is given; of a person only into their own project', async () => {
    const projectId = await make({ deals: ['Name'] });
    const plan = planOf(object('deals', 'deal', [field('name', 'Name')]));
    const input = { projectId, expectedVersion: 0, plan };
    const job = { userId: null, staffId: null, requestId: 'plan-test-job' };
    const other = { ...job, userId: ws.members.sales.userId };
    await expect(savePlan(ws.db, other, input)).rejects.toThrow('not found');
    const open: OpenItem[] = [{ kind: 'type_unknown', table: 'elsewhere' }];
    expect(await savePlan(ws.db, job, { ...input, open, toAsk: [1] })).toBe(1);
    expect(await rowOf(projectId)).toMatchObject({ plan, open, toAsk: [1], version: 1 });
    await expect(savePlan(ws.db, job, input)).rejects.toMatchObject({ reason: 'version' });
    await addRun(ws, { projectId, kind: 'load' });
    const second = { ...input, expectedVersion: 1 };
    await expect(savePlan(ws.db, job, second)).rejects.toMatchObject({ reason: 'run_active' });
  });
});
