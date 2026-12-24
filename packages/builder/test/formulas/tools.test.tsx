// The formula tools of the builder: who gets them, what they ask of the API and when, and that the
// editor's code is behind one dynamic import.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { GrantKey, Grants } from '@erp/config';
import { act, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type FormulaName, LazyFormulaEditor } from '../../src/formulas/LazyFormulaEditor.tsx';
import { type FormulaTools, useFormulaTools } from '../../src/formulas/tools.tsx';
import {
  Builder,
  type BuilderApi,
  type BuilderSection,
  defaultSections,
  noGrants,
} from '../../src/index.tsx';
import { type Mounted, mount, setValue } from '../forms/helpers.tsx';
import { COMPANY, id, memorySource, settle } from '../schema-editor/helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const FUNCTIONS = [{ name: 'SUM', params: ['a', 'b'], returns: 'number', volatile: false }];
const STATUS = {
  fieldId: id(50),
  typeId: COMPANY,
  state: 'failed' as const,
  done: 1,
  total: 3,
  error: 'x',
};
const formulasApi = () => ({
  check: vi.fn(async () => ({ ok: true, resultType: 'number', mode: 'save' as const, issues: [] })),
  functions: vi.fn(async () => ({ functions: FUNCTIONS })),
  status: vi.fn(async () => ({ fields: [STATUS] })),
  retry: vi.fn(async () => ({ ok: true as const })),
  plans: vi.fn(async () => ({ types: {} })),
});
type Formulas = ReturnType<typeof formulasApi>;
const calls = (formulas: Formulas) =>
  Object.values(formulas).reduce((n, f) => n + f.mock.calls.length, 0);

const only = (...keys: GrantKey[]): Grants => ({
  ...noGrants(),
  ...Object.fromEntries(keys.map((k) => [k, true])),
});

/** What each drawn probe was given last. */
let seen: (FormulaTools | null)[] = [];
function Probe({ at = 0 }: { at?: number }) {
  seen[at] = useFormulaTools();
  return null;
}
const probe = (Component: BuilderSection['Component'] = () => <Probe />): BuilderSection[] => [
  { key: 'pages', Component, grant: ['config.edit.pages', 'config.edit.data'] },
];

const ON = ['core', 'builder', 'records.formulas'];
async function open(
  given: {
    features?: string[];
    grants?: Grants;
    formulas?: Formulas;
    sections?: readonly BuilderSection[];
  } = {},
) {
  seen = [];
  view = mount();
  const api = {
    me: { get: vi.fn(async () => ({ features: given.features ?? ON })) },
    builder: {},
    ...(given.formulas ? { formulas: given.formulas } : {}),
  };
  await view.render(
    <Builder
      api={api as unknown as BuilderApi}
      registry={registry}
      source={memorySource(given.grants ?? only('config.edit.data'))}
      sections={given.sections ?? probe()}
    />,
  );
  await settle();
  return view.host;
}

describe('QU05.28 useFormulaTools', () => {
  it('QU05.28 gives the tools with the feature, the API and the right to change data', async () => {
    const formulas = formulasApi();
    await open({ formulas });
    const tools = seen[0] as FormulaTools;
    expect(tools.functions).toEqual(FUNCTIONS);

    const input = { typeId: COMPANY, formula: '1 + 1', purpose: 'computed', stored: true } as const;
    expect(await tools.check(input)).toMatchObject({ ok: true, mode: 'save' });
    expect(formulas.check).toHaveBeenCalledWith(input);
    expect(await tools.status(COMPANY)).toEqual([STATUS]);
    expect(formulas.status).toHaveBeenCalledWith({ typeId: COMPANY });
    expect(await tools.retry(STATUS.fieldId)).toBeUndefined();
    expect(formulas.retry).toHaveBeenCalledWith({ fieldId: STATUS.fieldId });
  });

  it('works through the client the app really has, with only its link faked', async () => {
    // The app's own oRPC client: `api.formulas` and its procedures are proxies, not plain functions.
    const app = createRequire(join(import.meta.dirname, '../../../../apps/client/package.json'));
    const { createORPCClient } = app('@orpc/client') as {
      createORPCClient(link: {
        call(path: readonly string[], input: unknown): Promise<unknown>;
      }): unknown;
    };
    const sent: [string, unknown][] = [];
    let refuse = false;
    const link = {
      call: async (path: readonly string[], input: unknown) => {
        const name = path.join('.');
        sent.push([name, input]);
        if (refuse) throw Object.assign(new Error('not_failed'), { code: 'VALIDATION' });
        const [group, procedure] = path;
        if (name === 'me.get') return { features: ON };
        if (group !== 'formulas') throw new Error(`unexpected call ${name}`);
        return formulasApi()[procedure as keyof Formulas]();
      },
    };
    seen = [];
    view = mount();
    await view.render(
      <Builder
        api={createORPCClient(link) as BuilderApi}
        registry={registry}
        source={memorySource(only('config.edit.data'))}
        sections={probe()}
      />,
    );
    await settle();
    const tools = seen[0] as FormulaTools;
    expect(tools.functions).toEqual(FUNCTIONS);
    const input = { typeId: COMPANY, formula: '1 + 1', purpose: 'rule' } as const;
    expect(await tools.check(input)).toMatchObject({ ok: true });
    expect(await tools.status(COMPANY)).toEqual([STATUS]);
    await expect(tools.retry(STATUS.fieldId)).resolves.toBeUndefined();
    // A refusal reaches the caller; it is never taken for a success.
    refuse = true;
    await expect(tools.retry(STATUS.fieldId)).rejects.toThrow('not_failed');
    expect(sent).toEqual([
      ['me.get', undefined],
      ['formulas.functions', undefined],
      ['formulas.check', input],
      ['formulas.status', { typeId: COMPANY }],
      ['formulas.retry', { fieldId: STATUS.fieldId }],
      ['formulas.retry', { fieldId: STATUS.fieldId }],
    ]);
  });

  it.each([
    ['without the feature records.formulas', { features: ['core', 'builder'] }],
    ['without config.edit.data', { grants: only('config.edit.pages', 'config.publish') }],
  ])('QU05.28 is null %s, and asks nothing', async (_name, given) => {
    const formulas = formulasApi();
    await open({ formulas, ...given });
    expect(seen).toEqual([null]);
    expect(calls(formulas)).toBe(0);
  });

  it('QU05.28 is null without the formulas API (staff), and outside the builder', async () => {
    await open();
    expect(seen).toEqual([null]);
    view?.unmount();
    seen = [];
    view = mount();
    await view.render(<Probe />);
    expect(seen).toEqual([null]);
  });

  it('asks for the function list once, however many controls use the tools', async () => {
    const formulas = formulasApi();
    let more: () => void = () => undefined;
    function Several() {
      const [n, setN] = useState(2);
      more = () => setN(3);
      return Array.from({ length: n }, (_, at) => <Probe key={String(at)} at={at} />);
    }
    await open({ formulas, sections: probe(Several) });
    await act(async () => more());
    await settle();
    expect(seen.map((t) => t?.functions)).toEqual([FUNCTIONS, FUNCTIONS, FUNCTIONS]);
    expect(formulas.functions).toHaveBeenCalledTimes(1);
  });

  it('works without the function list, and the next control asks for it again', async () => {
    const formulas = formulasApi();
    formulas.functions.mockRejectedValueOnce(new Error('offline'));
    let more: () => void = () => undefined;
    function Several() {
      const [n, setN] = useState(1);
      more = () => setN(2);
      return Array.from({ length: n }, (_, at) => <Probe key={String(at)} at={at} />);
    }
    await open({ formulas, sections: probe(Several) });
    expect(seen[0]).toMatchObject({ functions: [] });
    expect(await seen[0]?.check({ typeId: COMPANY, formula: '1', purpose: 'rule' })).toMatchObject({
      ok: true,
    });
    await act(async () => more());
    await settle();
    expect(seen.map((t) => t?.functions)).toEqual([FUNCTIONS, FUNCTIONS]);
    expect(formulas.functions).toHaveBeenCalledTimes(2);
  });
});

