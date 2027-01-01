// The wishes from an import's plan and a connected platform (autobuild/SPEC.md Q40.517, Q40.574):
// `wishesOf` and `placesOf`, and that `intake-setup` takes what they give. No database.
import type { LiveObject } from '@erp/config';
import { type IntakePlan, type OptionRef, type PlanField, planSchema } from '@erp/intake';
import { describe, expect, it } from 'vitest';
import { intakeSetupViewSchema } from '../../../api-contract/src/contract/intake/setup.ts';
import { deepFreeze, Rng } from '../../../config/test/gen.ts';
import { needsOf } from '../../src/intake/plan.ts';
import { placesOf, type SourceInfoPage, wishesOf } from '../../src/intake/setup-wishes.ts';
import type { SourceField, SourcePipeline } from '../../src/intake/sources/define.ts';
import {
  labelKey,
  proposeSetup,
  type SetupItem,
  setupOps,
  type Wishes,
  type WishField,
  wishKeys,
} from '../../src/intake-setup/index.ts';
import { hintsOf } from '../intake-setup/gen.ts';
import { applyBatches, CRM, EMPTY, ids, liveOf, unsound } from '../intake-setup/support.ts';

const LIVE = deepFreeze(liveOf(CRM, EMPTY));

// ---------- plans ----------

type Table = IntakePlan['objects'][number];
const planOf = (...objects: Table[]): IntakePlan => ({ version: 1, objects });
const toNew = (key: string, label = key) => ({ newType: { key, label } });
const table = (source: string, target: Table['target'], ...fields: PlanField[]): Table => ({
  source,
  target,
  match: { by: 'link' },
  fields,
});
type NewField = Extract<PlanField['to'], { newField: unknown }>['newField'];
const planned = (
  to: PlanField['to'],
  column: string,
  transform: PlanField['transform'],
): PlanField => ({ to, from: { column }, transform, onError: 'skip_value' });
/** A new field named after its column, unless it has a label. */
const added = (
  column: string,
  type: NewField['type'],
  transform: PlanField['transform'],
  label = column,
): PlanField =>
  planned(
    { newField: { key: labelKey(column).replace(/\W/g, '_'), type, label } },
    column,
    transform,
  );
const text = (column: string, label?: string) => added(column, 'text', { kind: 'text' }, label);
const fresh = (...labels: string[]): Record<string, OptionRef> =>
  Object.fromEntries(labels.map((label) => [label, { newOption: label }]));
const one = (map: Record<string, OptionRef>): PlanField['transform'] => ({
  kind: 'choice',
  map,
  other: 'new',
});
const many = (map: Record<string, OptionRef>): PlanField['transform'] => ({
  kind: 'multiChoice',
  separator: '|',
  map,
  other: 'new',
});
const choice = (column: string, ...labels: string[]) =>
  added(column, 'choice', one(fresh(...labels)));

const live = (typeKey: string, fieldKey: string) => {
  const type = LIVE.find((o) => o.kind === 'record_type' && o.key === typeKey);
  const field = LIVE.find(
    (o): o is LiveObject<'field'> =>
      o.kind === 'field' && o.key === fieldKey && o.body.typeId === type?.id,
  );
  if (!type || !field) throw new Error(`no ${typeKey}.${fieldKey}`);
  return { typeId: type.id, fieldId: field.id, options: field.body.options ?? [] };
};

// ---------- the platform ----------

const said = (column: string, more: Partial<SourceField> = {}): SourceField => ({
  key: column,
  column,
  label: column,
  custom: false,
  type: 'text',
  ...more,
});
const labelled = (...labels: string[]) => labels.map((label, i) => ({ value: `v${i}`, label }));
const fieldsPage = (object: string, ...items: unknown[]): SourceInfoPage => ({
  kind: 'fields',
  object,
  items,
});
const pipelinesPage = (...items: unknown[]): SourceInfoPage => ({
  kind: 'pipelines',
  object: '',
  items,
});
type Stage = SourcePipeline['stages'][number];
const stage = (id: string, label: string, order: number, outcome: Stage['outcome'] = 'open') => ({
  id,
  label,
  order,
  outcome,
});

const wish = (
  plan: IntakePlan,
  info: readonly SourceInfoPage[] = [],
  before?: Wishes,
  targets: readonly LiveObject[] = LIVE,
) => wishesOf({ plan, info, targets, language: 'sv', ...(before && { before }) });
const fieldOf = (wishes: Wishes, key: string): WishField => {
  const found = wishes.fields.filter((f) => f.key === key);
  expect(found).toHaveLength(1);
  return found[0] as WishField;
};
const labelsOf = (of: { options?: { label: string }[] } | undefined) =>
  of?.options?.map(({ label }) => label);

// ---------- generated plans ----------

const WORDS = ['Region', 'region', 'Källa', 'Телефон', '状態', 'C', 'C++', '=1+1', 'constructor'];
const CELLS = ['cell-a', 'cell-b', 'cell-c', '__proto__'];

/** A plan of several tables that often name the same types, fields and options. */
function planFrom(seed: number): IntakePlan {
  const rng = new Rng(seed);
  const shape = new Map<string, NewField['type']>();
  const existing = [
    ['deal', 'stage'],
    ['contact', 'tags'],
    ['task', 'priority'],
  ] as const;
  const sources = Array.from({ length: 1 + rng.int(6) }, (_, i) => `t${i}`);
  const map = (typeKey?: string, fieldKey?: string): Record<string, OptionRef> => {
    const options = typeKey && fieldKey ? live(typeKey, fieldKey).options : [];
    return Object.fromEntries(
      [...CELLS, ...WORDS]
        .filter(() => rng.chance(0.4))
        .map((cell) => [
          cell,
          options.length > 0 && rng.chance(0.4)
            ? { optionId: rng.pick(options).id }
            : { newOption: rng.pick(WORDS) },
        ]),
    );
  };
  const objects = sources.map((source): Table => {
    const own = rng.chance(0.5) ? rng.pick(existing) : undefined;
    const key = `x${rng.int(3)}`;
    const target = own ? { typeKey: own[0] } : toNew(key, `Type ${key}`);
    const fields: PlanField[] = [];
    for (let n = 0; n < 5; n++) {
      if (rng.chance(0.4)) continue;
      const id = `${own?.[0] ?? key} f${n}`;
      const type =
        shape.get(id) ??
        rng.pick(['text', 'number', 'choice', 'multiChoice', 'reference'] as const);
      shape.set(id, type);
      const transform = {
        text: { kind: 'text' },
        number: { kind: 'number', decimal: '.' },
        choice: one(map()),
        multiChoice: many(map()),
        reference: { kind: 'reference', object: rng.pick(sources), by: 'sourceId' },
      }[type as 'text'] as PlanField['transform'];
      const to = { newField: { key: `f${n}`, type, label: `Field ${n}` } };
      fields.push(planned(to, `Column ${n}`, transform));
    }
    if (own && rng.chance(0.7)) {
      const kind = own[1] === 'tags' ? many : one;
      fields.push(planned({ fieldKey: own[1] }, 'Own', kind(map(...own))));
    }
    if (rng.chance(0.3)) {
      fields.push(planned({ system: 'ownerId' }, 'Owner', { kind: 'user', by: 'email' }));
    }
    return table(source, target, ...fields);
  });
  return planOf(...objects);
}

