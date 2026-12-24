// The formula tab of a block's condition: who gets it, what a checked formula does to the
// condition, and what it leaves alone.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import {
  applyOps,
  type ConfigDoc,
  type ConfigLayer,
  type DraftOp,
  type GrantKey,
  type Grants,
} from '@erp/config';
import type { Expr } from '@erp/records/expr';
import { act, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useBuilder } from '../../src/context.tsx';
import {
  Builder,
  type BuilderApi,
  type BuilderSection,
  type DraftSource,
  type DraftState,
  ExprWithFormula,
  FormLookupsProvider,
  noGrants,
} from '../../src/index.tsx';
import { draftModes, lookupsOf } from '../../src/page-editor/lookups.ts';
import { click, type Mounted, mount, setValue } from './helpers.tsx';

/** What the two editors gave `lookupsOf`. */
const looked = vi.hoisted(() => ({ modes: [] as (ReadonlyMap<string, string> | undefined)[] }));
vi.mock('../../src/page-editor/lookups.ts', async (original) => {
  const real = await original<typeof import('../../src/page-editor/lookups.ts')>();
  return {
    ...real,
    lookupsOf: (...args: Parameters<typeof real.lookupsOf>) => {
      looked.modes.push(args[1]?.modes);
      return real.lookupsOf(...args);
    },
  };
});

const registry = createRegistry();
registerStandardBlocks(registry);

