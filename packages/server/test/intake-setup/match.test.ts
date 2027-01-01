// Proposing a set-up (docs/design/part-40-settings.md P4, P6, P11): what is used, what is new.
import type { DraftOp, FieldBody, FieldTypeKey, LiveObject } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { proposeSetup } from '../../src/intake-setup/match.ts';
import { objectKey } from '../../src/intake-setup/names.ts';
import { setupOps } from '../../src/intake-setup/ops.ts';
import type { SetupItem, Wishes, WishField, WishOption } from '../../src/intake-setup/types.ts';
import {
  applyBatches,
  CRM,
  EMPTY,
  ids,
  liveOf,
  SMALL,
  SMALL_IDS,
  unsound,
  wishes,
} from './support.ts';

const THING = SMALL_IDS.thing;
const live = liveOf(SMALL, EMPTY);
const propose = (part: Partial<Wishes>, objects: LiveObject[] = live) =>
  proposeSetup(wishes(part), objects, { types: {} }, ids());

/** Ids of objects the tests publish, apart from those `proposeSetup` is given. */
const id = (n: number): string => ids(0xa000 + n)();

const wish = (key: string, label: string, more: Partial<WishField> = {}): WishField => ({
  key,
  owner: { typeId: THING },
  label,
  type: 'text',
  ...more,
});
const opts = (...labels: string[]): WishOption[] =>
  labels.map((label, i) => ({ key: `k${i + 1}`, label, order: i }));

const type = (n: number, key: string, name: string, pluralName: string): DraftOp => ({
  op: 'add',
  object: {
    id: id(n),
    kind: 'record_type',
    key,
    body: { name: { en: name }, pluralName: { en: pluralName }, storage: 'json' },
  },
});
const field = (n: number, key: string, name: string, more: Partial<FieldBody> = {}): DraftOp => ({
  op: 'add',
  object: {
    id: id(n),
    kind: 'field',
    key,
    body: { typeId: THING, type: 'text', name: { en: name }, order: 100 + n, ...more },
  },
});
/** The small template with more objects of the workspace's own. */
function withOps(...ops: DraftOp[]): LiveObject[] {
  const doc = applyBatches(SMALL, EMPTY, [ops]);
  expect(unsound(SMALL, EMPTY, doc)).toEqual([]);
  return liveOf(SMALL, doc);
}

const brief = (items: SetupItem[]) => items.map((i) => [i.key, i.choice, i.mapTo ?? null]);
const at = (items: SetupItem[], n: number): SetupItem => {
  const item = items[n];
  if (!item) throw new Error(`no item ${n}`);
  return item;
};

