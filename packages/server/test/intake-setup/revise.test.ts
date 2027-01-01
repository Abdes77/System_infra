// Revising a set-up after a person's choice: what they set stays, the rest is matched again.
import type { DraftOp, FieldBody, FieldOption, LiveObject } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { proposeSetup, reviseSetup } from '../../src/intake-setup/match.ts';
import type { SetupItem, Wishes, WishField, WishOption } from '../../src/intake-setup/types.ts';
import { applyBatches, EMPTY, ids, liveOf, SMALL, SMALL_IDS, wishes } from './support.ts';

const THING = SMALL_IDS.thing;
const live = liveOf(SMALL, EMPTY);
const id = (n: number): string => ids(0xa000 + n)();
const none = { types: {} };

const wish = (key: string, label: string, more: Partial<WishField> = {}): WishField => ({
  key,
  owner: { newType: 't' },
  label,
  type: 'text',
  ...more,
});
const opts = (...labels: string[]): WishOption[] =>
  labels.map((label, i) => ({ key: `k${i + 1}`, label, order: i }));
const T = { key: 't', label: 'Boat', pluralLabel: 'Boats' };

const field = (n: number, key: string, body: Partial<FieldBody>): DraftOp => ({
  op: 'add',
  object: {
    id: id(n),
    kind: 'field',
    key,
    body: { typeId: THING, type: 'text', name: { en: key }, order: 100 + n, ...body },
  },
});
const withOps = (...ops: DraftOp[]): LiveObject[] =>
  liveOf(SMALL, applyBatches(SMALL, EMPTY, [ops]));
const withOptions = (...more: FieldOption[]): LiveObject[] => {
  const body = live.find((o) => o.id === SMALL_IDS.state)?.body as FieldBody;
  return withOps({
    op: 'update',
    id: SMALL_IDS.state,
    body: { ...body, options: [...(body.options ?? []), ...more] },
  });
};

type Set_ = Pick<SetupItem, 'choice' | 'mapTo' | 'order'>;

/** A set-up in the hands of a person. Every revision is made twice and must change nothing more. */
function open(part: Partial<Wishes>, start: LiveObject[] = live) {
  const next = ids();
  const chosen = new Set<string>();
  const it = {
    w: wishes(part),
    live: start,
    items: [] as SetupItem[],
    revise(): SetupItem[] {
      const before = structuredClone(it.items);
      const once = reviseSetup(it.items, it.w, it.live, none, next, chosen);
      expect(it.items).toEqual(before);
      const again = reviseSetup(once, it.w, it.live, none, () => expect.fail('a new id'), chosen);
      expect(again).toEqual(once);
      it.items = once;
      return once;
    },
    set(key: string, choice: Set_): SetupItem[] {
      chosen.add(key);
      it.items = it.items.map((item) => {
        if (item.key !== key) return item;
        const { mapTo: _m, order: _o, ...rest } = item;
        return { ...rest, ...choice };
      });
      return it.revise();
    },
    get(key: string): SetupItem {
      return it.items.find((i) => i.key === key) ?? expect.fail(`no item ${key}`);
    },
  };
  it.items = proposeSetup(it.w, it.live, none, next);
  return it;
}
const choices = (items: SetupItem[]) => items.map((i) => [i.choice, i.mapTo ?? null]);

