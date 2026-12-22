// Stages, tags and pipelines (Q40.510): one field per role and record type, and which option a
// stage of the old system meets there.
import type { DraftOp, FieldBody, FieldOption, LiveObject } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { proposeSetup, reviseSetup } from '../../src/intake-setup/match.ts';
import { setupOps } from '../../src/intake-setup/ops.ts';
import { baseName } from '../../src/intake-setup/stages.ts';
import type {
  SetupItem,
  TemplateHints,
  Wishes,
  WishField,
  WishOption,
} from '../../src/intake-setup/types.ts';
import {
  applyBatches,
  CRM,
  EMPTY,
  ids,
  type Layer,
  liveOf,
  SMALL,
  SMALL_IDS,
  unsound,
  wishes,
} from './support.ts';

const crm = liveOf(CRM, EMPTY);
const typeId = (key: string): string =>
  crm.find((o) => o.kind === 'record_type' && o.key === key)?.id ?? expect.fail(key);
const fieldId = (type: string, key: string): string =>
  crm.find((o) => o.kind === 'field' && o.key === key && o.body.typeId === typeId(type))?.id ??
  expect.fail(key);
const DEAL = typeId('deal');
const STAGE = fieldId('deal', 'stage');
const CONTACT = typeId('contact');
const TAGS = fieldId('contact', 'tags');
const HINTS: TemplateHints = {
  types: {
    deal: { stage: { field: 'stage', won: 'won', lost: 'lost' }, owner: 'owner' },
    contact: { tags: 'tags' },
  },
};
const NONE: TemplateHints = { types: {} };

const THING = SMALL_IDS.thing;
const small = liveOf(SMALL, EMPTY);
const id = (n: number): string => ids(0xa000 + n)();

type Stage = string | [label: string, outcome: WishOption['outcome']];
/** Options whose key is the label in lower case. */
const opts = (...stages: Stage[]): WishOption[] =>
  stages.map((stage, order) => {
    const [label, outcome] = typeof stage === 'string' ? [stage, undefined] : stage;
    return { key: label.toLowerCase(), label, order, ...(outcome ? { outcome } : {}) };
  });
/** Options of a published field. */
const existing = (...labels: string[]): FieldOption[] =>
  labels.map((label) => ({ id: label.toLowerCase(), label: { en: label } }));
const many = (n: number, prefix: string): WishOption[] =>
  opts(...Array.from({ length: n }, (_, i) => `${prefix}${i}`));
const wish = (key: string, label: string, more: Partial<WishField> = {}): WishField => ({
  key,
  owner: { typeId: DEAL },
  label,
  type: 'choice',
  ...more,
});
const stages = (key: string, label: string, ...list: Stage[]): WishField =>
  wish(key, label, { role: 'stage', options: opts(...list) });
const on = (owner: string | { newType: string }, field: WishField): WishField => ({
  ...field,
  owner: typeof owner === 'string' ? { typeId: owner } : owner,
});

const propose = (part: Partial<Wishes>, live: LiveObject[] = crm, hints = HINTS): SetupItem[] =>
  proposeSetup(wishes(part), live, hints, ids());
const one = (items: SetupItem[], n = 0): SetupItem => items[n] ?? expect.fail(`no item ${n}`);
const brief = (items: SetupItem[]) => items.map((i) => [i.choice, i.mapTo ?? null]);
/** The options that are new, by label key: no option of the field has such an id. */
const fresh = (item: SetupItem) =>
  Object.keys(item.optionIds ?? {}).filter((k) => item.optionIds?.[k]?.startsWith('0190f5b0'));

