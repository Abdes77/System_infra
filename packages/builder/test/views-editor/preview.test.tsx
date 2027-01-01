// The live preview of a view (QU05.61, .62), in the real page runtime. The preview client is the
// app's real oRPC client with only its link faked, so every call that would be sent is seen, and
// one that is not sent shows nothing.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createRegistry, loadBlock, registerStandardBlocks } from '@erp/blocks';
import {
  applyOps,
  type ConfigDoc,
  type ConfigLayer,
  type ConfigObject,
  type DraftOp,
  resolveConfig,
  type ViewBody,
} from '@erp/config';
import { I18nextProvider } from '@erp/i18n';
import { act, type ReactNode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { BuilderProvider } from '../../src/context.tsx';
import {
  allGrants,
  Builder,
  type BuilderApi,
  type DraftSource,
  type DraftState,
  type PreviewApi,
} from '../../src/index.tsx';
import { ViewPreview } from '../../src/views-editor/ViewPreview.tsx';
import { click, i18n, type Mounted, mount, setValue } from '../forms/helpers.tsx';

const id = (n: number) => `0190f518-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [TYPE, COMPANY, VIEW, ROLE, ME_ID] = [id(1), id(2), id(31), id(41), id(71)];
const [TITLE, AMOUNT, PRICE, CUSTOMER] = [id(11), id(12), id(13), id(14)];
const [STAGE, AGE, ENTITY, DUE] = [id(15), id(16), id(17), id(18)];

const object = (objectId: string, kind: string, key: string, body: unknown) =>
  ({ id: objectId, kind, key, rev: 1, body }) as ConfigObject;
const field = (objectId: string, type: string, name: string, more: object = {}) =>
  object(objectId, 'field', `x_${name.toLowerCase()}`, {
    typeId: TYPE,
    type,
    name: { en: name },
    order: Number(objectId.slice(-2)),
    ...more,
  });
const names = (one: string) => ({ name: { en: one }, pluralName: { en: `${one}s` } });
const allow = { allow: true };
const eq = (left: string, right: object) =>
  ({ v: 1, root: { op: 'eq', left: { field: left }, right } }) as unknown as ViewBody['filter'];

const PLAIN: ViewBody = { name: { en: 'Open items' }, typeId: TYPE, columns: [TITLE, AMOUNT] };

const layerOf = (view: ViewBody): ConfigLayer => ({
  templateId: id(9),
  version: 1,
  doc: {
    schemaVersion: 2,
    objects: [
      object(TYPE, 'record_type', 'x_item', { ...names('Item'), storage: 'json' }),
      object(COMPANY, 'record_type', 'x_company', { ...names('Company'), storage: 'json' }),
      field(TITLE, 'text', 'Title', { indexed: true }),
      field(AMOUNT, 'number', 'Amount'),
      field(PRICE, 'money', 'Price'),
      field(CUSTOMER, 'reference', 'Customer', { targetTypeId: COMPANY, onDelete: 'clear' }),
      field(STAGE, 'choice', 'Stage', { options: [{ id: 'won', label: { en: 'Won' } }] }),
      field(AGE, 'number', 'Age', { computed: { formula: '1' } }),
      field(ENTITY, 'legalEntity', 'Entity'),
      field(DUE, 'date', 'Due'),
      object(ROLE, 'role', 'x_all', {
        name: { en: 'All' },
        order: 1,
        grants: {},
        rules: { [TYPE]: { read: allow, create: allow, update: allow, delete: allow } },
      }),
      object(VIEW, 'view', 'x_open', view),
    ],
  } as ConfigDoc,
});

const ME = {
  user: { id: ME_ID, email: 'a@b.c', name: 'A' },
  tenant: { id: id(72), name: 'T', subdomain: 't' },
  roles: [],
  grants: allGrants(),
  features: ['core', 'builder', 'views.core', 'records.csv'],
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null,
};
const at = '2030-01-01T00:00:00.000Z';
const row = (n: number, title: string) => ({
  id: id(1000 + n),
  typeId: TYPE,
  ownerId: null,
  createdAt: at,
  createdBy: ME_ID,
  updatedAt: at,
  updatedBy: ME_ID,
  version: 1,
  values: { [TITLE]: title, [AMOUNT]: n },
});
const refusal = (code: string, data?: unknown) => Object.assign(new Error(code), { code, data });
const issue = (code: string, path = 'sort') => refusal('VALIDATION', { issues: [{ path, code }] });

type Input = Record<string, unknown> & { sort?: { field: string }[] };
type Answer = (input: Input) => unknown;

const app = createRequire(join(import.meta.dirname, '../../../../apps/client/package.json'));
const { createORPCClient } = app('@orpc/client') as {
  createORPCClient(link: {
    call(path: readonly string[], input: unknown): Promise<unknown>;
  }): unknown;
};

/** The server behind the link of the preview client: what is asked, and what it answers. */
function server(given: Record<string, Answer> = {}) {
  const calls: { name: string; input: Input }[] = [];
  const answers: Record<string, Answer> = {
    'me.get': () => ME,
    'config.resolved': () => ({
      version: 1,
      config: resolveConfig(
        {
          layers: [layerOf(PLAIN)],
          doc: { schemaVersion: 2, objects: [] },
          features: ME.features,
        },
        [ROLE],
        { id: ME_ID },
      ),
    }),
    'formulas.plans': () => ({ types: {} }),
    'records.list': (q) => ({
      rows: [row(1, `by ${q.sort?.map((s) => s.field).join() || 'none'}`)],
      nextCursor: null,
    }),
    'records.totals': () => ({ groups: [{ key: null, values: [3] }], truncated: false }),
    'records.computed': () => ({}),
    ...given,
  };
  const api = createORPCClient({
    call: async (path, input) => {
      const name = path.join('.');
      calls.push({ name, input: input as Input });
      const answer = answers[name];
      if (!answer) throw refusal('FORBIDDEN');
      return answer(input as Input);
    },
  }) as PreviewApi;
  const of = (name: string) => calls.filter((c) => c.name === name).map((c) => c.input);
  return { api, calls, answers, of };
}
type Server = ReturnType<typeof server>;

const registry = createRegistry();
registerStandardBlocks(registry);
beforeAll(async () => {
  const list = registry.get('list');
  if (list) await loadBlock(list);
});

let shown: Mounted | undefined;
let watch: MutationObserver | undefined;
afterEach(async () => {
  watch?.disconnect();
  vi.useRealTimers();
  shown?.unmount();
  shown = undefined;
  await i18n.changeLanguage('en');
});
const t = (key: string, values?: Record<string, unknown>) => String(i18n.t(key, values ?? {}));
const host = () => shown?.host as HTMLElement;
const settle = async (ms = 0) => {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
    });
  }
};
const FAKED = ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] as const;
/** Time goes by in slices: what a timer changed is drawn at the end of its slice. */
const pass = async (ms: number) => {
  for (let left = ms; left > 0; left -= 100) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(left, 100));
    });
  }
};
/** The text of each record shown. */
const rows = () => [...host().querySelectorAll('[data-row-id]')].map((r) => r.textContent);
const refused = () =>
  [...host().querySelectorAll('[data-slot="view-preview-refused"]')].map((p) => p.textContent);
const notes = () => [...host().querySelectorAll('[role="status"]')].map((p) => p.textContent);
/** The totals, cell by cell; the lines of a cell joined. */
const table = () =>
  [...host().querySelectorAll('[data-slot="view-totals"] tr')].map((r) =>
    [...r.children].map((cell) => {
      const lines = [...cell.querySelectorAll('span span')].map((line) => line.textContent);
      return lines.length > 0 ? lines.join(' | ') : cell.textContent;
    }),
  );

interface Edit {
  body?: ViewBody;
  ready?: boolean;
  rev?: number;
}
/** The preview alone, in the builder's context: `edit` is what the editor hands it. */
async function preview(
  s: Server | null,
  first: Edit = {},
  draw = async (page: Mounted, node: ReactNode) => {
    await page.render(node);
    await settle();
  },
) {
  let change: (next: Edit) => void = () => {};
  function Harness() {
    const [now, setNow] = useState({ body: PLAIN, ready: true, rev: 1, ...first });
    change = (next) => setNow((held) => ({ ...held, ...next }));
    const value = {
      registry,
      store: { state: { baseVersion: 1, rev: now.rev } },
      ...(s ? { previewApi: s.api } : {}),
    };
    return (
      <BuilderProvider value={value as never}>
        <ViewPreview
          view={{ id: VIEW, key: 'x_open', body: PLAIN }}
          body={now.body}
          ready={now.ready}
        />
      </BuilderProvider>
    );
  }
  // Every record that was in the page at any moment.
  const seen = new Set<string>();
  shown = mount();
  watch?.disconnect();
  watch = new MutationObserver(() => {
    if (shown) for (const text of rows()) seen.add(text ?? '');
  });
  watch.observe(shown.host, { childList: true, subtree: true });
  await draw(shown, <Harness />);
  return { edit: (next: Edit) => act(async () => change(next)), seen };
}
/** The same under faked timers, from the first drawing on (`mount` waits on real ones). */
async function previewOnFakeTime(s: Server, first: Edit = {}) {
  vi.useFakeTimers({ toFake: [...FAKED] });
  return preview(s, first, async (page, node) => {
    const root = createRoot(page.host.appendChild(document.createElement('div')));
    page.unmount = () => {
      act(() => root.unmount());
      page.host.remove();
    };
    await act(async () => root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>));
    await pass(50);
  });
}
const sortBy = (...fields: string[]): ViewBody => ({
  ...PLAIN,
  sort: fields.map((f) => ({ field: f, dir: 'asc' as const })),
});

describe('QU05.61 the live preview shows the view as it is edited', () => {
  it('its records with one call, and nothing that writes', async () => {
    const s = server();
    const filter = eq(TITLE, { value: 'a' });
    await preview(s, { body: { ...sortBy(TITLE), filter } });
    expect(rows()).toEqual([`by ${TITLE}1`]);
    expect(s.of('records.list')).toEqual([
      { typeId: TYPE, filter, sort: [{ field: TITLE, dir: 'asc' }], limit: 10 },
    ]);
    // The person may create and import: the preview offers neither.
    expect([...host().querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Title↑',
      'Amount',
    ]);
    expect(host().querySelector('[data-slot="view-totals"]')).toBeNull();
    expect(new Set(s.calls.map((c) => c.name))).toEqual(
      new Set(['config.resolved', 'me.get', 'formulas.plans', 'records.list']),
    );
  });

  it('within one second of the last edit, once for each pause', async () => {
    const s = server();
    const { edit } = await previewOnFakeTime(s);
    expect(s.of('records.list')).toHaveLength(1);
    for (const f of [TITLE, AMOUNT, DUE]) {
      await edit({ body: sortBy(f) });
      await pass(300);
    }
    // Still being edited: the view of before.
    expect(s.of('records.list')).toHaveLength(1);
    expect(rows()).toEqual(['by none1']);
    await pass(700);
    expect(s.of('records.list').map((q) => q.sort?.[0]?.field)).toEqual([undefined, DUE]);
    expect(rows()).toEqual([`by ${DUE}1`]);
    await pass(5_000);
    expect(s.of('records.list')).toHaveLength(2);

    // An edit taken back within the pause asks nothing.
    await edit({ body: sortBy(TITLE) });
    await pass(200);
    await edit({ body: sortBy(DUE) });
    await pass(1_000);
    expect(s.of('records.list')).toHaveLength(2);
    // The name is shown and not read.
    await edit({ body: { ...sortBy(DUE), name: { en: 'Due soon' } } });
    await pass(1_000);
    expect(host().querySelector('h1')?.textContent).toBe('Due soon');
    expect(s.of('records.list')).toHaveLength(2);
    expect(s.of('config.resolved')).toHaveLength(1);
  });

  it('drops the late answer of a view that was edited since', async () => {
    const waiting = new Map<string, () => void>();
    const s = server({
      'records.list': (q) =>
        new Promise((done) => {
          const by = q.sort?.[0]?.field ?? 'none';
          waiting.set(by, () => done({ rows: [row(1, `by ${by}`)], nextCursor: null }));
        }),
    });
    const { edit, seen } = await preview(s, { body: sortBy(TITLE) });
    expect(notes()).toEqual([t('views:preview.loading')]);
    await edit({ body: sortBy(DUE) });
    await settle(100);
    expect([...waiting.keys()]).toEqual([TITLE, DUE]);
    await act(async () => waiting.get(DUE)?.());
    await settle();
    expect(rows()).toEqual([`by ${DUE}1`]);
    await act(async () => waiting.get(TITLE)?.());
    await settle();
    expect(rows()).toEqual([`by ${DUE}1`]);
    expect([...seen]).toEqual([`by ${DUE}1`]);
  });

  it('keeps the last whole view while a line is unfinished or a part is not valid', async () => {
    const s = server();
    const { edit } = await preview(s, { body: sortBy(TITLE) });
    await edit({ body: sortBy(DUE), ready: false });
    await settle(100);
    expect(notes()).toEqual([t('views:preview.waiting')]);
    expect(rows()).toEqual([`by ${TITLE}1`]);
    expect(s.of('records.list')).toHaveLength(1);
    await edit({ ready: true });
    expect(notes()).toEqual([]);
    await settle(100);
    expect(rows()).toEqual([`by ${DUE}1`]);
    shown?.unmount();

    // A view that is not valid from the start has no preview to keep.
    const other = server();
    await preview(other, { ready: false });
    expect(notes()).toEqual([t('views:preview.waiting')]);
    expect(rows()).toEqual([]);
    expect(other.of('records.list')).toEqual([]);
  });

  it('reads the configuration again when the draft is another one, and the records not', async () => {
    const s = server();
    const { edit } = await preview(s);
    await edit({ rev: 2 });
    await settle();
    expect(s.of('config.resolved')).toHaveLength(2);
    expect(s.of('records.list')).toHaveLength(1);
    expect(rows()).toHaveLength(1);
    // The answer for an older draft comes too late.
    const late: ((value: unknown) => void)[] = [];
    s.answers['config.resolved'] = () => new Promise((done) => late.push(done));
    await edit({ rev: 3 });
    await edit({ rev: 4 });
    expect(late).toHaveLength(2);
    await act(async () => late[0]?.({ version: 1, config: { recordTypes: [], pages: [] } }));
    await settle();
    expect(refused()).toEqual([]);
    expect(rows()).toHaveLength(1);
    s.answers['config.resolved'] = () => Promise.reject(refusal('INTERNAL'));
    await edit({ rev: 5 });
    await settle();
    expect(refused()).toEqual([t('views:preview.failed')]);
    expect(rows()).toEqual([]);
  });

  it('asks for the configuration again when the person says so, and keeps the focus', async () => {
    const s = server();
    const { 'config.resolved': resolved } = s.answers;
    s.answers['config.resolved'] = () => Promise.reject(refusal('SERVICE_UNAVAILABLE'));
    await preview(s);
    expect(refused()).toEqual([t('views:preview.failed')]);
    const again = () =>
      [...host().querySelectorAll('button')].find(
        (b) => b.textContent === t('builder:condition.tryAgain'),
      );
    again()?.focus();
    await click(again());
    await settle();
    // Refused once more: it is said again, and nothing asks by itself.
    expect(refused()).toEqual([t('views:preview.failed')]);
    expect(s.of('config.resolved')).toHaveLength(2);
    expect(host().querySelector('h4')).toBe(document.activeElement);
    if (resolved) s.answers['config.resolved'] = resolved;
    await click(again());
    await settle();
    expect(again()).toBeUndefined();
    expect(refused()).toEqual([]);
    expect(rows()).toEqual(['by none1']);
    expect(host().querySelector('h4')).toBe(document.activeElement);
  });

  it('says that it could not be loaded while the person is not known, and draws it then', async () => {
    const s = server({ 'me.get': () => Promise.reject(refusal('SERVICE_UNAVAILABLE')) });
    await previewOnFakeTime(s);
    expect(refused()).toEqual([t('views:preview.failed')]);
    expect(notes()).toEqual([]);
    s.answers['me.get'] = () => ME;
    await pass(31_000);
    expect(refused()).toEqual([]);
    expect(rows()).toEqual(['by none1']);
  });

  it('shows nothing of the person before to the next one, also from behind a reason', async () => {
    const s = server({ 'records.list': () => ({ rows: [row(1, 'of A')], nextCursor: null }) });
    const { edit, seen } = await previewOnFakeTime(s);
    expect(rows()).toEqual(['of A1']);
    await edit({ body: { ...PLAIN, columns: [id(99)] } });
    await pass(1_000);
    expect(refused()).toEqual([t('views:preview.field')]);
    s.answers['me.get'] = () => ({ ...ME, user: { ...ME.user, id: id(77) } });
    s.answers['records.list'] = () => ({ rows: [row(2, 'of B')], nextCursor: null });
    seen.clear();
    await edit({ body: PLAIN });
    await pass(1_000);
    expect(rows()).toEqual(['of B2']);
    expect([...seen]).toEqual(['of B2']);
  });

  it('sorts by the view again after an edit, not by the column that was clicked', async () => {
    const s = server();
    const { edit } = await preview(s, { body: sortBy(TITLE) });
    const clickAmount = async () => {
      const head = [...host().querySelectorAll('th button')];
      await click(head.find((b) => b.textContent === 'Amount'));
      await settle();
      expect(rows()).toEqual([`by ${AMOUNT}1`]);
    };
    await clickAmount();
    await edit({ body: sortBy(DUE) });
    await settle(100);
    expect(rows()).toEqual([`by ${DUE}1`]);
    // A view whose records are still known is there at once: not with the clicked sort either.
    await clickAmount();
    await edit({ body: sortBy(TITLE) });
    await settle(100);
    expect(rows()).toEqual([`by ${TITLE}1`]);
  });

  it('its totals, with both groupings, names in one call and a line for each currency', async () => {
    const [ANNA, ONE, TWO] = [id(81), id(91), id(92)];
    const euro = (amount: number) => ({ currency: 'EUR', amount });
    const s = server({
      'records.totals': () => ({
        groups: [
          { key: '2026-12-01', key2: ONE, values: [2, [euro(1250)], 1.5] },
          {
            key: '2026-12-01',
            key2: TWO,
            values: [1, [euro(100), { currency: 'USD', amount: 250 }], 0],
          },
          { key: null, key2: null, values: [4, [], null] },
        ],
        truncated: false,
      }),
      'records.labels': () => ({ [ONE]: 'Acme', [TWO]: 'Globex' }),
      'people.list': () => ({
        people: [
          { id: ANNA, name: 'Anna' },
          { id: id(83), name: '' },
        ],
      }),
    });
    const measures: ViewBody['measures'] = [
      { fn: 'count' },
      { fn: 'sum', field: PRICE },
      { fn: 'avg', field: AMOUNT },
    ];
    const body: ViewBody = {
      ...PLAIN,
      groupBy: { field: DUE, period: 'month' },
      thenBy: { field: CUSTOMER },
      measures,
    };
    const { edit } = await preview(s, { body });
    expect(s.of('records.totals')).toEqual([
      { typeId: TYPE, groupBy: body.groupBy, thenBy: body.thenBy, measures },
    ]);
    expect(table()).toEqual([
      ['Due (Month)', 'Customer', 'Number of records', 'Sum: Price', 'Average: Amount'],
      ['Dec 1, 2026', 'Acme', '2', '€12.50', '1.5'],
      ['Dec 1, 2026', 'Globex', '1', '€1.00 | $2.50', '0'],
      ['—', '—', '4', '—', '—'],
    ]);
    expect(s.of('records.labels')).toHaveLength(1);
    expect(rows()).toHaveLength(1);

    // People, with one call too; one the lookup leaves out has left.
    s.answers['records.totals'] = () => ({
      groups: [
        { key: ANNA, values: [2] },
        { key: id(82), values: [1] },
        { key: id(83), values: [3] },
      ],
      truncated: false,
    });
    await edit({ body: { ...PLAIN, groupBy: { field: 'ownerId' }, measures: [{ fn: 'count' }] } });
    await settle(100);
    expect(table()).toEqual([
      ['Owner', 'Number of records'],
      ['Anna', '2'],
      [t('records:user.unknown'), '1'],
      [t('records:user.unnamed'), '3'],
    ]);
    expect(s.of('people.list')).toHaveLength(1);
  });

  it('shows the first 50 groups and says so', async () => {
    const s = server({
      'records.totals': () => ({
        groups: Array.from({ length: 51 }, (_, i) => ({ key: `key ${i}`, values: [i] })),
        truncated: false,
      }),
    });
    const by = (f: string): ViewBody => ({
      ...PLAIN,
      groupBy: { field: f },
      measures: [{ fn: 'count' }],
    });
    const { edit } = await preview(s, { body: by(ENTITY) });
    expect(table()).toHaveLength(51);
    // A company has no name on screen yet, and its id is never shown: the count says which it is.
    expect(table()[50]).toEqual(['—', '49']);
    const more = () => host().textContent?.includes(t('views:preview.moreGroups', { count: 50 }));
    expect(more()).toBe(true);

    s.answers['records.totals'] = () => ({
      groups: [{ key: 'won', values: [1] }],
      truncated: false,
    });
    await edit({ body: by(STAGE) });
    await settle(100);
    expect(table()).toEqual([
      ['Stage', 'Number of records'],
      ['Won', '1'],
    ]);
    expect(more()).toBe(false);
  });

  it('a field type this build does not know breaks neither the records nor the totals', async () => {
    const s = server({
      'records.totals': () => ({ groups: [{ key: 'odd one', values: [1] }], truncated: false }),
    });
    const resolved = s.answers['config.resolved'] as Answer;
    s.answers['config.resolved'] = (q) => {
      const answer = JSON.stringify(resolved(q));
      expect(answer).toContain('"legalEntity"');
      return JSON.parse(answer.replace('"legalEntity"', '"fromTomorrow"'));
    };
    await preview(s, {
      body: {
        ...PLAIN,
        columns: [TITLE, ENTITY],
        groupBy: { field: ENTITY },
        measures: [{ fn: 'count' }],
      },
    });
    expect(rows()).toHaveLength(1);
    expect(table()[1]).toEqual(['odd one', '1']);
  });

  it('says when the count stopped, and that there is nothing to total', async () => {
    const s = server({
      'records.totals': () => ({
        groups: [{ key: null, values: [10_000] }],
        truncated: false,
        capped: true,
      }),
    });
    const { edit } = await preview(s, { body: { ...PLAIN, measures: [{ fn: 'count' }] } });
    expect(table()).toEqual([['Number of records'], ['10,000+']]);
    s.answers['records.totals'] = () => ({ groups: [], truncated: false });
    await edit({ body: { ...PLAIN, groupBy: { field: STAGE }, measures: [{ fn: 'count' }] } });
    await settle(100);
    expect(table()[1]).toEqual([t('records:chart.noData')]);
  });

  it('without a preview client says so; without records too', async () => {
    await preview(null);
    expect(notes()).toEqual([t('views:preview.none')]);
    shown?.unmount();
    await preview(server({ 'records.list': () => ({ rows: [], nextCursor: null }) }));
    expect(host().querySelector('[data-slot="list-empty"]')?.textContent).toBe(
      t('records:list.noMatches'),
    );
  });

  it('says that a page parameter of the filter is empty here', async () => {
    const { edit } = await preview(server(), {
      body: { ...PLAIN, filter: eq(TITLE, { var: 'page.title' }) },
    });
    const said = () => host().querySelector('[data-slot="view-preview-param"]')?.textContent;
    expect(said()).toBe(t('views:preview.pageParam'));
    await edit({ body: PLAIN });
    await settle(100);
    expect(rows()).toHaveLength(1);
    expect(said()).toBeUndefined();
  });
});

describe('QU05.62 a refused view shows why and no records', () => {
  const REFUSALS: [string, () => unknown][] = [
    ['fieldNotReady', () => issue('field_not_ready')],
    ['unknownField', () => issue('unknown_field')],
    ['filter', () => issue('invalid_operand', 'filter')],
    ['queryLimit', () => refusal('QUERY_LIMIT', { code: 'FILTER_NOT_INDEXED', typeId: TYPE })],
    ['forbidden', () => refusal('FORBIDDEN')],
    ['other', () => refusal('INTERNAL_SERVER_ERROR')],
  ];
  const fail = (error: () => unknown): Answer => {
    return () => Promise.reject(error());
  };

  it.each(REFUSALS)('the records are refused: %s', async (key, error) => {
    const { seen } = await preview(server({ 'records.list': fail(error) }));
    expect(refused()).toEqual([t(`views:preview.refused.${key}`)]);
    expect(refused()[0]).not.toContain('preview.refused');
    expect(host().querySelector('[data-slot="list-block"]')).toBeNull();
    expect([...seen]).toEqual([]);
  });

  it.each(REFUSALS)('the totals are refused, the records are not: %s', async (key, error) => {
    const { seen } = await preview(server({ 'records.totals': fail(error) }), {
      body: { ...PLAIN, groupBy: { field: STAGE }, measures: [{ fn: 'count' }] },
    });
    expect(refused()).toEqual([t(`views:preview.refused.${key}`)]);
    expect(host().querySelector('[data-slot="view-totals"]')).toBeNull();
    expect([...seen]).toEqual([]);
  });

  it('a filter that is too large is one that does not fit', async () => {
    // The runtime itself refuses it for the totals; the server for the records.
    const args = Array.from({ length: 199 }, (_, i) => ({
      op: 'eq',
      left: { field: TITLE },
      right: { value: `v${i}` },
    }));
    const s = server({ 'records.list': fail(() => issue('too_complex', 'filter')) });
    const root = { op: 'and', args };
    await preview(s, {
      body: {
        ...PLAIN,
        filter: { v: 1, root } as unknown as ViewBody['filter'],
        measures: [{ fn: 'count' }],
      },
    });
    expect(refused()).toEqual([t('views:preview.refused.filter')]);
    expect(rows()).toEqual([]);
  });

  /** A server that knows `AGE` is calculated when it is read, as the real one. */
  function calculated() {
    const guard = (then: Answer): Answer => {
      return (q) => {
        const named = JSON.stringify([q.sort, q.filter, q.groupBy, q.measures]).includes(AGE);
        return named ? Promise.reject(issue('unknown_field')) : then(q);
      };
    };
    const computed = { [AGE]: { mode: 'read', plan: {} } };
    const s = server({
      'formulas.plans': () => ({
        types: { [TYPE]: { computed, defaults: {}, rules: [], showWhen: {} } },
      }),
    });
    for (const name of ['records.list', 'records.totals']) {
      s.answers[name] = guard(s.answers[name] as Answer);
    }
    return s;
  }

  it.each<[string, Partial<ViewBody>]>([
    ['sort', { sort: [{ field: AGE, dir: 'asc' }] }],
    ['filter', { filter: eq(AGE, { value: 1 }) }],
    ['grouping', { groupBy: { field: AGE }, measures: [{ fn: 'count' }] }],
    ['measure', { measures: [{ fn: 'sum', field: AGE }] }],
  ])(
    'a %s on a field calculated when it is read: the reason and never a record',
    async (_p, more) => {
      const s = calculated();
      const { edit, seen } = await preview(s, { body: { ...PLAIN, ...more } });
      expect(refused()).toEqual([t('views:preview.refused.unknownField')]);
      expect([...seen]).toEqual([]);
      // The list block alone would have asked once more, without that part.
      expect(s.of('records.list')).toHaveLength(1);
      // The field may be a column.
      await edit({ body: { ...PLAIN, columns: [TITLE, AGE] } });
      await settle(100);
      expect(refused()).toEqual([]);
      expect(rows()).toHaveLength(1);
    },
  );

  it('a sort the list still leaves out after a publish: never the records without it', async () => {
    const s = calculated();
    const { edit, seen } = await previewOnFakeTime(s, { body: sortBy(TITLE) });
    seen.clear();
    // Published in another window: the field is stored from now on, and the server sorts by it.
    s.answers['records.list'] = (q) => ({
      rows: [row(1, `by ${q.sort?.[0]?.field ?? 'none'}`)],
      nextCursor: null,
    });
    s.answers['formulas.plans'] = () => ({ types: {} });
    s.answers['me.get'] = () => ({ ...ME, configVersion: 2 });
    await edit({ body: sortBy(AGE) });
    await pass(1_000);
    expect(refused()).toEqual([t('views:preview.refused.unknownField')]);
    expect([...seen]).toEqual([]);
    // The runtime hears of the new version with its next `me.get`.
    await pass(31_000);
    expect(refused()).toEqual([]);
    expect([...seen]).toEqual([`by ${AGE}1`]);
  });

  it('a publish in this window: everything is read anew, and the view is drawn as it is', async () => {
    const s = calculated();
    const { edit, seen } = await previewOnFakeTime(s, { body: sortBy(TITLE) });
    const resolved = s.answers['config.resolved'] as Answer;
    s.answers['config.resolved'] = (q) => ({ ...(resolved(q) as object), version: 2 });
    s.answers['records.list'] = (q) => ({
      rows: [row(1, `by ${q.sort?.[0]?.field ?? 'none'}`)],
      nextCursor: null,
    });
    s.answers['formulas.plans'] = () => ({ types: {} });
    s.answers['me.get'] = () => ({ ...ME, configVersion: 2 });
    await edit({ rev: 0 });
    await pass(100);
    seen.clear();
    await edit({ body: sortBy(AGE) });
    await pass(1_000);
    expect(refused()).toEqual([]);
    expect([...seen]).toEqual([`by ${AGE}1`]);
  });

  it.each<[string, Partial<ViewBody>, string]>([
    ['the record type is not there', { typeId: COMPANY }, 'type'],
    ['a column is not there', { columns: [TITLE, id(99)] }, 'field'],
    ['the field of the sort is not there', { sort: [{ field: id(99), dir: 'asc' }] }, 'field'],
  ])('%s: nothing is asked', async (_case, more, key) => {
    const s = server();
    await preview(s, { body: { ...PLAIN, ...more } });
    expect(refused()).toEqual([t(`views:preview.${key}`)]);
    expect(rows()).toEqual([]);
    expect(s.of('records.list')).toEqual([]);
  });

  it('a field only the draft has: the reason, not records without that part', async () => {
    const s = server();
    const resolved = s.answers['config.resolved'] as Answer;
    s.answers['config.resolved'] = (q) => {
      const out = structuredClone(resolved(q)) as {
        config: { recordTypes: { fields: { id: string; unpublished?: true }[] }[] };
      };
      for (const type of out.config.recordTypes) {
        for (const f of type.fields) if (f.id === DUE) f.unpublished = true;
      }
      return out;
    };
    const filter = eq(DUE, { value: '2030-01-01' });
    const { edit } = await preview(s, { body: { ...PLAIN, filter } });
    expect(refused()).toEqual([t('views:preview.field')]);
    expect(s.of('records.list')).toEqual([]);
    await edit({ body: PLAIN });
    await settle(100);
    expect(rows()).toHaveLength(1);
  });

  it('asks again by itself while a field is being calculated, and keeps the reason', async () => {
    let ready = false;
    let release: (() => void) | undefined;
    const s = server({
      'records.list': () =>
        ready
          ? new Promise((done) => {
              release = () => done({ rows: [row(1, 'ready')], nextCursor: null });
            })
          : Promise.reject(issue('field_not_ready')),
    });
    await previewOnFakeTime(s);
    const why = [t('views:preview.refused.fieldNotReady')];
    expect(refused()).toEqual(why);
    const before = s.of('records.list').length;
    ready = true;
    await pass(5_100);
    expect(s.of('records.list')).toHaveLength(before + 1);
    expect(refused()).toEqual(why);
    await act(async () => release?.());
    await pass(10);
    expect(refused()).toEqual([]);
    expect(rows()).toEqual(['ready1']);
  });

  it('records that were shown go when a later read of them is refused', async () => {
    const s = server();
    await previewOnFakeTime(s);
    expect(rows()).toHaveLength(1);
    s.answers['records.list'] = fail(() => refusal('FORBIDDEN'));
    await pass(31_000);
    expect(refused()).toEqual([t('views:preview.refused.forbidden')]);
    expect(rows()).toEqual([]);
  });
});

describe('the preview in the editor', () => {
  const part = (name: string) => host().querySelector(`[data-part="${name}"]`) as HTMLElement;
  const press = async (key: string, root: ParentNode = host()) => {
    const found = [...root.querySelectorAll('button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent) === t(key),
    );
    expect(found, key).toBeDefined();
    await click(found);
    await settle();
  };
  /** The pause after an edit, and the answer. */
  const follow = () => settle(90);

  it.each(['en', 'ar-XB'])('QU05.61 and .62 follow the edits of the person in %s', async (lang) => {
    if (lang !== 'en') {
      const catalog = JSON.parse(readFileSync(`packages/i18n/locales/${lang}.json`, 'utf8'));
      for (const [ns, texts] of Object.entries(catalog)) {
        i18n.addResourceBundle(lang, ns, texts as object, true, true);
      }
    }
    await i18n.changeLanguage(lang);
    const layer = layerOf(PLAIN);
    const state: DraftState = {
      open: false,
      baseVersion: 1,
      rev: 0,
      doc: { schemaVersion: 2, objects: [] },
      layers: [layer],
      issues: [],
      grants: allGrants(),
    };
    const writes: DraftOp[][] = [];
    const source: DraftSource = {
      load: async () => structuredClone(state),
      apply: async (_now, ops) => {
        writes.push(ops);
        const base = { schemaVersion: 2 as const, objects: [] };
        const doc = applyOps({ owner: 'tenant', layers: [layer], base, doc: state.doc }, ops);
        return { ...structuredClone(state), open: true, rev: state.rev + 1, doc };
      },
      discard: async () => state,
      publish: async () => undefined,
    };
    const s = server();
    shown = mount();
    await shown.render(
      <Builder
        api={{ me: { get: async () => ME }, builder: {} } as unknown as BuilderApi}
        registry={registry}
        source={source}
        previewApi={s.api}
      />,
    );
    await settle();
    await press('builder:sections.views');
    await vi.waitFor(async () => {
      await settle();
      expect(host().querySelector('[data-view-key="x_open"]')).not.toBeNull();
    });
    await click(host().querySelector('[data-view-key="x_open"]'));
    await settle();
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain('by none');
    const box = host().querySelector('[data-slot="view-preview"]') as HTMLElement;
    expect(box.querySelector('h4')?.textContent).toBe(t('views:preview.title'));

    // A sort and a measure: the preview follows, nothing is saved.
    await press('builder:forms.add', part('sort'));
    await follow();
    expect(rows()[0]).toContain(`by ${TITLE}`);
    await press('builder:forms.add', part('measures'));
    await follow();
    expect(table()).toEqual([[t('views:count')], [(3).toLocaleString(lang)]]);
    // Every box that scrolls has a name and is reached by the keyboard.
    const regions = [...box.querySelectorAll('section[tabindex="0"]')];
    expect(regions).toHaveLength(2);
    for (const region of regions) {
      const by = region.getAttribute('aria-labelledby');
      const name =
        region.getAttribute('aria-label') ?? document.getElementById(by ?? '')?.textContent;
      expect(name).toBeTruthy();
    }

    // A line of the filter is only begun: the last whole view stays.
    const asked = s.of('records.list').length;
    await press('records:list.editor.addRule');
    await follow();
    expect(notes()).toContain(t('views:preview.waiting'));
    expect(rows()[0]).toContain(`by ${TITLE}`);
    expect(s.of('records.list')).toHaveLength(asked);
    await press('views:cancel');
    expect(notes()).not.toContain(t('views:preview.waiting'));

    // A part that is not valid: the same.
    const name = box.parentElement?.querySelector('[data-slot="localized-row"] input');
    await setValue(name, '');
    await follow();
    expect(notes()).toContain(t('views:preview.waiting'));
    expect(rows()).toHaveLength(1);
    await press('views:cancel');
    expect(notes()).not.toContain(t('views:preview.waiting'));

    // The server refuses the next edit.
    s.answers['records.list'] = () => Promise.reject(issue('unknown_field'));
    await press('builder:forms.add', part('sort'));
    await setValue([...part('sort').querySelectorAll('select')].at(-1), 'desc');
    await follow();
    expect(refused()).toEqual([t('views:preview.refused.unknownField')]);
    expect(rows()).toEqual([]);

    const reads = /^(config\.resolved|me\.get|formulas\.plans|records\.(list|totals))$/;
    expect(s.calls.map((c) => c.name).filter((name) => !reads.test(name))).toEqual([]);
    expect(writes).toEqual([]);
  });
});