describe('revise: a type', () => {
  const part = {
    types: [T],
    fields: [
      wish('n', 'Name'),
      wish('s', 'State', { type: 'choice', options: opts('Open', 'Gold') }),
      wish('x', 'Extra'),
      wish('l', 'Link', {
        owner: { typeId: THING },
        type: 'reference',
        target: { newType: 't' },
      }),
    ],
  };

  it('maps the fields of a new type that is switched to an existing one', () => {
    const s = open(part);
    const before = s.items;
    expect(choices(before).every(([choice]) => choice === 'create')).toBe(true);
    const after = s.set('type:t', { choice: 'map', mapTo: THING });
    expect(choices(after)).toEqual([
      ['map', THING],
      ['map', SMALL_IDS.name],
      ['map', SMALL_IDS.state],
      ['create', null],
      ['create', null],
    ]);
    expect(after[0]?.notes).toEqual([]);
    // The option to add keeps its id, the existing one gets that of the field.
    expect(after[2]).toMatchObject({
      order: 'last',
      detail: 'Gold',
      optionIds: { k1: 'open', k2: before[2]?.optionIds?.k2 },
    });
    const still = (items: SetupItem[]) => items.map((i) => [i.key, i.objectId, i.label]);
    expect(still(after)).toEqual(still(before));
  });

  it('lets the references to it follow', () => {
    const objects = withOps(field(1, 'x_link', { type: 'reference', targetTypeId: THING }));
    const link = { ...part.fields[3], label: 'x link' } as WishField;
    const s = open({ types: [T], fields: [link] }, objects);
    const key = `field:${THING}:l`;
    expect(s.get(key)).toMatchObject({ choice: 'create', notes: ['other_type_exists'] });
    s.set('type:t', { choice: 'map', mapTo: THING });
    expect(s.get(key)).toMatchObject({ choice: 'map', mapTo: id(1), notes: [] });
    s.set('type:t', { choice: 'leave' });
    expect(s.get(key)).toMatchObject({
      choice: 'create',
      detail: 'text',
      notes: ['became_text', 'other_type_exists'],
    });
  });

  it('creates the fields again, with their old ids, when it is switched back', () => {
    const s = open(part);
    const before = s.items;
    s.set('type:t', { choice: 'map', mapTo: THING });
    const back = s.set('type:t', { choice: 'create' });
    expect(choices(back)).toEqual(choices(before));
    expect(back.map((i) => i.objectId)).toEqual(before.map((i) => i.objectId));
    expect(back[2]?.optionIds?.k2).toBe(before[2]?.optionIds?.k2);
    expect(back[2]?.optionIds?.k1).not.toBe('open');
  });

  it('leaves its fields out with it', () => {
    const s = open(part);
    s.set('type:t', { choice: 'leave' });
    expect(choices(s.items).map(([c]) => c)).toEqual([
      'leave',
      'leave',
      'leave',
      'leave',
      'create',
    ]);
    expect(s.items[2]?.optionIds).toBeUndefined();
  });

  it('creates the second of two equal types when the first is left out', () => {
    const s = open({
      types: [T, { ...T, key: 'u' }],
      fields: [wish('n', 'Name'), wish('n', 'Name', { owner: { newType: 'u' } })],
    });
    const [first, , name] = s.items.map((i) => i.objectId);
    expect(choices(s.items)).toEqual([
      ['create', null],
      ['map', first],
      ['create', null],
      ['map', name],
    ]);
    expect(choices(s.set('type:t', { choice: 'leave' }))).toEqual([
      ['leave', null],
      ['create', null],
      ['leave', null],
      ['create', null],
    ]);
    expect(s.items[1]?.notes).toEqual(['needs_roles_grant']);
  });
});