describe('plan:', () => {
  const seeds = Array.from({ length: 120 }, (_, i) => i + 1);

  it('counts the same things as needsOf over 120 generated plans', () => {
    const total = { types: 0, fields: 0, options: 0 };
    for (const seed of seeds) {
      const plan = planFrom(seed);
      expect(planSchema.safeParse(plan).success, `seed ${seed}`).toBe(true);
      const { wishes, more, passedOver } = wish(plan);
      const counts = {
        types: wishes.types.length,
        fields: wishes.fields.length,
        options: [...wishes.fields, ...wishes.options].flatMap((w) => w.options ?? []).length,
      };
      expect(counts, `seed ${seed}`).toEqual(needsOf(plan));
      expect([more, passedOver]).toEqual([0, 0]);
      for (const k of ['types', 'fields', 'options'] as const) total[k] += counts[k];
    }
    // The generator makes all three, and many of them.
    expect(Math.min(...Object.values(total))).toBeGreaterThan(50);
  });

  it('gives an equal result for equal input, and changes none of it', () => {
    for (const seed of seeds.slice(0, 20)) {
      const plan = deepFreeze(planFrom(seed));
      const info = deepFreeze([fieldsPage('t0', said('Column 1', { label: 'Named' }))]);
      expect(wish(plan, info)).toEqual(wish(structuredClone(plan), structuredClone(info)));
    }
  });

  it('holds no cell of the maps, only the labels the plan gives', () => {
    for (const seed of seeds) {
      expect(JSON.stringify(wish(planFrom(seed)))).not.toContain('cell-');
    }
  });

  it('makes one wish of a field and an option two tables name', () => {
    const target = toNew('boat', 'Boat');
    const plan = planOf(
      table('a', target, choice('Kind', 'Sail', 'Motor')),
      table('b', target, choice('Kind', 'motor', 'Row')),
    );
    const { wishes } = wish(plan);
    expect(wishes).toEqual({
      language: 'sv',
      types: [{ key: 'boat', label: 'Boat', pluralLabel: 'Boat' }],
      fields: [
        {
          key: 'kind',
          owner: { newType: 'boat' },
          label: 'Kind',
          type: 'choice',
          options: [
            { key: 'sail', label: 'Sail', order: 0 },
            { key: 'motor', label: 'Motor', order: 1 },
            { key: 'row', label: 'Row', order: 2 },
          ],
        },
      ],
      options: [],
    });
  });

  it('gives the new options of an existing field under the ids of its type and field', () => {
    const { typeId, fieldId } = live('deal', 'stage');
    const map: Record<string, OptionRef> = {
      Vunnen: { optionId: 'won' },
      Demo: { newOption: 'Demo' },
    };
    const to = planned({ fieldKey: 'stage' }, 'Stage', one(map));
    const { wishes } = wish(planOf(table('a', { typeKey: 'deal' }, to)));
    expect(wishes.fields).toEqual([]);
    expect(wishes.options).toEqual([
      {
        key: `${typeId}:${fieldId}`,
        typeId,
        fieldId,
        options: [{ key: 'demo', label: 'Demo', order: 0 }],
      },
    ]);
  });

  it('takes the target of a reference from the table the plan names', () => {
    const refer = (column: string, object: string) =>
      added(column, 'reference', { kind: 'reference', object, by: 'sourceId' });
    const plan = planOf(
      table('boats', toNew('boat'), refer('Firm', 'firms'), refer('Crew', 'crews')),
      table('crews', toNew('crew'), refer('Lost', 'nowhere')),
      table('firms', { typeKey: 'company' }),
    );
    const { fields } = wish(plan).wishes;
    const typeId = LIVE.find((o) => o.kind === 'record_type' && o.key === 'company')?.id;
    expect(fields.map(({ target }) => target)).toEqual([
      { typeId },
      { newType: 'crew' },
      undefined,
    ]);
    expect(fields[2]).not.toHaveProperty('target');
  });

  it('counts what the plan needs in a type or field the person does not see', () => {
    const plan = planOf(
      table('a', { typeKey: 'deal' }, text('Extra')),
      table('b', { typeKey: 'contact' }, planned({ fieldKey: 'tags' }, 'T', many(fresh('A', 'B')))),
    );
    const { typeId } = live('deal', 'stage');
    const { fieldId } = live('contact', 'tags');
    const seen = LIVE.filter((o) => o.id !== typeId && o.id !== fieldId);
    expect(wish(plan, [], undefined, seen)).toEqual({
      wishes: { language: 'sv', types: [], fields: [], options: [] },
      more: 0,
      passedOver: 2,
    });
  });
});