/** The published field with a changed body. */
function change(live: LiveObject[], of: string, more: Partial<FieldBody>): LiveObject[] {
  return live.map((o) =>
    o.id === of && o.kind === 'field' ? { ...o, body: { ...o.body, ...more } } : o,
  );
}
const optionsOf = (live: LiveObject[], of: string): FieldOption[] => {
  const field = live.find((o) => o.id === of);
  return (field?.kind === 'field' && field.body.options) || [];
};
const addOptions = (live: LiveObject[], of: string, ...added: [string, string][]): DraftOp => {
  const field = live.find((o) => o.id === of);
  if (field?.kind !== 'field') return expect.fail(of);
  const more = added.map(([option, label]) => ({ id: option, label: { en: label } }));
  return {
    op: 'update',
    id: of,
    body: { ...field.body, options: [...(field.body.options ?? []), ...more] },
  };
};
const addField = (of: string, key: string, body: Partial<FieldBody>): DraftOp => ({
  op: 'add',
  object: {
    id: of,
    kind: 'field',
    key,
    body: { typeId: THING, type: 'choice', name: { en: key }, order: 500, ...body },
  },
});
function published(layer: Layer, ...batches: DraftOp[][]): LiveObject[] {
  const doc = applyBatches(layer, EMPTY, batches);
  expect(unsound(layer, EMPTY, doc)).toEqual([]);
  return liveOf(layer, doc);
}

