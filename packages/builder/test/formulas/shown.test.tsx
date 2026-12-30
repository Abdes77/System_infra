// Which fields of the draft the lists offer (TUI05-F4): the draft holds the fields hidden from the
// person, and none of the lists may name one. The API is the app's own oRPC client with only its
// link faked; the check behind it is the language's own, on the draft without what is hidden, as
// `draftPolicy` and `visibleSchema` of the server leave it.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { type DraftOp, effectiveConfig, type FieldBody, toSchemaView } from '@erp/config';
import type { Expr } from '@erp/records/expr';
import { planFormula } from '@erp/records/formula/server';
import type { SchemaView } from '@erp/records/model';
import { act, type ComponentProps, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useBuilder } from '../../src/context.tsx';
import { FormLookupsProvider } from '../../src/forms/context.tsx';
import { ExprWithFormula } from '../../src/forms/ExprWithFormula.tsx';
import { knownFields, shownIn, useShown } from '../../src/formulas/shown.ts';
import type { FormulaTools } from '../../src/formulas/tools.tsx';
import {
  allGrants,
  Builder,
  type BuilderApi,
  type BuilderSection,
  noGrants,
} from '../../src/index.tsx';
import { lookupsOf } from '../../src/page-editor/lookups.ts';
import { ComputedSection, PatternSection } from '../../src/schema-editor/FormulaSection.tsx';
import { emptyDraft, type TypeView, typesOf } from '../../src/schema-editor/model.ts';
import { RulesEditor } from '../../src/schema-editor/RulesEditor.tsx';
import type { DraftStore } from '../../src/store.ts';
import { ViewFilter as FilterOf } from '../../src/views-editor/ViewFilter.tsx';
import { ViewsSection } from '../../src/views-editor/ViewsSection.tsx';
import { type Mounted, mount } from '../forms/helpers.tsx';
import {
  COMPANY,
  id,
  live,
  memorySource,
  NAME_FIELD,
  type Source,
  settle,
} from '../schema-editor/helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);

// Published: `x_open`, `x_total` (calculated) and `x_deal` are shown; `x_secret` and the type
// `x_vault` with its field are hidden. Only in the draft: `x_new` and the type `x_fresh`.
const [OPEN, SECRET, TOTAL, NEW, DEAL_REF, KIND, SECRET_KIND] = [50, 51, 52, 53, 54, 55, 56].map(
  id,
) as [string, string, string, string, string, string, string];
const [DEAL, DEAL_NAME, DEAL_SECRET] = [60, 61, 62].map(id) as [string, string, string];
const [VAULT, VAULT_REF] = [70, 71].map(id) as [string, string];
const [FRESH, FRESH_NAME, FRESH_REF] = [80, 81, 82].map(id) as [string, string, string];

const type = (typeId: string, key: string): DraftOp => ({
  op: 'add',
  object: {
    id: typeId,
    kind: 'record_type',
    key,
    body: { name: { en: key }, pluralName: { en: key }, storage: 'json' },
  },
});
let order = 20;
const field = (
  fieldId: string,
  key: string,
  typeId = COMPANY,
  more: Partial<FieldBody> = {},
): DraftOp => ({
  op: 'add',
  object: {
    id: fieldId,
    kind: 'field',
    key,
    body: { typeId, type: 'number', name: { en: key }, order: ++order, ...more },
  },
});
const choice: Partial<FieldBody> = { type: 'choice', options: [{ id: 'a', label: { en: 'A' } }] };
const PUBLISHED: DraftOp[] = [
  type(DEAL, 'x_deal_type'),
  type(VAULT, 'x_vault'),
  field(OPEN, 'x_open'),
  field(SECRET, 'x_secret'),
  field(TOTAL, 'x_total', COMPANY, { computed: { formula: 'x_open + 1' } }),
  field(DEAL_REF, 'x_deal', COMPANY, { type: 'reference', targetTypeId: DEAL }),
  field(KIND, 'x_kind', COMPANY, choice),
  field(SECRET_KIND, 'x_secret_kind', COMPANY, choice),
  field(DEAL_NAME, 'x_deal_open', DEAL),
  field(DEAL_SECRET, 'x_deal_secret', DEAL),
  field(VAULT_REF, 'x_company', VAULT, { type: 'reference', targetTypeId: COMPANY }),
];
const DRAFT: DraftOp[] = [
  type(FRESH, 'x_fresh'),
  field(NEW, 'x_new'),
  field(FRESH_NAME, 'x_fresh_open', FRESH),
  field(FRESH_REF, 'x_company', FRESH, { type: 'reference', targetTypeId: COMPANY }),
];

