// How far a stored calculation is, under its field (QU05.31), and the formula problems of the draft
// in words at their field or record type (QU05.34). The API is the app's own oRPC client with only
// its link faked.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { DraftOp } from '@erp/config';
import { I18nextProvider } from '@erp/i18n';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Builder, type BuilderApi } from '../../src/index.tsx';
import { i18n } from '../forms/helpers.tsx';
import { COMPANY, id, memorySource, NAME_FIELD } from './helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);

const TOTAL = id(50);
const OTHER = id(60);
const SEED: DraftOp[] = [
  {
    op: 'add',
    object: {
      id: TOTAL,
      kind: 'field',
      key: 'x_total',
      body: {
        typeId: COMPANY,
        type: 'number',
        name: { en: 'total' },
        order: 20,
        computed: { formula: '1 + 1' },
      },
    },
  },
  {
    op: 'add',
    object: {
      id: OTHER,
      kind: 'record_type',
      key: 'x_other',
      body: { name: { en: 'Other' }, pluralName: { en: 'Others' }, storage: 'json' },
    },
  },
];

const ON = ['core', 'builder', 'records.formulas'];

interface State {
  state: 'filling' | 'ready' | 'failed';
  done?: number;
  total?: number | null;
  error?: string | null;
}
const row = (s: State) => ({
  fieldId: TOTAL,
  typeId: COMPANY,
  done: 0,
  total: null,
  error: null,
  ...s,
});

beforeEach(() => vi.useFakeTimers());
let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  vi.useRealTimers();
});

const wait = (ms = 20) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

interface Given {
  features?: string[];
  issues?: { path: string; code: string }[];
  status?: State;
}

async function open(given: Given = {}) {
  const source = memorySource();
  await source.apply(source.state(), SEED);
  /** What the server holds: tests change it between two questions. */
  const server = {
    status: given.status,
    /** What the next status question or retry is refused with. */
    statusError: undefined as Error | undefined,
    retryError: undefined as Error | undefined,
    baseVersion: 1,
    /** What a status question waits for before it is answered. */
    slow: undefined as Promise<void> | undefined,
  };
  source.load = async () => ({
    ...structuredClone(source.state()),
    baseVersion: server.baseVersion,
    issues: given.issues ?? [],
  });
  source.publish = async () => {
    server.baseVersion += 1;
  };
  const asked: string[] = [];
  const retried: unknown[] = [];
  const app = createRequire(join(import.meta.dirname, '../../../../apps/client/package.json'));
  const { createORPCClient } = app('@orpc/client') as {
    createORPCClient(link: { call(path: readonly string[], input: unknown): Promise<unknown> }): {
      me: unknown;
    };
  };
  const api = createORPCClient({
    call: async (path, input) => {
      const name = path.join('.');
      if (name === 'me.get') return { features: given.features ?? ON };
      if (name === 'formulas.functions')
        return { functions: [{ name: 'SUM', params: [], returns: 'number', volatile: false }] };
      if (name === 'formulas.status') {
        const { typeId } = input as { typeId: string };
        asked.push(typeId);
        await server.slow;
        if (server.statusError) throw server.statusError;
        return { fields: typeId === COMPANY && server.status ? [row(server.status)] : [] };
      }
      if (name === 'formulas.retry') {
        retried.push(input);
        if (server.retryError) throw server.retryError;
        server.status = { state: 'filling' };
        return { ok: true };
      }
      throw new Error(`unexpected call ${name}`);
    },
  });

  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <Builder api={api as unknown as BuilderApi} registry={registry} source={source} />
      </I18nextProvider>,
    );
  });
  let mounted = true;
  const close = () => {
    if (!mounted) return;
    mounted = false;
    act(() => root.unmount());
    host.remove();
  };
  cleanup = close;
  await wait();
  const press = async (el: Element | null | undefined) => {
    if (!el) throw new Error('press: no element');
    await act(async () => (el as HTMLElement).click());
    await wait();
  };
  const button = (name: string) =>
    [...host.querySelectorAll('button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
    );
  await press(button('Data'));
  const choose = (key: string) =>
    press(host.querySelector(`[data-slot="type-list"] [data-type-key="${key}"]`));
  await choose('company');
  const line = () => host.querySelector('[data-slot="field-status"]');
  return { host, source, server, asked, retried, press, button, choose, line, close };
}