describe('the builder with nothing using the tools', () => {
  it('QU05.28 sends no formulas call in any section, and looks as without the feature', async () => {
    const grants = only('customize', 'config.edit.pages', 'config.edit.data', 'config.edit.roles');
    const walk = async (features: string[], formulas: Formulas) => {
      const host = await open({ features, formulas, grants, sections: defaultSections });
      const shown: string[] = [];
      const tabs = () => [
        ...host.querySelectorAll<HTMLElement>('nav[aria-label="Sections"] button'),
      ];
      for (let i = 0; i < tabs().length; i++) {
        await act(async () => tabs()[i]?.click());
        await settle();
        // The ids React makes up differ from one mount to the next.
        shown.push(host.innerHTML.replace(/_r_[0-9a-z]+_|:r[0-9a-z]+:|radix-[^"\s]+/g, 'ID'));
      }
      view?.unmount();
      view = undefined;
      return shown;
    };
    const formulas = formulasApi();
    const on = await walk(ON, formulas);
    expect(on.length).toBeGreaterThanOrEqual(4);
    expect(on).toEqual(await walk(['core', 'builder'], formulas));
    expect(calls(formulas)).toBe(0);
  });
});

describe('LazyFormulaEditor', () => {
  const NAMES: FormulaName[] = [{ name: 'amount', label: 'Amount', kind: 'field' }];
  function Held({ check }: { check: (formula: string) => Promise<{ ok: true; issues: [] }> }) {
    const [value, setHeld] = useState('');
    return (
      <LazyFormulaEditor
        label="Formula"
        value={value}
        onChange={setHeld}
        names={NAMES}
        functions={FUNCTIONS}
        check={check}
        debounceMs={0}
      />
    );
  }

  it('says that it is loading, then draws the editor with the props it was given', async () => {
    const check = vi.fn(async () => ({ ok: true as const, issues: [] as [] }));
    view = mount();
    const { host } = view;
    const drawn: (string | null)[] = [];
    const watch = new MutationObserver((changes) => {
      for (const c of changes) for (const n of c.addedNodes) drawn.push(n.textContent);
    });
    watch.observe(host, { childList: true });
    await view.render(<Held check={check} />);
    await vi.waitFor(() => expect(host.querySelector('textarea')).not.toBeNull());
    watch.disconnect();
    expect(drawn[0]).toBe('Loading…');
    await setValue(host.querySelector('textarea'), 'amount');
    await settle();
    expect(host.querySelector('textarea')?.value).toBe('amount');
    expect(check).toHaveBeenCalledWith('amount');
  });

  it('is the only file of the builder that names the editor, and loads it on demand', () => {
    const src = join(import.meta.dirname, '../../src');
    const naming = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.tsx?$/.test(f))
      .filter((f) => /ui\/(src\/)?formula-editor/.test(readFileSync(join(src, f), 'utf8')));
    expect(naming).toEqual([join('formulas', 'LazyFormulaEditor.tsx')]);
    const text = readFileSync(join(src, 'formulas/LazyFormulaEditor.tsx'), 'utf8');
    // Its other imports are types, which leave nothing in the build.
    const loads = text.match(/^(import|export) (?!type )[^;]*formula-editor';/gm);
    expect(loads).toBeNull();
    expect(text).toContain("await import('@erp/ui/formula-editor')");
  });
});
