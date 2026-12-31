// "Try it" (TUI06S11, QU06.13): who is offered it, that it saves before it calls and calls once
// for one click, what it shows, and the reason it gives in our words.
import { readdirSync, readFileSync } from 'node:fs';
import type { DataSourceBody } from '@erp/config';
import { I18nextProvider } from '@erp/i18n';
import { act, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { allGrants } from '../../src/access.ts';
import { type BuilderContextValue, BuilderProvider } from '../../src/context.tsx';
import { reasonOf, textOfCode, UPSTREAM_CODES } from '../../src/datasource-editor/reasons.ts';
import { TryPanel } from '../../src/datasource-editor/TryPanel.tsx';
import { catalog, click, i18n, mount, setValue } from '../forms/helpers.tsx';
import { settle } from '../schema-editor/helpers.tsx';
import {
  card,
  control,
  fill,
  form,
  id,
  type Opened,
  type OpenOptions,
  ORDERS,
  object,
  openBuilder,
  ordersBody,
  press,
  pressed,
  RATES,
  ratesBody,
} from './helpers.tsx';

const column = (key: string, name: string) => ({
  key,
  name: { en: name },
  type: 'text' as const,
});
const answerOf = (rows: string[][], truncated = false) => ({
  columns: [column('code', 'Code'), column('rate', 'Rate')],
  rows,
  truncated,
  fetchedAt: '2026-12-24T10:00:00.000Z',
  cached: false,
});

function client(rows = vi.fn(async (_input: unknown) => answerOf([['SEK', '1']]))) {
  return { rows, api: { dataSources: { rows } } };
}

const refusal = (code: string, issues?: { path: string; code: string }[]) =>
  Object.assign(new Error('SERVER TEXT'), { code, ...(issues ? { data: { issues } } : {}) });
const upstream = (code: string) => refusal('VALIDATION', [{ path: 'dataSource', code }]);

let b: Opened | undefined;
let loose: ReturnType<typeof mount> | undefined;
afterEach(() => {
  b?.view.unmount();
  loose?.unmount();
  b = undefined;
  loose = undefined;
});

const open = async (options: OpenOptions, edit = 'Edit Rates') => {
  b = await openBuilder(options);
  await pressed(edit);
  return b;
};
const panel = () => b?.host.querySelector<HTMLElement>('[data-slot="data-source-try"]') ?? null;
const slot = (name: string, root: ParentNode = document) =>
  root.querySelector(`[data-slot="data-source-try-${name}"]`)?.textContent ?? '';
const button = (root: ParentNode) =>
  [...root.querySelectorAll<HTMLButtonElement>('button[type="submit"]')].at(
    -1,
  ) as HTMLButtonElement;
const tryIt = async () => {
  await click(button(panel() as HTMLElement));
  await settle();
};
const bodyRows = () => panel()?.querySelectorAll('tbody tr').length ?? 0;

const year: DataSourceBody = {
  ...ratesBody,
  input: { method: 'GET', path: '/rates/{{param:city}}' },
  params: [
    { name: 'city', type: 'text', required: true },
    { name: 'year', type: 'number' },
    { name: 'open', type: 'boolean' },
    { name: 'day', type: 'date' },
  ],
};
describe('a builder that is gone', () => {
  it('calls nothing once its draft is saved: somebody else may be signed in by then', async () => {
    const c = client();
    const { host, source, view } = await open({ previewApi: c.api });
    await fill(control(host, 'name'), 'Rates of today');
    const real = source.apply;
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const apply = vi.fn(async (...args: Parameters<typeof real>) => {
      await held;
      return real(...args);
    });
    source.apply = apply;
    await tryIt();
    expect(apply).toHaveBeenCalledTimes(1);
    view.unmount();
    await act(async () => release());
    await settle();
    expect(source.calls).toHaveLength(1);
    expect(c.rows).not.toHaveBeenCalled();
  });
});

describe('the cells of an answer', () => {
  it('read as the table on a page draws them, by the type of the column', async () => {
    const typed = (key: string, type: string) => ({ ...column(key, key), type });
    const rows = vi.fn(async () => ({
      ...answerOf([]),
      columns: [typed('n', 'number'), typed('yes', 'boolean'), typed('day', 'date')],
      rows: [
        [1234.5, true, '2026-12-24'],
        [null, false, null],
        ['many', 'maybe', 'soon'],
      ],
    }));
    await open({ previewApi: { dataSources: { rows } } as never });
    await tryIt();
    const cells = [...(panel()?.querySelectorAll('tbody tr') ?? [])].map((row) =>
      [...row.querySelectorAll('td')].map((cell) => cell.textContent),
    );
    expect(cells).toEqual([
      ['1,234.5', 'Yes', 'Dec 24, 2026'],
      ['—', 'No', '—'],
      // What does not fit its column's type is its own text.
      ['many', 'maybe', 'soon'],
    ]);
  });
});

describe('who is offered it', () => {
  it('a holder of config.publish, with one field per parameter and a note about the calls', async () => {
    const c = client();
    b = await openBuilder({
      own: [object(ORDERS, 'data_source', 'x_year', { ...year, name: { en: 'Year' } })],
      previewApi: c.api,
    });
    await pressed('Edit Year');
    const text = panel()?.textContent ?? '';
    expect(text).toContain('Try it');
    expect(text).toContain('counts as one call of the month');
    expect(text).toContain('city (required)');
    expect(panel()?.querySelector('input[type="date"]')).not.toBeNull();
    expect(panel()?.querySelectorAll('select').length).toBe(1);
    expect(panel()?.querySelector('[aria-required="true"]')).not.toBeNull();
    // Opening calls nothing.
    expect(c.rows).not.toHaveBeenCalled();
  });

  it('others read who may, and nothing is called', async () => {
    const c = client();
    await open({ grants: { ...allGrants(), 'config.publish': false }, previewApi: c.api });
    expect(panel()?.textContent).toBe('Somebody who may publish can try this source.');
    expect(panel()?.querySelector('button')).toBeNull();
  });

  it('nothing without a preview client, or one that reads no data sources', async () => {
    await open({});
    expect(panel()).toBeNull();
    b?.view.unmount();
    await open({ previewApi: { config: {} } });
    expect(panel()).toBeNull();
  });
});

describe('one click', () => {
  it('sends the values by their type, once, and shows the rows', async () => {
    const rows = [...Array(60)].map((_, i) => [`C${i}`, String(i)]);
    const c = client(vi.fn(async () => answerOf(rows, true)));
    b = await openBuilder({
      own: [object(ORDERS, 'data_source', 'x_year', { ...year, name: { en: 'Year' } })],
      previewApi: c.api,
    });
    await pressed('Edit Year');
    const p = panel() as HTMLElement;
    const inputs = p.querySelectorAll('input');
    await setValue(inputs[0] as HTMLElement, 'Oslo');
    await setValue(inputs[1] as HTMLElement, '2026');
    await setValue(p.querySelector('select') as HTMLElement, 'false');
    await setValue(inputs[2] as HTMLElement, '2026-12-24');
    await tryIt();
    expect(c.rows.mock.calls).toEqual([
      [
        {
          dataSourceId: ORDERS,
          params: { city: 'Oslo', year: 2026, open: false, day: '2026-12-24' },
        },
      ],
    ]);
    expect(p.querySelector('table')?.textContent).toContain('CodeRate');
    // The head is drawn as the board draws a table head.
    expect(p.querySelector('table th')?.className).toContain('uppercase');
    // A wide table is scrolled by keyboard: the box it scrolls in takes the focus.
    expect(p.querySelector('table')?.closest<HTMLElement>('section')?.tabIndex).toBe(0);
    expect(bodyRows()).toBe(50);
    expect(p.textContent).toContain('60 rows came.');
    expect(p.textContent).toContain('Only the first 50 rows are shown here.');
    expect(p.textContent).toContain('more rows than a source can give');
  });

  it('says that no row came', async () => {
    const c = client(vi.fn(async () => answerOf([])));
    await open({ previewApi: c.api });
    await tryIt();
    expect(panel()?.textContent).toContain('The source has no rows.');
    expect(panel()?.querySelector('table')).toBeNull();
  });

  it('a second click while it works does nothing', async () => {
    let done: (a: ReturnType<typeof answerOf>) => void = () => {};
    const c = client(vi.fn(() => new Promise<ReturnType<typeof answerOf>>((r) => (done = r))));
    await open({ previewApi: c.api });
    const go = button(panel() as HTMLElement);
    await act(async () => {
      go.click();
      go.click();
    });
    await settle();
    expect(go.getAttribute('aria-disabled')).toBe('true');
    expect(go.disabled).toBe(false);
    await click(go);
    await settle();
    expect(c.rows).toHaveBeenCalledTimes(1);
    await act(async () => done(answerOf([['SEK', '1']])));
    expect(go.getAttribute('aria-disabled')).toBeNull();
  });

  it('a number that is none stands at its field, and nothing is called', async () => {
    const c = client();
    b = await openBuilder({
      own: [object(ORDERS, 'data_source', 'x_year', { ...year, name: { en: 'Year' } })],
      previewApi: c.api,
    });
    await pressed('Edit Year');
    await setValue(panel()?.querySelectorAll('input')[1] as HTMLElement, 'twelve');
    await tryIt();
    expect(panel()?.textContent).toContain('This value cannot be used.');
    expect(c.rows).not.toHaveBeenCalled();
  });
});

describe('the values of the parameters', () => {
  const yearly = (params: DataSourceBody['params'], input = year.input) =>
    object(ORDERS, 'data_source', 'x_year', { ...year, name: { en: 'Year' }, input, params });

  it('one named as a member every object has is a field like the others', async () => {
    const c = client();
    b = await openBuilder({
      own: [yearly([{ name: 'constructor', type: 'text' }], { method: 'GET', path: '/rates' })],
      previewApi: c.api,
    });
    await pressed('Edit Year');
    expect(panel()?.querySelector('input')?.value).toBe('');
    expect(panel()?.querySelector('[data-slot="field-errors"]')).toBeNull();
    await tryIt();
    await setValue(panel()?.querySelector('input') as HTMLElement, 'Oslo');
    await tryIt();
    expect(c.rows.mock.calls).toEqual([
      [{ dataSourceId: ORDERS, params: {} }],
      [{ dataSourceId: ORDERS, params: { constructor: 'Oslo' } }],
    ]);
  });

  it('what was typed for another type is not sent', async () => {
    const c = client();
    b = await openBuilder({
      own: [yearly([{ name: 'open', type: 'text' }], { method: 'GET', path: '/rates' })],
      previewApi: c.api,
    });
    await pressed('Edit Year');
    await setValue(panel()?.querySelector('input') as HTMLElement, 'Oslo');
    await setValue(control(form(b.host), 'params.type'), 'boolean');
    expect(panel()?.querySelector('select')?.value).toBe('');
    await tryIt();
    expect(c.rows.mock.calls).toEqual([[{ dataSourceId: ORDERS, params: {} }]]);
  });

  it('those of the click are sent, not what was typed while the draft was saved', async () => {
    const c = client();
    b = await openBuilder({ own: [yearly(year.params)], previewApi: c.api });
    await pressed('Edit Year');
    const { source } = b;
    const apply = source.apply;
    let go: () => void = () => {};
    const wait = new Promise<void>((r) => {
      go = r;
    });
    source.apply = async (...args) => {
      await wait;
      return apply(...args);
    };
    const field = () => panel()?.querySelectorAll('input')[1] as HTMLElement;
    await setValue(field(), '2026');
    await fill(control(form(b.host), 'name'), 'Year by year');
    await tryIt();
    expect(c.rows).not.toHaveBeenCalled();
    await setValue(field(), 'twelve');
    await act(async () => go());
    await settle();
    expect(c.rows.mock.calls).toEqual([[{ dataSourceId: ORDERS, params: { year: 2026 } }]]);
  });

  it('a refused one that has no field here gives the general text', async () => {
    const issues = [{ path: 'params.gone', code: 'invalid_param' }];
    const c = client(vi.fn(async () => Promise.reject(refusal('VALIDATION', issues))));
    await open({ previewApi: c.api });
    await tryIt();
    expect(slot('reason', panel() as HTMLElement)).toContain('could not be tried');
  });
});

describe('the draft first', () => {
  it('writes nothing for a source nobody changed', async () => {
    const c = client();
    b = await openBuilder({
      own: [object(ORDERS, 'data_source', 'x_orders', ordersBody)],
      previewApi: c.api,
    });
    await pressed('Edit Orders');
    await tryIt();
    expect(c.rows).toHaveBeenCalledTimes(1);
    expect(b.source.calls).toEqual([]);
    expect(slot('old', panel() as HTMLElement)).toBe('');
  });

  it('saves what was changed, then calls', async () => {
    const log: string[] = [];
    const c = client(
      vi.fn(async () => {
        log.push('call');
        return answerOf([['SEK', '1']]);
      }),
    );
    await open({ previewApi: c.api });
    const apply = b?.source.apply;
    if (b && apply) {
      b.source.apply = async (...args) => {
        const next = await apply(...args);
        log.push('saved');
        return next;
      };
    }
    await fill(control(form(b?.host as HTMLElement), 'name'), 'Rates of today');
    await tryIt();
    expect(log).toEqual(['saved', 'call']);
    // What was tried is what is stored now.
    expect(slot('old', panel() as HTMLElement)).toBe('');
  });

  it('a refused save: the reason, no call, and what was typed stays', async () => {
    const c = client();
    await open({ previewApi: c.api });
    (b as Opened).source.refusal = { code: 'CONFLICT' };
    const name = control(form(b?.host as HTMLElement), 'name');
    await fill(name, 'Changed');
    await tryIt();
    expect(c.rows).not.toHaveBeenCalled();
    expect(slot('why')).toContain('could not be saved');
    expect(control(form(b?.host as HTMLElement), 'name').value).toBe('Changed');
    expect(panel()?.querySelector('[data-slot="data-source-try-why"]')?.getAttribute('role')).toBe(
      'alert',
    );
  });

  it('a source with a mistake says why, and nothing is saved or called', async () => {
    const c = client();
    await open({ previewApi: c.api });
    await fill(control(form(b?.host as HTMLElement), 'columns.from'), 'code');
    expect(button(panel() as HTMLElement).getAttribute('aria-disabled')).toBe('true');
    expect(slot('why')).toContain('correct its mistakes');
    await tryIt();
    expect(c.rows).not.toHaveBeenCalled();
    expect(b?.source.calls).toEqual([]);
  });

  /** The panel with a draft store whose `flush` sets the state the test names, as the real one. */
  async function withStore(
    flush: (set: (state: object) => void) => void,
    /** What the store becomes while the changed form is saved; absent: the form is unchanged. */
    saving?: object,
  ) {
    const c = client();
    let during: () => void = () => {};
    const save = vi.fn(async () => {
      during();
      return true;
    });
    const calls: string[] = [];
    function Harness() {
      const [own, setOwn] = useState<object>({
        error: null,
        dirty: false,
        invalid: new Set<string>(),
      });
      during = () => setOwn((s) => ({ ...s, ...saving }));
      const store = {
        ...own,
        state: { grants: allGrants() },
        // The state it sets is not on screen yet when it resolves.
        flush: async () => {
          calls.push('flush');
          flush((more) => setOwn((s) => ({ ...s, ...more })));
        },
      };
      return (
        <I18nextProvider i18n={i18n}>
          <BuilderProvider value={{ store, previewApi: c.api } as unknown as BuilderContextValue}>
            <TryPanel
              id={RATES}
              now={{ key: 'rates', body: ratesBody }}
              stored={{ key: 'rates', body: ratesBody }}
              dirty={saving !== undefined}
              faulty={false}
              busy={false}
              save={save}
            />
          </BuilderProvider>
        </I18nextProvider>
      );
    }
    loose = mount();
    await loose.render(<Harness />);
    await click(button(loose.host));
    await settle();
    return { c, calls, save, host: loose.host };
  }

  it('flushes before the call', async () => {
    const { c, calls, host } = await withStore(() => {});
    expect(calls).toEqual(['flush']);
    expect(c.rows).toHaveBeenCalledTimes(1);
    expect(host.querySelector('table')).not.toBeNull();
  });

  it.each([
    ['a refusal that arrives during flush', { error: 'config (path: code)' }],
    ['a page held back', { dirty: true }],
    ['a cause held back', { invalid: new Set(['page']) }],
  ])('no call after %s', async (_name, after) => {
    const { c, host } = await withStore((set) => set(after));
    expect(c.rows).not.toHaveBeenCalled();
    expect(slot('why', host)).toContain('could not be saved');
    expect(host.textContent).not.toContain('config (path: code)');
  });

  it('a changed form is not saved after a refusal: its save would clear the refusal', async () => {
    const { c, save, host } = await withStore((set) => set({ error: 'refused' }), {});
    expect(save).not.toHaveBeenCalled();
    expect(c.rows).not.toHaveBeenCalled();
    expect(slot('why', host)).toContain('could not be saved');
  });

  it('no call when a page is held back while the form is saved', async () => {
    const { c, save, host } = await withStore(() => {}, { dirty: true });
    expect(save).toHaveBeenCalledTimes(1);
    expect(c.rows).not.toHaveBeenCalled();
    expect(slot('why', host)).toContain('could not be saved');
  });
});

describe('why there are no rows', () => {
  const reasonShown = () => slot('reason', panel() as HTMLElement);

  it.each([
    ['NOT_FOUND', refusal('NOT_FOUND'), 'limited to roles you do not hold'],
    ['QUOTA_EXCEEDED', refusal('QUOTA_EXCEEDED'), "month's calls to outside systems are used up"],
    ['RATE_LIMITED', refusal('RATE_LIMITED'), 'Too many requests'],
    ['upstream_status', upstream('upstream_status'), 'error status instead of rows'],
    ['upstream_invalid', upstream('upstream_invalid'), 'could not be read as rows'],
    ['too_large', upstream('too_large'), 'too large'],
    ['timeout', upstream('timeout'), 'did not answer in time'],
    ['host_not_allowed', upstream('host_not_allowed'), 'may not be called'],
    ['connection_disabled', upstream('connection_disabled'), 'switched off'],
    ['an unknown code', upstream('brand_new'), 'could not be tried'],
    ['an unknown refusal', refusal('INTERNAL'), 'could not be tried'],
  ])('%s', async (_name, error, words) => {
    const c = client(vi.fn(async () => Promise.reject(error)));
    await open({ previewApi: c.api });
    await tryIt();
    expect(reasonShown()).toContain(words);
    expect(panel()?.textContent).not.toContain('SERVER TEXT');
    expect(button(panel() as HTMLElement).textContent).toBe('Try again');
    expect(c.rows).toHaveBeenCalledTimes(1);
  });

  it('a parameter that is missing or wrong stands at its field', async () => {
    const c = client(
      vi.fn(async () =>
        Promise.reject(
          refusal('VALIDATION', [
            { path: 'params.city', code: 'param_missing' },
            { path: 'params.year', code: 'invalid_param' },
          ]),
        ),
      ),
    );
    b = await openBuilder({
      own: [object(ORDERS, 'data_source', 'x_year', { ...year, name: { en: 'Year' } })],
      previewApi: c.api,
    });
    await pressed('Edit Year');
    await tryIt();
    const errorsOf = (name: string) =>
      panel()?.querySelector(`[data-place="try.${name}"] [data-slot="field-errors"]`)?.textContent;
    expect(errorsOf('city')).toBe('This parameter is required.');
    expect(errorsOf('year')).toBe('This value cannot be used.');
    expect(reasonShown()).toBe('');
  });
});

describe('what was tried', () => {
  it('is marked once the source changed, also while it has a mistake', async () => {
    const c = client();
    await open({ previewApi: c.api });
    await tryIt();
    expect(slot('old', panel() as HTMLElement)).toBe('');
    await fill(control(form(b?.host as HTMLElement), 'columns.from'), 'code');
    expect(slot('old', panel() as HTMLElement)).toContain('before your last change');
    expect(bodyRows()).toBe(1);
    await fill(control(form(b?.host as HTMLElement), 'columns.from'), '/code');
    expect(slot('old', panel() as HTMLElement)).toBe('');
  });

  it('an answer that arrives after another source was opened is dropped', async () => {
    let done: (a: ReturnType<typeof answerOf>) => void = () => {};
    const c = client(vi.fn(() => new Promise<ReturnType<typeof answerOf>>((r) => (done = r))));
    b = await openBuilder({
      own: [object(id(52), 'data_source', 'x_orders', { ...ordersBody, params: [], input: {} })],
      previewApi: c.api,
    });
    await pressed('Edit Rates');
    await tryIt();
    expect(c.rows).toHaveBeenCalledTimes(1);
    await click(press('Edit Orders', card(b.host, 'x_orders')));
    await settle();
    await act(async () => done(answerOf([['SEK', '1']])));
    await settle();
    expect(panel()?.querySelector('table')).toBeNull();
  });
});

describe('the texts', () => {
  const texts = (catalog.datasources as { reason: Record<string, string> }).reason;

  it('there is one for every code of packages/server/src/datasources/ and of the call', () => {
    const dir = 'packages/server/src/datasources';
    const source = readdirSync(dir)
      .map((f) => readFileSync(`${dir}/${f}`, 'utf8'))
      .join('\n');
    const found = new Set<string>();
    for (const m of source.matchAll(/(?:refused\(|error: |code: |code === )'([a-z_]+)'/g)) {
      found.add(m[1] as string);
    }
    // The gate's codes and what `connectorRows` makes of an answer.
    for (const m of source.matchAll(/^ {2}([a-z_]+): (?:true|false),$/gm))
      found.add(m[1] as string);
    const answered = /const ANSWERED[^\n]*\[([^\]]*)\]/.exec(source)?.[1] ?? '';
    for (const m of answered.matchAll(/'([a-z_]+)'/g)) found.add(m[1] as string);
    expect(found.size).toBeGreaterThan(20);
    // What `callConnector` itself makes of a call, but the statuses `connectorRows` turns into one.
    const call = readFileSync('packages/server/src/connectors/call.ts', 'utf8');
    const own = [...call.matchAll(/(?:code: |code = |refused\()'([a-z_]+)'/g)].map((m) => m[1]);
    expect(own).toEqual(expect.arrayContaining(['self_host', 'invalid_answer']));
    for (const code of own) found.add(code as string);
    for (const code of found) expect(UPSTREAM_CODES, code).toContain(code);
    for (const code of UPSTREAM_CODES) expect(texts[code], code).toEqual(expect.any(String));
  });

  it('an unknown code gives the general text', () => {
    expect(textOfCode('nothing_like_it')).toBe('datasources:reason.other');
    expect(reasonOf(upstream('toString')).text).toBe('datasources:reason.other');
    expect(reasonOf(undefined).text).toBe('datasources:reason.other');
    expect(reasonOf(refusal('VALIDATION', [{ path: 'x', code: 'y' }])).text).toBe(
      'datasources:reason.other',
    );
  });
});