describe('revise: a field', () => {
  const own = { owner: { typeId: THING } } as const;
  const key = (k: string) => `field:${THING}:${k}`;

  it('stays new when the person set it so', () => {
    const s = open({ types: [T], fields: [wish('n', 'Name'), wish('m', 'Name', own)] });
    s.set('field:new:t:n', { choice: 'create' });
    s.set('type:t', { choice: 'map', mapTo: THING });
    expect(s.get('field:new:t:n')).toMatchObject({ choice: 'create', notes: [] });
    expect(s.get(key('m'))).toMatchObject({ choice: 'map', mapTo: SMALL_IDS.name });
  });

  it('is taken before the others are matched', () => {
    const s = open({ fields: [wish('a', 'Name', own), wish('b', 'Title', own)] });
    expect(choices(s.items)).toEqual([
      ['map', SMALL_IDS.name],
      ['create', null],
    ]);
    s.set(key('b'), { choice: 'map', mapTo: SMALL_IDS.name });
    expect(choices(s.items)).toEqual([
      ['create', null],
      ['map', SMALL_IDS.name],
    ]);
  });

  it('gets the options of the field it is mapped to now', () => {
    const objects = withOps(
      field(1, 'x_level', {
        type: 'choice',
        options: [
          { id: 'low', label: { en: 'Low' } },
          { id: 'o2', label: { en: 'Open' } },
        ],
      }),
    );
    const s = open(
      { fields: [wish('s', 'State', { ...own, type: 'choice', options: opts('Open', 'Low') })] },
      objects,
    );
    const low = s.get(key('s')).optionIds?.k2;
    expect(s.get(key('s')).optionIds).toEqual({ k1: 'open', k2: low });
    s.set(key('s'), { choice: 'map', mapTo: id(1), order: 'first' });
    expect(s.get(key('s'))).toMatchObject({ order: 'first', optionIds: { k1: 'o2', k2: 'low' } });
    s.set(key('s'), { choice: 'map', mapTo: SMALL_IDS.state, order: 'last' });
    // `low` is an option of a live field, so the option to add gets another id.
    expect(s.get(key('s')).optionIds?.k2).not.toBe('low');
    expect(s.get(key('s')).optionIds?.k1).toBe('open');
  });

  it('uses an option of the same label that a colleague published meanwhile', () => {
    const s = open({
      fields: [wish('s', 'State', { ...own, type: 'choice', options: opts('Gold', 'Blue') })],
      options: [{ key: 'o', typeId: THING, fieldId: SMALL_IDS.state, options: opts('Gold') }],
    });
    const blue = s.get(key('s')).optionIds?.k2;
    s.live = withOptions({ id: 'their', label: { en: 'GOLD' } });
    s.revise();
    expect(s.get(key('s'))).toMatchObject({
      choice: 'map',
      order: 'last',
      detail: 'Blue',
      optionIds: { k1: 'their', k2: blue },
    });
    expect(s.get('options:o')).toMatchObject({ choice: 'map', optionIds: { k1: 'their' } });
    s.live = withOptions(
      { id: 'their', label: { en: 'Gold' } },
      { id: 'b', label: { en: 'Blue' } },
    );
    s.revise();
    expect(s.get(key('s')).order).toBeUndefined();
    expect(s.get(key('s')).optionIds).toEqual({ k1: 'their', k2: 'b' });
  });

  it('gives an option another id when its old one is taken by an option of another name', () => {
    const s = open({
      fields: [wish('s', 'State', { ...own, type: 'choice', options: opts('Gold') })],
    });
    const old = s.get(key('s')).optionIds?.k1 as string;
    s.live = withOptions({ id: old, label: { en: 'Silver' } });
    s.revise();
    expect(s.get(key('s')).optionIds?.k1).not.toBe(old);
  });

  it('adds nothing when the person maps it without an order', () => {
    const options = opts('Open', 'Gold');
    const s = open({
      types: [{ ...T, label: 'Thing' }],
      fields: [
        wish('s', 'State', { ...own, type: 'choice', options }),
        wish('r', 'State', { type: 'choice', options }),
      ],
    });
    s.set(key('s'), { choice: 'map', mapTo: SMALL_IDS.state });
    // Also when another item adds the option: this one must not count on it.
    expect(s.get(key('s')).optionIds).toEqual({ k1: 'open' });
    expect(s.get(key('s'))).toMatchObject({ detail: 'choice' });
    expect(s.get(key('s')).order).toBeUndefined();
    expect(Object.keys(s.get('field:new:t:r').optionIds ?? {})).toEqual(['k1', 'k2']);
  });

  it('is matched again when its chosen field is not one of its type', () => {
    const s = open({ types: [T], fields: [wish('n', 'Title')] });
    s.set('type:t', { choice: 'map', mapTo: THING });
    s.set('field:new:t:n', { choice: 'map', mapTo: SMALL_IDS.name });
    expect(s.get('field:new:t:n').mapTo).toBe(SMALL_IDS.name);
    s.set('type:t', { choice: 'create' });
    expect(choices(s.items)).toEqual([
      ['create', null],
      ['create', null],
    ]);
  });

  it('is matched again when the field it names is no longer created', () => {
    const s = open({
      types: [T, { ...T, key: 'u' }],
      fields: [
        wish('a', 'Name'),
        wish('b', 'Title', { owner: { newType: 'u' } }),
        wish('c', 'Title'),
      ],
    });
    const [, , a, , c] = s.items.map((i) => i.objectId);
    s.set('field:new:u:b', { choice: 'map', mapTo: a });
    expect(s.get('field:new:u:b')).toMatchObject({ choice: 'map', mapTo: a });
    expect(s.get('field:new:t:c')).toMatchObject({ choice: 'create' });
    s.set('field:new:t:a', { choice: 'leave' });
    expect(s.get('field:new:u:b').choice).toBe('create');
    expect(s.get('field:new:t:c')).toMatchObject({
      choice: 'map',
      mapTo: s.get('field:new:u:b').objectId,
    });
    expect(c).toBe(s.get('field:new:t:c').objectId);
  });

  it('keeps a chosen field that does not fit, for the operations to refuse', () => {
    const s = open({ fields: [wish('n', 'Sum', { ...own, type: 'number' })] });
    s.set(key('n'), { choice: 'map', mapTo: SMALL_IDS.name, order: 'last' });
    expect(s.get(key('n'))).toMatchObject({
      choice: 'map',
      mapTo: SMALL_IDS.name,
      order: 'last',
    });
    expect(s.get(key('n')).optionIds).toBeUndefined();
  });
});

