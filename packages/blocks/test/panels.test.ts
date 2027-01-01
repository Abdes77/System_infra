// The registry of record panels (TIP14S01; docs/design/part-48.md 10.5): what registering refuses,
// the order of a place's panels, and which of them a person is given.
import type { ResolvedRecordType } from '@erp/config';
import { afterEach, describe, expect, it } from 'vitest';
import {
  classMet,
  PANEL_ACTIONS,
  PANEL_PLACES,
  type PanelNeeds,
  type PanelView,
  panelClassReader,
  panelsFor,
  type RecordPanel,
  recordPanels,
  registerRecordPanel,
  setPanelClassReader,
} from '../src';

const taken: (() => void)[] = [];
/** Registers for this test only. */
function register(panel: RecordPanel): () => void {
  const away = registerRecordPanel(panel);
  taken.push(away);
  return away;
}
afterEach(() => {
  for (const away of taken.splice(0)) away();
  setPanelClassReader(null);
  for (const on of PANEL_PLACES) expect(recordPanels(on)).toEqual([]);
});

const panel = (over: Record<string, unknown> = {}): RecordPanel =>
  ({
    on: 'unit',
    key: 'overview',
    feature: 'core',
    labelKey: 'records:panels.overview',
    order: 10,
    Component: async () => ({ default: () => null }),
    ...over,
  }) as RecordPanel;

const PROTO_NAMES = ['constructor', '__proto__', 'toString', 'hasOwnProperty'];