describe('matching: types', () => {
  it('uses a type by its name, its plural name and a name in another language', () => {
    const objects = withOps({
      op: 'add',
      object: {
        id: id(1),
        kind: 'record_type',
        key: 'x_ship',
        body: {
          name: { en: 'Vessel', sv: 'Fartyg' },
          pluralName: { en: 'Fleet', sv: 'Fartygen' },
          storage: 'json',
        },
      },
    });
    const types = ['THINGS', 'fartyg', 'fleet', 'Fartygen'].map((label, i) => ({
      key: `t${i}`,
      label,
      pluralLabel: '',
    }));
    types.push({ key: 'p', label: 'Item', pluralLabel: 'Things' });
    expect(brief(propose({ types }, objects)).map((b) => b.slice(1))).toEqual([
      ['map', THING],
      ['map', id(1)],
      ['map', id(1)],
      ['map', id(1)],
      ['map', THING],
    ]);
  });

  it('uses a type by its key when no name is equal', () => {
    const objects = withOps(
      type(1, 'x_boat', 'Vessel', 'Vessels'),
      type(2, 'x_type', 'Лодка', 'Лодки'),
    );
    const types = [
      { key: 'a', label: 'Boat', pluralLabel: 'Boats' },
      // `x_type` is the key of any name without a Latin letter.
      { key: 'b', label: 'Type', pluralLabel: 'Types' },
    ];
    expect(brief(propose({ types }, objects))).toEqual([
      ['type:a', 'map', id(1)],
      ['type:b', 'create', null],
    ]);
  });

  it('makes a new type with its plural name and the note about the grant', () => {
    const [item] = propose({ types: [{ key: 'b', label: ' Boat ', pluralLabel: 'Boats\n' }] });
    expect(item).toEqual({
      key: 'type:b',
      kind: 'type',
      label: 'Boat',
      detail: 'Boats',
      objectId: ids()(),
      choice: 'create',
      notes: ['needs_roles_grant'],
    });
  });

  const twice = {
    types: [
      { key: 'a', label: 'Boat', pluralLabel: 'Boats' },
      { key: 'b', label: 'boat', pluralLabel: 'Boats' },
    ],
    fields: [
      wish('n', 'Name', { owner: { newType: 'a' } }),
      wish('n', 'Name', { owner: { newType: 'b' } }),
    ],
  };

  it('makes one type of two with one name, and one field of their two', () => {
    const items = propose(twice);
    expect(brief(items)).toEqual([
      ['type:a', 'create', null],
      ['type:b', 'map', at(items, 0).objectId],
      ['field:new:a:n', 'create', null],
      ['field:new:b:n', 'map', at(items, 2).objectId],
    ]);
    expect(items.map((i) => i.parent)).toEqual([undefined, undefined, 'type:a', 'type:b']);
    expect(new Set(items.map((i) => i.objectId)).size).toBe(4);
  });

  it('uses one live type and its one field for two with one name', () => {
    const objects = withOps(
      type(1, 'x_boat', 'Boat', 'Boats'),
      field(2, 'x_name', 'Name', { typeId: id(1) }),
    );
    expect(brief(propose(twice, objects))).toEqual([
      ['type:a', 'map', id(1)],
      ['type:b', 'map', id(1)],
      ['field:new:a:n', 'map', id(2)],
      ['field:new:b:n', 'map', id(2)],
    ]);
  });

  it('gives the fields of a repeated type key to the first type', () => {
    const items = propose({
      types: [
        { key: 'a', label: 'Boat', pluralLabel: '' },
        { key: 'a', label: 'Thing', pluralLabel: '' },
      ],
      fields: [wish('n', 'Name', { owner: { newType: 'a' } })],
    });
    expect(brief(items)).toEqual([
      ['type:a', 'create', null],
      ['type:a~2', 'map', THING],
      ['field:new:a:n', 'create', null],
    ]);
  });
});