describe('stages: the field a template names', () => {
  it('meets by label, won goes to won, lost to lost, the rest is added last', () => {
    const list: Stage[] = [
      ['Demo booked', 'open'],
      ['Qualified', 'open'],
      ['Closed won', 'won'],
      ['Closed lost', 'lost'],
    ];
    const items = propose({ fields: [stages('s', 'Deal stage', ...list)] });
    expect(items).toEqual([
      {
        key: `field:${DEAL}:s`,
        kind: 'field',
        label: 'Deal stage',
        detail: 'Demo booked',
        objectId: ids()(),
        optionIds: {
          'demo booked': ids(2)(),
          qualified: 'qualified',
          'closed won': 'won',
          'closed lost': 'lost',
        },
        choice: 'map',
        mapTo: STAGE,
        order: 'last',
        notes: [],
      },
    ]);
  });

  it('takes the field whatever name and type the wish has, and adds nothing it has', () => {
    const items = propose({
      fields: [
        // Two fields of the type have these names.
        stages('a', 'Description', 'Lead'),
        { ...stages('b', 'Amount', 'WON'), type: 'other' },
        wish('c', 'Phase', { role: 'stage', type: 'text' }),
      ],
    });
    expect(brief(items)).toEqual([
      ['map', STAGE],
      ['map', STAGE],
      ['map', STAGE],
    ]);
    expect(items.map((i) => [i.detail, i.order, i.notes])).toEqual([
      ['choice', undefined, []],
      ['choice', undefined, []],
      ['choice', undefined, []],
    ]);
    expect(items.map((i) => i.optionIds)).toEqual([{ lead: 'lead' }, { won: 'won' }, undefined]);
  });

  it('is taken before any other wish of the source, also through a type that is mapped', () => {
    const deals = { newType: 'd' };
    const items = propose({
      types: [{ key: 'd', label: 'Deals', pluralLabel: '' }],
      fields: [
        on(deals, wish('x', 'Stage', { options: opts('Lead') })),
        on(deals, stages('s', 'Status', 'Lead')),
      ],
    });
    expect(brief(items)).toEqual([
      ['map', DEAL],
      ['create', null],
      ['map', STAGE],
    ]);
  });

  it('makes one option of a stage two pipelines share, and notes it', () => {
    const items = propose({
      fields: [
        stages('a', 'Sales', 'Demo booked', ['Closed won', 'won'], ['Lost', 'lost']),
        stages('b', 'Partners', 'demo booked', ['Signed', 'won'], ['Lost', 'lost'], 'Pilot'),
        stages('c', 'Renewals', ['Renewed', 'won'], ['Lost', 'lost'], ['Won', 'won']),
      ],
    });
    expect(brief(items).every(([, to]) => to === STAGE)).toBe(true);
    const demo = one(items).optionIds?.['demo booked'];
    expect(one(items, 1).optionIds).toEqual({
      'demo booked': demo,
      signed: 'won',
      lost: 'lost',
      pilot: expect.stringMatching(/^0190f5b0/),
    });
    expect(new Set(items.flatMap((i) => fresh(i).map((k) => i.optionIds?.[k]))).size).toBe(2);
    // That won met won and lost met lost is no note.
    expect(items.map((i) => i.notes)).toEqual([['shared_stage'], ['shared_stage'], []]);
  });

  it('notes a label that is won in one pipeline and open in another, as one new option', () => {
    const lists: Stage[][] = [[['Signed', 'won']], [['Signed', 'open']], [['Signed', undefined]]];
    const run = (order: number[]) =>
      propose({ fields: order.map((n) => stages(`${n}`, `P${n}`, ...(lists[n] as Stage[]))) });
    for (const order of [
      [0, 1],
      [1, 0],
    ]) {
      const items = run(order);
      expect(items.map((i) => i.notes)).toEqual([['shared_stage'], ['shared_stage']]);
      expect(items.map((i) => fresh(i))).toEqual([['signed'], ['signed']]);
      expect(one(items).optionIds).toEqual(one(items, 1).optionIds);
    }
    // Without an outcome of its own it follows the one of its label.
    for (const order of [
      [0, 2],
      [2, 0],
    ]) {
      expect(run(order).map((i) => i.optionIds)).toEqual([{ signed: 'won' }, { signed: 'won' }]);
    }
  });

  it('closes no open stage that has the label of a closing one of the same pipeline', () => {
    const pair = (a: WishOption['outcome'], b: WishOption['outcome']): WishField =>
      wish('s', 'Stage', {
        role: 'stage',
        options: [
          { key: 'a', label: 'Signed', order: 0, ...(a ? { outcome: a } : {}) },
          { key: 'b', label: 'signed', order: 1, ...(b ? { outcome: b } : {}) },
        ],
      });
    for (const [a, b] of [
      ['won', 'open'],
      ['open', 'lost'],
      ['won', 'lost'],
    ] as const) {
      const field = pair(a, b);
      const items = propose({ fields: [field] });
      expect(items).toMatchObject([
        { order: 'last', detail: 'Signed', notes: ['shared_stage'], optionIds: { a: ids(2)() } },
      ]);
      expect(one(items).optionIds?.b).toBe(one(items).optionIds?.a);
      // An item that may add nothing names no option for them.
      const { order: _, ...plain } = one(items);
      const again = reviseSetup(
        [plain],
        wishes({ fields: [field] }),
        crm,
        HINTS,
        ids(50),
        new Set([plain.key]),
      );
      expect(one(again).optionIds).toEqual({});
    }
    expect(propose({ fields: [pair('won', undefined)] })).toMatchObject([
      { optionIds: { a: 'won', b: 'won' } },
    ]);
  });

  it('adds a won stage when the field has no won option', () => {
    const live = change(crm, STAGE, {
      options: optionsOf(crm, STAGE).filter((o) => o.id !== 'won'),
    });
    const list: Stage[] = [
      ['Closed won', 'won'],
      ['Closed lost', 'lost'],
    ];
    const [item] = propose({ fields: [stages('s', 'Stage', ...list)] }, live);
    expect(item).toMatchObject({ order: 'last', detail: 'Closed won' });
    expect(item?.optionIds).toEqual({ 'closed won': ids(2)(), 'closed lost': 'lost' });
  });

  it('gives stages with no room left a field of their own', () => {
    // The field has 6 options.
    const items = propose({
      fields: [
        wish('a', 'Sales', { role: 'stage', options: many(150, 'a') }),
        wish('b', 'Stage', { role: 'stage', options: many(45, 'b') }),
        wish('c', 'Partners', {
          role: 'stage',
          options: [...many(44, 'c'), ...opts(['Done', 'won'])],
        }),
        wish('d', 'Old', { role: 'stage', options: many(201, 'd') }),
      ],
    });
    expect(items.map((i) => [i.choice, i.mapTo, i.detail.slice(0, 6), i.notes])).toEqual([
      ['map', STAGE, 'a0, a1', []],
      ['create', undefined, 'choice', ['too_many_options']],
      // 200 are reached: won needs no place.
      ['map', STAGE, 'c0, c1', []],
      ['create', undefined, 'text', ['too_many_options', 'became_text']],
    ]);
    expect(one(items, 2).optionIds?.done).toBe('won');
  });

  it('takes the ordinary way when the field cannot be seen or used', () => {
    const fields = [stages('s', 'Stage', 'Lead', ['Closed won', 'won'])];
    const hidden = crm.filter((o) => o.id !== STAGE);
    expect(propose({ fields }, hidden)).toMatchObject([{ choice: 'create', notes: [] }]);
    const text = change(crm, STAGE, { type: 'text', options: undefined });
    expect(propose({ fields }, text)).toMatchObject([
      { choice: 'create', notes: ['other_type_exists'] },
    ]);
    // A hint is no member that every object has.
    expect(brief(propose({ fields }, crm, NONE))).toEqual([['map', STAGE]]);
    expect(fresh(one(propose({ fields }, crm, NONE)))).toEqual(['closed won']);
  });

  it('treats the options wished for the field itself as stages', () => {
    const set = (key: string, ...list: Stage[]) => ({
      key,
      typeId: DEAL,
      fieldId: STAGE,
      options: opts(...list),
    });
    const items = propose({
      options: [set('a', ['Closed won', 'won'], 'Demo'), set('b', ['Won deal', 'won'], 'Demo')],
    });
    expect(items.map((i) => [i.choice, i.detail, i.notes])).toEqual([
      ['create', 'Demo', ['shared_stage']],
      ['create', 'Demo', ['shared_stage']],
    ]);
    expect(items.map((i) => fresh(i))).toEqual([['demo'], ['demo']]);
    expect(one(items).optionIds?.['closed won']).toBe('won');
    expect(propose({ options: [set('c', ['Closed won', 'won'])] })).toMatchObject([
      { choice: 'map', mapTo: STAGE, detail: '' },
    ]);
  });
});