describe('platform:', () => {
  it('makes one item of a field both name, with the options no row held', () => {
    const plan = planOf(table('deals', toNew('job'), choice('cf_1', 'Web', 'Fair')));
    const field = said('cf_1', {
      key: 'abc',
      label: 'Lead source',
      type: 'choice',
      options: labelled('Phone', 'web', 'Mail'),
    });
    const { wishes, passedOver } = wish(plan, [fieldsPage('deals', field, said('other'))]);
    expect(passedOver).toBe(0);
    expect(wishes.fields).toHaveLength(1);
    expect(fieldOf(wishes, 'cf_1')).toMatchObject({ label: 'Lead source', type: 'choice' });
    expect(fieldOf(wishes, 'cf_1').options).toEqual([
      { key: 'phone', label: 'Phone', order: 0 },
      { key: 'web', label: 'web', order: 1 },
      { key: 'mail', label: 'Mail', order: 2 },
      { key: 'fair', label: 'Fair', order: 3 },
    ]);
  });

  it('keeps a label a person gave, and the type of the plan', () => {
    const plan = planOf(table('deals', toNew('job'), text('cf_1', 'Our name'), text('cf_2')));
    const options = labelled('A', 'B');
    const { wishes } = wish(plan, [
      fieldsPage('deals', said('cf_1', { label: 'Theirs' })),
      fieldsPage('deals', said('cf_2', { label: 'Size', type: 'choice', options })),
      fieldsPage('people', said('cf_2', { label: 'Another table' })),
    ]);
    expect(fieldOf(wishes, 'cf_1').label).toBe('Our name');
    expect(fieldOf(wishes, 'cf_2')).toEqual({
      key: 'cf_2',
      owner: { newType: 'job' },
      label: 'Size',
      type: 'text',
    });
  });

  it('gives no second place to an option the plan has one for', () => {
    const map: Record<string, OptionRef> = {
      Kund: { newOption: 'Customer' },
      Customer: { newOption: 'Customer' },
    };
    const own = { Vunnen: { optionId: 'won' }, Demo: { newOption: 'Demo' } };
    const plan = planOf(
      table(
        'deals',
        { typeKey: 'deal' },
        added('Kind', 'choice', one(map)),
        planned({ fieldKey: 'stage' }, 'Step', one(own)),
      ),
    );
    const existing = live('deal', 'stage').options[0]?.label.en as string;
    const { wishes } = wish(plan, [
      fieldsPage(
        'deals',
        said('Kind', { type: 'choice', options: labelled('Kund', 'Customer', 'Partner') }),
        said('Step', { type: 'choice', options: labelled(existing, 'Vunnen', 'Demo', 'Later') }),
      ),
    ]);
    expect(labelsOf(fieldOf(wishes, 'kind'))).toEqual(['Customer', 'Partner']);
    expect(labelsOf(wishes.options[0])).toEqual(['Demo', 'Later']);
  });

  const pipelines = (field = 'pipeline_id') =>
    ['Sales', 'Service'].map((label, p) => ({
      id: `${p + 1}`,
      label,
      object: 'deals',
      field,
      // Not in their order, and "Done" is in both with another outcome.
      stages: [
        stage(`${p}5`, 'Done', 9, p === 0 ? 'won' : 'lost'),
        ...[1, 2, 3, 4].map((n) => stage(`${p}${n}`, `${label} ${n}`, n)),
        stage(`${p}0`, 'New', 0, null),
      ],
    }));

  it('puts two pipelines with 12 stages to their two columns, by the ids the rows hold', () => {
    const plan = planOf(
      table(
        'deals',
        toNew('job'),
        choice('pipeline', '1', '2'),
        choice('stage_id', '00', '05', '13', '14', '77'),
        choice('Status', 'open', 'won', 'lost'),
      ),
    );
    const { wishes, passedOver } = wish(plan, [
      fieldsPage(
        'deals',
        said('pipeline', { key: 'pipeline_id', type: 'reference' }),
        said('stage_id', { type: 'reference', label: 'Stage' }),
      ),
      pipelinesPage(...pipelines()),
    ]);
    expect(passedOver).toBe(0);
    expect(fieldOf(wishes, 'pipeline')).toMatchObject({
      role: 'pipeline',
      options: [
        { key: '1', label: 'Sales', order: 0 },
        { key: '2', label: 'Service', order: 1 },
      ],
    });
    const stages = fieldOf(wishes, 'stage_id');
    expect(stages).toMatchObject({ role: 'stage', label: 'Stage', type: 'choice' });
    expect(stages.options).toHaveLength(13);
    expect(stages.options?.map(({ key }) => key)).toEqual([
      '00',
      '01',
      '02',
      '03',
      '04',
      '05',
      '10',
      '11',
      '12',
      '13',
      '14',
      '15',
      '77',
    ]);
    expect(stages.options?.[0]).toEqual({ key: '00', label: 'New', order: 0 });
    expect(stages.options?.[5]).toEqual({ key: '05', label: 'Done', order: 5, outcome: 'won' });
    expect(stages.options?.[11]).toEqual({ key: '15', label: 'Done', order: 11, outcome: 'lost' });
    // A stage deleted since stays as the rows hold it: an id, so its name is open.
    expect(stages.options?.[12]).toEqual({ key: '77', label: '77', order: 12, open: true });
    expect(stages.options?.filter(({ open }) => open)).toHaveLength(1);
    expect(fieldOf(wishes, 'status')).not.toHaveProperty('role');
  });

  it('finds the stages by their labels too; null is no outcome', () => {
    const plan = planOf(
      table('deals', toNew('job'), text('Pipe'), choice('Step', 'new', 'Sales 1', 'Done')),
    );
    const { wishes } = wish(plan, [
      fieldsPage('deals', said('Pipe', { key: 'pipeline_id', options: labelled('Sales') })),
      pipelinesPage(...pipelines()),
    ]);
    const stages = fieldOf(wishes, 'step');
    expect(stages.role).toBe('stage');
    // Both stages of one name stay, so that `intake-setup` sees that their outcomes differ.
    expect(stages.options?.filter(({ label }) => labelKey(label) === 'done')).toEqual([
      { key: 'done', label: 'Done', order: 5, outcome: 'won' },
      { key: 'done~2', label: 'Done', order: 11, outcome: 'lost' },
    ]);
    expect(stages.options).toHaveLength(12);
    expect(stages.options?.[0]).not.toHaveProperty('outcome');
    // The plan reads the pipeline as text: its type stays, the role brings the options.
    expect(fieldOf(wishes, 'pipe')).toMatchObject({ role: 'pipeline', type: 'text' });
    expect(fieldOf(wishes, 'pipe').options?.map(({ key }) => key)).toEqual(['sales', 'service']);
  });

  it('takes no other column for that of the stages', () => {
    const rating = choice('Rating', '1', '2', '3');
    const twice = added('Step', 'text', { kind: 'text' }, 'Step as text');
    twice.to = { newField: { key: 'as_text', type: 'text', label: 'Step as text' } };
    const plan = (...fields: PlanField[]) => planOf(table('deals', toNew('job'), ...fields));
    const stages = [stage('1', 'New', 0), stage('2', 'Won', 1, 'won'), stage('3', 'Lost', 2)];
    const info = [
      fieldsPage('deals', said('Rating', { type: 'choice', options: labelled('1', '2', '3') })),
      pipelinesPage({ id: 'p', label: 'Sales', object: 'deals', field: 'pipeline_id', stages }),
    ];
    // Its rows hold labels that look like the ids of stages; two of three states are stages too.
    const others = wish(plan(rating, choice('Status', 'open', 'won', 'lost')), info);
    expect(others.passedOver).toBe(1);
    for (const field of others.wishes.fields) expect(field).not.toHaveProperty('role');
    // Of two fields one column fills, the choice has the stages.
    const { wishes } = wish(plan(twice, choice('Step', 'New', 'Won'), rating), info);
    expect(wishes.fields.map(({ key, role }) => [key, role])).toEqual([
      ['as_text', undefined],
      ['step', 'stage'],
      ['rating', undefined],
    ]);
  });

  it('finds the stages of a platform whose ids are the labels, in a field that lists them', () => {
    const plan = planOf(table('deals', toNew('job'), choice('Step', 'New', 'Won')));
    const names = ['New', 'Won', 'Lost'];
    const stages = names.map((name, i) => stage(name, name, i, name === 'Won' ? 'won' : null));
    const { wishes, passedOver } = wish(plan, [
      fieldsPage('deals', said('Step', { type: 'choice', options: labelled(...names) })),
      pipelinesPage({ id: 'p', label: 'Sales', object: 'deals', field: 'pipeline_id', stages }),
    ]);
    expect(passedOver).toBe(0);
    expect(fieldOf(wishes, 'step')).toMatchObject({
      role: 'stage',
      options: [
        { key: 'new', label: 'New', order: 0 },
        { key: 'won', label: 'Won', order: 1, outcome: 'won' },
        { key: 'lost', label: 'Lost', order: 2 },
      ],
    });
  });

  it('gives the stages of a field that exists their outcomes', () => {
    const to = planned({ fieldKey: 'stage' }, 'Step', one(fresh('New', 'Done')));
    const plan = planOf(table('deals', { typeKey: 'deal' }, to));
    const [sales] = pipelines();
    const { wishes } = wish(plan, [pipelinesPage(sales)]);
    expect(wishes.fields).toEqual([]);
    expect(wishes.options).toHaveLength(1);
    expect(wishes.options[0]?.options.find(({ key }) => key === 'done')?.outcome).toBe('won');
  });

  it('wishes nothing for a table, a pipeline field or a stage column the plan leaves out', () => {
    const plan = planOf(table('people', toNew('person'), text('Name')));
    const other = [
      fieldsPage('deals', said('Stage', { options: labelled('New') })),
      fieldsPage('people', said('Unused', { type: 'choice', options: labelled('X') })),
      pipelinesPage(...pipelines()),
    ];
    expect(wish(plan, other)).toEqual(wish(plan));

    const without = planOf(table('deals', toNew('job'), text('Name'), choice('Status', 'open')));
    const { wishes, passedOver } = wish(without, other);
    expect(wishes).toEqual(wish(without).wishes);
    // The plan takes the table, but no column of it holds the stages of the two.
    expect(passedOver).toBe(2);
  });

  it('counts every wrong shape, and takes the right ones beside it', () => {
    const plan = planOf(table('deals', toNew('job'), text('cf_1')));
    const good = said('cf_1', { label: 'Named' });
    const [sales] = pipelines();
    const badFields = [
      null,
      7,
      'text',
      [],
      {},
      { ...good, column: 1 },
      { ...good, column: '' },
      { ...good, key: undefined },
      { ...good, label: null },
      { ...good, type: 'json' },
      { ...good, options: {} },
      { ...good, options: [{ value: 1, label: 'One' }] },
      { ...good, options: [null] },
      JSON.parse('{"__proto__": {"key": "cf_1", "column": "cf_1", "label": "x", "type": "text"}}'),
    ];
    const badPipelines = [
      null,
      { ...sales, id: 1 },
      { ...sales, object: undefined },
      { ...sales, field: '' },
      { ...sales, stages: {} },
      { ...sales, stages: [{ ...stage('1', 'New', 0), order: null }] },
      { ...sales, stages: [{ ...stage('1', 'New', 0), order: Number.NaN }] },
      { ...sales, stages: [{ ...stage('1', 'New', 0), outcome: 'maybe' }] },
      { ...sales, stages: [{ id: '1', label: 'New', order: 0 }] },
    ];
    for (const bad of badFields) expect(wish(plan, [fieldsPage('x', bad)]).passedOver).toBe(1);
    for (const bad of badPipelines) expect(wish(plan, [pipelinesPage(bad)]).passedOver).toBe(1);
    const { wishes, passedOver } = wish(plan, [
      fieldsPage('deals', ...badFields, good),
      pipelinesPage(...badPipelines),
    ]);
    expect(passedOver).toBe(badFields.length + badPipelines.length);
    expect(fieldOf(wishes, 'cf_1').label).toBe('Named');
  });

  it('adds to an existing field only what it has room for, after the options of the plan', () => {
    const { options } = live('deal', 'stage');
    const to = planned({ fieldKey: 'stage' }, 'Step', one(fresh('Mine')));
    const plan = planOf(table('deals', { typeKey: 'deal' }, to));
    const names = Array.from({ length: 300 }, (_, i) => `Value ${i}`);
    const page = fieldsPage('deals', said('Step', { type: 'choice', options: labelled(...names) }));
    const { wishes, passedOver } = wish(plan, [page]);
    expect(wishes.options[0]?.options).toHaveLength(200 - options.length);
    expect(labelsOf(wishes.options[0])).toContain('Mine');
    expect(passedOver).toBe(300 - (199 - options.length));
    const items = proposeSetup(wishes, [...LIVE], hintsOf(CRM), ids());
    expect(items.map(({ choice }) => choice)).toEqual(['create']);
  });

  it('adds nothing to a field in a column of a table, whoever asks for it', () => {
    const to = planned({ fieldKey: 'unit' }, 'Unit', one({ Hour: { optionId: 'HUR' } }));
    const page = fieldsPage('lines', said('Unit', { type: 'choice', options: labelled('Pallet') }));
    const given = wish(planOf(table('lines', { typeKey: 'invoice_line' }, to)), [page]);
    expect([given.wishes.options, given.passedOver]).toEqual([[], 1]);

    const { typeId, fieldId } = live('invoice_line', 'unit');
    const options = ['Hour', 'Pallet'].map((label, order) => ({ key: label, label, order }));
    const wishes: Wishes = {
      language: 'en',
      types: [],
      fields: [],
      options: [{ key: 'unit', typeId, fieldId, options }],
    };
    const [item] = proposeSetup(wishes, [...LIVE], hintsOf(CRM), ids());
    expect(item).toMatchObject({ choice: 'leave', notes: ['too_many_options'] });
    // A person who wants the option there all the same, and has an id for it.
    const asked = { ...item, choice: 'create', order: 'last', notes: [] } as unknown as SetupItem;
    const optionIds = { Hour: 'HUR', Pallet: ids(9)() };
    expect(setupOps([{ ...asked, optionIds }], wishes, [...LIVE])).toMatchObject({
      batches: [],
      problems: [{ code: 'too_many_options' }],
    });
    // Without it the field is used as it is.
    const used = { ...asked, choice: 'map', mapTo: fieldId, order: undefined } as SetupItem;
    const out = setupOps([{ ...used, optionIds: { Hour: 'HUR' } }], wishes, [...LIVE]);
    expect([out.batches, out.problems]).toEqual([[], []]);
  });

  it('still shows a new field with too many options as one with too many', () => {
    const plan = planOf(table('deals', toNew('job'), choice('Kind', 'Mine')));
    const names = Array.from({ length: 5_000 }, (_, i) => `Value ${i}`);
    const page = fieldsPage('deals', said('Kind', { type: 'choice', options: labelled(...names) }));
    const { wishes } = wish(plan, [page]);
    expect(fieldOf(wishes, 'kind').options).toHaveLength(201);
    const [, item] = proposeSetup(wishes, [...LIVE], hintsOf(CRM), ids());
    expect(item?.notes).toContain('too_many_options');
  });
});