describe('matching: fields', () => {
  it('round 1: takes the same type by label before a wider one, lowest order first', () => {
    const objects = withOps(
      field(1, 'x_web', 'Mail', { type: 'text', order: 1 }),
      field(2, 'x_mail_b', 'Mail', { type: 'email', order: 9 }),
      field(3, 'x_mail_a', 'E-mail', {
        type: 'email',
        order: 8,
        name: { en: 'E-mail', sv: 'Mail' },
      }),
    );
    const [item] = propose({ fields: [wish('m', 'mail', { type: 'email' })] }, objects);
    expect(item).toMatchObject({ choice: 'map', mapTo: id(3), detail: 'email', notes: [] });
  });

  it('round 2: takes a wider type by label before a key', () => {
    const objects = withOps(
      field(1, 'x_mail', 'Other', { type: 'email' }),
      field(2, 'x_z', 'Mail', { type: 'text' }),
    );
    const [item] = propose({ fields: [wish('m', 'Mail', { type: 'email' })] }, objects);
    expect(item).toMatchObject({ choice: 'map', mapTo: id(2), detail: 'text', notes: [] });
  });

  it('rounds 3 and 4: take a key, the same type before a wider one', () => {
    const objects = withOps(
      {
        op: 'update',
        id: SMALL_IDS.name,
        body: { typeId: THING, type: 'text', name: { en: 'Title', ru: 'Имя' }, order: 1 },
      },
      field(2, 'x_name', 'Reach', { type: 'email' }),
    );
    const fields = [wish('a', 'Name', { type: 'phone' }), wish('b', 'Name', { type: 'email' })];
    expect(brief(propose({ fields }, objects)).map((b) => b[2])).toEqual([SMALL_IDS.name, id(2)]);
  });

  it('goes through all wishes in a round before the next one', () => {
    const objects = withOps(field(1, 'x_note', 'Note', { type: 'text' }));
    const fields = [wish('a', 'Note', { type: 'email' }), wish('b', 'Note')];
    expect(brief(propose({ fields }, objects))).toEqual([
      [`field:${THING}:a`, 'create', null],
      [`field:${THING}:b`, 'map', id(1)],
    ]);
  });

  it('round 5: uses the field an earlier source creates when it fits', () => {
    const types = [
      { key: 'a', label: 'Things', pluralLabel: '' },
      { key: 'b', label: 'Thing', pluralLabel: '' },
    ];
    const items = propose({
      types,
      fields: [
        wish('x', 'Note', { owner: { newType: 'a' } }),
        wish('y', 'Note', { owner: { newType: 'b' }, type: 'phone' }),
        wish('z', 'Note', { type: 'number' }),
      ],
    }).slice(2);
    expect(brief(items)).toEqual([
      ['field:new:a:x', 'create', null],
      ['field:new:b:y', 'map', at(items, 0).objectId],
      [`field:${THING}:z`, 'create', null],
    ]);
  });

  it('round 5: makes the wider of two types, whichever wish comes first', () => {
    const types = [{ key: 'a', label: 'Things', pluralLabel: '' }];
    const other = { owner: { newType: 'a' } };
    for (const [narrow, wide] of [
      ['phone', 'text'],
      ['email', 'text'],
      ['text', 'longText'],
      ['url', 'longText'],
    ] as const) {
      const fields = [
        wish('n', 'Contact', { ...other, type: narrow }),
        wish('w', 'Contact', { type: wide }),
      ];
      const items = propose({ types, fields }).slice(1);
      expect(brief(items).map((b) => b.slice(1))).toEqual([
        ['map', at(items, 1).objectId],
        ['create', null],
      ]);
      expect(at(items, 0).detail).toBe(wide);
    }
    // Within one source each wish has a field of its own.
    const own = [wish('n', 'Contact', { type: 'phone' }), wish('w', 'Contact')];
    expect(propose({ fields: own }).map((i) => i.choice)).toEqual(['create', 'create']);
  });

  /** What a first run makes, and where each wish goes in it and in a second one. */
  function twice(part: Partial<Wishes>, ...ops: DraftOp[]) {
    const doc = applyBatches(SMALL, EMPTY, ops.length > 0 ? [ops] : []);
    const first = propose(part, liveOf(SMALL, doc));
    const { batches } = setupOps(first, wishes(part), liveOf(SMALL, doc));
    const now = liveOf(SMALL, applyBatches(SMALL, doc, batches));
    const second = proposeSetup(wishes(part), now, { types: {} }, ids(0x9000));
    expect(setupOps(second, wishes(part), now).batches).toEqual([]);
    const fields = (items: SetupItem[]) => items.map((i) => i.mapTo ?? i.objectId);
    expect(fields(second)).toEqual(fields(first));
    return first;
  }

  it('lets two wishes of one name not change places in the next run: a field found by its key', () => {
    const level = (labels: string[]) => ({
      type: 'choice' as const,
      options: labels.map((label) => ({ id: label.toLowerCase(), label: { en: label } })),
    });
    // The first wish would take the field with its key, and then the one the second created.
    const first = twice(
      {
        fields: [
          wish('a', 'Level', { type: 'choice', options: opts('Low', 'High') }),
          wish('b', 'Level', { type: 'choice', options: opts('Low', 'Top') }),
        ],
      },
      field(1, 'x_level', 'Step', level(['Low'])),
    );
    expect(brief(first).map((b) => b.slice(1))).toEqual([
      ['create', null],
      ['map', id(1)],
    ]);
  });

  it('lets two wishes of one name not change places in the next run: a wider field', () => {
    const first = twice(
      { fields: [wish('a', 'Memo'), wish('b', 'Memo')] },
      field(1, 'x_memo', 'Memo', { type: 'longText' }),
    );
    expect(first.map((i) => i.choice)).toEqual(['create', 'map']);
    // The same for a field another source creates.
    const second = twice({
      types: [{ key: 't', label: 'Thing', pluralLabel: '' }],
      fields: [
        wish('a', 'Memo', { type: 'phone', owner: { newType: 't' } }),
        wish('b', 'Memo'),
        wish('c', 'Memo', { type: 'phone' }),
      ],
    });
    expect(second.map((i) => i.choice)).toEqual(['map', 'create', 'create', 'map']);
  });

  it('makes no field that is not needed once another type that fits into the wider one has its own', () => {
    const other = { owner: { newType: 't' } };
    const items = twice({
      types: [{ key: 't', label: 'Thing', pluralLabel: '' }],
      fields: [
        wish('u', 'Link', { type: 'url' }),
        wish('a', 'Link'),
        wish('b', 'Link'),
        wish('l', 'Link', { ...other, type: 'longText' }),
        wish('m', 'Link', { ...other, type: 'longText' }),
        wish('v', 'Link', { ...other, type: 'url' }),
      ],
    }).slice(1);
    // The addresses need a field of their own, so both texts find room in the long ones.
    expect(brief(items).map((b) => b.slice(1))).toEqual([
      ['create', null],
      ['map', at(items, 3).objectId],
      ['map', at(items, 4).objectId],
      ['create', null],
      ['create', null],
      ['map', at(items, 0).objectId],
    ]);
  });

  it('gives two wishes of one source two fields, one of another source the first again', () => {
    const items = propose({
      types: [{ key: 't', label: 'Thing', pluralLabel: '' }],
      fields: [
        wish('a', 'Name'),
        wish('b', 'Name'),
        wish('c', 'Name', { owner: { newType: 't' } }),
      ],
    }).slice(1);
    expect(brief(items).map((b) => b.slice(1))).toEqual([
      ['map', SMALL_IDS.name],
      ['create', null],
      ['map', SMALL_IDS.name],
    ]);
    expect(at(items, 1).notes).toEqual([]);
  });

  it('puts no address into the field of a phone number, in any script', () => {
    for (const [phone, address] of [
      ['Телефон 2', 'Адрес 2'],
      ['Телефон (SMS)', 'Адрес (SMS)'],
      ['電話1', '住所1'],
      ['ハス', 'バス'],
    ] as const) {
      const key = objectKey(phone, id(1), new Set(), 'field');
      const objects = withOps(field(1, key, phone));
      const items = propose({ fields: [wish('a', address), wish('p', phone)] }, objects);
      expect(
        brief(items).map((b) => b.slice(1)),
        address,
      ).toEqual([
        ['create', null],
        ['map', id(1)],
      ]);
      expect(at(items, 0).notes).toEqual([]);
    }
  });

  it('does not take a key that is only the rest of the name of a field', () => {
    const objects = withOps(
      field(1, 'x_sms', 'Телефон (SMS)'),
      field(2, 'x_field', 'Адрес'),
      field(3, 'x_text', 'Message'),
    );
    const fields = [wish('a', 'SMS'), wish('b', 'Field'), wish('c', 'Text')];
    expect(brief(propose({ fields }, objects)).map((b) => b.slice(1))).toEqual([
      ['create', null],
      ['create', null],
      ['map', id(3)],
    ]);
  });

  it('says that a field of the name exists only when its type does not fit', () => {
    const objects = withOps(
      field(1, 'x_sum', 'Sum', { type: 'number' }),
      field(2, 'x_total', 'Total', { computed: { formula: '1' }, type: 'number' }),
    );
    const fields = [
      wish('a', 'Sum'),
      wish('b', 'Total', { type: 'number' }),
      wish('c', 'New'),
      wish('d', 'State', { type: 'other' }),
      wish('e', 'Sum', { type: 'number' }),
    ];
    const items = propose({ fields }, objects);
    expect(items.map((i) => [i.choice, i.detail, i.notes])).toEqual([
      ['create', 'text', ['other_type_exists']],
      ['create', 'number', ['other_type_exists']],
      ['create', 'text', []],
      ['create', 'text', ['became_text', 'other_type_exists']],
      ['map', 'number', []],
    ]);
  });

  it('leaves a field of a unit or a legal entity alone, also when a person maps to it', () => {
    for (const own of ['orgUnit', 'legalEntity'] as const) {
      const objects = withOps(field(1, 'x_seller', 'Seller', { type: own }));
      const w = { fields: [wish('a', 'Seller', { type: own }), wish('b', 'Seller')] };
      const items = propose(w, objects);
      expect(items.map((i) => [i.choice, i.detail, i.notes])).toEqual([
        ['create', 'text', ['became_text', 'other_type_exists']],
        ['create', 'text', ['other_type_exists']],
      ]);
      const made = setupOps(items, wishes(w), objects);
      expect(made.problems).toEqual([]);
      const added = made.batches.flat().map((op) => (op.op === 'add' ? op.object.body : op.op));
      expect(added).toMatchObject([{ type: 'text' }, { type: 'text' }]);

      const chosen = items.map((i): SetupItem => ({ ...i, choice: 'map', mapTo: id(1) }));
      expect(setupOps(chosen, wishes(w), objects)).toMatchObject({
        batches: [],
        problems: items.map(({ key }) => ({ key, code: 'not_fitting' })),
      });
    }
  });

  it('points a reference at the type its wish becomes', () => {
    const objects = withOps(
      type(1, 'x_boat', 'Boat', 'Boats'),
      field(2, 'x_link', 'Link', { type: 'reference', targetTypeId: id(1) }),
    );
    const types = [
      { key: 'b', label: 'Boat', pluralLabel: '' },
      { key: 'c', label: 'Car', pluralLabel: '' },
    ];
    const link = (key: string, target: string) =>
      wish(key, 'Link', { type: 'reference', target: { newType: target } });
    const items = propose({ types, fields: [link('x', 'b'), link('y', 'c')] }, objects).slice(2);
    expect(items.map((i) => [i.choice, i.detail, i.notes])).toEqual([
      ['map', 'reference', []],
      ['create', 'reference', ['other_type_exists']],
    ]);
  });
});