describe('stages: without a hint', () => {
  const boat = { newType: 'b' };
  const types = [{ key: 'b', label: 'Boat', pluralLabel: 'Boats' }];
  const two = [
    on(boat, stages('a', 'Sales', 'New', 'Demo', ['Closed won', 'won'])),
    on(boat, stages('b', 'Partners', 'demo', 'Pilot', ['Signed', 'won'])),
  ];

  it('creates one field for two pipelines of a new type', () => {
    const [, a, b] = propose({ types, fields: two }) as [SetupItem, SetupItem, SetupItem];
    expect(a).toMatchObject({ choice: 'create', detail: 'choice', notes: ['shared_stage'] });
    expect(b).toMatchObject({
      choice: 'map',
      mapTo: a.objectId,
      order: 'last',
      detail: 'Pilot, Signed',
      notes: ['shared_stage'],
    });
    expect(b.optionIds?.demo).toBe(a.optionIds?.demo);
    expect(
      new Set([...Object.values(a.optionIds ?? {}), ...Object.values(b.optionIds ?? {})]),
    ).toHaveLength(5);
  });

  it('uses one field for two pipelines of an existing type, new or by its name', () => {
    const mine = two.map((w) => on(THING, w));
    const made = propose({ fields: mine }, small);
    expect(brief(made)).toEqual([
      ['create', null],
      ['map', one(made).objectId],
    ]);
    const live = published(SMALL, [
      addField(id(1), 'x_partners', {
        name: { en: 'Partners' },
        options: [{ id: 'p', label: { en: 'Pilot' } }],
      }),
      addField(id(2), 'x_sales', {
        name: { en: 'Sales' },
        options: [{ id: 'n', label: { en: 'New' } }],
      }),
    ]);
    // The first decides: the field with the name of the second stays as it is.
    expect(brief(propose({ fields: mine }, live))).toEqual([
      ['map', id(2)],
      ['map', id(2)],
    ]);
  });

  it('shares it between two old types that become one, and gives an overflow its own', () => {
    const items = propose({
      types: [...types, { key: 'c', label: 'Boats', pluralLabel: '' }],
      fields: [
        on(boat, wish('n', 'No list', { role: 'stage', type: 'text' })),
        on(boat, wish('a', 'Sales', { role: 'stage', options: many(150, 'a') })),
        on({ newType: 'c' }, wish('b', 'Sales', { role: 'stage', options: many(51, 'b') })),
        on({ newType: 'c' }, wish('c', 'Partners', { role: 'stage', options: many(50, 'c') })),
      ],
    }).slice(2);
    const sales = one(items, 1).objectId;
    expect(brief(items)).toEqual([
      ['map', sales],
      ['create', null],
      ['create', null],
      ['map', sales],
    ]);
    expect(one(items, 2).notes).toEqual(['too_many_options']);
  });
});