describe('tags:', () => {
  const several = (column: string, label = column) =>
    added(column, 'multiChoice', many(fresh('VIP')), label);

  it('knows the column by its name or by the key of the platform, whatever its label', () => {
    const plan = planOf(
      table('a', toNew('a'), several('TAGS')),
      table('b', toNew('b'), several('Etiketter')),
      table('c', toNew('c'), several('Tag', 'Märken')),
    );
    const info = [fieldsPage('b', said('Etiketter', { key: 'tags', type: 'multiChoice' }))];
    const { fields } = wish(plan, info).wishes;
    expect(fields.map(({ role, label }) => [role, label])).toEqual([
      ['tags', 'TAGS'],
      ['tags', 'Etiketter'],
      ['tags', 'Märken'],
    ]);
    // So it meets the field the template names, which is called something else.
    const contact = planOf(table('b', { typeKey: 'contact' }, several('Etiketter')));
    const [item] = proposeSetup(wish(contact, info).wishes, [...LIVE], hintsOf(CRM), ids());
    expect(item).toMatchObject({ choice: 'map', mapTo: live('contact', 'tags').fieldId });
  });

  it('gives no role to another multiple-choice column, nor to a tag of one choice', () => {
    const plan = planOf(table('a', toNew('a'), several('Interests'), choice('Tag', 'VIP')));
    for (const field of wish(plan).wishes.fields) expect(field).not.toHaveProperty('role');
  });
});