/** A server for one person. */
function server(source: Source) {
  const hidden = new Set([SECRET, SECRET_KIND, DEAL_SECRET]);
  const unreadable = new Set([VAULT]);
  const schemaOf = (): SchemaView =>
    toSchemaView(effectiveConfig({ layers: source.state().layers, doc: source.state().doc }));
  const published = schemaOf();
  const asked: string[] = [];
  const resolvedOf = (all: SchemaView, unpublished: (fieldId: string) => boolean) => ({
    version: 1,
    config: {
      recordTypes: all.types.map((t) => ({
        id: t.id,
        access: { read: { allow: !unreadable.has(t.id) } },
        fields: t.fields
          .filter((f) => !hidden.has(f.id))
          .map((f) => ({ id: f.id, ...(unpublished(f.id) ? { unpublished: true as const } : {}) })),
      })),
    },
  });
  const check = async (input: { typeId: string; formula: string }) => {
    const schema = {
      types: schemaOf()
        .types.filter((t) => !unreadable.has(t.id))
        .map((t) => ({ ...t, fields: t.fields.filter((f) => !hidden.has(f.id)) })),
    };
    if (!schema.types.some((t) => t.id === input.typeId)) {
      throw Object.assign(new Error('unknown record type'), { code: 'NOT_FOUND' });
    }
    const planned = planFormula(schema, input.typeId, input.formula, 'rule');
    return planned.ok ? { ok: true, issues: [] } : { ok: false, issues: planned.issues };
  };
  return {
    asked,
    hidden,
    refuse: false,
    resolved: () => resolvedOf(published, () => false),
    /** The preview of who may publish: the published types, with what only the draft has. */
    previewed: () => {
      const known = new Set(published.types.flatMap((t) => t.fields.map((f) => f.id)));
      const drawn = resolvedOf(schemaOf(), (fieldId) => !known.has(fieldId));
      const types = new Set(published.types.map((t) => t.id));
      drawn.config.recordTypes = drawn.config.recordTypes.filter((t) => types.has(t.id));
      return drawn;
    },
    check,
    client() {
      const app = createRequire(join(import.meta.dirname, '../../../../apps/client/package.json'));
      const { createORPCClient } = app('@orpc/client') as {
        createORPCClient(link: {
          call(path: readonly string[], input: unknown): Promise<unknown>;
        }): unknown;
      };
      return createORPCClient({
        call: async (path, input) => {
          const name = path.join('.');
          asked.push(name);
          if (name === 'me.get') return { features: this.features };
          if (name === 'config.resolved') {
            if (this.refuse) throw new Error('offline');
            return this.resolved();
          }
          if (name === 'formulas.functions') return { functions: [] };
          if (name === 'formulas.check') return this.check(input as never);
          throw new Error(`unexpected call ${name}`);
        },
      }) as BuilderApi;
    },
    features: ['core', 'builder', 'records.formulas'],
  };
}
type Server = ReturnType<typeof server>;

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

async function open(
  Drawn: BuilderSection['Component'],
  given: { draft?: DraftOp[]; prepare?(at: Server): void; publisher?: boolean } = {},
) {
  const source = memorySource(
    given.publisher === false ? { ...noGrants(), 'config.edit.data': true } : allGrants(),
  );
  await source.apply(source.state(), PUBLISHED);
  const at = server(source);
  const draft = given.draft ?? DRAFT;
  if (draft.length > 0) await source.apply(source.state(), draft);
  given.prepare?.(at);
  view = mount();
  await view.render(
    <Builder
      api={at.client()}
      registry={registry}
      source={source}
      previewApi={{ config: { resolved: async () => at.previewed() } } as never}
      sections={[{ key: 'pages', Component: Drawn, grant: 'config.edit.data' }]}
    />,
  );
  await settle(40);
  return { host: view.host, source, at };
}

/** The filter under its caller, which asks what may be offered. */
const ViewFilter = (props: Omit<ComponentProps<typeof FilterOf>, 'shown'>) => (
  <FilterOf {...props} shown={useShown(props.typeId, false)} />
);
const areaOf = (host: HTMLElement) => host.querySelector('textarea[aria-autocomplete="list"]');
/** The names the editor offers for what is typed. */
async function offered(host: HTMLElement, typed: string) {
  await vi.waitFor(() => expect(areaOf(host)).not.toBeNull());
  const area = areaOf(host) as HTMLTextAreaElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(area, typed);
    area.setSelectionRange(typed.length, typed.length);
    area.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
    // The list opens with a letter or a dot; the keys open it anywhere.
    area.dispatchEvent(
      new KeyboardEvent('keydown', { key: ' ', ctrlKey: true, bubbles: true, cancelable: true }),
    );
  });
  await settle(40);
  return [...host.querySelectorAll('[role="listbox"]:not([hidden]) [role="option"]')]
    .map((o) => o.querySelector('span')?.textContent)
    .sort();
}
const values = (select: Element | null | undefined) =>
  [...(select?.querySelectorAll('option') ?? [])].map((o) => o.getAttribute('value'));