describe('stages: a person changes the set-up', () => {
  const part = {
    types: [{ key: 'o', label: 'Opportunity', pluralLabel: 'Opportunities' }],
    fields: [
      on({ newType: 'o' }, stages('a', 'Sales', 'Demo', ['Closed won', 'won'])),
      on({ newType: 'o' }, stages('b', 'Partners', 'Demo', ['Signed', 'won'], ['No', 'lost'])),
    ],
  };
  const chosen = new Set<string>();
  const revise = (items: SetupItem[], key: string, set: Partial<SetupItem>, live = crm) => {
    chosen.add(key);
    const changed = items.map((i) => (i.key === key ? { ...i, ...set } : i));
    const once = reviseSetup(changed, wishes(part), live, HINTS, ids(0x5000), chosen);
    const never = () => expect.fail('a new id');
    expect(reviseSetup(once, wishes(part), live, HINTS, never, chosen)).toEqual(once);
    return once;
  };

  it('moves the stages of a new type that is mapped to the field of the hint, and back', () => {
    chosen.clear();
    const before = propose(part);
    expect(brief(before)).toEqual([
      ['create', null],
      ['create', null],
      ['map', one(before, 1).objectId],
    ]);
    const demo = one(before, 1).optionIds?.demo;
    const after = revise(before, 'type:o', { choice: 'map', mapTo: DEAL });
    expect(brief(after)).toEqual([
      ['map', DEAL],
      ['map', STAGE],
      ['map', STAGE],
    ]);
    expect(after.slice(1).map((i) => i.optionIds)).toEqual([
      { demo, 'closed won': 'won' },
      { demo, signed: 'won', no: 'lost' },
    ]);
    expect(after.slice(1).map((i) => [i.order, i.detail])).toEqual([
      ['last', 'Demo'],
      ['last', 'Demo'],
    ]);
    const back = revise(after, 'type:o', { choice: 'create', mapTo: undefined });
    expect(brief(back)).toEqual(brief(before));
  });

  it('makes the next stage wish the first when the first is left out', () => {
    chosen.clear();
    const before = propose(part);
    const after = revise(before, 'field:new:o:a', { choice: 'leave' });
    expect(brief(after)).toEqual([
      ['create', null],
      ['leave', null],
      ['create', null],
    ]);
    expect(one(after, 2)).toMatchObject({
      objectId: one(before, 2).objectId,
      optionIds: one(before, 2).optionIds,
      notes: [],
    });
  });

  it('leaves the first stage wish at its field when another one is confirmed', () => {
    const live = published(SMALL, [
      addField(id(1), 'x_sales', { name: { en: 'Sales' }, options: existing('Demo') }),
    ]);
    const w = wishes({ fields: part.fields.map((f) => on(THING, f)) });
    const items = proposeSetup(w, live, NONE, ids());
    expect(brief(items)).toEqual([
      ['map', id(1)],
      ['map', id(1)],
    ]);
    const confirmed = new Set([one(items, 1).key]);
    expect(reviseSetup(items, w, live, NONE, ids(0x5000), confirmed)).toEqual(items);
  });

  it('keeps a wish at the field a later one creates when that is confirmed', () => {
    const w = wishes({
      fields: [
        on(THING, wish('a', 'Phase', { role: 'stage', type: 'text' })),
        on(THING, stages('b', 'Sales', 'Demo')),
      ],
    });
    const items = proposeSetup(w, small, NONE, ids());
    expect(brief(items)).toEqual([
      ['map', one(items, 1).objectId],
      ['create', null],
    ]);
    const confirmed = new Set([one(items).key]);
    expect(reviseSetup(items, w, small, NONE, ids(0x5000), confirmed)).toEqual(items);
  });

  it('still says that there is no room when a field of its own is confirmed', () => {
    const w = wishes({
      fields: [
        wish('a', 'Sales', { role: 'stage', options: many(150, 'a') }),
        wish('b', 'Partners', { role: 'stage', options: many(50, 'b') }),
      ],
    });
    const items = proposeSetup(w, crm, HINTS, ids());
    expect(items.map((i) => [i.choice, i.notes])).toEqual([
      ['map', []],
      ['create', ['too_many_options']],
    ]);
    const confirmed = new Set([one(items, 1).key]);
    expect(reviseSetup(items, w, crm, HINTS, ids(0x5000), confirmed)).toEqual(items);
  });

  it('keeps order first, and adds nothing to a field that is mapped without an order', () => {
    chosen.clear();
    const start = revise(propose(part), 'type:o', { choice: 'map', mapTo: DEAL });
    const first = revise(start, 'field:new:o:a', { order: 'first' });
    expect(one(first, 1)).toMatchObject({ mapTo: STAGE, order: 'first', detail: 'Demo' });
    const plain = revise(first, 'field:new:o:b', { order: undefined });
    expect(one(plain, 2).optionIds).toEqual({ signed: 'won', no: 'lost' });
  });

  it('lets the others follow the field a person gives the first', () => {
    chosen.clear();
    const live = published(CRM, [
      addField(id(1), 'x_step', { typeId: CONTACT, options: [{ id: 'd', label: { en: 'Demo' } }] }),
    ]);
    const start = revise(propose(part, live), 'type:o', { choice: 'map', mapTo: CONTACT }, live);
    const after = revise(
      start,
      'field:new:o:a',
      { mapTo: id(1), choice: 'map', order: 'last' },
      live,
    );
    expect(brief(after)).toEqual([
      ['map', CONTACT],
      ['map', id(1)],
      ['map', id(1)],
    ]);
    expect(one(after, 2).optionIds?.demo).toBe('d');
  });
});