describe('revise: items and wishes', () => {
  it('drops an item without a wish and adds a wish without an item', () => {
    const w = {
      types: [T],
      fields: [wish('a', 'A'), wish('b', 'B')],
      options: [{ key: 'o', typeId: THING, fieldId: SMALL_IDS.state, options: opts('Open') }],
    };
    const s = open(w);
    const [type, , b, options] = s.items;
    s.w = wishes({ ...w, fields: [wish('c', 'C'), wish('b', 'B')], look: { appName: 'Harbour' } });
    s.revise();
    expect(s.items.map((i) => i.key)).toEqual([
      'type:t',
      'field:new:t:b',
      'field:new:t:c',
      'options:o',
      'look',
    ]);
    expect([s.items[0], s.items[1], s.items[3]]).toEqual([type, b, options]);
  });

  it('keeps the order, the label a person wrote and the other choices', () => {
    const s = open({
      types: [T, { ...T, key: 'u' }],
      fields: [wish('n', 'Name')],
      look: { appName: 'Harbour' },
    });
    s.items = [...s.items].reverse().map((i) => (i.key === 'type:t' ? { ...i, label: 'Ship' } : i));
    s.set('type:t', { choice: 'create' });
    s.set('look', { choice: 'leave' });
    expect(s.items.map((i) => i.key)).toEqual(['look', 'field:new:t:n', 'type:u', 'type:t']);
    expect(s.get('type:t')).toMatchObject({ label: 'Ship', detail: 'Boats' });
    expect(s.get('look')).toMatchObject({ choice: 'leave', label: 'Harbour' });
    // The second type has the name of the first wish and still follows it.
    expect(s.get('type:u')).toMatchObject({ choice: 'map', mapTo: s.get('type:t').objectId });
  });

  it('keeps a chosen set of options, and says when it has no room', () => {
    const many = opts(...Array.from({ length: 199 }, (_, i) => `n${i}`));
    const fieldId = SMALL_IDS.state;
    const s = open({
      options: [
        { key: 'a', typeId: THING, fieldId, options: opts('Gold', 'Open') },
        { key: 'b', typeId: THING, fieldId, options: many },
      ],
    });
    expect(s.get('options:b')).toMatchObject({ choice: 'leave', notes: ['too_many_options'] });
    s.set('options:b', { choice: 'create', order: 'last' });
    expect(s.get('options:b')).toMatchObject({ choice: 'create', notes: ['too_many_options'] });
    s.set('options:a', { choice: 'map', mapTo: fieldId });
    expect(s.get('options:a')).toMatchObject({ optionIds: { k2: 'open' }, notes: [] });
    expect(Object.keys(s.get('options:a').optionIds ?? {})).toEqual(['k2']);
    // What it adds is nothing, so it names nothing to add.
    expect(s.get('options:a').detail).toBe('');
  });

  it('gives a set of options the id of the field its wish names now', () => {
    const objects = withOps(
      field(1, 'x_level', { type: 'choice', options: [{ id: 'low', label: { en: 'Low' } }] }),
    );
    const set = { key: 'o', typeId: THING, options: opts('Low') };
    const s = open({ options: [{ ...set, fieldId: SMALL_IDS.state }] }, objects);
    expect(s.get('options:o')).toMatchObject({ choice: 'create', objectId: SMALL_IDS.state });
    s.w = wishes({ options: [{ ...set, fieldId: id(1) }] });
    s.revise();
    expect(s.get('options:o')).toMatchObject({
      choice: 'map',
      mapTo: id(1),
      objectId: id(1),
      optionIds: { k1: 'low' },
    });
  });

  it('takes no room for options that a person maps to something else', () => {
    const fieldId = SMALL_IDS.state;
    const many = opts(...Array.from({ length: 197 }, (_, i) => `n${i}`));
    const s = open({
      fields: [
        wish('f', 'State', {
          owner: { typeId: THING },
          type: 'choice',
          options: opts('Gold', 'Old'),
        }),
      ],
      options: [{ key: 'o', typeId: THING, fieldId, options: many }],
    });
    // `setupOps` refuses the item, so its options are never added.
    s.set('options:o', { choice: 'map', mapTo: SMALL_IDS.name, order: 'last' });
    expect(s.get(`field:${THING}:f`)).toMatchObject({ choice: 'map', mapTo: fieldId, notes: [] });
  });
});