const button = (host: HTMLElement, name: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === name);
const press = async (el: HTMLElement | undefined) => {
  await act(async () => el?.click());
  await settle(40);
};

function Rules() {
  const { store } = useBuilder();
  const found = typesOf(store.objects, new Set()).find((x) => x.id === COMPANY);
  return found ? <RulesEditor type={found} /> : null;
}
function Condition() {
  const { store } = useBuilder();
  return (
    <FormLookupsProvider lookups={lookupsOf(store.objects)}>
      <ExprWithFormula typeId={COMPANY} label="Filter" value={undefined} onChange={() => {}} />
    </FormLookupsProvider>
  );
}
const section = (Drawn: typeof ComputedSection | typeof PatternSection, start: object) =>
  function Section() {
    const [draft, setDraft] = useState({ ...emptyDraft(), ...start });
    return (
      <Drawn
        draft={draft}
        initial={undefined}
        set={(patch) => setDraft((now) => ({ ...now, ...patch }))}
        typeId={COMPANY}
        tools={{ functions: [], check: async () => ({ ok: true, issues: [] }) } as never}
        checked={{}}
        onOk={() => {}}
      />
    );
  };

describe('TUI05-F4 the lists of names', () => {
  it('a rule offers what is shown and what is new, never what is hidden', async () => {
    const { host } = await open(Rules, { publisher: false });
    await press(button(host, 'Add a rule'));
    expect(await offered(host, 'x_')).toEqual([
      'x_deal',
      'x_fresh',
      'x_kind',
      'x_new',
      'x_open',
      'x_total',
    ]);
    // Behind a relation and in the records that point here as well.
    expect(await offered(host, 'x_deal.')).toContain('x_deal_open');
    expect(await offered(host, 'x_deal.x_')).toEqual(['x_deal_open']);
    expect(await offered(host, 'SUM(x_fresh.x_')).toEqual(['x_company', 'x_fresh_open']);
    const fields = values(host.querySelector('[data-slot="rule-form"] select'));
    expect(fields).toContain(NEW);
    expect(fields).toContain(OPEN);
    expect(fields).not.toContain(SECRET);
  });

  it('a relation to a record type the person may not read leads nowhere', async () => {
    const draft = [
      field(id(90), 'x_to_vault', COMPANY, { type: 'reference', targetTypeId: VAULT }),
      field(id(91), 'x_to_deal', COMPANY, { type: 'reference', targetTypeId: DEAL }),
    ];
    const { host } = await open(Rules, { draft });
    await press(button(host, 'Add a rule'));
    expect(await offered(host, 'x_to_deal.')).toContain('x_deal_open');
    expect(await offered(host, 'x_to_v')).toEqual(['x_to_vault']);
    expect(await offered(host, 'x_to_vault.')).toEqual([]);
  });

  it('a calculated field and a condition offer the same', async () => {
    const Computed = section(ComputedSection, { type: 'number', computed: { formula: '' } });
    const { host } = await open(Computed);
    expect(await offered(host, 'x_')).toEqual([
      'x_deal',
      'x_fresh',
      'x_kind',
      'x_new',
      'x_open',
      'x_total',
    ]);
    view?.unmount();

    const condition = (await open(Condition)).host;
    const tab = [...condition.querySelectorAll('[role="tab"]')].find(
      (x) => x.textContent === 'Formula',
    );
    await act(async () => {
      tab?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    });
    expect(await offered(condition, 'x_')).toEqual([
      'x_deal',
      'x_kind',
      'x_new',
      'x_open',
      'x_total',
    ]);
  });

  it('the number pattern offers no hidden field to count per', async () => {
    const { host } = await open(section(PatternSection, { autoNumber: { pattern: '{seq}' } }));
    const [select] = host.querySelectorAll('select');
    expect(values(select)).toEqual(['', DEAL_REF, KIND]);
  });

  it('the filter of a view offers no hidden field, with and without the formula tools', async () => {
    const Drawn = () => <ViewFilter typeId={COMPANY} value={undefined} onChange={() => {}} />;
    const fieldsOf = async (given: Parameters<typeof open>[1]) => {
      const { host, at } = await open(Drawn, given);
      await press(
        [...host.querySelectorAll('button')].find((b) =>
          /rule|condition/i.test(b.textContent ?? ''),
        ),
      );
      const all = values(host.querySelector('select.rule-fields')).filter((v) => v?.includes('-'));
      view?.unmount();
      return { all, asked: at.asked };
    };
    const everything = [OPEN, TOTAL, DEAL_REF, KIND, NEW];
    const withTools = await fieldsOf({ publisher: false });
    expect(withTools.all).toEqual(expect.arrayContaining(everything));
    expect(withTools.all).not.toContain(SECRET);
    // Without the tools the preview of who may publish names what is new.
    const off = { prepare: (at: Server) => void at.features.splice(2) };
    const previewed = await fieldsOf(off);
    expect(previewed.all).toEqual(expect.arrayContaining(everything));
    expect(previewed.all).not.toContain(SECRET);
    expect(previewed.asked).not.toContain('formulas.check');
    // Nothing tells such a person a new field from a hidden one: neither is offered.
    const neither = await fieldsOf({ ...off, publisher: false });
    expect(neither.all).toContain(OPEN);
    expect(neither.all).not.toContain(NEW);
    expect(neither.all).not.toContain(SECRET);
  });

  it('when `config.resolved` fails the check alone decides', async () => {
    const { host } = await open(Rules, {
      prepare: (at) => void Object.assign(at, { refuse: true }),
    });
    await press(button(host, 'Add a rule'));
    const names = await offered(host, 'x_');
    expect(names).toContain('x_open');
    expect(names).toContain('x_new');
    expect(names).not.toContain('x_secret');
  });

  it('a field added while the editor is open is offered, and a save of a page asks nothing', async () => {
    let store: DraftStore | undefined;
    const Watched = () => {
      store = useBuilder().store;
      return <Rules />;
    };
    const { host, at } = await open(Watched, { draft: [] });
    await press(button(host, 'Add a rule'));
    expect(await offered(host, 'x_n')).toEqual([]);
    const page = store?.pages[0];
    at.asked.length = 0;
    const body = { ...page?.body, title: { en: 'Changed' } } as never;
    await act(
      async () => void (await store?.applyOps([{ op: 'update', id: page?.id ?? '', body }])),
    );
    await settle(40);
    expect(at.asked).toEqual([]);
    await act(async () => void (await store?.applyOps(DRAFT)));
    await settle(40);
    expect(at.asked).toContain('config.resolved');
    expect(await offered(host, 'x_n')).toEqual(['x_new']);
  });
});