describe('stages: a second run on the result', () => {
  it('adds no option and no field to the stage field of the template', () => {
    const part = {
      fields: [
        stages('a', 'Sales', 'Demo booked', ['Closed won', 'won']),
        stages('b', 'Partners', 'Demo booked', 'Pilot', ['Signed', 'won'], ['Gone', 'lost']),
        wish('p', 'Funnel', { role: 'pipeline', options: opts('Sales', 'Partners') }),
      ],
    };
    const first = propose(part);
    const [demo, pilot] = [one(first).optionIds?.['demo booked'], one(first, 1).optionIds?.pilot];
    const funnel = one(first, 2);
    const live = published(CRM, [
      addField(funnel.objectId, 'x_pipeline', {
        typeId: DEAL,
        name: { en: 'Funnel' },
        options: ['Sales', 'Partners'].map((label) => ({
          id: funnel.optionIds?.[label.toLowerCase()] as string,
          label: { en: label },
        })),
      }),
      addOptions(crm, STAGE, [demo as string, 'Demo booked'], [pilot as string, 'Pilot']),
    ]);
    const second = proposeSetup(wishes(part), live, HINTS, ids(0x9000));
    expect(brief(second)).toEqual([
      ['map', STAGE],
      ['map', STAGE],
      ['map', funnel.objectId],
    ]);
    expect(second.every((i) => i.order === undefined)).toBe(true);
    expect(second.map((i) => i.optionIds)).toEqual(first.map((i) => i.optionIds));
  });

  it('adds nothing to the one field of a new type', () => {
    const boat = { newType: 'b' };
    const part = {
      types: [{ key: 'b', label: 'Boat', pluralLabel: 'Boats' }],
      fields: [
        on(boat, stages('a', 'Sales', 'New', ['Done', 'won'])),
        on(boat, stages('b', 'Partners', 'New', 'Pilot', ['Signed', 'won'])),
      ],
    };
    const [type, a, b] = propose(part, small) as [SetupItem, SetupItem, SetupItem];
    const labels: [string | undefined, string][] = [
      [a.optionIds?.new, 'New'],
      [a.optionIds?.done, 'Done'],
      [b.optionIds?.pilot, 'Pilot'],
      [b.optionIds?.signed, 'Signed'],
    ];
    const live = published(
      SMALL,
      [
        {
          op: 'add',
          object: {
            id: type.objectId,
            kind: 'record_type',
            key: 'x_boat',
            body: { name: { en: 'Boat' }, pluralName: { en: 'Boats' }, storage: 'json' },
          },
        },
      ],
      [
        addField(a.objectId, 'x_sales', {
          typeId: type.objectId,
          name: { en: 'Sales' },
          options: labels.map(([option, label]) => ({
            id: option as string,
            label: { en: label },
          })),
        }),
      ],
    );
    const second = proposeSetup(wishes(part), live, HINTS, ids(0x9000));
    expect(brief(second)).toEqual([
      ['map', type.objectId],
      ['map', a.objectId],
      ['map', a.objectId],
    ]);
    expect(second.every((i) => i.order === undefined)).toBe(true);
    expect(second.map((i) => i.optionIds)).toEqual([undefined, a.optionIds, b.optionIds]);
  });
});