describe('the status of a stored calculation', () => {
  it('QU05.31 shows how far it is, asks every five seconds and stops when it is ready', async () => {
    const o = await open({ status: { state: 'filling', done: 1200, total: 3000 } });
    expect(o.asked).toEqual([COMPANY]);
    const line = o.line();
    expect(line?.textContent).toBe('Being calculated: 1,200 of 3,000');
    expect(line?.getAttribute('role')).toBe('status');
    expect(line?.getAttribute('data-state')).toBe('filling');
    expect(line?.closest('[data-field-key]')?.getAttribute('data-field-key')).toBe('x_total');

    o.server.status = { state: 'filling', done: 2000, total: 3000 };
    await wait(4900);
    expect(o.asked).toHaveLength(1);
    await wait(100);
    expect(o.asked).toHaveLength(2);
    expect(o.line()?.textContent).toBe('Being calculated: 2,000 of 3,000');

    o.server.status = { state: 'ready' };
    await wait(5000);
    expect(o.asked).toHaveLength(3);
    expect(o.line()).toBeNull();
    await wait(60_000);
    expect(o.asked).toHaveLength(3);
  });

  it('QU05.31 leaves the counts out while the total is not known', async () => {
    const o = await open({ status: { state: 'filling' } });
    expect(o.line()?.textContent).toBe('Being calculated');
  });

  it('QU05.31 stops when the editor is closed', async () => {
    const o = await open({ status: { state: 'filling' } });
    await wait(5000);
    expect(o.asked).toHaveLength(2);
    await o.press(o.button('Navigation'));
    await wait(60_000);
    expect(o.asked).toHaveLength(2);
  });

  it('QU05.31 asks no more when the editor is closed while an answer is awaited', async () => {
    const o = await open({ status: { state: 'filling' } });
    let answer = () => {};
    o.server.slow = new Promise((resolve) => {
      answer = resolve;
    });
    await wait(5000);
    expect(o.asked).toHaveLength(2);
    await o.press(o.button('Navigation'));
    answer();
    await wait(60_000);
    expect(o.asked).toHaveLength(2);
  });

  it('QU05.31 asks for the type that is open, and no longer for the one before', async () => {
    const o = await open({ status: { state: 'filling' } });
    await o.choose('x_other');
    expect(o.line()).toBeNull();
    await wait(60_000);
    expect(o.asked).toEqual([COMPANY, OTHER]);
  });

  it('QU05.31 stops on an error', async () => {
    const o = await open({ status: { state: 'filling' } });
    o.server.statusError = new Error('offline');
    await wait(5000);
    expect(o.asked).toHaveLength(2);
    await wait(60_000);
    expect(o.asked).toHaveLength(2);
  });

  it('QU05.31 asks again after a publish', async () => {
    const o = await open();
    expect(o.asked).toHaveLength(1);
    o.server.status = { state: 'filling', done: 1, total: 2 };
    await o.press(o.button('Publish'));
    expect(o.asked).toHaveLength(2);
    expect(o.line()?.textContent).toBe('Being calculated: 1 of 2');
  });

  it('QU05.31 finds a calculation that a publish starts a little later', async () => {
    // Publishing only queues the job that marks the fields, so the first answer is the old state.
    const o = await open({ status: { state: 'ready' } });
    await o.press(o.button('Publish'));
    expect(o.asked).toHaveLength(2);
    expect(o.line()).toBeNull();
    o.server.status = { state: 'filling', done: 1, total: 2 };
    await wait(5000);
    expect(o.line()?.textContent).toBe('Being calculated: 1 of 2');
    o.server.status = { state: 'ready' };
    await wait(5000);
    expect(o.asked).toHaveLength(4);
    await wait(60_000);
    expect(o.asked).toHaveLength(4);
  });

  it('QU05.31 stops soon after a publish that starts no calculation', async () => {
    const o = await open({ status: { state: 'ready' } });
    await o.press(o.button('Publish'));
    await wait(60_000);
    // At opening, at the publish, and three times after it.
    expect(o.asked).toHaveLength(5);
    await o.choose('x_other');
    await o.press(o.button('Publish'));
    await wait(60_000);
    // A type that calculates nothing is asked about once each time.
    expect(o.asked.slice(5)).toEqual([OTHER, OTHER]);
  });

  it('QU05.31 shows a failure with its code, and Retry starts it again', async () => {
    const o = await open({ status: { state: 'failed', error: 'division_by_zero' } });
    expect(o.line()?.textContent).toBe('The calculation failed (division_by_zero).');
    expect(o.line()?.getAttribute('data-state')).toBe('failed');
    await wait(60_000);
    expect(o.asked).toHaveLength(1);

    const retry = o.button('Calculate total again');
    expect(retry?.textContent).toBe('Calculate total again');
    // On a phone its text takes several lines: the button grows with them (QU05.38).
    const looks = retry?.className.split(' ');
    expect(looks).toEqual(expect.arrayContaining(['h-auto', 'whitespace-normal', 'py-1']));
    expect(looks).not.toContain('h-8');
    await o.press(retry);
    expect(o.retried).toEqual([{ fieldId: TOTAL }]);
    expect(o.asked).toHaveLength(2);
    expect(o.line()?.textContent).toBe('Being calculated');
    // The button is gone; the focus is at the field.
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Change field total');
    await wait(5000);
    expect(o.asked).toHaveLength(3);
  });

  it('QU05.31 only reads again when the calculation had not failed any more', async () => {
    const o = await open({ status: { state: 'failed', error: 'x' } });
    o.server.retryError = Object.assign(new Error('Input validation failed'), {
      data: { issues: [{ path: 'fieldId', code: 'not_failed' }] },
    });
    o.server.status = { state: 'ready' };
    await o.press(o.button('Calculate total again'));
    expect(o.asked).toHaveLength(2);
    expect(o.line()).toBeNull();
    expect(o.host.querySelector('[role="alert"]')).toBeNull();
  });

  it('QU05.31 says why a retry was refused, and keeps the button', async () => {
    const o = await open({ status: { state: 'failed', error: 'x' } });
    o.server.retryError = new Error('the service is down');
    await o.press(o.button('Calculate total again'));
    expect(o.host.querySelector('[data-slot="field-row"] [role="alert"]')?.textContent).toBe(
      'the service is down',
    );
    expect(o.asked).toHaveLength(1);
    // A later try takes the old refusal away, also when the calculation is still a failed one.
    o.server.retryError = Object.assign(new Error('Input validation failed'), {
      data: { issues: [{ path: 'fieldId', code: 'not_failed' }] },
    });
    await o.press(o.button('Calculate total again'));
    expect(o.line()?.getAttribute('data-state')).toBe('failed');
    expect(o.host.querySelector('[data-slot="field-row"] [role="alert"]')).toBeNull();
    o.server.retryError = undefined;
    await o.press(o.button('Calculate total again'));
    expect(o.host.querySelector('[data-slot="field-row"] [role="alert"]')).toBeNull();
    expect(o.line()?.textContent).toBe('Being calculated');
  });

  it('QU05.31 asks nothing without the formula tools', async () => {
    const o = await open({ features: ['core', 'builder'], status: { state: 'filling' } });
    await wait(60_000);
    expect(o.asked).toEqual([]);
    expect(o.line()).toBeNull();
  });
});