describe('TUI05-F4 what is stored on a field the list does not offer', () => {
  it('a rule keeps the field its message stands at', async () => {
    const rule = { id: id(97), check: 'x_open > 1', message: { en: 'No' }, fieldId: SECRET };
    const company = {
      name: { en: 'Company' },
      pluralName: { en: 'Companies' },
      storage: 'json',
      labelFieldId: NAME_FIELD,
      rules: [rule],
    };
    const { host, source } = await open(Rules, {
      draft: [{ op: 'update', id: COMPANY, body: company } as DraftOp],
    });
    await press(
      [...host.querySelectorAll('button')].find((b) =>
        /edit|change/i.test(`${b.textContent} ${b.getAttribute('aria-label')}`),
      ),
    );
    const select = host.querySelector('[data-slot="rule-form"] select') as HTMLSelectElement;
    expect(select.value).toBe(SECRET);
    // By its name: it was not removed.
    expect(select.selectedOptions[0]?.textContent).toBe('x_secret');
    expect(values(select)).toContain(OPEN);
    // Saved without a touch once the check has answered.
    await vi.waitFor(async () => {
      await settle(50);
      expect(button(host, 'Save rule')?.hasAttribute('disabled')).toBe(false);
    });
    await press(button(host, 'Save rule'));
    const stored = live(source).find((o) => o.id === COMPANY)?.body as { rules: unknown };
    expect(stored.rules).toEqual([rule]);
  });

  it('a number pattern keeps the field it counts per', async () => {
    const { host } = await open(
      section(PatternSection, { autoNumber: { pattern: '{seq}', perFieldId: SECRET_KIND } }),
    );
    const [select] = host.querySelectorAll('select');
    expect(select?.value).toBe(SECRET_KIND);
    expect(select?.selectedOptions[0]?.textContent).toBe('x_secret_kind');
    expect(values(select)).toEqual(['', DEAL_REF, KIND, SECRET_KIND]);
  });

  it('a view keeps its filter when something else of it is saved', async () => {
    const VIEW = id(98);
    const body = {
      name: { en: 'Stored' },
      typeId: COMPANY,
      columns: [OPEN],
      filter: { v: 1, root: { op: 'gt', left: { field: SECRET }, right: { value: 3 } } },
    };
    const { host, source } = await open(ViewsSection, {
      publisher: false,
      draft: [{ op: 'add', object: { id: VIEW, kind: 'view', key: 'x_stored', body } } as DraftOp],
      prepare: (server) => void server.features.splice(2),
    });
    await press(button(host, 'Stored'));
    await settle(60);
    const filter = host.querySelector('[data-part="filter"]');
    const words = filter?.querySelector('[data-slot="condition-kept"]')?.textContent;
    expect(words).toContain('x_secret');
    expect(words).toContain('3');
    const name = host.querySelector('[data-slot="view-work"] input') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(name, 'Two');
      name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press(button(host, 'Save'));
    const stored = live(source).find((o) => o.id === VIEW)?.body;
    expect(stored).toEqual({ ...body, name: { en: 'Two' } });
  });
});

