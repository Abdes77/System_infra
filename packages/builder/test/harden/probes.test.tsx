// What the steps of the track could not see alone (TUI05S27): text that looks like something else
// in every place of the builder that shows a formula, a name or a message; the feature switched off
// on the server while its editor is open; a request that gets no answer. The API is the app's own
// oRPC client with only its link faked.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { DraftOp, FieldBody } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Builder, type BuilderApi, type DraftIssue } from '../../src/index.tsx';
import { type Mounted, mount } from '../forms/helpers.tsx';
import { COMPANY, id, live, memorySource, settle } from '../schema-editor/helpers.tsx';

const HTML = '<img src=x onerror="alert(1)"><b>no</b>';
const HEBREW = 'סכום החשבון';
const [ODD, RIGHT, VIEW, RULE] = [id(50), id(51), id(52), id(53)] as [
  string,
  string,
  string,
  string,
];

const registry = createRegistry();
registerStandardBlocks(registry);

const field = (fieldId: string, key: string, name: string): DraftOp => ({
  op: 'add',
  object: {
    id: fieldId,
    kind: 'field',
    key,
    body: { typeId: COMPANY, type: 'number', name: { en: name }, order: 20 } as FieldBody,
  },
});
const SEED: DraftOp[] = [
  field(ODD, 'x_odd', HTML),
  field(RIGHT, 'x_right', HEBREW),
  {
    op: 'update',
    id: COMPANY,
    body: {
      name: { en: HTML },
      pluralName: { en: HEBREW },
      storage: 'json',
      rules: [{ id: RULE, check: `x_odd > 1 AND "${HTML}" <> ""`, message: { en: HTML } }],
    },
  } as unknown as DraftOp,
  {
    op: 'add',
    object: {
      id: VIEW,
      kind: 'view',
      key: 'x_view',
      body: {
        name: { en: HTML },
        typeId: COMPANY,
        columns: [ODD, RIGHT],
        groupBy: { field: ODD },
        measures: [{ fn: 'sum', field: RIGHT }],
      },
    },
  } as unknown as DraftOp,
];

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
  vi.unstubAllGlobals();
});

type Answer = (input: { formula?: string }) => unknown;

async function open(answers: Record<string, Answer> = {}, issues: DraftIssue[] = []) {
  const source = memorySource();
  await source.apply(source.state(), SEED);
  const { load } = source;
  source.load = async () => ({ ...(await load()), issues });
  source.calls.length = 0;
  const known: Record<string, Answer> = {
    'me.get': () => ({ features: ['core', 'builder', 'records.formulas', 'views.core'] }),
    'formulas.functions': () => ({ functions: [] }),
    'formulas.status': () => ({ fields: [] }),
    'formulas.check': () => ({ ok: true, resultType: 'boolean', issues: [] }),
    'config.resolved': () => ({
      version: 1,
      config: {
        recordTypes: [
          {
            id: COMPANY,
            access: { read: { allow: true } },
            fields: [{ id: ODD }, { id: RIGHT }],
          },
        ],
      },
    }),
    ...answers,
  };
  const app = createRequire(join(import.meta.dirname, '../../../../apps/client/package.json'));
  const { createORPCClient } = app('@orpc/client') as {
    createORPCClient(link: {
      call(path: readonly string[], input: unknown): Promise<unknown>;
    }): unknown;
  };
  const asked: string[] = [];
  const api = createORPCClient({
    call: async (path, input) => {
      const name = path.join('.');
      asked.push(name);
      const answer = known[name];
      if (!answer) throw new Error(`unexpected call ${name}`);
      return answer(input as { formula?: string });
    },
  }) as BuilderApi;
  view = mount();
  await view.render(<Builder api={api} registry={registry} source={source} />);
  await settle(40);
  return { host: view.host, source, asked, known };
}

const button = (host: ParentNode, name: string | RegExp) =>
  [...host.querySelectorAll('button')].find((b) => {
    const own = b.getAttribute('aria-label') ?? b.textContent ?? '';
    return typeof name === 'string' ? own === name || b.textContent === name : name.test(own);
  });
const press = async (el: HTMLElement | null | undefined) => {
  if (!el) throw new Error('press: no element');
  await act(async () => {
    el.focus();
    el.click();
  });
  await settle(40);
};
const until = (selector: string) =>
  vi.waitFor(async () => {
    await settle(20);
    const found = view?.host.querySelector<HTMLElement>(selector);
    expect(found, selector).toBeTruthy();
    return found as HTMLElement;
  });
const fill = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    const proto = Object.getPrototypeOf(el);
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
  });
/** Opens the data tab at the record type, with its first rule in the form. */
async function openRule(host: HTMLElement) {
  await press(button(host, 'Data'));
  await press(host.querySelector<HTMLElement>('[data-type-key="company"]'));
  await press(button(host, 'Change rule 1'));
  return (await until(
    '[data-slot="rule-form"] textarea[aria-autocomplete]',
  )) as HTMLTextAreaElement;
}
const nothingBuilt = (host: HTMLElement) => {
  expect(host.querySelector('img, b')).toBeNull();
  expect(document.body.querySelector('img, b')).toBeNull();
};