const PROBLEMS: [string, string][] = [
  ['invalid_formula', 'A formula of this item is not correct.'],
  ['formula_type', 'A formula gives another type than it must.'],
  ['formula_cycle', 'This field is calculated from itself, directly or through other fields.'],
  [
    'too_many_formulas',
    'There are too many formulas: at most 100 in a record type and 1,000 in all.',
  ],
  [
    'needs_index',
    'A reference field this stored calculation follows must be indexed. Change that field and turn on "Index this field".',
  ],
  ['invalid_setting', 'Two settings of this item do not go together.'],
];

describe('formula problems of the draft', () => {
  const texts = (root: Element | null) =>
    [...(root?.querySelectorAll('[data-slot="field-errors"] li') ?? [])].map(
      (li) => li.textContent,
    );

  it.each(PROBLEMS)('QU05.34 shows %s in words at its field', async (code, words) => {
    const o = await open({ issues: [{ path: `objects.${TOTAL}`, code }] });
    expect(texts(o.host.querySelector('[data-field-key="x_total"]'))).toEqual([words]);
    expect(texts(o.host.querySelector('[data-field-key="name"]'))).toEqual([]);
    expect(texts(o.host.querySelector('[data-slot="rules-editor"]'))).toEqual([]);
  });

  it.each(PROBLEMS)('QU05.34 shows %s in words at its record type', async (code, words) => {
    const o = await open({ issues: [{ path: `objects.${COMPANY}`, code }] });
    expect(texts(o.host.querySelector('[data-slot="rules-editor"]'))).toEqual([words]);
    expect(texts(o.host.querySelector('[data-slot="field-table"]'))).toEqual([]);
  });

  it('QU05.34 shows them without the formula tools, once each, and no other code', async () => {
    const o = await open({
      features: ['core', 'builder'],
      issues: [
        { path: `objects.${COMPANY}`, code: 'formula_cycle' },
        { path: `objects.${COMPANY}`, code: 'formula_cycle' },
        { path: `objects.${COMPANY}`, code: 'missing_ref' },
        { path: `objects.${NAME_FIELD}`, code: 'invalid_label' },
      ],
    });
    expect(texts(o.host)).toEqual([PROBLEMS[2]?.[1]]);
    // The raw list of the builder stays.
    expect(o.host.querySelector('[data-slot="draft-issues"]')?.textContent).toContain(
      'missing_ref',
    );
  });
});