describe('stages: what other wishes put into their field', () => {
  /** Where the options go in a first run and in a second one, which must be the same. */
  function twice(part: Partial<Wishes>): SetupItem[] {
    const first = propose(part);
    const { batches } = setupOps(first, wishes(part), crm);
    const live = published(CRM, ...batches);
    const second = proposeSetup(wishes(part), live, HINTS, ids(0x9000));
    expect(second.map((i) => i.optionIds)).toEqual(first.map((i) => i.optionIds));
    expect(setupOps(second, wishes(part), live).batches).toEqual([]);
    return first;
  }
  const types = [{ key: 'd', label: 'Deal', pluralLabel: '' }];
  const column = (...list: Stage[]) =>
    on({ newType: 'd' }, wish('c', 'Stage', { options: opts(...list) }));

  it('closes the records of a column that has the label of a won stage', () => {
    const sales = stages('s', 'Stage', 'New', ['Signed', 'won']);
    for (const fields of [
      [sales, column('Signed', 'Paused')],
      [column('Signed', 'Paused'), sales],
    ]) {
      const items = twice({ types, fields });
      const plain = items.find((i) => i.key.endsWith(':c')) as SetupItem;
      expect(plain).toMatchObject({ mapTo: STAGE, optionIds: { signed: 'won' }, detail: 'Paused' });
      expect(fresh(plain)).toEqual(['paused']);
    }
  });

  it('makes one new option when a column has the label as an open one', () => {
    const items = twice({
      types,
      fields: [stages('s', 'Stage', ['Signed', 'won']), column(['Signed', 'open'])],
    });
    expect(fresh(one(items, 1))).toEqual(['signed']);
    expect(one(items, 2).optionIds).toEqual(one(items, 1).optionIds);
  });

  it('counts nothing of a wish that is left out and still names the field it had', () => {
    const signed = stages('s', 'Stage', ['Signed', 'won']);
    for (const other of [
      stages('c', 'Stage', ['Signed', 'open']),
      wish('c', 'Stage', { options: opts(['Signed', 'open']) }),
    ]) {
      const part = { types, fields: [signed, on({ newType: 'd' }, other)] };
      const items = propose(part);
      expect(fresh(one(items, 1))).toEqual(['signed']);
      const key = one(items, 2).key;
      const left = items.map((i): SetupItem => (i.key === key ? { ...i, choice: 'leave' } : i));
      const revised = reviseSetup(left, wishes(part), crm, HINTS, ids(0x9000), new Set([key]));
      expect(one(revised, 1).optionIds).toEqual({ signed: 'won' });
      expect(one(revised, 2)).toMatchObject({ choice: 'leave', mapTo: STAGE });
      expect(one(revised, 2).optionIds).toBeUndefined();
    }
  });

  it('counts no options that are left out because there is no room', () => {
    const set = { key: 'o', typeId: DEAL, fieldId: STAGE };
    const part = {
      fields: [stages('s', 'Stage', ['Signed', 'won'])],
      options: [{ ...set, options: [...many(200, 'n'), ...opts(['Signed', 'open'])] }],
    };
    const [stage, left] = twice(part);
    expect(left).toMatchObject({ choice: 'leave', notes: ['too_many_options'] });
    expect(stage?.optionIds).toEqual({ signed: 'won' });
    const chosen = new Set(['options:o']);
    const items = [stage as SetupItem, left as SetupItem];
    expect(reviseSetup(items, wishes(part), crm, HINTS, ids(0x9000), chosen)).toEqual(items);
  });
});