describe('before:', () => {
  const plan = planOf(
    table('deals', toNew('job'), choice('stage_id', '1', '2'), text('cf_1'), text('cf_2', 'Mine')),
  );
  const info = [
    fieldsPage('deals', said('stage_id', { label: 'Stage' }), said('cf_1', { label: 'Named' })),
    pipelinesPage({
      id: 'p',
      label: 'Sales',
      object: 'deals',
      field: 'pipeline_id',
      stages: [stage('2', 'Won', 2, 'won'), stage('1', 'New', 1), stage('3', 'Lost', 3, 'lost')],
    }),
  ];
  const look = { appName: 'Nordic Boats', logoFileId: ids()() };

  it('keeps the look, with and without the platform', () => {
    const before = { ...wish(plan, info).wishes, look };
    expect(wish(plan, info, before).wishes).toEqual(before);
    expect(wish(plan, [], before).wishes.look).toEqual(look);
    expect(wish(plan).wishes).not.toHaveProperty('look');
  });

  it('fills in what the platform said once its pages are swept', () => {
    const before = wish(plan, info).wishes;
    expect(fieldOf(before, 'stage_id')).toMatchObject({ role: 'stage', label: 'Stage' });
    expect(fieldOf(before, 'stage_id').options).toHaveLength(3);
    expect(wish(plan, [], before).wishes).toEqual(before);
    expect(wish(plan, [fieldsPage('deals')], before).wishes).toEqual(before);
    // What the platform says now goes before what it said.
    const now = [fieldsPage('deals', said('cf_1', { label: 'Newer' }))];
    expect(fieldOf(wish(plan, now, before).wishes, 'cf_1').label).toBe('Newer');
    expect(fieldOf(wish(plan, now, before).wishes, 'stage_id')).not.toHaveProperty('role');
  });

  it('takes the outcomes of the options of a field that exists', () => {
    const to = planned({ fieldKey: 'stage' }, 'stage_id', one(fresh('1', '2')));
    const own = planOf(table('deals', { typeKey: 'deal' }, to));
    const before = wish(own, info).wishes;
    expect(before.options[0]?.options.some(({ outcome }) => outcome !== undefined)).toBe(true);
    expect(wish(own, [], before).wishes).toEqual(before);
  });

  it('takes no wish the plan has no more, nor what a person has changed since', () => {
    const before = wish(plan, info).wishes;
    const place = { optionId: 'x' };
    const later = planOf(
      table(
        'deals',
        toNew('job'),
        added('stage_id', 'choice', one({ '1': { newOption: '1' }, '2': place }), 'Our stage'),
      ),
    );
    const { wishes } = wish(later, [], before);
    expect(wishes.fields.map(({ key }) => key)).toEqual(['stage_id']);
    expect(fieldOf(wishes, 'stage_id').label).toBe('Our stage');
    expect(labelsOf(fieldOf(wishes, 'stage_id'))).toEqual(['New', 'Lost']);
    const elsewhere = planOf(table('deals', toNew('other'), text('cf_1')));
    expect(wish(elsewhere, [], before)).toEqual(wish(elsewhere));
  });
});