describe('revise: who confirms what is proposed changes nothing', () => {
  /** Sets each item alone, then all of them, to what is proposed. */
  function confirm(part: Partial<Wishes>, start: LiveObject[]): SetupItem[] {
    const { items } = open(part, start);
    const of = ({ choice, mapTo, order }: SetupItem): Set_ => ({
      choice,
      ...(mapTo === undefined ? {} : { mapTo }),
      ...(order === undefined ? {} : { order }),
    });
    for (const item of items) expect(open(part, start).set(item.key, of(item))).toEqual(items);
    const all = open(part, start);
    for (const item of items) expect(all.set(item.key, of(item))).toEqual(items);
    return items;
  }

  it('when the field a wish creates is used before one that is found by its key', () => {
    const thing = { owner: { typeId: THING } };
    const items = confirm(
      {
        types: [{ key: 't', label: 'Thing', pluralLabel: '' }],
        fields: [wish('a', 'Rank', thing), wish('b', 'Rank', thing), wish('c', 'Rank')],
      },
      withOps(field(1, 'x_rank', { name: { en: 'Grade' } })),
    );
    expect(choices(items).slice(1)).toEqual([
      ['create', null],
      ['map', id(1)],
      ['map', items[1]?.objectId],
    ]);
  });

  it('when a wider field is created for two sources', () => {
    const items = confirm(
      {
        types: [{ key: 't', label: 'Thing', pluralLabel: '' }],
        fields: [
          wish('a', 'Fax', { type: 'phone' }),
          wish('b', 'Fax', { owner: { typeId: THING } }),
        ],
      },
      live,
    );
    expect(choices(items).slice(1)).toEqual([
      ['map', items[2]?.objectId],
      ['create', null],
    ]);
  });
});