describe('TUI05-F4 the lists of the tab "Views"', () => {
  const VIEW = id(98);
  const [SECRET_DAY, DAY] = [63, 64].map(id) as [string, string];
  const viewOp = (body: object): DraftOp =>
    ({ op: 'add', object: { id: VIEW, kind: 'view', key: 'x_stored', body } }) as DraftOp;
  const listsIn = (host: HTMLElement, part: string) => [
    ...(host.querySelector(`[data-part="${part}"]`)?.querySelectorAll('select') ?? []),
  ];
  const own = (select: Element | undefined) => values(select).filter((v) => v?.includes('-'));
  const DAYS = [
    field(DAY, 'x_day', COMPANY, { type: 'date' }),
    field(SECRET_DAY, 'x_secret_day', COMPANY, { type: 'date' }),
  ];
  const openView = async (body: object, given: Parameters<typeof open>[1] = {}) => {
    const { prepare } = given;
    const opened = await open(ViewsSection, {
      ...given,
      draft: [
        ...DRAFT,
        ...DAYS,
        ...(given.draft ?? []),
        viewOp({ name: { en: 'Stored' }, ...body }),
      ],
      prepare: (at) => {
        at.hidden.add(SECRET_DAY);
        prepare?.(at);
      },
    });
    await press(button(opened.host, 'Stored'));
    await settle(80);
    return opened;
  };
  const HIDDEN = [SECRET, SECRET_KIND, SECRET_DAY];

  it('columns, sort, grouping and measures offer no hidden field', async () => {
    const { host } = await openView({
      typeId: COMPANY,
      columns: [OPEN],
      sort: [{ field: OPEN, dir: 'asc' }],
      groupBy: { field: KIND },
      thenBy: { field: DAY },
      measures: [{ fn: 'sum', field: OPEN }],
    });
    for (const part of ['columns', 'sort', 'groupBy', 'measures']) {
      const lists = listsIn(host, part).filter((s) => own(s).length > 0);
      expect(lists.length, part).toBeGreaterThan(0);
      for (const list of lists) {
        for (const gone of HIDDEN) expect(own(list), part).not.toContain(gone);
      }
    }
    // What is shown and what is new are there: the lists are not merely empty.
    expect(own(listsIn(host, 'columns')[0])).toEqual(expect.arrayContaining([OPEN, KIND, NEW]));
    expect(own(listsIn(host, 'measures')[1])).toEqual([OPEN, TOTAL, NEW]);
  });

  it('a new line starts with a field the person may see', async () => {
    // The hidden fields stand first in the record type.
    const first = [SECRET, SECRET_DAY].map((fieldId, n) => ({
      op: 'update',
      id: fieldId,
      body: {
        typeId: COMPANY,
        type: fieldId === SECRET ? 'number' : 'date',
        name: { en: fieldId === SECRET ? 'x_secret' : 'x_secret_day' },
        order: n - 9,
      },
    })) as DraftOp[];
    const { host } = await openView({ typeId: COMPANY }, { draft: first });
    for (const part of ['columns', 'sort', 'measures']) {
      await press(
        [...(host.querySelectorAll(`[data-part="${part}"] button`) as NodeListOf<HTMLElement>)].at(
          -1,
        ),
      );
    }
    const fn = listsIn(host, 'measures')[0] as HTMLSelectElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(fn, 'sum');
      fn.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const chosen = ['columns', 'sort', 'measures'].map((part) =>
      listsIn(host, part)
        .map((s) => s.value)
        .find((v) => v.includes('-')),
    );
    for (const value of chosen) {
      expect(value).toBeTruthy();
      expect(HIDDEN).not.toContain(value);
    }
  });

  it('a stored hidden field keeps its name in each of them, and nothing is changed', async () => {
    const body = {
      typeId: COMPANY,
      columns: [SECRET, OPEN],
      sort: [{ field: SECRET, dir: 'desc' }],
      groupBy: { field: SECRET_KIND },
      thenBy: { field: SECRET_DAY, period: 'year' },
      measures: [{ fn: 'sum', field: SECRET }],
    };
    const { host, source } = await openView(body);
    const said = (part: string) =>
      listsIn(host, part).map((s) => s.selectedOptions[0]?.textContent ?? '');
    expect(said('columns')).toEqual(['x_secret', 'x_open']);
    expect(said('sort')[0]).toBe('x_secret');
    expect(said('groupBy')).toEqual(['x_secret_kind', 'x_secret_day', 'Year']);
    expect(said('measures')[1]).toBe('x_secret');
    // Beside another field it is offered to nobody.
    expect(own(listsIn(host, 'columns')[1])).not.toContain(SECRET);
    expect(host.querySelector('[data-slot="view-status"]')?.textContent).toBe('Saved');
    expect(live(source).find((o) => o.id === VIEW)?.body).toEqual({
      name: { en: 'Stored' },
      ...body,
    });
  });

  it('without an answer only what is stored and the system fields are offered', async () => {
    const { host, at } = await openView(
      { typeId: COMPANY, columns: [OPEN] },
      {
        publisher: false,
        prepare: (server) => {
          server.features.splice(2);
          server.refuse = true;
        },
      },
    );
    expect(own(listsIn(host, 'columns')[0])).toEqual([OPEN]);
    at.refuse = false;
    await press(button(host, 'Try again'));
    expect(own(listsIn(host, 'columns')[0])).toEqual(expect.arrayContaining([OPEN, KIND]));
    expect(own(listsIn(host, 'columns')[0])).not.toContain(SECRET);
    // One question for the filter and the lists together.
    expect(at.asked.filter((name) => name === 'config.resolved').length).toBeLessThanOrEqual(2);
  });

  it('without the formula tools the fields of a type only the draft has are offered to who publishes', async () => {
    const off = (server: Server) => {
      server.features.splice(2);
      // The server names no type a person has no right on, as `resolveRecordTypes` leaves it.
      const { resolved } = server;
      server.resolved = () => {
        const answer = resolved();
        answer.config.recordTypes = answer.config.recordTypes.filter((r) => r.access.read.allow);
        return answer;
      };
    };
    const body = { typeId: FRESH, columns: [FRESH_NAME] };
    const publisher = (await openView(body, { prepare: off })).host;
    expect(own(listsIn(publisher, 'columns')[0])).toEqual([FRESH_NAME, FRESH_REF]);
    await press(
      [...publisher.querySelectorAll<HTMLElement>('[data-part="filter"] button')].find((b) =>
        /rule|condition/i.test(b.textContent ?? ''),
      ),
    );
    expect(own(publisher.querySelector('select.rule-fields') ?? undefined)).toContain(FRESH_NAME);
    view?.unmount();
    // Who may not publish has no preview that would show it either: only what is stored.
    const other = (await openView(body, { prepare: off, publisher: false })).host;
    expect(own(listsIn(other, 'columns')[0])).toEqual([FRESH_NAME]);
  });
});