describe('hostile:', () => {
  it('cleans and cuts every label, and leaves a formula as text', () => {
    const long = '😀'.repeat(5_000);
    const plan = planOf(
      table('a', toNew('a'), ...['c1', 'c2', 'c3', 'c4', 'c5'].map((c) => text(c))),
    );
    const info = fieldsPage(
      'a',
      said('c1', { label: ' Pay\u0000roll\u202e\u0007 \n\t list ' }),
      said('c2', { label: long }),
      said('c3', { label: '=1+1' }),
      said('c4', { label: '\u0000 \u001b\u2028' }),
      said('c5', { label: '__proto__' }),
    );
    const labels = wish(plan, [info]).wishes.fields.map(({ label }) => label);
    expect(labels).toEqual(['Payroll list', '😀'.repeat(200), '=1+1', 'c4', '__proto__']);
  });

  it('gives an empty label of the plan its key, and passes one of the platform over', () => {
    const map: Record<string, OptionRef> = { a: { newOption: '\u0007' }, b: { newOption: '=1+1' } };
    const plan = planOf(
      table('a', toNew('a', ' \u0007 '), added('K', 'choice', one(map), '\u001b')),
    );
    const options = labelled('', '\u0000\u202e', 'x'.repeat(10_000));
    const { wishes, passedOver } = wish(plan, [
      fieldsPage('a', said('K', { label: 'Given', type: 'choice', options })),
    ]);
    expect(wishes.types).toEqual([{ key: 'a', label: 'a', pluralLabel: 'a' }]);
    expect(fieldOf(wishes, 'k').label).toBe('k');
    // The first empty one is the plan's own empty option, which has no other key than that.
    expect(passedOver).toBe(1);
    expect(labelsOf(fieldOf(wishes, 'k'))).toEqual(['', 'x'.repeat(200), '=1+1']);
  });

  it('counts an option of the platform without a label', () => {
    const plan = planOf(table('a', toNew('a'), choice('K', 'One')));
    const field = said('K', { type: 'choice', options: labelled('', '\u0000 ', 'Two') });
    const { wishes, passedOver } = wish(plan, [fieldsPage('a', field)]);
    expect(labelsOf(fieldOf(wishes, 'k'))).toEqual(['Two', 'One']);
    expect(passedOver).toBe(2);
  });

  it('takes __proto__ and constructor as names like any other', () => {
    const names = ['__proto__', 'constructor', 'toString'];
    const map = Object.fromEntries(names.map((n, i) => [`${i}`, { newOption: n }]));
    const plan = planOf(
      table('__proto__', toNew('a'), added('__proto__', 'choice', one(map), 'X')),
    );
    const options = labelled('hasOwnProperty', '__proto__');
    const { wishes } = wish(plan, [
      fieldsPage('__proto__', said('__proto__', { type: 'choice', options })),
    ]);
    expect(wishes.fields[0]?.options?.map(({ key }) => key)).toEqual([
      'hasownproperty',
      '__proto__',
      'constructor',
      'tostring',
    ]);
    expect(({} as Record<string, unknown>).options).toBeUndefined();
    const items = proposeSetup(wishes, [...LIVE], hintsOf(CRM), ids());
    expect(Object.keys(items[1]?.optionIds ?? {})).toHaveLength(4);
  });

  it('leaves no name open that nobody could give: the contract passes the key __proto__ over', () => {
    const map = fresh('__PROTO__', '7');
    const plan = planOf(table('a', toNew('a'), added('K', 'choice', one(map))));
    const { wishes } = wish(plan, [fieldsPage('a', said('K', { type: 'reference' }))]);
    const [, item] = proposeSetup(wishes, [...LIVE], hintsOf(CRM), ids());
    expect(Object.entries(item?.optionNames ?? {})).toEqual([['7', null]]);
    expect(Object.keys(item?.optionIds ?? {}).sort()).toEqual(['7', '__proto__']);
    const { shape } = intakeSetupViewSchema.shape.items.element;
    expect(shape.optionNames.parse(item?.optionNames)).toEqual({ 7: null });
  });
});

/** The text of a `jsonb` as PostgreSQL gives it, for values without `:` or `,` in a text. */
const stored = (value: unknown) => JSON.stringify(value).replace(/[:,]/g, '$& ');