describe('matching: options and look', () => {
  const state = (...labels: string[]) =>
    wish('s', 'State', { type: 'choice' as FieldTypeKey, options: opts(...labels) });

  it('keeps a mapped field that has all options as it is, and adds what is missing last', () => {
    const [all] = propose({ fields: [state('closed', 'Open')] });
    expect(all).toMatchObject({ choice: 'map', optionIds: { k1: 'closed', k2: 'open' } });
    expect(all?.order).toBeUndefined();
    expect(all?.detail).toBe('choice');
    const [some] = propose({ fields: [state('Open', 'New', 'Gold', 'new')] });
    const [, gold, fresh] = [ids()(), ids(3)(), ids(2)()];
    expect(some).toMatchObject({
      choice: 'map',
      mapTo: SMALL_IDS.state,
      order: 'last',
      detail: 'New, Gold',
      optionIds: { k1: 'open', k2: fresh, k3: gold, k4: fresh },
    });
  });

  it('a map item without order has no unmatched option in optionIds', () => {
    const items = propose({
      types: [{ key: 't', label: 'Thing', pluralLabel: '' }],
      fields: [state('Open', 'New'), { ...state('Open'), owner: { newType: 't' } }],
      options: [{ key: 'o', typeId: THING, fieldId: SMALL_IDS.state, options: opts('Closed') }],
    });
    const plain = items.filter((i) => i.choice === 'map' && i.optionIds && !i.order);
    expect(plain).toHaveLength(2);
    for (const item of plain) {
      for (const option of Object.values(item.optionIds ?? {})) {
        expect(['open', 'closed']).toContain(option);
      }
    }
  });

  it('gives one new option of a field one id, whatever item wishes it', () => {
    const items = propose({
      types: [{ key: 't', label: 'Thing', pluralLabel: '' }],
      fields: [state('Gold'), { ...state('gold', 'Silver'), owner: { newType: 't' } }],
      options: [
        { key: 'o', typeId: THING, fieldId: SMALL_IDS.state, options: opts('GOLD', 'Open') },
        { key: 'p', typeId: THING, fieldId: SMALL_IDS.state, options: opts('Closed') },
      ],
    }).slice(1);
    const gold = items[0]?.optionIds?.k1;
    expect(gold).toMatch(/^0190f5b0/);
    expect(items.map((i) => i.optionIds?.k1)).toEqual([gold, gold, gold, 'closed']);
    expect(items[1]?.optionIds?.k2).not.toBe(gold);
    expect(items[2]).toEqual({
      key: 'options:o',
      kind: 'options',
      label: 'State',
      detail: 'GOLD',
      objectId: SMALL_IDS.state,
      optionIds: { k1: gold, k2: 'open' },
      choice: 'create',
      order: 'last',
      notes: [],
    });
    expect(items[3]).toMatchObject({ choice: 'map', mapTo: SMALL_IDS.state, detail: '' });
    expect(items[3]?.order).toBeUndefined();
  });

  it('adds options to the field another source creates', () => {
    const choice = (key: string, owner: WishField['owner'], ...labels: string[]) =>
      wish(key, 'Level', { type: 'choice', owner, options: opts(...labels) });
    const items = propose({
      types: [{ key: 't', label: 'Thing', pluralLabel: '' }],
      fields: [choice('a', { typeId: THING }, 'Low'), choice('b', { newType: 't' }, 'Low', 'High')],
    }).slice(1);
    expect(at(items, 0)).toMatchObject({ choice: 'create', detail: 'choice' });
    expect(at(items, 1)).toMatchObject({
      choice: 'map',
      mapTo: at(items, 0).objectId,
      order: 'last',
      detail: 'High',
    });
    expect(at(items, 1).optionIds?.k1).toBe(at(items, 0).optionIds?.k1);
  });

  it('never plans more than 200 options for one field', () => {
    const many = (n: number, prefix: string) =>
      opts(...Array.from({ length: n }, (_, i) => `${prefix}${i}`));
    const options = (key: string, n: number) => ({
      key,
      typeId: THING,
      fieldId: SMALL_IDS.state,
      options: many(n, key),
    });
    const items = propose({
      types: [{ key: 't', label: 'Thing', pluralLabel: '' }],
      fields: [
        wish('s', 'State', { type: 'choice', options: many(150, 'f') }),
        wish('r', 'State', { type: 'choice', options: many(49, 'g'), owner: { newType: 't' } }),
      ],
      options: [options('x', 49), options('y', 48)],
    }).slice(1);
    expect(items.map((i) => [i.choice, i.notes])).toEqual([
      ['map', []],
      ['create', ['too_many_options']],
      ['leave', ['too_many_options']],
      ['create', []],
    ]);
    expect(at(items, 0).detail.length).toBeLessThanOrEqual(200);
    expect(at(items, 2).optionIds).toBeUndefined();
  });

  it('uses a field with more than 200 options when it has every wished one', () => {
    const existing = Array.from({ length: 250 }, (_, i) => ({
      id: `o${i}`,
      label: { en: `L${i}` },
    }));
    const objects = withOps(field(1, 'x_place', 'Place', { type: 'choice', options: existing }));
    const place = (...labels: string[]) =>
      propose(
        { fields: [wish('p', 'Place', { type: 'choice', options: opts(...labels) })] },
        objects,
      );
    expect(place('L1', 'L249')).toMatchObject([
      { choice: 'map', mapTo: id(1), optionIds: { k1: 'o1', k2: 'o249' } },
    ]);
    expect(place('L1', 'New')).toMatchObject([{ choice: 'create', notes: ['too_many_options'] }]);
  });

  it('makes a look when no theme is published, else uses that one', () => {
    const look = { appName: `  ${'😀'.repeat(70)}`, logoFileId: 'nope' };
    const [item] = propose({ look });
    expect(item).toEqual({
      key: 'look',
      kind: 'look',
      label: '😀'.repeat(60),
      detail: 'appName',
      objectId: ids()(),
      choice: 'create',
      notes: [],
    });
    expect(propose({ look: { appName: ' \u0000', logoFileId: 'nope' } })).toEqual([]);
    const objects = withOps({
      op: 'add',
      object: { id: id(1), kind: 'theme', key: 'x_theme', body: { appName: 'Old' } },
    });
    expect(propose({ look: { logoFileId: id(2) } }, objects)).toMatchObject([
      { choice: 'map', mapTo: id(1), label: 'look', detail: 'logoFileId' },
    ]);
  });
});

