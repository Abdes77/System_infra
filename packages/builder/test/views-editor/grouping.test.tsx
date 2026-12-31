// Grouping, measures and roles of a view, on a draft kept in memory that applies the operations
// with the real `applyOps`. Controls are found by their role and accessible name.
import { readFileSync } from 'node:fs';
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import {
  applyOps,
  type ConfigDoc,
  type ConfigLayer,
  type ConfigObject,
  DEFAULT_CONFIG_LIMITS,
  type DraftOp,
  VIEW_MEASURES_MAX,
  type ViewBody,
} from '@erp/config';
import { act, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FormLookupsProvider } from '../../src/forms/context.tsx';
import {
  allGrants,
  Builder,
  type BuilderApi,
  type DraftSource,
  type DraftState,
} from '../../src/index.tsx';
import { GroupingEditor } from '../../src/views-editor/GroupingEditor.tsx';
import { MeasuresEditor } from '../../src/views-editor/MeasuresEditor.tsx';
import { click, i18n, type Mounted, mount, pickerOf, setValue } from '../forms/helpers.tsx';

const id = (n: number) => `0190f517-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const TITLE = id(11);
const AMOUNT = id(12);
const PRICE = id(13);
const DUE = id(14);
const SEEN = id(15);
const NOTES = id(16);
const ENTITY = id(17);
const MEMO = id(18);
const LATE = id(19);
const GONE = id(99);
const VIEW = id(31);
const SALES = id(41);
const STAFF = id(42);

const object = (objectId: string, kind: string, key: string, body: unknown) =>
  ({ id: objectId, kind, key, rev: 1, body }) as ConfigObject;
const field = (objectId: string, type: string, name: string, order: number) =>
  object(objectId, 'field', `x_${name.toLowerCase()}`, {
    typeId: TYPE,
    type,
    name: { en: name },
    order,
    indexed: true,
  });

const PLAIN: ViewBody = { name: { en: 'Open items' }, typeId: TYPE };
const FULL: ViewBody = {
  ...PLAIN,
  groupBy: { field: SEEN, period: 'quarter' },
  thenBy: { field: ENTITY },
  measures: [{ fn: 'sum', field: PRICE }, { fn: 'count' }],
  roles: [SALES],
};

function layerOf(view: ViewBody): ConfigLayer {
  return {
    templateId: id(9),
    version: 1,
    doc: {
      schemaVersion: 2,
      objects: [
        object(TYPE, 'record_type', 'x_item', {
          name: { en: 'Item' },
          pluralName: { en: 'Items' },
          storage: 'json',
        }),
        field(TITLE, 'text', 'Title', 10),
        field(AMOUNT, 'number', 'Amount', 20),
        field(PRICE, 'money', 'Price', 30),
        field(DUE, 'date', 'Due', 40),
        field(SEEN, 'dateTime', 'Seen', 50),
        field(NOTES, 'longText', 'Notes', 60),
        field(ENTITY, 'legalEntity', 'Entity', 70),
        field(MEMO, 'longText', 'Memo', 80),
        object(SALES, 'role', 'x_sales', { name: { en: 'Sales' }, grants: {}, rules: {} }),
        object(STAFF, 'role', 'x_staff', { name: { en: 'Staff' }, grants: {}, rules: {} }),
        object(VIEW, 'view', 'x_open', view),
      ],
    } as ConfigDoc,
  };
}

const registry = createRegistry();
registerStandardBlocks(registry);
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });

let shown: Mounted | undefined;
afterEach(async () => {
  shown?.unmount();
  shown = undefined;
  await i18n.changeLanguage('en');
});
const t = (key: string, values?: Record<string, unknown>) => String(i18n.t(key, values ?? {}));
const host = () => shown?.host as HTMLElement;

function nameOf(el: Element): string {
  const own = el.getAttribute('aria-label');
  if (own) return own;
  if (el.tagName === 'FIELDSET') return el.querySelector(':scope > legend')?.textContent ?? '';
  const labels = [...((el as HTMLInputElement).labels ?? [])].map((l) => l.textContent);
  return (labels.join(' ') || el.textContent || '').trim();
}
const ROLES: Record<string, string> = {
  button: 'button',
  combobox: 'select, [role="combobox"]',
  textbox: 'textarea, input:not([type]), input[type="text"]:not([role])',
  group: 'fieldset',
};
const allByRole = <E extends HTMLElement = HTMLElement>(
  role: string,
  name: string,
  root: ParentNode = host(),
) => [...root.querySelectorAll<E>(ROLES[role] as string)].filter((e) => nameOf(e) === name);
function byRole<E extends HTMLElement = HTMLElement>(
  role: string,
  name: string,
  root?: ParentNode,
): E {
  const found = allByRole<E>(role, name, root);
  expect(found.length, `${role} "${name}"`).toBeGreaterThan(0);
  return found[0] as E;
}
const press = async (name: string, root?: ParentNode) => {
  await click(byRole('button', name, root));
  await settle();
};
const group = (name: string) => byRole('group', name);
const groupBy = () => byRole<HTMLSelectElement>('combobox', t('views:groupBy'));
const thenBy = () => byRole<HTMLSelectElement>('combobox', t('views:thenBy'));
const periodOf = (level: 'views:groupBy' | 'views:thenBy') =>
  allByRole<HTMLSelectElement>('combobox', t('views:period'), group(t(level)))[0];
const values = (select: HTMLSelectElement | undefined) =>
  [...(select?.options ?? [])].map((o) => o.value);
const functions = () => allByRole<HTMLSelectElement>('combobox', t('views:measureFn'));
const measureFields = () => allByRole<HTMLSelectElement>('combobox', t('views:measureField'));
const measures = () => group(t('views:measures'));
const errorsOf = (part: string) =>
  [...host().querySelectorAll(`[data-part="${part}"] [role="alert"] li`)].map((e) => e.textContent);
const save = () => byRole<HTMLButtonElement>('button', t('views:save'));

async function open(
  view: ViewBody = PLAIN,
  limits?: DraftState['limits'],
  issues: DraftState['issues'] = [],
) {
  const layer = layerOf(view);
  let state: DraftState = {
    open: false,
    baseVersion: 1,
    rev: 0,
    doc: { schemaVersion: 2, objects: [] },
    layers: [layer],
    issues,
    grants: allGrants(),
    ...(limits ? { limits } : {}),
  };
  const calls: DraftOp[][] = [];
  const source: DraftSource = {
    load: async () => structuredClone(state),
    apply: async (_now, ops) => {
      calls.push(ops);
      const doc = applyOps(
        {
          owner: 'tenant',
          layers: [layer],
          base: { schemaVersion: 2, objects: [] },
          doc: state.doc,
        },
        ops,
      );
      state = { ...state, open: true, rev: state.rev + 1, doc };
      return structuredClone(state);
    },
    discard: async () => state,
    publish: async () => undefined,
  };
  const me = { features: ['core', 'builder', 'views.core'] };
  shown = mount();
  await shown.render(
    <Builder
      api={{ me: { get: async () => me }, builder: {} } as unknown as BuilderApi}
      registry={registry}
      source={source}
    />,
  );
  await settle();
  const tab = allByRole('button', t('builder:sections.views')).find((b) => b.closest('nav'));
  await click(tab);
  await vi.waitFor(async () => {
    await settle();
    expect(host().querySelector('[data-slot="views-editor"]')).not.toBeNull();
  });
  await press('Open items');
  /** The body the last call sent. */
  const sent = () => {
    const op = calls.at(-1)?.[0];
    if (op?.op !== 'update') throw new Error('no update');
    return op.body as ViewBody;
  };
  return { calls, sent };
}

describe('the grouping of a view', () => {
  it('QU05.57 offers up to two levels on different fields, with periods where the type has them', async () => {
    const d = await open();
    expect(allByRole('combobox', t('views:thenBy'))).toEqual([]);
    expect(values(groupBy())).toEqual(
      expect.arrayContaining([TITLE, AMOUNT, DUE, SEEN, ENTITY, 'createdAt', 'ownerId']),
    );
    // Neither a long text nor money can be grouped by, nor the record itself.
    for (const none of [NOTES, PRICE, 'id']) expect(values(groupBy())).not.toContain(none);

    // A date-time needs a period: month, and no "None".
    await setValue(groupBy(), SEEN);
    expect(periodOf('views:groupBy')?.value).toBe('month');
    expect(values(periodOf('views:groupBy'))).toEqual(['day', 'week', 'month', 'quarter', 'year']);
    // The first grouping brings "Number of records".
    expect(functions().map((f) => f.value)).toEqual(['count']);
    expect(functions()[0]?.selectedOptions[0]?.textContent).toBe(t('views:count'));

    // A date can be grouped as it is, or by a period.
    await setValue(groupBy(), DUE);
    expect(periodOf('views:groupBy')?.value).toBe('');
    expect(values(periodOf('views:groupBy'))[0]).toBe('');
    await setValue(periodOf('views:groupBy'), 'week');
    // A number has no period.
    expect(values(thenBy())).not.toContain(DUE);
    await setValue(thenBy(), AMOUNT);
    expect(periodOf('views:thenBy')).toBeUndefined();
    expect(values(groupBy())).not.toContain(AMOUNT);
    await press(t('views:save'));
    expect(d.sent()).toEqual({
      ...PLAIN,
      groupBy: { field: DUE, period: 'week' },
      thenBy: { field: AMOUNT },
      measures: [{ fn: 'count' }],
    });
  });

  it('QU05.57 clearing the first grouping clears both, the second alone only itself', async () => {
    const d = await open(FULL);
    await setValue(thenBy(), '');
    await press(t('views:save'));
    expect(d.sent()).toEqual({ ...FULL, thenBy: undefined });
    expect(d.sent()).not.toHaveProperty('thenBy');
    await setValue(thenBy(), TITLE);
    await setValue(groupBy(), '');
    expect(allByRole('combobox', t('views:thenBy'))).toEqual([]);
    await press(t('views:save'));
    expect(d.sent()).not.toHaveProperty('groupBy');
    expect(d.sent()).not.toHaveProperty('thenBy');
    // The measures were chosen by the person and stay.
    expect(d.sent().measures).toEqual(FULL.measures);
  });

  it('QU05.57 an untouched view shows as stored and saves nothing; a change keeps the rest', async () => {
    const d = await open(FULL);
    expect(groupBy().value).toBe(SEEN);
    expect(periodOf('views:groupBy')?.value).toBe('quarter');
    expect(thenBy().value).toBe(ENTITY);
    expect(functions().map((f) => f.value)).toEqual(['sum', 'count']);
    expect(measureFields().map((f) => f.value)).toEqual([PRICE]);
    expect(save().disabled).toBe(true);
    expect(d.calls).toEqual([]);
    await setValue(byRole('textbox', t('builder:forms.languageText', { lang: 'en' })), 'Open work');
    await press(t('views:save'));
    expect(d.sent()).toEqual({ ...FULL, name: { en: 'Open work' } });
  });

  it('QU05.57 a type this build does not know breaks no picker and is left as stored', async () => {
    const stored: ViewBody = {
      ...PLAIN,
      groupBy: { field: ENTITY, period: 'day' },
      measures: [{ fn: 'sum', field: ENTITY }],
    };
    const changed = vi.fn();
    const fields = [
      { id: ENTITY, name: { en: 'Odd' }, type: 'hologram' as never },
      { id: AMOUNT, name: { en: 'Amount' }, type: 'number' as const },
    ];
    shown = mount();
    function Both() {
      const [body, setBody] = useState(stored);
      return (
        <FormLookupsProvider
          lookups={{
            recordTypes: [{ id: TYPE, name: { en: 'Item' }, fields }],
            pages: [],
            languages: ['en'],
          }}
        >
          <GroupingEditor
            body={body}
            errors={[]}
            onChange={(patch) => {
              changed(patch);
              setBody((now) => ({ ...now, ...patch }) as ViewBody);
            }}
          />
          <MeasuresEditor body={body} errors={[]} onChange={changed} />
        </FormLookupsProvider>
      );
    }
    // `MeasuresEditor` needs no draft.
    await shown.render(<Both />);
    expect(groupBy().value).toBe(ENTITY);
    expect(periodOf('views:groupBy')?.value).toBe('day');
    expect(measureFields()[0]?.value).toBe(ENTITY);
    // Not offered for a new choice.
    expect(values(thenBy())).not.toContain(ENTITY);
    expect(changed).not.toHaveBeenCalled();
    await setValue(periodOf('views:groupBy'), '');
    expect(changed).toHaveBeenCalledWith({ groupBy: { field: ENTITY } });
  });
});

describe('a stored grouping or measure that does not fit', () => {
  it('QU05.57 names the field, offers no other of its type and says what is wrong', async () => {
    const d = await open({
      ...PLAIN,
      groupBy: { field: NOTES },
      thenBy: { field: SEEN },
      measures: [{ fn: 'count' }],
    });
    expect(groupBy().selectedOptions[0]?.textContent).toBe('Notes');
    expect(values(groupBy())).not.toContain(MEMO);
    // The date-time lacks the period it needs: not chosen, and "None" is no choice.
    expect(periodOf('views:groupBy')).toBeUndefined();
    const period = periodOf('views:thenBy');
    expect([period?.value, period?.selectedOptions[0]?.disabled]).toEqual(['', true]);
    expect(errorsOf('groupBy')).toEqual([t('views:issue.not_groupable')]);
    await setValue(groupBy(), TITLE);
    expect(save().disabled).toBe(true);
    await setValue(period, 'day');
    expect(errorsOf('groupBy')).toEqual([]);
    await press(t('views:save'));
    expect(d.sent()).toMatchObject({
      groupBy: { field: TITLE },
      thenBy: { field: SEEN, period: 'day' },
    });
  });

  it('QU05.58 offers beside a measure over another type only what can be totalled', async () => {
    await open({
      ...PLAIN,
      measures: [
        { fn: 'sum', field: NOTES },
        { fn: 'avg', field: 'createdAt' },
      ],
    });
    expect(measureFields().map((f) => f.selectedOptions[0]?.textContent)).toEqual([
      'Notes',
      t('records:list.system.createdAt'),
    ]);
    expect(measureFields().map((f) => values(f).sort())).toEqual([
      [AMOUNT, PRICE, NOTES],
      [AMOUNT, PRICE, 'createdAt'],
    ]);
    expect(errorsOf('measures')).toEqual([t('views:issue.measure_needs_number')]);
  });

  it('QU05.57 and .58 offer no field that is only calculated when it is read', async () => {
    const lookups = {
      recordTypes: [
        {
          id: TYPE,
          name: { en: 'Item' },
          fields: [
            { id: LATE, name: { en: 'Late' }, type: 'number' as const, mode: 'read' as const },
            { id: AMOUNT, name: { en: 'Amount' }, type: 'number' as const },
          ],
        },
      ],
      pages: [],
      languages: ['en'],
    };
    const changed = vi.fn();
    const body = {
      ...PLAIN,
      measures: [{ fn: 'sum' as const, field: AMOUNT }, { fn: 'count' as const }],
    };
    shown = mount();
    await shown.render(
      <FormLookupsProvider lookups={lookups}>
        <GroupingEditor body={body} errors={[]} onChange={() => {}} />
        <MeasuresEditor body={body} errors={[]} onChange={changed} />
      </FormLookupsProvider>,
    );
    expect(values(groupBy())).toContain(AMOUNT);
    expect(values(groupBy())).not.toContain(LATE);
    expect(values(measureFields()[0])).toEqual([AMOUNT]);
    await setValue(functions()[1], 'avg');
    expect(changed).toHaveBeenCalledWith([body.measures[0], { fn: 'avg', field: AMOUNT }]);
  });
});

describe('the measures of a view', () => {
  it('QU05.58 offers count, sum and average, the last two over totalable fields only', async () => {
    const d = await open();
    expect(functions()).toEqual([]);
    await press(t('builder:forms.add'), measures());
    expect(values(functions()[0])).toEqual(['count', 'sum', 'avg']);
    expect(measureFields()).toEqual([]);
    await setValue(functions()[0], 'sum');
    expect(measureFields()[0]?.value).toBe(AMOUNT);
    expect(values(measureFields()[0])).toEqual([AMOUNT, PRICE]);
    await setValue(measureFields()[0], PRICE);
    await setValue(functions()[0], 'avg');
    await press(t('views:save'));
    expect(d.sent().measures).toEqual([{ fn: 'avg', field: PRICE }]);
    await setValue(functions()[0], 'count');
    await press(t('views:save'));
    expect(d.sent().measures).toEqual([{ fn: 'count' }]);
    // Without a grouping the last one goes, and the member with it.
    await press(t('builder:forms.remove', { n: 1 }), measures());
    await press(t('views:save'));
    expect(d.sent()).toEqual(PLAIN);
  });

  it('QU05.58 takes at most ten and keeps one while there is a grouping', async () => {
    await open({ ...PLAIN, groupBy: { field: TITLE }, measures: [{ fn: 'count' }] });
    const add = () => byRole<HTMLButtonElement>('button', t('builder:forms.add'), measures());
    const first = () =>
      byRole<HTMLButtonElement>('button', t('builder:forms.remove', { n: 1 }), measures());
    expect(first().disabled).toBe(true);
    for (let i = 1; i < VIEW_MEASURES_MAX; i++) await press(t('builder:forms.add'), measures());
    expect(functions()).toHaveLength(VIEW_MEASURES_MAX);
    expect(add().disabled).toBe(true);
    expect(first().disabled).toBe(false);
  });
});

describe('the roles of a view', () => {
  const picker = () => pickerOf(host(), t('views:roles'));
  const box = () => picker().querySelector('[role="combobox"]') as HTMLInputElement;
  const key = async (name: string) => {
    await act(async () => {
      box().dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
    });
  };
  const chips = () =>
    [...picker().querySelectorAll('[data-role-id]')].map((c) => c.getAttribute('data-role-id'));

  it('QU05.59 chooses roles by keys; no role means everyone and no member', async () => {
    const d = await open();
    expect(chips()).toEqual([]);
    expect(host().textContent).toContain(t('views:rolesHint'));
    await act(async () => box().focus());
    await key('Enter');
    expect(chips()).toEqual([SALES]);
    await press(t('views:save'));
    expect(d.sent().roles).toEqual([SALES]);
    await press(t('builder:rolePicker.remove', { name: 'Sales' }));
    await press(t('views:save'));
    expect(d.sent()).toEqual(PLAIN);
  });

  it('QU05.59 says that a role is gone and lets it be taken out', async () => {
    const d = await open({ ...PLAIN, roles: [SALES, GONE] }, undefined, [
      { path: `objects.${VIEW}`, code: 'missing_ref' },
    ]);
    const words = () => (host().textContent ?? '').split(t('views:issue.missing_role')).length - 1;
    expect(errorsOf('roles')).toEqual([t('views:issue.missing_role')]);
    expect(words()).toBe(1);
    await press(t('builder:rolePicker.remove', { name: GONE }));
    expect(errorsOf('roles')).toEqual([]);
    // The stored view still names it, and no field is said to be gone.
    expect(words()).toBe(1);
    expect(host().textContent).not.toContain(t('views:issue.missing_ref'));
    await press(t('views:save'));
    expect(d.sent()).toEqual({ ...PLAIN, roles: [SALES] });
  });

  it('QU05.59 takes no more roles than the draft allows', async () => {
    await open(PLAIN, { ...DEFAULT_CONFIG_LIMITS, rolesPerItem: 1 });
    await act(async () => box().focus());
    await key('Enter');
    await key('ArrowDown');
    await key('Enter');
    expect(chips()).toEqual([SALES]);
    expect(picker().querySelector('[role="alert"]')?.textContent).toBe(
      t('builder:rolePicker.limit', { max: 1 }),
    );
  });
});

describe('QU05.66 grouping, measures and roles have their role and name', () => {
  it.each(['en', 'ar-XB'])('in %s', async (lang) => {
    if (lang !== 'en') {
      const catalog = JSON.parse(readFileSync(`packages/i18n/locales/${lang}.json`, 'utf8'));
      for (const [ns, texts] of Object.entries(catalog)) {
        i18n.addResourceBundle(lang, ns, texts as object, true, true);
      }
    }
    await i18n.changeLanguage(lang);
    if (lang !== 'en') expect(t('views:groupBy')).not.toBe('Group by');
    await open();
    await setValue(groupBy(), SEEN);
    await setValue(thenBy(), DUE);
    await press(t('builder:forms.add'), measures());
    await setValue(functions()[1], 'sum');
    for (const name of ['views:groupBy', 'views:thenBy', 'views:measures', 'views:roles']) {
      expect(group(t(name))).toBeTruthy();
    }
    for (const level of ['views:groupBy', 'views:thenBy'] as const) {
      expect(periodOf(level)).toBeDefined();
    }
    expect(functions()).toHaveLength(2);
    expect(measureFields()).toHaveLength(1);
    expect(
      byRole('combobox', t('builder:rolePicker.search', { label: t('views:roles') })),
    ).toBeTruthy();
    for (const n of [1, 2]) {
      expect(byRole('button', t('builder:forms.remove', { n }), measures())).toBeTruthy();
    }
    // Every control is named and in the order of the keyboard.
    for (const part of ['groupBy', 'measures', 'roles']) {
      const root = host().querySelector(`[data-part="${part}"]`) as HTMLElement;
      const controls = [...root.querySelectorAll<HTMLElement>('button, input, select')];
      expect(controls.length).toBeGreaterThan(0);
      for (const control of controls) {
        expect(nameOf(control), control.outerHTML).not.toBe('');
        expect(control.tabIndex).toBe(0);
      }
    }
  });
});