describe('limits:', () => {
  it('takes more stages than a call takes arguments', () => {
    const stages = Array.from({ length: 1_000 }, (_, i) => stage(`${i}`, `Stage ${i}`, i));
    const many = Array.from({ length: 200 }, (_, p) => ({
      id: `p${p}`,
      label: `Pipeline ${p}`,
      object: 'deals',
      field: 'pipeline_id',
      stages: stages.map((one) => ({ ...one, id: `${p}-${one.id}` })),
    }));
    const plan = planOf(table('deals', toNew('job'), choice('stage_id', '0-0', '7-7')));
    const { wishes, passedOver } = wish(plan, [pipelinesPage(...many)]);
    const { role, options } = fieldOf(wishes, 'stage_id');
    expect([role, (options?.length ?? 0) + passedOver]).toEqual(['stage', 200_000]);
  });

  /** Three tables with 500 choice fields and their types, table by table all from one column. */
  const wide = () => {
    const kinds = (t: number) =>
      Array.from({ length: 167 }, (_, f) =>
        planned({ newField: { key: `f${f}`, type: 'choice', label: `Kind ${f}` } }, 'C', one({})),
      ).slice(t === 0 ? 1 : 0);
    return planOf(...[0, 1, 2].map((t) => table(`t${t}`, toNew(`t${t}`), ...kinds(t))));
  };
  const column = (count: number, length: number) =>
    said('C', {
      type: 'choice',
      options: labelled(...Array.from({ length: count }, (_, i) => `${i} ${'x'.repeat(length)}`)),
    });
  // A request has about 2 s for all it does. Read anew for every field, these took 6 and 34 s.
  it.each([
    ['10,000 options', 10_000, 0],
    ['40 options of 100,000 characters', 40, 100_000],
  ])('reads a column of %s once for the 500 fields that use it', (_, count, length) => {
    const others = Array.from({ length: 9_999 }, (_, i) => said(`c${i}`));
    const info = [0, 1, 2].map((t) => fieldsPage(`t${t}`, column(count, length), ...others));
    const start = performance.now();
    const { wishes, more, passedOver } = wish(wide(), info);
    expect(performance.now() - start).toBeLessThan(2_000);
    expect(Buffer.byteLength(stored(wishes))).toBeGreaterThan(900_000);
    const { types, fields } = wishes;
    expect(types.length + fields.length + more).toBe(503);
    // A field takes 200, and one more shows that there are too many. All the others are told.
    expect(new Set(fields.map((field) => field.options?.length))).toEqual(
      new Set([Math.min(count, 201)]),
    );
    expect(passedOver).toBe(500 * Math.max(0, count - 201));
  });

  it('reads no more of a list than its wishes can take, for as many fields as a plan holds', () => {
    // Without a bound every one of 2,400 fields is compared with every one of 10,000 options.
    const kinds = Array.from({ length: 200 }, (_, f) =>
      planned({ newField: { key: `f${f}`, type: 'choice', label: `${f}` } }, 'C', one({})),
    );
    const tables = Array.from({ length: 12 }, (_, t) => `t${t}`);
    const plan = planOf(...tables.map((key) => table(key, toNew(key), ...kinds)));
    const info = tables.map((key) => fieldsPage(key, column(10_000, 0)));
    const start = performance.now();
    const { passedOver } = wish(plan, info);
    expect(performance.now() - start).toBeLessThan(2_000);
    expect(passedOver).toBe(2_400 * (10_000 - 201));
  });

  it('keeps of the options of a long list those the plan names, wherever they stand', () => {
    const stages = Array.from({ length: 5_000 }, (_, i) =>
      stage(`${i}`, `Stage ${i}`, i, i === 4_321 ? 'won' : i === 4_500 ? 'lost' : 'open'),
    );
    const { options } = live('deal', 'stage');
    const known = { optionId: options[0]?.id as string };
    // One by its label, in a column that holds ids.
    const cells = {
      4321: { newOption: '4321' },
      4997: known,
      4998: known,
      4999: known,
      'Stage 4500': { newOption: 'Stage 4500' },
    };
    const to = planned({ fieldKey: 'stage' }, 'st', one(cells));
    const plan = planOf(table('deals', { typeKey: 'deal' }, to));
    const { wishes, passedOver } = wish(plan, [
      pipelinesPage({ id: 'p', label: 'P', object: 'deals', field: 'pipe', stages }),
    ]);
    const wished = wishes.options[0]?.options ?? [];
    expect(wished).toHaveLength(200 - options.length);
    expect(wished.find(({ key }) => key === '4321')).toMatchObject({
      label: 'Stage 4321',
      outcome: 'won',
    });
    expect(wished.find(({ key }) => key === 'stage 4500')).toMatchObject({ outcome: 'lost' });
    // The plan has a place for the last three already, so they are neither wished nor passed over.
    expect(passedOver).toBe(4_997 - wished.length);
  });

  it('counts the bytes as the column of the wishes does, with the spaces of jsonb', () => {
    const map = fresh(...Array.from({ length: 200 }, (_, i) => `${i}`));
    const fields = Array.from({ length: 180 }, (_, f) => added(`c${f}`, 'choice', one(map)));
    const { wishes, more } = wish(planOf(table('a', toNew('a'), ...fields)));
    const bytes = Buffer.byteLength(stored(wishes));
    expect(bytes).toBeLessThanOrEqual(1_048_576);
    expect(bytes + Buffer.byteLength(stored(wishes.fields[0])) + 200).toBeGreaterThan(1_048_576);
    expect(wishes.fields.length + more).toBe(180);
    expect(more).toBeGreaterThan(0);
  });

  it('gives 500 wishes of 10,000 new fields, and counts the rest', () => {
    const tables = Array.from({ length: 50 }, (_, t) =>
      table(`t${t}`, toNew(`t${t}`), ...Array.from({ length: 200 }, (_, f) => text(`c${f}`))),
    );
    const { wishes, more } = wish(planOf(...tables));
    expect([wishes.types.length, wishes.fields.length, more]).toEqual([50, 450, 9_550]);
  });

  it('takes types, fields and options of the plan before what only the platform has', () => {
    const fields = Array.from({ length: 497 }, (_, f) => text(`c${f}`));
    const { options } = live('task', 'priority');
    const kept = { a: { optionId: options[0]?.id as string } };
    const plan = planOf(
      // Only the platform has a new option for this one, and it is the first in the plan.
      table('l', { typeKey: 'task' }, planned({ fieldKey: 'priority' }, 'S', one(kept))),
      table('d', { typeKey: 'deal' }, planned({ fieldKey: 'stage' }, 'S', one(fresh('Demo')))),
      table('n', toNew('n'), ...fields.slice(0, 200)),
      table('n2', toNew('n2'), ...fields.slice(200, 400)),
      table('n3', toNew('n2'), ...fields.slice(400)),
    );
    const info = [fieldsPage('l', said('S', { type: 'choice', options: labelled('Only there') }))];
    const { wishes, more } = wish(plan, info);
    expect([wishes.types.length, wishes.fields.length, more]).toEqual([2, 497, 1]);
    expect(wishes.options.map((o) => labelsOf(o))).toEqual([['Demo']]);
    const fewer = { ...plan, objects: [...plan.objects] };
    fewer.objects[2] = table('n', toNew('n'), ...fields.slice(1, 200));
    expect(wish(fewer, info)).toMatchObject({ more: 0 });
    expect(wish(fewer, info).wishes.options).toHaveLength(2);
  });

  it('ends before 1,048,576 bytes, with whole wishes only', () => {
    const map = fresh(...Array.from({ length: 100 }, (_, i) => `${i} ${'x'.repeat(190)}`));
    const fields = Array.from({ length: 60 }, (_, f) => added(`c${f}`, 'choice', one(map)));
    const { wishes, more } = wish(planOf(table('a', toNew('a'), ...fields)));
    const bytes = Buffer.byteLength(JSON.stringify(wishes));
    const [first] = wishes.fields;
    expect(bytes).toBeLessThanOrEqual(1_048_576);
    expect(bytes + Buffer.byteLength(JSON.stringify(first)) + 10).toBeGreaterThan(1_048_576);
    expect(wishes.fields.every(({ options }) => options?.length === 100)).toBe(true);
    expect(wishes.fields.length + more).toBe(60);
  });

  it('passes a wish by that fits into no round, and takes those after it', () => {
    const map = fresh(...Array.from({ length: 2_000 }, (_, i) => `${i} ${'語'.repeat(190)}`));
    const plan = planOf(table('a', toNew('a'), added('Big', 'choice', one(map)), text('Small')));
    const { wishes, more } = wish(plan);
    expect(wishes.fields.map(({ key }) => key)).toEqual(['small']);
    expect(more).toBe(1);
  });
});