describe('TUI05-F4 a slow answer, one that fails and one that comes late', () => {
  const addLine = (host: HTMLElement) =>
    press([...host.querySelectorAll('button')].find((b) => /rule|condition/i.test(b.textContent)));
  const fieldsIn = (host: HTMLElement) =>
    values(host.querySelector('select.rule-fields')).filter((v) => v?.includes('-'));

  it('asks nothing more once the list is gone', async () => {
    const many = Array.from({ length: 30 }, (_, n) => field(id(200 + n), `x_many_${n}`));
    let gone = false;
    let started = 0;
    let asked = 0;
    await open(Rules, {
      draft: many,
      prepare: (at) => {
        for (const op of many) if (op.op === 'add') at.hidden.add(op.object.id);
        const { check } = at;
        at.check = async (input) => {
          started += 1;
          if (gone) asked += 1;
          await new Promise((r) => setTimeout(r, 15));
          return check(input);
        };
      },
    });
    await press(button(view?.host as HTMLElement, 'Add a rule'));
    expect(started).toBeGreaterThan(0);
    gone = true;
    view?.unmount();
    view = undefined;
    await settle(300);
    // The question on its way was asked before.
    expect(asked).toBe(0);
  });

  it('the filter of a view says that nothing answered, and asks again', async () => {
    const Drawn = () => <ViewFilter typeId={COMPANY} value={undefined} onChange={() => {}} />;
    const { host, at } = await open(Drawn, {
      publisher: false,
      prepare: (server) => {
        server.features.splice(2);
        server.refuse = true;
      },
    });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('unavailable');
    expect(host.querySelector('[data-slot="condition-editor"]')).toBeNull();
    // Refused again: the button is still there, and the focus on it.
    button(host, 'Try again')?.focus();
    await press(button(host, 'Try again'));
    expect(document.activeElement).toBe(button(host, 'Try again'));
    at.refuse = false;
    await press(button(host, 'Try again'));
    expect(host.querySelector('[role="alert"]')).toBeNull();
    // The button is gone: the focus is in what came in its place.
    expect(host.querySelector('[data-slot="view-filter"]')?.contains(document.activeElement)).toBe(
      true,
    );
    await addLine(host);
    expect(fieldsIn(host)).toContain(OPEN);
  });

  it('a later question without an answer takes nothing away', async () => {
    let store: DraftStore | undefined;
    const Drawn = () => {
      store = useBuilder().store;
      return <ViewFilter typeId={COMPANY} value={undefined} onChange={() => {}} />;
    };
    const { host, source, at } = await open(Drawn, {
      publisher: false,
      prepare: (server) => void server.features.splice(2),
    });
    at.refuse = true;
    at.asked.length = 0;
    source.load = async () => ({ ...source.state(), baseVersion: 2 });
    await act(async () => void (await store?.reload()));
    await settle(40);
    expect(at.asked).toContain('config.resolved');
    expect(host.querySelector('[role="alert"]')).toBeNull();
    await addLine(host);
    expect(fieldsIn(host)).toContain(OPEN);
  });

  it('a list that changes meanwhile leaves the line only begun, and comes after it', async () => {
    let store: DraftStore | undefined;
    const told: string[] = [];
    const Drawn = () => {
      store = useBuilder().store;
      const [value, setValue] = useState<Expr | undefined>();
      return (
        <ViewFilter
          typeId={COMPANY}
          value={value}
          onChange={(change) => {
            told.push(change.status);
            if (change.status !== 'incomplete') {
              setValue(change.status === 'complete' ? change.value : undefined);
            }
          }}
        />
      );
    };
    const { host, source, at } = await open(Drawn, {
      publisher: false,
      prepare: (server) => void server.features.splice(2),
    });
    await addLine(host);
    expect(fieldsIn(host)).not.toContain(NEW);
    expect(told.at(-1)).toBe('incomplete');
    // Somebody publishes: the new field is one of the published ones now.
    const { recordTypes } = at.previewed().config;
    at.resolved = () => ({ version: 2, config: { recordTypes } });
    source.load = async () => ({ ...source.state(), open: false, baseVersion: 2 });
    await act(async () => void (await store?.reload()));
    await settle(40);
    expect(host.querySelectorAll('select.rule-fields')).toHaveLength(1);
    // Finished, the line is told of as such, and the new field is offered.
    const operator = host.querySelector('select.rule-operators') as HTMLSelectElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(
        operator,
        [...operator.options].find((o) => /empty/i.test(o.value))?.value,
      );
      operator.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle(40);
    expect(told.at(-1)).toBe('complete');
    expect(host.querySelectorAll('select.rule-fields')).toHaveLength(1);
    expect(fieldsIn(host)).toContain(NEW);
  });
});