describe('matching: the whole', () => {
  const next = ids();
  const [boat, , name, state, link, other] = Array.from({ length: 6 }, next) as string[];
  const w = wishes({
    types: [
      { key: 'b', label: 'Boat', pluralLabel: 'Boats' },
      { key: 'c', label: 'Boats', pluralLabel: '' },
    ],
    fields: [
      wish('n', 'Имя', { owner: { newType: 'b' } }),
      wish('s', 'State', {
        owner: { newType: 'b' },
        type: 'choice',
        options: opts('In', 'Out', 'in'),
      }),
      wish('l', 'Boat', { type: 'reference', target: { newType: 'c' } }),
      wish('t', 'State'),
      wish('m', 'имя', { owner: { newType: 'c' }, type: 'email' }),
    ],
    options: [{ key: 'o', typeId: THING, fieldId: SMALL_IDS.state, options: opts('Open', 'Lost') }],
    look: { appName: 'Harbour' },
  });

  it('only maps when it runs on the result', () => {
    const first = proposeSetup(w, live, { types: {} }, ids());
    expect(brief(first)).toEqual([
      ['type:b', 'create', null],
      ['type:c', 'map', boat],
      ['field:new:b:n', 'create', null],
      ['field:new:b:s', 'create', null],
      [`field:${THING}:l`, 'create', null],
      [`field:${THING}:t`, 'create', null],
      ['field:new:c:m', 'map', name],
      ['options:o', 'create', null],
      ['look', 'create', null],
    ]);
    const ids3 = first[3]?.optionIds ?? {};
    const lost = first[7]?.optionIds?.k2 as string;
    const own = (fieldId: string | undefined, key: string, body: FieldBody): DraftOp => ({
      op: 'add',
      object: { id: fieldId as string, kind: 'field', key, body },
    });
    const stateBody = live.find((o) => o.id === SMALL_IDS.state)?.body as FieldBody;
    const doc = applyBatches(SMALL, EMPTY, [
      [
        {
          op: 'add',
          object: {
            id: boat as string,
            kind: 'record_type',
            key: 'x_boat',
            body: { name: { en: 'Boat' }, pluralName: { en: 'Boats' }, storage: 'json' },
          },
        },
      ],
      [
        own(name, 'x_field', {
          typeId: boat as string,
          type: 'text',
          name: { en: 'Имя' },
          order: 1,
        }),
        own(state, 'x_state', {
          typeId: boat as string,
          type: 'choice',
          name: { en: 'State' },
          order: 2,
          options: [
            { id: ids3.k1 as string, label: { en: 'In' } },
            { id: ids3.k2 as string, label: { en: 'Out' } },
          ],
        }),
        own(link, 'x_boat', {
          typeId: THING,
          type: 'reference',
          name: { en: 'Boat' },
          order: 30,
          targetTypeId: boat as string,
        }),
        own(other, 'x_state', { typeId: THING, type: 'text', name: { en: 'State' }, order: 40 }),
        {
          op: 'update',
          id: SMALL_IDS.state,
          body: {
            ...stateBody,
            options: [...(stateBody.options ?? []), { id: lost, label: { en: 'Lost' } }],
          },
        },
        {
          op: 'add',
          object: {
            id: first[8]?.objectId as string,
            kind: 'theme',
            key: 'x_look',
            body: { appName: 'Harbour' },
          },
        },
      ],
    ]);
    expect(unsound(SMALL, EMPTY, doc)).toEqual([]);

    const second = proposeSetup(w, liveOf(SMALL, doc), { types: {} }, ids(0x9000));
    expect(brief(second)).toEqual([
      ['type:b', 'map', boat],
      ['type:c', 'map', boat],
      ['field:new:b:n', 'map', name],
      ['field:new:b:s', 'map', state],
      [`field:${THING}:l`, 'map', link],
      [`field:${THING}:t`, 'map', other],
      ['field:new:c:m', 'map', name],
      ['options:o', 'map', SMALL_IDS.state],
      ['look', 'map', first[8]?.objectId],
    ]);
    expect(second.filter((i) => i.order !== undefined || i.notes.length > 0)).toEqual([]);
    expect(second.map((i) => i.optionIds)).toEqual(first.map((i) => i.optionIds));
  });

  it('maps a type again whose plural name is that of an older one', () => {
    // The second type has the name of the first and the plural name of a live one.
    const types = [
      { key: 'a', label: 'Boats', pluralLabel: 'Cars' },
      { key: 'b', label: 'Boats', pluralLabel: 'Things' },
    ];
    expect(brief(propose({ types }))[1]).toEqual(['type:b', 'map', THING]);
    const objects = withOps(type(1, 'x_boats', 'Boats', 'Cars'));
    expect(brief(propose({ types }, objects))).toEqual([
      ['type:a', 'map', id(1)],
      ['type:b', 'map', THING],
    ]);
  });

  it('gives an equal result for equal input and changes none of it', () => {
    const [wCopy, liveCopy] = [structuredClone(w), structuredClone(live)];
    const first = proposeSetup(w, live, { types: {} }, ids());
    expect(proposeSetup(w, [...live].reverse(), { types: {} }, ids())).toEqual(first);
    expect(proposeSetup(wCopy, liveCopy, { types: {} }, ids())).toEqual(first);
    expect([w, live]).toEqual([wCopy, liveCopy]);
  });

  it('finds the fields of the CRM template', () => {
    const objects = liveOf(CRM, EMPTY);
    const idOf = (key: string, typeId?: string) =>
      objects.find(
        (o) => o.key === key && (o.kind === 'field' ? o.body.typeId === typeId : !typeId),
      )?.id;
    const contact = idOf('contact') as string;
    const owner = { newType: 'c' };
    const items = propose(
      {
        types: [{ key: 'c', label: 'Contacts', pluralLabel: '' }],
        fields: [
          wish('1', 'E-mail', { owner, type: 'email' }),
          wish('2', 'First name', { owner }),
          wish('3', 'Tags', { owner, type: 'multiChoice', options: opts('VIP', 'Blue') }),
          wish('4', 'Shoe size', { owner, type: 'number' }),
        ],
      },
      objects,
    );
    expect(items.map((i) => i.mapTo)).toEqual([
      contact,
      // "E-mail" is no "Email": signs between letters count as a gap.
      undefined,
      idOf('first_name', contact),
      idOf('tags', contact),
      undefined,
    ]);
    expect(items[3]).toMatchObject({ order: 'last', detail: 'Blue' });
  });
});