describe('names, formulas and messages with HTML and with text from right to left', () => {
  it('stay text in the rules, the formula editor and its suggestions', async () => {
    const { host, source } = await open();
    const area = await openRule(host);
    expect(host.querySelector('[data-slot="rule"]')?.textContent).toContain(HTML);
    expect(area.value).toContain(HTML);
    // A formula reads from left to right whatever stands in it.
    expect(area.getAttribute('dir')).toBe('ltr');
    await fill(area, 'x');
    await settle(40);
    const options = [...host.querySelectorAll('[role="option"]')].map((o) => o.textContent);
    expect(options.some((o) => o?.includes(HTML))).toBe(true);
    expect(options.some((o) => o?.includes(HEBREW))).toBe(true);
    nothingBuilt(host);
    expect(source.calls).toEqual([]);
  });

  it('stay text in a formula the check refuses, at its place', async () => {
    const { host } = await open({
      'formulas.check': ({ formula = '' }) => ({
        ok: false,
        issues: [{ code: 'unknown_name', name: HTML, from: 0, to: formula.length }],
      }),
    });
    const area = await openRule(host);
    await fill(area, `${HTML} + ${HEBREW}`);
    await settle(400);
    const said = host.querySelector('[data-slot="formula-editor"] [aria-live]');
    expect(said?.textContent).toContain(HTML);
    expect(said?.querySelector('code')?.getAttribute('dir')).toBe('ltr');
    expect(button(host, 'Save rule')?.disabled).toBe(true);
    nothingBuilt(host);
  });

  it('stay text in the list of views, the editor and the question before a removal', async () => {
    const asked: string[] = [];
    const confirm = vi.fn((question?: string) => {
      asked.push(question ?? '');
      return false;
    });
    vi.stubGlobal('confirm', confirm);
    window.confirm = confirm;
    const { host, source } = await open();
    await press(button(host, 'Views'));
    await until('[data-slot="view-list"]');
    await press(button(host, HTML));
    const work = await until('[data-slot="view-work"]');
    expect(work.querySelector('h3')?.textContent).toBe(HTML);
    const first = work.querySelector<HTMLSelectElement>('[data-part="columns"] select');
    expect(first?.selectedOptions[0]?.textContent).toBe(HTML);
    expect(work.querySelector('[data-slot="view-index-note"]')?.textContent).toContain(HTML);
    await press(button(work, 'Remove'));
    expect(asked[0]).toContain(HTML);
    nothingBuilt(host);
    expect(source.calls).toEqual([]);
  });
});

describe('the feature is switched off, or nobody answers, while the editor is open', () => {
  const gone = () => Promise.reject(Object.assign(new Error('Not found'), { code: 'NOT_FOUND' }));

  it('a check that is refused keeps the text, keeps Save off and can be asked again', async () => {
    const { host, source, known } = await open();
    const area = await openRule(host);
    const { 'formulas.check': works } = known;
    known['formulas.check'] = gone;
    await fill(area, 'x_odd > 2');
    await settle(400);
    expect(area.value).toBe('x_odd > 2');
    expect(button(host, 'Save rule')?.disabled).toBe(true);
    const again = host.querySelector<HTMLElement>(
      '[data-slot="formula-editor"] > button:last-of-type',
    );
    expect(again).toBeTruthy();
    if (works) known['formulas.check'] = works;
    await press(again);
    await settle(400);
    expect(document.activeElement).toBe(area);
    expect(button(host, 'Save rule')?.disabled).toBe(false);
    expect(source.calls).toEqual([]);
  });

  it('a save the server refuses says so and keeps the form with what was typed', async () => {
    const { host, source } = await open();
    const area = await openRule(host);
    await fill(area, 'x_odd > 3');
    await settle(400);
    source.apply = () =>
      Promise.reject(
        Object.assign(new Error('invalid'), {
          code: 'VALIDATION',
          data: { issues: [{ path: 'ops.0.object.body.rules', code: 'feature_off' }] },
        }),
      );
    await press(button(host, 'Save rule'));
    expect(host.querySelector('[data-slot="builder-error"]')?.textContent).toContain('feature_off');
    expect(host.querySelector<HTMLTextAreaElement>('[data-slot="rule-form"] textarea')?.value).toBe(
      'x_odd > 3',
    );
    const stored = live(source).find((o) => o.id === COMPANY)?.body as {
      rules: { check: string }[];
    };
    expect(stored.rules[0]?.check).toContain('x_odd > 1');
  });

  it('a field the server no longer shows is named in a stored view and offered in no list', async () => {
    const { host } = await open({
      'config.resolved': () => ({
        version: 2,
        config: {
          recordTypes: [
            { id: COMPANY, access: { read: { allow: true } }, fields: [{ id: RIGHT }] },
          ],
        },
      }),
      'formulas.check': ({ formula = '' }) =>
        formula.includes('x_odd')
          ? {
              ok: false,
              issues: [{ code: 'unknown_name', name: 'x_odd', from: formula.indexOf('x_odd') }],
            }
          : { ok: true, issues: [] },
    });
    await press(button(host, 'Views'));
    await until('[data-slot="view-list"]');
    await press(button(host, HTML));
    const work = await until('[data-slot="view-work"]');
    const [own, other] = work.querySelectorAll<HTMLSelectElement>('[data-part="columns"] select');
    expect(own?.selectedOptions[0]?.textContent).toBe(HTML);
    expect([...(other?.options ?? [])].map((o) => o.value)).not.toContain(ODD);
  });
});