describe('registerRecordPanel', () => {
  it('has the eleven places and the five actions, in order', () => {
    expect(PANEL_PLACES).toEqual([
      'unit',
      'customer',
      'person',
      'sale',
      'offer',
      'invoice',
      'supplier_bill',
      'purchase',
      'work_order',
      'rental',
      'storage_set',
    ]);
    expect(PANEL_ACTIONS).toEqual(['create', 'read', 'update', 'delete', 'export']);
  });

  it.each<[string, Record<string, unknown>, string]>([
    ['an unknown place', { on: 'boat' }, 'not in PANEL_PLACES'],
    ['a place named like a member of every object', { on: 'constructor' }, 'not in PANEL_PLACES'],
    ['a key with a space', { key: 'my panel' }, 'BLOCK_TYPE_PATTERN'],
    ['a key that starts with a capital', { key: 'Overview' }, 'BLOCK_TYPE_PATTERN'],
    ['an empty key', { key: '' }, 'BLOCK_TYPE_PATTERN'],
    ['__proto__ as key', { key: '__proto__' }, 'BLOCK_TYPE_PATTERN'],
    ['no feature', { feature: undefined }, 'names no feature key'],
    ['an empty feature list', { feature: [] }, 'names no feature key'],
    ['an unknown feature', { feature: 'no.such' }, '"no.such" is not in FEATURES'],
    ['one unknown feature of a list', { feature: ['core', 'constructor'] }, '"constructor"'],
    ['a labelKey without a namespace', { labelKey: 'overview' }, 'labelKey'],
    ['a labelKey without a key', { labelKey: 'records:' }, 'labelKey'],
    ['a labelKey with two colons', { labelKey: 'records:a:b' }, 'labelKey'],
    ['a labelKey that is a text', { labelKey: 'Records: the overview' }, 'labelKey'],
    ['no labelKey', { labelKey: undefined }, 'labelKey'],
    ['an order that is a fraction', { order: 1.5 }, 'whole number'],
    ['an order that is no number', { order: Number.NaN }, 'whole number'],
    ['an order that is a text', { order: '1' }, 'whole number'],
    ['a class off the place unit', { on: 'sale', needs: { class: {} } }, 'needs.class'],
    [
      'an action the browser is never told of, with that reason',
      { needs: { actions: ['read', 'approve'] } },
      'needs the action "approve", but the configuration carries only create, read, update, ' +
        'delete, export to the browser: the panel could never be shown',
    ],
    ['an action named like a member', { needs: { actions: ['constructor'] } }, '"constructor"'],
    ['the action __proto__', { needs: { actions: ['__proto__'] } }, '"__proto__"'],
  ])('refuses %s, naming place and key', (_name, over, why) => {
    const bad = panel(over);
    let message = '';
    try {
      register(bad);
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain(why);
    expect(message.startsWith(`panel "${bad.key}" on "${bad.on}": `)).toBe(true);
    for (const on of PANEL_PLACES) expect(recordPanels(on)).toEqual([]);
  });

  it('takes the same object again without a second entry, and refuses another one', () => {
    const one = panel();
    register(one);
    expect(() => register(one)).not.toThrow();
    expect(recordPanels('unit')).toEqual([one]);
    expect(() => register(panel())).toThrow(
      'panel "overview" on "unit": another panel is registered',
    );
    expect(recordPanels('unit')[0]).toBe(one);
  });

  it('keeps the same key on two places as two panels', () => {
    const unit = panel();
    const sale = panel({ on: 'sale' });
    register(unit);
    register(sale);
    expect(recordPanels('unit')).toEqual([unit]);
    expect(recordPanels('sale')).toEqual([sale]);
  });

  it('takes a panel away again, and never the one that took its key since', () => {
    const first = panel();
    const away = register(first);
    away();
    expect(recordPanels('unit')).toEqual([]);
    const second = panel();
    register(second);
    away();
    expect(recordPanels('unit')).toEqual([second]);
    expect(recordPanels('unit')[0]).toBe(second);
  });

  it('orders by order, then by key', () => {
    for (const [key, order] of [
      ['late', 20],
      ['b', 10],
      ['a', 10],
      ['first', -1],
    ] as const) {
      register(panel({ key, order }));
    }
    expect(recordPanels('unit').map((p) => p.key)).toEqual(['first', 'a', 'b', 'late']);
  });
});

type Access = ResolvedRecordType['access'];
const YES = { allow: true } as const;
const NO = { allow: false } as const;
const ALL: Access = { create: YES, read: YES, update: YES, delete: YES };

/** A record type as the configuration gives it: only the fields this person sees. */
function type(key: string, fields: string[], access: Partial<Access> = {}): ResolvedRecordType {
  return {
    id: `id-${key}`,
    key,
    fields: fields.map((f) => ({ id: `id-${key}-${f}`, key: f })),
    access: { ...ALL, ...access },
  } as unknown as ResolvedRecordType;
}

function view(over: Partial<PanelView> = {}): PanelView {
  return {
    features: ['core'],
    recordTypes: [
      type('unit', ['name', 'cost_total']),
      type('sale', ['price']),
      type('secret', ['code'], { read: NO }),
    ],
    ...over,
  };
}

/** Whether a panel with these needs is given to the person of `v` on the page of a `unit`. */
function given(needs: PanelNeeds, v: PanelView = view()): boolean {
  const away = registerRecordPanel(panel({ needs }));
  try {
    return panelsFor('unit', 'id-unit', v).length === 1;
  } finally {
    away();
  }
}

describe('panelsFor', () => {
  it('gives the panels of the place in order, those of other places not', () => {
    register(panel({ key: 'b' }));
    register(panel({ key: 'a' }));
    register(panel({ on: 'sale' }));
    expect(panelsFor('unit', 'id-unit', view()).map((p) => p.key)).toEqual(['a', 'b']);
    expect(panelsFor('rental', 'id-unit', view())).toEqual([]);
  });

  it('asks for one feature that is on', () => {
    register(panel({ key: 'one', feature: 'records.csv' }));
    register(panel({ key: 'some', feature: ['records.csv', 'device.copy'] }));
    const keys = (features: string[]) =>
      panelsFor('unit', 'id-unit', view({ features })).map((p) => p.key);
    expect(keys(['records.csv'])).toEqual(['one', 'some']);
    expect(keys(['device.copy'])).toEqual(['some']);
    expect(keys(['core'])).toEqual([]);
    expect(keys([])).toEqual([]);
  });

  it('gives nothing for a type the person does not have or cannot read', () => {
    register(panel());
    expect(panelsFor('unit', 'id-unit', view())).toHaveLength(1);
    for (const id of ['id-none', 'unit', '', ...PROTO_NAMES]) {
      expect(panelsFor('unit', id, view()), id).toEqual([]);
    }
    expect(panelsFor('unit', 'id-secret', view())).toEqual([]);
    expect(panelsFor('unit', 'id-unit', view({ recordTypes: [] }))).toEqual([]);
  });

  it('asks for fields of the own type and of another, all of them', () => {
    expect(given({ fields: [] })).toBe(true);
    expect(given({ fields: ['cost_total'] })).toBe(true);
    expect(given({ fields: ['sale.price'] })).toBe(true);
    expect(given({ fields: ['unit.cost_total', 'name', 'sale.price'] })).toBe(true);
    // Hidden from this person: the configuration leaves it out.
    const hidden = view({ recordTypes: [type('unit', ['name']), type('sale', [])] });
    expect(given({ fields: ['name'] }, hidden)).toBe(true);
    expect(given({ fields: ['cost_total'] }, hidden)).toBe(false);
    expect(given({ fields: ['name', 'cost_total'] }, hidden)).toBe(false);
    expect(given({ fields: ['sale.price'] }, hidden)).toBe(false);
    // Another type: its key alone is no field, an absent and an unreadable type have none.
    expect(given({ fields: ['price'] })).toBe(false);
    expect(given({ fields: ['none.price'] })).toBe(false);
    expect(given({ fields: ['secret.code'] })).toBe(false);
    // Split at the first dot; half a name is met by nothing.
    for (const name of ['sale.price.x', 'sale.', '.price', '.', '']) {
      expect(given({ fields: [name] }), name).toBe(false);
    }
    for (const name of PROTO_NAMES) {
      for (const f of [name, `sale.${name}`, `${name}.price`, `${name}.${name}`]) {
        expect(given({ fields: [f] }), f).toBe(false);
      }
    }
  });

  it('asks for types that are there and readable, by key', () => {
    expect(given({ types: ['sale'] })).toBe(true);
    expect(given({ types: ['sale', 'unit'] })).toBe(true);
    expect(given({ types: ['none'] })).toBe(false);
    expect(given({ types: ['secret'] })).toBe(false);
    expect(given({ types: ['sale', 'secret'] })).toBe(false);
    expect(given({ types: ['id-sale'] })).toBe(false);
    for (const name of PROTO_NAMES) expect(given({ types: [name] }), name).toBe(false);
  });

  it('asks for actions of the own type', () => {
    const withAccess = (access: Partial<Access>) =>
      view({ recordTypes: [type('unit', [], access), type('sale', [])] });
    for (const action of ['create', 'update', 'delete'] as const) {
      expect(given({ actions: [action] }), action).toBe(true);
      expect(given({ actions: [action] }, withAccess({ [action]: NO })), action).toBe(false);
      expect(given({ actions: ['read', action] }, withAccess({ [action]: NO })), action).toBe(
        false,
      );
    }
    expect(given({ actions: ['read'] })).toBe(true);
    expect(given({ actions: ['read'] }, withAccess({ read: NO }))).toBe(false);
    // Allowed under a condition, known or not: the server decides for the single record.
    const when = { allow: true, when: { op: 'and', args: [] } } as unknown as Access['update'];
    expect(given({ actions: ['update'] }, withAccess({ update: when }))).toBe(true);
    const opaque = { allow: true, opaque: true } as const;
    expect(given({ actions: ['update'] }, withAccess({ update: opaque }))).toBe(true);
  });

  it('reads an absent export as read', () => {
    const exporting = (access: Partial<Access>) =>
      given({ actions: ['export'] }, view({ recordTypes: [type('unit', [], access)] }));
    expect(exporting({})).toBe(true);
    expect(exporting({ read: NO })).toBe(false);
    expect(exporting({ export: YES })).toBe(true);
    expect(exporting({ export: NO })).toBe(false);
  });

  it('asks for all kinds of needs together, and leaves class to classMet', () => {
    const needs: PanelNeeds = {
      fields: ['cost_total'],
      types: ['sale'],
      actions: ['update'],
      class: { storable: true },
    };
    expect(given(needs)).toBe(true);
    expect(given({ ...needs, fields: ['none'] })).toBe(false);
    expect(given({ ...needs, types: ['none'] })).toBe(false);
  });
});

describe('the class of a unit', () => {
  it('is met without a need, and never by an unknown or absent class', () => {
    const known = { storable: true, measure: 'length' };
    for (const c of [undefined, null, known]) {
      expect(classMet(undefined, c)).toBe(true);
      expect(classMet({ fields: ['name'] }, c)).toBe(true);
    }
    for (const needs of [{ class: {} }, { class: { storable: false } }]) {
      expect(classMet(needs, undefined)).toBe(false);
      expect(classMet(needs, null)).toBe(false);
    }
  });

  it('is met when each given member is equal', () => {
    const known = { storable: true, measure: 'length' };
    expect(classMet({ class: {} }, known)).toBe(true);
    expect(classMet({ class: { storable: true } }, known)).toBe(true);
    expect(classMet({ class: { storable: false } }, known)).toBe(false);
    expect(classMet({ class: { storable: false } }, { ...known, storable: false })).toBe(true);
    expect(classMet({ class: { measure: 'length' } }, known)).toBe(true);
    expect(classMet({ class: { measure: 'hours' } }, known)).toBe(false);
    expect(classMet({ class: { measure: 'length' } }, { ...known, measure: null })).toBe(false);
    expect(classMet({ class: { storable: true, measure: 'length' } }, known)).toBe(true);
    expect(classMet({ class: { storable: true, measure: 'hours' } }, known)).toBe(false);
    expect(classMet({ class: { storable: false, measure: 'length' } }, known)).toBe(false);
  });

  it('is read by the reader that was set', () => {
    expect(panelClassReader()).toBeNull();
    const reader = () => null;
    setPanelClassReader(reader);
    expect(panelClassReader()).toBe(reader);
    setPanelClassReader(null);
    expect(panelClassReader()).toBeNull();
  });
});
