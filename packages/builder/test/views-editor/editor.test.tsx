// The tab "Views" in the builder, on a draft kept in memory that applies the operations with the
// real `applyOps`. Controls are found by their role and accessible name.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import {
  applyOps,
  type ConfigDoc,
  type ConfigLayer,
  type ConfigObject,
  type DraftOp,
  effectiveConfig,
  type ViewBody,
} from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  allGrants,
  Builder,
  type BuilderApi,
  type DraftIssue,
  type DraftSource,
  type DraftState,
  noGrants,
} from '../../src/index.tsx';
import { click, i18n, type Mounted, mount, setValue } from '../forms/helpers.tsx';

const id = (n: number) => `0190f517-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const TITLE = id(11);
const AMOUNT = id(12);
const NOTES = id(13);
const ODD = id(14);
const UNIT = id(15);
const PAGE = id(21);
const VIEW = id(31);
const OTHER = id(32);

const object = (objectId: string, kind: string, key: string, body: unknown) =>
  ({ id: objectId, kind, key, rev: 1, body }) as ConfigObject;
const field = (objectId: string, type: string, name: string, order: number, more = {}) =>
  object(objectId, 'field', `x_${name.toLowerCase()}`, {
    typeId: TYPE,
    type,
    name: { en: name },
    order,
    ...more,
  });
const title = (value: string) => ({
  v: 1,
  root: { op: 'eq', left: { field: TITLE }, right: { value } },
});
const OPEN: ViewBody = {
  name: { en: 'Open items' },
  typeId: TYPE,
  columns: [TITLE, AMOUNT],
  filter: title('a') as ViewBody['filter'],
};

function layerOf(views: ViewBody[], extra: ConfigObject[] = []): ConfigLayer {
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
        field(TITLE, 'text', 'Title', 10, { indexed: true }),
        field(AMOUNT, 'number', 'Amount', 20),
        field(NOTES, 'longText', 'Notes', 30),
        ...extra,
        object(PAGE, 'page', 'deals', {
          title: { en: 'Deals page' },
          params: [],
          vars: [],
          root: { id: id(22), type: 'list', v: 2, settings: { typeId: TYPE, viewId: VIEW } },
        }),
        ...views.map((body, i) =>
          object(i === 0 ? VIEW : OTHER, 'view', i === 0 ? 'x_open' : 'x_other', body),
        ),
      ],
    } as ConfigDoc,
  };
}

interface Options {
  views?: ViewBody[];
  extra?: ConfigObject[];
  features?: string[];
  grants?: ReturnType<typeof allGrants>;
  issues?: DraftIssue[];
  note?: string;
}

function draft(given: Options) {
  const layer = layerOf(given.views ?? [OPEN], given.extra);
  let state: DraftState = {
    open: false,
    baseVersion: 1,
    rev: 0,
    doc: { schemaVersion: 2, objects: [] },
    layers: [layer],
    issues: given.issues ?? [],
    grants: given.grants ?? allGrants(),
  };
  const calls: DraftOp[][] = [];
  const apply = (ops: DraftOp[]) => {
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
  };
  const views = () =>
    effectiveConfig({ layers: [layer], doc: state.doc }).objects.flatMap((o) =>
      o.kind === 'view' ? [o] : [],
    );
  return { calls, apply, views, layer, state: () => state, refuse: false };
}

const registry = createRegistry();
registerStandardBlocks(registry);
const settle = (ms = 20) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

let shown: Mounted | undefined;
/** `window.confirm` answering `yes`; the test browser has none of its own. */
function answer(yes: boolean) {
  const confirm = vi.fn((_question?: string) => yes);
  vi.stubGlobal('confirm', confirm);
  window.confirm = confirm;
  return confirm;
}
afterEach(async () => {
  vi.unstubAllGlobals();
  shown?.unmount();
  shown = undefined;
  vi.restoreAllMocks();
  await i18n.changeLanguage('en');
});

const t = (key: string, values?: Record<string, unknown>) => String(i18n.t(key, values ?? {}));

/** The accessible name of an element: `aria-label`, what labels it, its legend or its words. */
function nameOf(el: Element): string {
  const own = el.getAttribute('aria-label');
  if (own) return own;
  const by = el.getAttribute('aria-labelledby');
  if (by) return document.getElementById(by)?.textContent ?? '';
  const labels = [...((el as HTMLInputElement).labels ?? [])].map((l) => l.textContent);
  if (el.tagName === 'FIELDSET') return el.querySelector(':scope > legend')?.textContent ?? '';
  return (labels.join(' ') || el.textContent || '').trim();
}
const ROLES: Record<string, string> = {
  button: 'button',
  textbox: 'textarea, input:not([type]), input[type="text"]',
  combobox: 'select, [role="combobox"]',
  heading: 'h1, h2, h3',
  navigation: 'nav',
  group: 'fieldset',
  status: '[role="status"]',
};
const allByRole = (role: string, name: string, root: ParentNode = shown?.host as ParentNode) =>
  [...root.querySelectorAll<HTMLElement>(ROLES[role] as string)].filter((e) => nameOf(e) === name);
function byRole<E extends HTMLElement = HTMLElement>(
  role: string,
  name: string,
  root?: ParentNode,
): E {
  const found = allByRole(role, name, root);
  expect(found.length, `${role} "${name}"`).toBeGreaterThan(0);
  return found[0] as E;
}
const press = async (name: string, root?: ParentNode) => {
  await click(byRole('button', name, root));
  await settle();
};

async function open(given: Options = {}, source?: DraftSource, api?: BuilderApi) {
  const d = draft(given);
  const memory: DraftSource = {
    load: async () => structuredClone(d.state()),
    apply: async (_now, ops) => {
      if (d.refuse) throw new Error('refused');
      return d.apply(ops);
    },
    discard: async () => d.state(),
    publish: async () => undefined,
  };
  const me = { features: given.features ?? ['core', 'builder', 'views.core'] };
  shown = mount();
  await shown.render(
    <Builder
      api={api ?? ({ me: { get: async () => me }, builder: {} } as unknown as BuilderApi)}
      registry={registry}
      source={source ?? memory}
      {...(given.note ? { viewsNote: given.note } : {})}
    />,
  );
  await settle();
  return d;
}

/** Opens the tab and waits for its code. */
async function openTab() {
  const tab = () => allByRole('button', t('builder:sections.views')).find((b) => b.closest('nav'));
  await click(tab());
  await vi.waitFor(async () => {
    await settle();
    expect(shown?.host.querySelector('[data-slot="views-editor"]')).not.toBeNull();
  });
}
/** The body the call number `i` sent. */
const sentBody = (calls: DraftOp[][], i = 0): ViewBody => {
  const op = calls[i]?.[0];
  if (op?.op !== 'update') throw new Error(`call ${i} is no update`);
  return op.body as ViewBody;
};
const work = () => shown?.host.querySelector('[data-slot="view-work"]') as HTMLElement;
const openView = async (name = 'Open items') => press(name);
const save = () => byRole<HTMLButtonElement>('button', t('views:save'));
const status = () => shown?.host.querySelector('[data-slot="view-status"]')?.textContent;
const nameBox = (root?: ParentNode) =>
  byRole<HTMLInputElement>('textbox', t('builder:forms.languageText', { lang: 'en' }), root);
const selects = (name: string) => allByRole('combobox', name) as HTMLSelectElement[];
const columns = () => selects(t('views:columns')).map((s) => s.value);
const part = (name: string) => work().querySelector(`[data-part="${name}"]`) as HTMLElement;
const errorsOf = (root: ParentNode) =>
  [...root.querySelectorAll('[data-slot="field-errors"] li')].map((li) => li.textContent);

const addLine = () => press(t('records:list.editor.addRule'));
const lineSelect = async (cls: string, value: string) => {
  const all = shown?.host.querySelectorAll(`select.${cls}`) as NodeListOf<HTMLSelectElement>;
  await setValue(all[all.length - 1], value);
};
const lineValue = async (value: string) => {
  const all = shown?.host.querySelectorAll('input.rule-value') as NodeListOf<HTMLInputElement>;
  await setValue(all[all.length - 1], value);
};

describe('the tab "Views"', () => {
  it('QU05.50 shows only with views.core and config.edit.pages', async () => {
    await open({ features: ['core', 'builder'] });
    expect(allByRole('button', t('builder:sections.views'))).toEqual([]);
    shown?.unmount();
    await open({ grants: { ...noGrants(), 'config.edit.data': true, 'config.edit.roles': true } });
    expect(allByRole('button', t('builder:sections.views'))).toEqual([]);
    shown?.unmount();
    await open();
    await openTab();
    expect(byRole('button', 'Open items')).toBeTruthy();
  });

  it('QU05.50 none of views-editor is imported statically from the entry of the builder', () => {
    const src = resolve(dirname(new URL(import.meta.url).pathname), '../../src');
    const seen = new Set<string>();
    const walk = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const code = readFileSync(file, 'utf8');
      // Static imports and re-exports that bring code; type imports and lazy ones do not.
      for (const m of code.matchAll(
        /^(?:import|export)\s+(?!type\b)[^;]*?from\s+'(\.[^']+)';/gms,
      )) {
        walk(join(dirname(file), m[1] as string));
      }
    };
    walk(join(src, 'index.tsx'));
    expect([...seen].some((f) => f.endsWith('sections.ts'))).toBe(true);
    expect([...seen].filter((f) => f.includes('views-editor'))).toEqual([]);
    expect(readFileSync(join(src, 'sections.ts'), 'utf8')).toContain(
      "import('./views-editor/ViewsSection.tsx')",
    );
  });

  it('QU05.51 creates a view with one call and moves the focus to its heading', async () => {
    const d = await open({ views: [] });
    await openTab();
    expect(shown?.host.textContent).toContain(t('views:none'));
    await press(t('views:new'));
    const create = () => byRole<HTMLButtonElement>('button', t('views:create'));
    expect(create().disabled).toBe(true);
    await setValue(nameBox(), 'Won deals');
    expect(byRole<HTMLInputElement>('textbox', t('views:key')).value).toBe('won_deals');
    expect(create().disabled).toBe(true);
    await setValue(byRole('combobox', t('views:type')), TYPE);
    await press(t('views:create'));
    expect(d.calls).toHaveLength(1);
    expect(d.calls[0]).toEqual([
      {
        op: 'add',
        object: expect.objectContaining({
          kind: 'view',
          key: 'x_won_deals',
          body: { name: { en: 'Won deals' }, typeId: TYPE },
        }),
      },
    ]);
    expect(document.activeElement).toBe(byRole('heading', 'Won deals'));
    // The record type is text from now on.
    expect(allByRole('combobox', t('views:type'))).toEqual([]);
    expect(work().querySelector('[data-slot="view-type"]')?.textContent).toBe('Item');
    expect(work().textContent).toContain(t('views:typeFixed'));
  });

  it('QU05.51 changes a view with one call that holds the whole body; untouched, Save is off', async () => {
    const d = await open();
    await openTab();
    await openView();
    expect(save().disabled).toBe(true);
    expect(status()).toBe(t('views:saved'));
    expect(d.calls).toEqual([]);
    await setValue(nameBox(work()), 'Open work');
    expect(status()).toBe(t('views:unsaved'));
    await press(t('views:save'));
    expect(d.calls).toEqual([
      [{ op: 'update', id: VIEW, body: { ...OPEN, name: { en: 'Open work' } } }],
    ]);
    expect(status()).toBe(t('views:saved'));
    expect(save().disabled).toBe(true);
  });

  it('QU05.51 keeps the edits when the save is refused, and asks before another view', async () => {
    const d = await open({ views: [OPEN, { name: { en: 'Second' }, typeId: TYPE }] });
    await openTab();
    await openView();
    await setValue(nameBox(work()), 'Changed');
    d.refuse = true;
    await press(t('views:save'));
    expect(shown?.host.querySelector('[data-slot="builder-error"]')?.textContent).toBe('refused');
    expect(nameBox(work()).value).toBe('Changed');
    const confirm = answer(false);
    await press('Second');
    await press(t('views:new'));
    expect(confirm.mock.calls).toEqual([[t('views:confirmLeave')], [t('views:confirmLeave')]]);
    expect(nameBox(work()).value).toBe('Changed');
    confirm.mockReturnValue(true);
    await press('Second');
    expect(nameBox(work()).value).toBe('Second');
    // Nothing is changed now: nothing to ask.
    confirm.mockClear();
    await press('Open items');
    expect(confirm).not.toHaveBeenCalled();
    expect(nameBox(work()).value).toBe('Open items');
  });

  it('QU05.52 names the pages that use a view before it is removed, then the focus is on "New view"', async () => {
    const d = await open({ views: [OPEN, { name: { en: 'Second' }, typeId: TYPE }] });
    await openTab();
    await openView();
    const confirm = answer(false);
    await press(t('views:remove'));
    expect(confirm).toHaveBeenLastCalledWith(
      t('views:confirmRemoveUsed', { count: 1, name: 'Open items', pages: 'Deals page' }),
    );
    expect(confirm.mock.calls[0]?.[0]).toContain('Deals page');
    expect(d.calls).toEqual([]);
    confirm.mockReturnValue(true);
    await press(t('views:remove'));
    expect(d.calls).toEqual([[{ op: 'remove', id: VIEW }]]);
    expect(d.views().map((v) => v.id)).toEqual([OTHER]);
    expect(document.activeElement).toBe(byRole('button', t('views:new')));
    await openView('Second');
    await press(t('views:remove'));
    expect(confirm).toHaveBeenLastCalledWith(t('views:confirmRemove', { name: 'Second' }));
  });

  it('QU05.53 orders columns, removes the member with the last one, sorts by up to three fields', async () => {
    const d = await open();
    await openTab();
    await openView();
    await press(t('builder:forms.moveDown', { n: 1 }), part('columns'));
    expect(columns()).toEqual([AMOUNT, TITLE]);
    const offered = [...(selects(t('views:columns'))[0] as HTMLSelectElement).options].map(
      (o) => o.value,
    );
    expect(offered).toContain('createdAt');
    expect(offered).not.toContain(TITLE);
    for (let i = 0; i < 4; i++) await press(t('builder:forms.add'), part('sort'));
    const sortFields = selects(t('views:sortField'));
    expect(sortFields).toHaveLength(3);
    expect(new Set(sortFields.map((s) => s.value)).size).toBe(3);
    expect([...(sortFields[0] as HTMLSelectElement).options].map((o) => o.value)).not.toContain(
      NOTES,
    );
    await setValue(selects(t('views:sortDir'))[0], 'desc');
    await press(t('views:save'));
    const sent = sentBody(d.calls);
    expect(sent.columns).toEqual([AMOUNT, TITLE]);
    expect(sent.sort?.map((s) => s.dir)).toEqual(['desc', 'asc', 'asc']);
    await press(t('builder:forms.remove', { n: 1 }), part('columns'));
    await press(t('builder:forms.remove', { n: 1 }), part('columns'));
    await press(t('views:save'));
    expect('columns' in sentBody(d.calls, 1)).toBe(false);
  });

  it('QU05.56 names the fields of filter and sort that have no index', async () => {
    await open();
    await openTab();
    await openView();
    const note = () => work().querySelector('[data-slot="view-index-note"]')?.textContent;
    expect(note()).toBeUndefined();
    await press(t('builder:forms.add'), part('sort'));
    expect(note()).toBeUndefined();
    await setValue(selects(t('views:sortField'))[0], AMOUNT);
    expect(note()).toBe(t('views:notIndexed', { fields: 'Amount' }));
  });

  it('QU05.63 does not save an invalid view and says each problem at its part', async () => {
    const gone = id(99);
    const d = await open({
      views: [{ ...OPEN, columns: [gone], sort: [{ field: NOTES, dir: 'asc' }] }],
    });
    await openTab();
    await openView();
    await setValue(nameBox(work()), '');
    expect(errorsOf(part('columns'))).toEqual([t('views:issue.missing_ref')]);
    expect(errorsOf(part('sort'))).toEqual([t('views:issue.not_sortable')]);
    expect(errorsOf(work())).toContain(t('views:issue.name'));
    expect(save().disabled).toBe(true);
    await setValue(nameBox(work()), 'Named');
    expect(save().disabled).toBe(true);
    await setValue(selects(t('views:columns'))[0], TITLE);
    await press(t('builder:forms.remove', { n: 1 }), part('sort'));
    expect(errorsOf(work())).toEqual([]);
    expect(save().disabled).toBe(false);
    expect(d.calls).toEqual([]);
  });

  it('QU05.63 says at its part that grouping has no measure and that a role is gone', async () => {
    await open({ views: [{ ...OPEN, groupBy: { field: TITLE }, roles: [id(98)] }] });
    await openTab();
    await openView();
    expect(errorsOf(work())).toEqual([
      t('views:issue.group_without_measure'),
      t('views:issue.missing_role'),
    ]);
  });

  it('QU05.64 shows in words what the server reports for the view, and nothing of another', async () => {
    await open({
      issues: [
        { path: `objects.${VIEW}`, code: 'invalid_view', message: 'not_sortable' },
        { path: `objects.${VIEW}`, code: 'duplicate_key' },
        { path: `objects.${VIEW}`, code: 'brand_new_code' },
        { path: `objects.${OTHER}`, code: 'missing_ref' },
      ],
    });
    await openTab();
    await openView();
    expect(errorsOf(work())).toEqual([
      t('views:issue.not_sortable'),
      t('views:issue.keyTaken'),
      t('views:issue.other'),
    ]);
  });

  it('never stores a part of the filter: an unfinished line turns Save off (QU05.54)', async () => {
    const d = await open();
    await openTab();
    await openView();
    await setValue(nameBox(work()), 'Also renamed');
    expect(save().disabled).toBe(false);
    await addLine();
    expect(save().disabled).toBe(true);
    await lineSelect('rule-fields', AMOUNT);
    await lineSelect('rule-operators', 'gt');
    expect(save().disabled).toBe(true);
    await click(save());
    expect(d.calls).toEqual([]);
    await lineValue('5');
    expect(save().disabled).toBe(false);
    await press(t('views:save'));
    const sent = sentBody(d.calls);
    expect(sent.filter?.root).toEqual({
      op: 'and',
      args: [title('a').root, { op: 'gt', left: { field: AMOUNT }, right: { value: 5 } }],
    });
  });

  it('brings the stored filter back on Cancel, and keeps begun lines in their own view', async () => {
    const d = await open({
      views: [OPEN, { name: { en: 'Second' }, typeId: TYPE, filter: OPEN.filter }],
    });
    await openTab();
    await openView();
    const lines = () => shown?.host.querySelectorAll('select.rule-fields').length;
    await addLine();
    expect(lines()).toBe(2);
    expect(status()).toBe(t('views:unsaved'));
    await press(t('views:cancel'));
    expect(lines()).toBe(1);
    expect(status()).toBe(t('views:saved'));
    await addLine();
    answer(true);
    await press('Second');
    expect(lines()).toBe(1);
    expect(status()).toBe(t('views:saved'));
    expect(d.calls).toEqual([]);
  });

  it('deletes the filter with its last line', async () => {
    const d = await open();
    await openTab();
    await openView();
    const remove = [
      ...work().querySelectorAll<HTMLElement>('[data-slot="view-filter"] button'),
    ].find((b) => b.textContent?.includes(t('records:list.editor.removeRule')));
    await click(remove);
    await press(t('views:save'));
    expect('filter' in sentBody(d.calls)).toBe(false);
  });

  it('does not break on a field of a type this step does not name, in columns, filter or sort', async () => {
    const d = await open({
      views: [{ ...OPEN, columns: [ODD, TITLE] }],
      extra: [field(ODD, 'legalEntity', 'Odd', 40), field(UNIT, 'orgUnit', 'Unit', 50)],
    });
    await openTab();
    await openView();
    expect(columns()).toEqual([ODD, TITLE]);
    expect(errorsOf(part('columns'))).toEqual([]);
    await press(t('builder:forms.add'), part('sort'));
    expect(selects(t('views:sortField'))).toHaveLength(1);
    await addLine();
    const offered = [...(shown?.host.querySelectorAll('select.rule-fields option') ?? [])].map(
      (o) => (o as HTMLOptionElement).value,
    );
    expect(offered).toEqual(expect.arrayContaining([TITLE, ODD, UNIT]));
    await press(t('views:cancel'));
    await press(t('builder:forms.add'), part('sort'));
    await press(t('views:save'));
    expect(sentBody(d.calls).columns).toEqual([ODD, TITLE]);
  });

  it('shows the note of the staff app as one line under the title', async () => {
    await open({ note: 'Customers without the function see no view.' });
    await openTab();
    const notes = shown?.host.querySelectorAll('[data-slot="views-note"]');
    expect(notes).toHaveLength(1);
    expect(notes?.[0]?.textContent).toBe('Customers without the function see no view.');
  });

  it('creates and saves through the calls of the oRPC client', async () => {
    const d = draft({ views: [] });
    const app = createRequire(
      join(dirname(new URL(import.meta.url).pathname), '../../../../apps/client/package.json'),
    );
    const { createORPCClient } = app('@orpc/client') as {
      createORPCClient(link: {
        call(path: readonly string[], input: unknown): Promise<unknown>;
      }): unknown;
    };
    const sent: string[] = [];
    const view = () => {
      const { layers, grants, ...rest } = d.state();
      return rest;
    };
    const client = createORPCClient({
      call: async (path, input) => {
        const name = path.join('.');
        sent.push(name);
        if (name === 'me.get') {
          return { features: ['views.core'], grants: allGrants(), user: { id: id(77) } };
        }
        if (name === 'builder.draftGet') return { draft: view(), layers: [d.layer] };
        if (name === 'builder.draftApply') {
          d.apply((input as { ops: DraftOp[] }).ops);
          return view();
        }
        throw new Error(`unexpected call ${name}`);
      },
    }) as BuilderApi;
    shown = mount();
    await shown.render(<Builder api={client} registry={registry} />);
    await settle();
    await openTab();
    await press(t('views:new'));
    await setValue(nameBox(), 'Over the wire');
    await setValue(byRole('combobox', t('views:type')), TYPE);
    await press(t('views:create'));
    await press(t('builder:forms.add'), part('sort'));
    await press(t('views:save'));
    expect(status()).toBe(t('views:saved'));
    expect(sent.filter((n) => n === 'builder.draftApply')).toHaveLength(2);
    expect(d.views()[0]?.body.sort).toHaveLength(1);
  });
});

/** The builder on a draft that refuses a stale save, as the server does; `d.apply` is another window. */
async function openShared(given: Options = {}) {
  const d = draft(given);
  /** While set, a save waits for it. */
  const way: { wait?: Promise<void> | undefined } = {};
  await open(
    {},
    {
      load: async () => structuredClone(d.state()),
      apply: async (now, ops) => {
        await way.wait;
        if (now.rev !== d.state().rev) {
          throw Object.assign(new Error('conflict'), { code: 'CONFLICT' });
        }
        return d.apply(ops);
      },
      discard: async (now) => ({
        ...now,
        open: false,
        rev: now.rev + 1,
        doc: { schemaVersion: 2, objects: [] },
      }),
      publish: async () => undefined,
    },
  );
  await openTab();
  await openView();
  /** Holds the next save back until the answer is called. */
  const hold = () => {
    let go = () => {};
    way.wait = new Promise((r) => {
      go = r;
    });
    return async () => {
      go();
      way.wait = undefined;
      await settle();
    };
  };
  const last = () => sentBody(d.calls, d.calls.length - 1);
  return { d, hold, last };
}
const change = (body: ViewBody): DraftOp[] => [{ op: 'update', id: VIEW, body }];
const lineCount = () => work().querySelectorAll('select.rule-fields').length;

describe('a view that changes while it is edited', () => {
  it('QU05.51 an untouched view with every member has nothing to save, and a new name keeps the rest', async () => {
    const full = {
      ...OPEN,
      // Not one the lines can show.
      filter: { v: 1, root: { op: 'eq', left: { value: 'a' }, right: { field: TITLE } } },
      sort: [{ field: AMOUNT, dir: 'desc' }],
      groupBy: { field: TITLE },
      thenBy: { field: 'createdAt', period: 'month' },
      measures: [{ fn: 'count' }, { fn: 'sum', field: AMOUNT }],
    } as ViewBody;
    const { d } = await openShared({ views: [full] });
    expect(errorsOf(work())).toEqual([]);
    expect(status()).toBe(t('views:saved'));
    expect(save().disabled).toBe(true);
    await setValue(nameBox(work()), 'Named');
    await press(t('views:save'));
    expect(d.calls).toEqual([change({ ...full, name: { en: 'Named' } })]);
  });

  it('QU05.51 sends over another window only what differs: a member put back is no change', async () => {
    const { d, last } = await openShared();
    await setValue(nameBox(work()), 'Open items!');
    await setValue(nameBox(work()), 'Open items');
    const box = work().querySelector('input.rule-value');
    await lineValue('ab');
    await lineValue('a');
    // The same box all along: typing does not start the filter's editor again.
    expect(work().querySelector('input.rule-value')).toBe(box);
    expect(status()).toBe(t('views:saved'));
    const theirs = { ...OPEN, name: { en: 'Theirs' }, filter: title('b') } as ViewBody;
    d.apply(change(theirs));
    await press(t('builder:forms.add'), part('sort'));
    await press(t('views:save'));
    expect(shown?.host.querySelector('[data-slot="builder-error"]')?.textContent).toBe('conflict');
    expect(status()).toBe(t('views:unsaved'));
    await press(t('views:save'));
    expect(last()).toEqual({ ...theirs, sort: [{ field: TITLE, dir: 'asc' }] });
  });

  it('keeps what is typed while a save is on its way, also a value put back', async () => {
    const { hold, last } = await openShared();
    await setValue(nameBox(work()), 'First');
    const go = hold();
    await press(t('views:save'));
    await setValue(nameBox(work()), 'Open items');
    await go();
    expect(nameBox(work()).value).toBe('Open items');
    expect(status()).toBe(t('views:unsaved'));
    await press(t('views:save'));
    expect(last()).toEqual(OPEN);
  });

  it('keeps Save off for a line begun while a save is on its way (QU05.54)', async () => {
    const { d, hold } = await openShared();
    await lineValue('b');
    const go = hold();
    await press(t('views:save'));
    await addLine();
    await go();
    expect(d.calls).toHaveLength(1);
    expect(lineCount()).toBe(2);
    expect(status()).toBe(t('views:unsaved'));
    expect(save().disabled).toBe(true);
  });

  it('has nothing unfinished when the draft is discarded under a line begun', async () => {
    const { d } = await openShared();
    await lineValue('b');
    await press(t('views:save'));
    await addLine();
    await press(t('builder:discard'));
    expect(d.calls).toHaveLength(1);
    expect(lineCount()).toBe(1);
    expect(status()).toBe(t('views:saved'));
  });

  it.each([
    ['the filter', () => change({ ...OPEN, filter: title('b') } as ViewBody)],
    [
      'the fields',
      () => [
        {
          op: 'add',
          object: {
            id: id(60),
            kind: 'field',
            key: 'x_new',
            body: { typeId: TYPE, type: 'text', name: { en: 'New' }, order: 60 },
          },
        },
      ],
    ],
    [
      'the parameters of a page',
      () => [
        {
          op: 'update',
          id: PAGE,
          body: {
            title: { en: 'Deals page' },
            params: [{ name: 'q', type: 'text' }],
            vars: [],
            root: { id: id(22), type: 'list', v: 2, settings: { typeId: TYPE, viewId: VIEW } },
          },
        },
      ],
    ],
  ])(
    'has nothing unfinished when another window changed %s under a line begun',
    async (_what, ops) => {
      const { d } = await openShared();
      await addLine();
      expect(save().disabled).toBe(true);
      d.apply(ops() as DraftOp[]);
      answer(true);
      // Refused, as the draft is another one by now: it is loaded.
      await press(t('views:remove'));
      expect(lineCount()).toBe(1);
      expect(status()).toBe(t('views:saved'));
    },
  );
});

describe('QU05.66 every control has its role and name, and the focus goes where it should', () => {
  it.each(['en', 'ar-XB'])('in %s', async (lang) => {
    if (lang !== 'en') {
      const catalog = JSON.parse(readFileSync(`packages/i18n/locales/${lang}.json`, 'utf8'));
      for (const [ns, texts] of Object.entries(catalog)) {
        i18n.addResourceBundle(lang, ns, texts as object, true, true);
      }
    }
    await i18n.changeLanguage(lang);
    await open({ views: [] });
    await openTab();
    if (lang !== 'en') expect(t('views:new')).not.toBe('New view');

    // The empty tab.
    expect(byRole('navigation', t('views:title'))).toBeTruthy();
    expect(byRole('heading', t('views:title'))).toBeTruthy();
    const unnamed = () =>
      [...(shown?.host.querySelectorAll('button, input, select, textarea') ?? [])]
        .filter((e) => nameOf(e) === '')
        .map((e) => e.outerHTML);
    expect(unnamed()).toEqual([]);

    // The new-view form.
    await press(t('views:new'));
    expect(byRole('button', t('views:cancel'))).toBeTruthy();
    await setValue(nameBox(), 'One');
    await setValue(byRole('textbox', t('views:key')), 'one');
    await setValue(byRole('combobox', t('views:type')), TYPE);
    expect(unnamed()).toEqual([]);
    await press(t('views:create'));
    expect(document.activeElement).toBe(byRole('heading', 'One'));

    // A column moved: every button of the list is a button, reached and pressed by keys.
    for (const group of ['views:columns', 'views:sort']) {
      expect(byRole('group', t(group))).toBeTruthy();
    }
    await press(t('builder:forms.add'), part('columns'));
    await press(t('builder:forms.add'), part('columns'));
    expect(columns()).toEqual([TITLE, AMOUNT]);
    const up = byRole<HTMLButtonElement>('button', t('builder:forms.moveUp', { n: 2 }));
    expect(up.tagName).toBe('BUTTON');
    expect(up.tabIndex).toBe(0);
    up.focus();
    await press(t('builder:forms.moveUp', { n: 2 }));
    expect(columns()).toEqual([AMOUNT, TITLE]);
    await press(t('builder:forms.add'), part('sort'));
    expect(selects(t('views:sortDir'))).toHaveLength(1);
    expect(selects(t('views:sortField'))).toHaveLength(1);
    expect(byRole('status', t('views:unsaved'))).toBeTruthy();
    expect(unnamed()).toEqual([]);

    // The form cancelled: not the heading of the view made before.
    answer(true);
    await press(t('views:new'));
    await press(t('views:cancel'));
    expect(document.activeElement).toBe(byRole('button', t('views:new')));

    await press(t('views:remove'));
    expect(document.activeElement).toBe(byRole('button', t('views:new')));
  });
});