describe('TUI05-F4 what is shown of the draft', () => {
  const typesNow = (source: Source) => typesOf(live(source), new Set());
  /** What is shown once `draft` is written on what is published; `later` changes the check alone. */
  async function shownAfter(
    draft: DraftOp[],
    given: { later?(at: Server): void; open?: boolean } = {},
  ) {
    const source = memorySource();
    await source.apply(source.state(), PUBLISHED);
    const at = server(source);
    const resolved = at.resolved();
    if (draft.length > 0) await source.apply(source.state(), draft);
    given.later?.(at);
    const check = vi.fn(at.check as unknown as FormulaTools['check']);
    const shown = await shownIn({
      types: typesNow(source),
      typeId: COMPANY,
      cross: true,
      open: given.open ?? true,
      resolved: async () => resolved,
      check,
    });
    return { shown, check };
  }
  const bodyOf = (ops: DraftOp[], fieldId: string) =>
    ops.flatMap((op) => (op.op === 'add' && op.object.id === fieldId ? [op.object.body] : []))[0];

  it('without an open draft the published configuration decides and nothing is asked', async () => {
    const { shown, check } = await shownAfter([], { open: false });
    expect(shown.fields.has(OPEN)).toBe(true);
    expect(shown.fields.has(SECRET)).toBe(false);
    expect(check).not.toHaveBeenCalled();
  });

  it('a hidden field the draft moved to a type the person reads stays out', async () => {
    const { shown } = await shownAfter([
      { op: 'update', id: SECRET, body: { ...bodyOf(PUBLISHED, SECRET), typeId: DEAL } as never },
    ]);
    expect(shown.types.has(DEAL)).toBe(true);
    expect(shown.fields.has(SECRET)).toBe(false);
  });

  it('a shown field the draft now calculates from a hidden one goes, as the check has it', async () => {
    // The server hides what is calculated from a hidden field (`effectivePolicy`).
    const { shown } = await shownAfter(DRAFT, { later: (at) => void at.hidden.add(TOTAL) });
    expect(shown.fields.has(TOTAL)).toBe(false);
    expect(shown.fields.has(OPEN)).toBe(true);
  });

  it('nor is a shown field offered whose default the draft now reads from a hidden one', async () => {
    const body = { ...bodyOf(PUBLISHED, OPEN), defaultValue: { formula: 'x_secret' } } as never;
    const { shown } = await shownAfter([{ op: 'update', id: OPEN, body }], {
      later: (at) => at.hidden.add(OPEN),
    });
    expect(shown.fields.has(OPEN)).toBe(false);
  });

  it('a check that cannot be asked leaves out what is not published', async () => {
    const { shown } = await shownAfter(DRAFT, {
      later: (at) => {
        at.check = async () => {
          throw new Error('offline');
        };
      },
    });
    // The calculated one too: its name is in what the person was given already.
    for (const kept of [OPEN, TOTAL]) expect(shown.fields.has(kept)).toBe(true);
    for (const out of [NEW, SECRET, FRESH_NAME]) expect(shown.fields.has(out)).toBe(false);
    expect(shown.types.has(FRESH)).toBe(false);
  });

  it('a calculated field with the key of a system name is not asked about and stays', async () => {
    const owner = { id: id(95), key: 'owner', body: bodyOf(PUBLISHED, TOTAL) as FieldBody };
    const plain = { id: OPEN, key: 'x_open', body: bodyOf(PUBLISHED, OPEN) as FieldBody };
    const company = { id: COMPANY, key: 'company', fields: [plain, owner] } as unknown as TypeView;
    const shown = await shownIn({
      types: [company],
      typeId: COMPANY,
      cross: false,
      open: true,
      resolved: async () => ({
        config: {
          recordTypes: [
            {
              id: COMPANY,
              access: { read: { allow: true } },
              fields: [{ id: OPEN }, { id: owner.id }],
            },
          ],
        },
      }),
      check: (async () => ({ ok: true, issues: [] })) as unknown as FormulaTools['check'],
    });
    expect([...shown.fields].sort()).toEqual([OPEN, owner.id].sort());
  });

  it('finds every known field among many, whatever stands between them', async () => {
    const many: TypeView['fields'] = Array.from({ length: 120 }, (_, n) => ({
      id: id(1000 + n),
      // The longest keys there are: the question stays within what the API takes.
      key: `x_${String(n).padStart(38, 'f')}`,
      body: { typeId: COMPANY, type: 'text', name: { en: 'f' }, order: n } as FieldBody,
    }));
    const hidden = new Set([0, 1, 48, 49, 50, 77, 119].map((n) => id(1000 + n)));
    // A file is no value of a formula, but a field like any other.
    const file = id(1060);
    const schema = {
      types: [
        {
          id: COMPANY,
          key: 'company',
          fields: many
            .filter((f) => !hidden.has(f.id))
            .map((f) => ({
              id: f.id,
              key: f.key,
              type: f.id === file ? 'attachment' : 'text',
            })),
        },
      ],
    } as unknown as SchemaView;
    let longest = 0;
    const check = async ({ formula }: { formula: string }) => {
      longest = Math.max(longest, formula.length);
      const planned = planFormula(schema, COMPANY, formula, 'rule');
      return planned.ok ? { ok: true, issues: [] } : { ok: false, issues: planned.issues };
    };
    const known = await knownFields(check as unknown as FormulaTools['check'], COMPANY, many);
    expect(known?.map((f) => f.id)).toEqual(many.map((f) => f.id).filter((x) => !hidden.has(x)));
    expect(longest).toBeLessThanOrEqual(4000);
    expect(await knownFields(check as never, COMPANY, [])).toEqual([]);
  });

  it('takes further types, without one to start from; with none nothing is asked and offered', async () => {
    let also: string[] = [DEAL];
    const Listed = () => {
      const { types, failed } = useShown('', false, also);
      const names = types?.flatMap((x) => (also.includes(x.id) ? x.fields.map((f) => f.key) : []));
      return <p data-slot="listed">{failed ? 'failed' : (names?.join(' ') ?? 'waiting')}</p>;
    };
    const listed = (host: HTMLElement) => host.querySelector('[data-slot="listed"]')?.textContent;
    expect(listed((await open(Listed)).host)).toBe('x_deal_open');
    view?.unmount();

    also = [];
    const { host, at } = await open(Listed);
    expect(listed(host)).toBe('');
    expect(at.asked).not.toContain('config.resolved');
    expect(at.asked).not.toContain('formulas.check');
  });
});