describe('review 5: what the person cannot see', () => {
  it('names no hidden field in any item: the wish is new, without a note', () => {
    const hidden = withOps(
      field(1, 'x_salary', 'Salary', { type: 'number' }),
      field(2, 'x_level', 'Level', { type: 'choice', options: [{ id: 'a', label: { en: 'A' } }] }),
      type(3, 'x_secret', 'Secret', 'Secrets'),
    ).filter((o) => ![id(1), id(2), id(3)].includes(o.id));
    const items = propose(
      {
        types: [{ key: 's', label: 'Secret', pluralLabel: '' }],
        fields: [wish('a', 'Salary'), wish('b', 'Level', { type: 'choice', options: opts('A') })],
        options: [{ key: 'o', typeId: THING, fieldId: id(2), options: opts('B') }],
      },
      hidden,
    );
    expect(items.map((i) => [i.choice, i.notes])).toEqual([
      ['create', ['needs_roles_grant']],
      ['create', []],
      ['create', []],
      ['leave', []],
    ]);
    // The options item names only the field its own wish names.
    const text = JSON.stringify(items.filter((i) => i.kind !== 'options'));
    for (const n of [1, 2, 3]) expect(text).not.toContain(id(n));
    expect(items[3]).toEqual({
      key: 'options:o',
      kind: 'options',
      label: 'o',
      detail: '',
      objectId: id(2),
      choice: 'leave',
      notes: [],
    });
  });
});