const id = (n: number) => `0190f400-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const QTY = id(2);
const DUE = id(3);
const PAGE = id(4);
const text = (en: string) => ({ en });
const field = (n: string, key: string, order: number, more: object) => ({
  id: n,
  kind: 'field' as const,
  key,
  rev: 1,
  body: { typeId: TYPE, name: text(key), order, ...more },
});
const layer: ConfigLayer = {
  templateId: id(9),
  version: 1,
  doc: {
    schemaVersion: 1,
    objects: [
      {
        id: TYPE,
        kind: 'record_type',
        key: 'item',
        rev: 1,
        body: { name: text('Item'), pluralName: text('Items'), storage: 'json' },
      },
      field(QTY, 'qty', 10, { type: 'number' }),
      // Calculated when shown: today's date is never stored.
      field(DUE, 'due', 20, { type: 'date', computed: { formula: 'TODAY()' } }),
      {
        id: PAGE,
        kind: 'page',
        key: 'items',
        rev: 1,
        body: {
          title: text('Items'),
          params: [],
          vars: [],
          root: {
            id: id(5),
            type: 'figure',
            v: registry.get('figure')?.version ?? 1,
            settings: { typeId: TYPE, measure: { fn: 'count' } },
          },
        },
      },
    ],
  } as ConfigDoc,
};

const only = (...keys: GrantKey[]): Grants => ({
  ...noGrants(),
  ...Object.fromEntries(keys.map((k) => [k, true])),
});

function memorySource(grants: Grants): DraftSource {
  let state: DraftState = {
    open: false,
    baseVersion: 1,
    rev: 0,
    doc: { schemaVersion: 1, objects: [] },
    layers: [layer],
    issues: [],
    grants,
  };
  return {
    load: async () => structuredClone(state),
    async apply(_now, ops: DraftOp[]) {
      const base = { schemaVersion: 1, objects: [] } as ConfigDoc;
      const doc = applyOps({ owner: 'tenant', layers: [layer], base, doc: state.doc }, ops);
      state = { ...state, open: true, rev: state.rev + 1, doc };
      return structuredClone(state);
    },
    discard: async () => state,
    publish: async () => undefined,
  };
}

const GOOD: Expr = { v: 1, root: { op: 'gt', left: { field: QTY }, right: { value: 3 } } };
const ON_READ: Expr = { v: 1, root: { op: 'empty', arg: { field: DUE } } };
const OLD: Expr = { v: 1, root: { op: 'lt', left: { field: QTY }, right: { value: 9 } } };

const ANSWERS: Record<string, object> = {
  'qty > 3': { ok: true, issues: [], resultType: 'boolean', expr: GOOD },
  'qty * 2 > 3': { ok: true, issues: [], resultType: 'boolean' },
  'ISBLANK(due)': { ok: true, issues: [], resultType: 'boolean', expr: ON_READ },
  odd: { ok: true, issues: [], resultType: 'boolean', expr: { v: 7 } },
  nope: { ok: false, issues: [{ code: 'unknown_name', from: 0, to: 4 }] },
};
const formulasApi = () => ({
  check: vi.fn(async (input: { formula: string }) => ANSWERS[input.formula]),
  functions: vi.fn(async () => ({ functions: [] })),
  status: vi.fn(async () => ({ fields: [] })),
  retry: vi.fn(async () => ({ ok: true as const })),
});

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const settle = (ms = 20) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
const ON = ['core', 'builder', 'records.formulas'];

let seen: (Expr | undefined)[] = [];
function Held({ initial }: { initial: Expr | undefined }) {
  const { store } = useBuilder();
  const [value, set] = useState(initial);
  if (store.status !== 'ready') return null;
  const lookups = lookupsOf(store.objects, { modes: draftModes(store.state) });
  return (
    <FormLookupsProvider lookups={lookups}>
      <ExprWithFormula
        typeId={TYPE}
        label="Filter"
        value={value}
        onChange={(v) => {
          seen.push(v);
          set(v);
        }}
      />
    </FormLookupsProvider>
  );
}

async function open(
  given: {
    initial?: Expr;
    api?: BuilderApi;
    formulas?: ReturnType<typeof formulasApi> | null;
    features?: string[];
    grants?: Grants;
  } = {},
) {
  seen = [];
  view = mount();
  const sections: BuilderSection[] = [
    {
      key: 'pages',
      Component: () => <Held initial={given.initial} />,
      grant: ['config.edit.pages', 'config.edit.data'],
    },
  ];
  const formulas = given.formulas === undefined ? formulasApi() : given.formulas;
  const api =
    given.api ??
    ({
      me: { get: async () => ({ features: given.features ?? ON }) },
      builder: {},
      ...(formulas ? { formulas } : {}),
    } as unknown as BuilderApi);
  await view.render(
    <Builder
      api={api}
      registry={registry}
      source={memorySource(given.grants ?? only('config.edit.data'))}
      sections={sections}
    />,
  );
  await settle();
  return { host: view.host, formulas };
}

const tab = (host: HTMLElement, name: string) =>
  [...host.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent === name);
async function show(host: HTMLElement, name: string) {
  await act(async () => {
    tab(host, name)?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  });
  await settle();
}
const area = (host: HTMLElement) =>
  host.querySelector<HTMLTextAreaElement>('[data-slot="formula-editor"] textarea');
/** Types a formula and waits for its check (300 ms after the last key). */
async function write(host: HTMLElement, formula: string) {
  if (!area(host)) await show(host, 'Formula');
  await vi.waitFor(() => expect(area(host)).not.toBeNull());
  await setValue(area(host), formula);
  await settle(400);
}
const said = (host: HTMLElement) =>
  host.querySelector('[data-slot="expr-formula"] > [role="status"]')?.textContent;
const NOT_A_CONDITION =
  'This formula is correct but cannot be used as a condition. Compare fields with fixed values only.';

describe('QU05.32 a condition written as a formula', () => {
  it('QU05.32 a correct formula replaces the condition, and the lines follow', async () => {
    const { host, formulas } = await open({ initial: OLD });
    await show(host, 'Formula');
    expect(host.textContent).toContain('A correct formula replaces the condition that is set now.');
    await write(host, 'qty > 3');
    expect(formulas?.check).toHaveBeenCalledWith({
      typeId: TYPE,
      formula: 'qty > 3',
      purpose: 'showWhen',
    });
    expect(seen).toEqual([GOOD]);
    expect(said(host)).toBe('');
    expect(host.querySelector<HTMLInputElement>('.rule-value')?.value).toBe('3');
    // The text stays while the editor is mounted.
    await show(host, 'Rules');
    await show(host, 'Formula');
    expect(area(host)?.value).toBe('qty > 3');
  });

  it.each([
    ['that is no condition', 'qty * 2 > 3', NOT_A_CONDITION],
    ['on a field calculated when shown', 'ISBLANK(due)', NOT_A_CONDITION],
    ['whose condition is not of version 1', 'odd', NOT_A_CONDITION],
    ['that is refused', 'nope', ''],
    ['that is emptied', '', ''],
  ])('QU05.32 a formula %s changes nothing', async (_name, formula, notice) => {
    const { host } = await open({ initial: OLD });
    await write(host, formula);
    expect(seen).toEqual([]);
    expect(said(host)).toBe(notice);
    expect(host.querySelector<HTMLInputElement>('.rule-value')?.value).toBe('9');
  });

  it('QU05.32 half-written lines are still there after a look at the formula tab', async () => {
    const { host } = await open();
    const add = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Add condition');
    await click(add);
    await setValue(host.querySelector('.rule-fields'), QTY);
    await show(host, 'Formula');
    const panels = [...host.querySelectorAll<HTMLElement>('[role="tabpanel"]')];
    expect(panels.map((p) => p.hidden)).toEqual([true, false]);
    await show(host, 'Rules');
    expect(host.querySelector<HTMLSelectElement>('.rule-fields')?.value).toBe(QTY);
    expect(seen).toEqual([]);
  });

  /** An API whose checks answer only when `answer` is called. */
  function slowly() {
    const waiting: (() => void)[] = [];
    const formulas = formulasApi();
    formulas.check.mockImplementation(async (input) => {
      await new Promise<void>((r) => waiting.push(r));
      return ANSWERS[input.formula];
    });
    const answer = async () => {
      await act(async () => {
        for (const go of waiting.splice(0)) go();
      });
      await settle();
    };
    return { formulas, answer };
  }

  it('QU05.32 an answer that comes late replaces no line edited meanwhile', async () => {
    const { formulas, answer } = slowly();
    const { host } = await open({ initial: OLD, formulas });
    await write(host, 'qty > 3');
    await show(host, 'Rules');
    await setValue(host.querySelector('.rule-value'), '8');
    const edited = { v: 1, root: { op: 'lt', left: { field: QTY }, right: { value: 8 } } };
    expect(seen).toEqual([edited]);
    await answer();
    expect(seen).toEqual([edited]);
    expect(host.querySelector<HTMLInputElement>('.rule-value')?.value).toBe('8');
    // The next key in the formula makes it the last word again.
    await write(host, 'nope');
    await answer();
    await write(host, 'qty > 3');
    await answer();
    expect(seen).toEqual([edited, GOOD]);
  });

  it('QU05.32 an answer that comes late keeps a line only begun meanwhile', async () => {
    const { formulas, answer } = slowly();
    const { host } = await open({ formulas });
    await write(host, 'qty > 3');
    await show(host, 'Rules');
    await click(
      [...host.querySelectorAll('button')].find((b) => b.textContent === 'Add condition'),
    );
    await answer();
    expect(seen).toEqual([]);
    expect(host.querySelectorAll('.rule-fields')).toHaveLength(1);
  });

  it('QU05.32 an answer that comes after only a look at the rules still counts', async () => {
    const { formulas, answer } = slowly();
    const { host } = await open({ initial: OLD, formulas });
    await write(host, 'qty > 3');
    await show(host, 'Rules');
    await answer();
    expect(seen).toEqual([GOOD]);
    expect(host.querySelector<HTMLInputElement>('.rule-value')?.value).toBe('3');
  });

  it('QU05.32 a formula checked again by the button counts, also after an edit of the lines', async () => {
    const formulas = formulasApi();
    formulas.check.mockRejectedValueOnce(new Error('offline'));
    const { host } = await open({ initial: OLD, formulas });
    await write(host, 'qty > 3');
    await show(host, 'Rules');
    await setValue(host.querySelector('.rule-value'), '8');
    await show(host, 'Formula');
    const again = [...host.querySelectorAll('[data-slot="formula-editor"] button')];
    expect(again).toHaveLength(1);
    await click(again[0]);
    await settle(400);
    expect(seen.at(-1)).toEqual(GOOD);
  });

  it('QU05.32 suggests the fields a condition can use, and a chosen one counts as an edit', async () => {
    const formulas = formulasApi();
    formulas.check.mockImplementation(async ({ formula }) =>
      formula.startsWith('qty') ? ANSWERS['qty > 3'] : ANSWERS.nope,
    );
    const { host } = await open({ initial: OLD, formulas });
    const options = () => [...host.querySelectorAll<HTMLElement>('[role="option"]')];
    // `due` is calculated when shown.
    await write(host, 'du');
    expect(options().map((o) => o.textContent)).not.toContainEqual(expect.stringContaining('due'));
    await write(host, 'qt');
    await show(host, 'Rules');
    await setValue(host.querySelector('.rule-value'), '8');
    await show(host, 'Formula');
    await click(options().find((o) => o.textContent?.includes('qty')));
    await settle(400);
    expect(area(host)?.value).toContain('qty');
    expect(seen.at(-1)).toEqual(GOOD);
  });

  it('QU05.32 loads no formula editor before the tab is opened', async () => {
    const { host } = await open();
    expect(tab(host, 'Formula')).toBeDefined();
    await settle(100);
    expect(host.querySelector('[data-slot="expr-formula"]')).toBeNull();
  });

  it('works through the client the app really has, with only its link faked', async () => {
    const app = createRequire(join(import.meta.dirname, '../../../../apps/client/package.json'));
    const { createORPCClient } = app('@orpc/client') as {
      createORPCClient(link: {
        call(path: readonly string[], input: unknown): Promise<unknown>;
      }): unknown;
    };
    const sent: string[] = [];
    const link = {
      call: async (path: readonly string[]) => {
        const name = path.join('.');
        sent.push(name);
        if (name === 'me.get') return { features: ON };
        if (name === 'formulas.functions') return { functions: [] };
        if (name === 'formulas.check') return ANSWERS['qty > 3'];
        throw new Error(`unexpected call ${name}`);
      },
    };
    const { host } = await open({ api: createORPCClient(link) as BuilderApi });
    await write(host, 'qty > 3');
    expect(sent).toContain('formulas.check');
    expect(seen).toEqual([GOOD]);
  });

  it.each([
    ['with only config.edit.pages', { grants: only('config.edit.pages') }],
    ['without the feature', { features: ['core', 'builder'] }],
    ['without the formulas API', { formulas: null }],
  ])('QU05.32 draws the rules alone %s', async (_name, given) => {
    const { host } = await open(given);
    expect(host.querySelector('[data-slot="expr-editor"]')).not.toBeNull();
    expect(host.querySelector('[role="tablist"]')).toBeNull();
  });
});

describe('the fields the page editor offers', () => {
  const api = {
    me: { get: async () => ({ features: ['core', 'builder', 'editor.visual'] }) },
    builder: {},
  } as unknown as BuilderApi;

  it.each(['tree', 'visual'])('QU05.33 know their modes in the %s mode', async (mode) => {
    looked.modes = [];
    view = mount();
    const { host } = view;
    await view.render(
      <Builder api={api} registry={registry} source={memorySource(only('config.edit.pages'))} />,
    );
    await settle();
    await click(host.querySelector('[data-slot="page-list"] button'));
    await settle();
    if (mode === 'visual') {
      looked.modes = [];
      await click(host.querySelector('[data-mode="visual"]'));
      await vi.waitFor(() => expect(looked.modes.length).toBeGreaterThan(0), 10000);
    }
    expect(looked.modes.at(-1)?.get(DUE)).toBe('read');
  });

  it.each(['tree', 'visual'])(
    'QU05.32 a save in the %s mode keeps a line only begun and a formula not finished',
    async (mode) => {
      view = mount();
      const { host } = view;
      const source = memorySource(only('config.edit.pages', 'config.edit.data'));
      const apply = vi.spyOn(source, 'apply');
      const named = (name: string) =>
        [...host.querySelectorAll('button')].find((b) => b.textContent === name);
      const full = {
        me: { get: async () => ({ features: [...ON, 'editor.visual'] }) },
        builder: {},
        formulas: formulasApi(),
      } as unknown as BuilderApi;
      await view.render(<Builder api={full} registry={registry} source={source} />);
      await settle();
      await click(named('Pages'));
      await click(host.querySelector('[data-slot="page-list"] button'));
      if (mode === 'visual') {
        await click(host.querySelector('[data-mode="visual"]'));
        const block = '[data-slot="visual-block"]';
        await vi.waitFor(() => expect(host.querySelector(block)).not.toBeNull(), 10000);
        await click(host.querySelector(block));
        await settle();
      }
      await click(named('Add condition'));
      await setValue(host.querySelector('.rule-fields'), QTY);
      await write(host, 'nope');
      const format = [...host.querySelectorAll('select')].find((s) =>
        [...s.options].some((o) => o.value === 'compact'),
      );
      await setValue(format, 'compact');
      await settle(800);
      expect(apply).toHaveBeenCalled();
      expect(host.querySelector<HTMLSelectElement>('.rule-fields')?.value).toBe(QTY);
      expect(area(host)?.value).toBe('nope');
    },
  );
});