describe('tags: the field a template names', () => {
  const tags = (key: string, label: string, more: Partial<WishField> = {}): WishField =>
    on(CONTACT, wish(key, label, { role: 'tags', type: 'multiChoice', ...more }));

  it('takes the tags of every list, whatever it is called, and knows no won', () => {
    const items = propose({
      fields: [
        tags('a', 'Labels', { options: opts('VIP', 'Blue') }),
        tags('b', 'Segments', { type: 'choice', options: opts('blue', ['Cold', 'won']) }),
        tags('c', 'Keywords', { type: 'text' }),
      ],
    });
    expect(brief(items)).toEqual([
      ['map', TAGS],
      ['map', TAGS],
      ['map', TAGS],
    ]);
    const blue = one(items).optionIds?.blue;
    expect(items.map((i) => i.optionIds)).toEqual([
      { vip: 'vip', blue },
      { blue, cold: 'cold' },
      undefined,
    ]);
    expect(items.map((i) => [i.order, i.notes])).toEqual([
      ['last', []],
      ['last', []],
      [undefined, []],
    ]);
  });

  it('makes one field for several tags without a hint', () => {
    const items = propose(
      {
        fields: [
          on(THING, tags('a', 'Labels', { type: 'text', options: opts('A') })),
          on(THING, tags('b', 'Segments', { options: opts('B') })),
        ],
      },
      small,
    );
    expect(brief(items)).toEqual([
      ['create', null],
      ['map', one(items).objectId],
    ]);
    expect(one(items).detail).toBe('multiChoice');
  });

  it('does not put tags into a field for one value', () => {
    const live = change(crm, TAGS, { type: 'choice' });
    const items = propose({ fields: [tags('a', 'Labels', { options: opts('VIP') })] }, live);
    expect(brief(items)).toEqual([['create', null]]);
  });
});

describe('pipeline: one more choice field', () => {
  const pipeline = (label: string, ...list: string[]): WishField =>
    on(THING, wish('p', label, { role: 'pipeline', options: opts(...list) }));

  it('is left out when there are fewer than two different ones', () => {
    for (const field of [
      pipeline('Pipeline'),
      pipeline('Pipeline', 'Sales'),
      pipeline('Pipeline', 'Sales', 'SALES '),
    ]) {
      expect(brief(propose({ fields: [field] }, small))).toEqual([['leave', null]]);
    }
  });

  it('is created like any choice, and stays when a person asks for one', () => {
    const w = wishes({ fields: [pipeline('Funnel', 'Sales', 'Partners')] });
    const [item] = proposeSetup(w, small, NONE, ids());
    expect(item).toMatchObject({ choice: 'create', detail: 'choice', notes: [] });
    const alone = wishes({ fields: [pipeline('Funnel', 'Sales')] });
    const [left] = proposeSetup(alone, small, NONE, ids());
    const set = { ...(left as SetupItem), choice: 'create' as const };
    expect(reviseSetup([set], alone, small, NONE, ids(50), new Set([set.key]))).toMatchObject([
      { choice: 'create', optionIds: { sales: expect.any(String) } },
    ]);
  });

  it('is matched by its label first, then by the key pipeline, whatever that is called', () => {
    const options = [{ id: 's', label: { en: 'Sales' } }];
    const other = addField(id(1), 'x_pipeline', { name: { en: 'Путь' }, options });
    const wished = { fields: [pipeline('Funnel', 'Sales', 'Partners')] };
    expect(propose(wished, published(SMALL, [other]))).toMatchObject([
      { choice: 'map', mapTo: id(1), order: 'last', detail: 'Partners', optionIds: { sales: 's' } },
    ]);
    const named = addField(id(2), 'x_a', { name: { en: 'Funnel' }, options });
    expect(brief(propose(wished, published(SMALL, [other, named])))).toEqual([['map', id(2)]]);
    // A text field with the key takes no pipelines, and an ordinary wish does not look for the key.
    const text = addField(id(1), 'x_pipeline', { name: { en: 'Путь' }, type: 'text' });
    expect(brief(propose(wished, published(SMALL, [text])))).toEqual([['create', null]]);
    const ordinary = wish('o', 'Funnel', { owner: { typeId: THING }, options: opts('Sales') });
    expect(brief(propose({ fields: [ordinary] }, published(SMALL, [other])))).toEqual([
      ['create', null],
    ]);
  });

  it('gives a new field the name for its key, every other wish its label', () => {
    expect(baseName(pipeline('Воронка', 'A', 'B'), 'Воронка')).toBe('pipeline');
    expect(baseName(stages('s', 'Stage', 'A'), 'Deal stage')).toBe('Deal stage');
    expect(baseName({}, 'Phone')).toBe('Phone');
  });
});