describe('places:', () => {
  it('gives each new thing of 120 plans its item, and each new option its id', () => {
    let seen = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const plan = planFrom(seed);
      const { wishes } = wish(plan);
      const keys = wishKeys(wishes);
      const items = new Map(
        proposeSetup(wishes, [...LIVE], hintsOf(CRM), ids()).map((item) => [item.key, item]),
      );
      const places = placesOf(plan, wishes, LIVE);
      const used = new Set<string>();
      for (const [o, { target, fields }] of plan.objects.entries()) {
        const place = places.objects[o];
        expect(place?.type !== undefined).toBe('newType' in target);
        if (place?.type) {
          used.add(place.type);
          expect(items.get(place.type)?.kind).toBe('type');
        }
        for (const [f, { to, transform }] of fields.entries()) {
          const key = place?.fields[f];
          const refs = 'map' in transform ? Object.values(transform.map) : [];
          const news = refs.flatMap((ref) => ('newOption' in ref ? [ref.newOption] : []));
          expect(key !== undefined).toBe('newField' in to || news.length > 0);
          if (key === undefined) continue;
          used.add(key);
          const item = items.get(key);
          expect(item?.kind).toBe('newField' in to ? 'field' : 'options');
          for (const label of news) {
            seen++;
            expect(Object.keys(item?.optionIds ?? {})).toContain(labelKey(label));
          }
        }
      }
      expect([...used].sort()).toEqual([...keys.types, ...keys.fields, ...keys.options].sort());
    }
    expect(seen).toBeGreaterThan(500);
  });

  it('gives nothing where a wish had no room or its type is not seen', () => {
    const fields = Array.from({ length: 200 }, (_, f) => text(`c${f}`));
    const plan = planOf(
      ...['a', 'b', 'c'].map((key) => table(key, toNew(key), ...fields)),
      table('d', { typeKey: 'nowhere' }, text('x')),
    );
    const { objects } = placesOf(plan, wish(plan).wishes, LIVE);
    const all = objects.flatMap((o) => o.fields);
    expect(all.filter((key) => key !== undefined)).toHaveLength(497);
    expect(objects[2]?.type).toBe('type:c');
    expect(objects[3]).toEqual({ type: undefined, fields: [undefined] });
  });
});

describe('the whole of it on the CRM template', () => {
  it('goes through proposeSetup and setupOps without a problem, and a second run has nothing left', () => {
    const plan = planOf(
      table(
        'deals',
        { typeKey: 'deal' },
        choice('pipeline_id', '1', '2'),
        planned({ fieldKey: 'stage' }, 'stage_id', one(fresh('1', '2', '3'))),
        text('cf_1'),
        added('Boat', 'reference', { kind: 'reference', object: 'boats', by: 'sourceId' }),
      ),
      table(
        'people',
        { typeKey: 'contact' },
        added('Tags', 'multiChoice', many(fresh('VIP', 'New'))),
      ),
      table('boats', toNew('boat', 'Boat'), text('Name'), choice('Kind', 'Sail', 'Motor')),
    );
    const info = [
      fieldsPage(
        'deals',
        said('cf_1', { label: 'Serial no' }),
        said('stage_id', { label: 'Stage' }),
      ),
      fieldsPage('boats', said('Kind', { type: 'choice', options: labelled('Motor', 'Row') })),
      pipelinesPage(
        ...['1', '2'].map((id) => ({
          id,
          label: `Pipeline ${id}`,
          object: 'deals',
          field: 'pipeline_id',
          stages:
            id === '1'
              ? [stage('1', 'Demo booked', 0), stage('2', 'Signed', 1, 'won')]
              : [stage('3', 'Survey', 0, null), stage('4', 'Handed over', 1, 'won')],
        })),
      ),
    ];
    const { wishes, more, passedOver } = wish(plan, info);
    expect([more, passedOver]).toEqual([0, 0]);
    const newId = ids(0x100000);
    const items = proposeSetup(wishes, [...LIVE], hintsOf(CRM), newId);
    const ops = setupOps(items, wishes, [...LIVE]);
    expect(ops.problems).toEqual([]);
    expect(ops.batches.flat().length).toBeGreaterThan(5);
    const doc = applyBatches(CRM, EMPTY, ops.batches);
    expect(unsound(CRM, EMPTY, doc)).toEqual([]);
    expect(setupOps(items, wishes, liveOf(CRM, doc))).toMatchObject({ batches: [], problems: [] });
    // The won stages went to the option the template names; the open ones were added.
    const places = placesOf(plan, wishes, LIVE);
    const stages = items.find(({ key }) => key === places.objects[0]?.fields[1]);
    expect(stages?.optionIds?.['2']).toBe('won');
    expect(stages?.optionIds?.['1']).not.toBe('won');
  });
});
