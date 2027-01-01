// The head of a page that shows one record (TUI01S20, points 2 to 6), on the CRM template with the
// standard blocks: the record's name as the title, the way back, the status; what stands there when
// there is no name to show; and that the head asks the server for nothing.
import { readdirSync, readFileSync } from 'node:fs';
import { createRegistry, registerStandardBlocks, useAction } from '@erp/blocks';
import {
  type BlockNode,
  parseConfigDoc,
  type ResolvedConfig,
  type ResolvedPage,
  type ResolvedRecordType,
  resolveConfig,
} from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import { act } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { openablePages, PageView, RuntimeShell } from '../../src/index.ts';
import { listPageOf, recordOfPage, statusFieldOf } from '../../src/render/record-head.ts';
import { deferred, type FakeApi, FakeApiError, fakeApi, row } from '../data/helpers.tsx';
import {
  click,
  h1,
  i18n,
  type MountedApp,
  mountApp,
  node,
  page,
  settle,
  testRegistry,
} from './helpers.tsx';

const DIR = 'templates/crm/objects';
const objects = readdirSync(DIR).flatMap(
  (file) => JSON.parse(readFileSync(`${DIR}/${file}`, 'utf8')).objects,
);
type Stored = { id: string; kind: string; key: string; body: { typeId?: string; rules: Rules } };
type Rules = Record<string, { fields?: Record<string, string> }>;
const objectOf = (kind: string, key: string, typeId?: string): Stored =>
  objects.find((o: Stored) => o.kind === kind && o.key === key && o.body.typeId === typeId);
const DEAL = objectOf('record_type', 'deal').id;
const NAME = objectOf('field', 'name', DEAL).id;
const STAGE = objectOf('field', 'stage', DEAL).id;

/** What the server's configuration code gives a viewer; `hidden` fields of a deal are not theirs. */
function configOf(hidden: string[] = []): ResolvedConfig {
  const from = structuredClone(objects) as Stored[];
  const viewer = from.find((o) => o.kind === 'role' && o.key === 'viewer') as Stored;
  const rule = viewer.body.rules[DEAL];
  if (rule) rule.fields = Object.fromEntries(hidden.map((id) => [id, 'hidden']));
  return resolveConfig(
    {
      layers: [
        {
          templateId: '0190f200-0000-7000-8000-000000000001',
          version: 1,
          doc: parseConfigDoc({ schemaVersion: 1, objects: from }),
        },
      ],
      doc: { schemaVersion: 1, objects: [] },
      features: ['core'],
    },
    [viewer.id],
    { id: 'u1' },
  );
}
const crm = configOf();
const pageOf = (key: string, cfg = crm): ResolvedPage => {
  const found = cfg.pages.find((p) => p.key === key);
  if (!found) throw new Error(`no page ${key}`);
  return found;
};

const ID = '0190a2c4-0000-7000-8000-0000000000a1';
const OTHER = '0190a2c4-0000-7000-8000-0000000000a2';
const deal = (values: RecordRow['values'], id = ID, version = 1): RecordRow => ({
  ...row(id, values, version),
  typeId: DEAL,
});
const BIG = deal({ [NAME]: 'Big deal', [STAGE]: 'won' });

const registry = () => {
  const own = createRegistry();
  registerStandardBlocks(own);
  for (const type of ['stack', 'button', 'text']) {
    const def = testRegistry().get(type);
    if (def && !own.get(type)) own.register(def);
  }
  return own;
};

let app: MountedApp | undefined;
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  await i18n.changeLanguage('en');
});

/** The page of a deal in the content area of the shell, as the client draws it. */
async function open(
  rows: RecordRow[] | FakeApi,
  {
    cfg = crm,
    href,
    ownTitle = false,
  }: { cfg?: ResolvedConfig; href?: string; ownTitle?: boolean } = {},
) {
  const fake = Array.isArray(rows) ? fakeApi(rows) : rows;
  app = await mountApp(cfg, href ?? `/p/${pageOf('deal_detail', cfg).id}?item=${ID}`, {
    api: fake.api,
    registry: registry(),
    children: (
      <RuntimeShell
        user={{ name: 'Sam Lee' }}
        toggleLabel="Toggle"
        sidebarTitle="Sidebar"
        sidebarDescription="Sidebar"
        closeLabel="Close"
      >
        <PageView ownTitle={ownTitle} />
      </RuntimeShell>
    ),
  });
  await settle();
  return fake;
}

// The head and the blocks are late chunks, and until they are there the page's own title stands in
// the head. Loaded once here, so that no case depends on how fast a first load is.
beforeAll(async () => {
  await open([BIG]);
  await vi.dynamicImportSettled();
  await settle();
  await app?.unmount();
  app = undefined;
}, 30_000);

const head = () => document.querySelector<HTMLElement>('main [data-slot="page-header"]');
const trail = () =>
  [...(head()?.querySelectorAll('[data-slot="breadcrumb-item"]') ?? [])].map((el) => [
    el.textContent,
    el.querySelector('a')?.getAttribute('href') ?? null,
  ]);
const badge = () => head()?.querySelector('[data-slot="badge"], [data-type="choice"]') ?? null;
const block = () => document.querySelector('[data-slot="detail-block"]');

describe('the record of a page', () => {
  const detail = (typeId: string, recordId?: unknown) => node('detail', { typeId, recordId });
  const params = [
    { name: 'item', type: 'id' as const },
    { name: 'other', type: 'text' as const },
  ];
  const of = (children: BlockNode[], more: Partial<BlockNode> = {}) =>
    page('p', 'P', node('stack', {}, { children, ...more }), { params });

  it('is that of the first detail block, in the order of the tree, that reads a parameter', () => {
    const [item, other] = [{ var: 'page.item' }, { var: 'page.other' }];
    const two = of([node('stack', {}, { children: [detail('a', item)] }), detail('b', other)]);
    expect(recordOfPage(two, { item: ID, other: OTHER })).toEqual({ typeId: 'a', id: ID });
    // Children before the named slots.
    const slots = of([detail('b', other)], { slots: { main: [detail('a', item)] } });
    expect(recordOfPage(slots, { item: ID, other: OTHER })).toEqual({ typeId: 'b', id: OTHER });
    // A block of a fixed record, of the user or of a variable does not make it that record's page.
    const fixed = [{ value: OTHER }, { var: 'user.id' }, { var: 'vars.item' }, { var: 'page.no' }];
    const later = of([...fixed.map((from) => detail('b', from)), detail('b'), detail('a', item)]);
    expect(recordOfPage(later, { item: ID, other: null })).toEqual({ typeId: 'a', id: ID });
  });

  it('is none without such a block or without a value, also when a second block has one', () => {
    const item = { var: 'page.item' };
    expect(recordOfPage(of([node('list', { typeId: 'a' })]), { item: ID })).toBeNull();
    expect(recordOfPage(of([detail('a', item)]), { item: null })).toBeNull();
    const text = of([detail('a', { var: 'page.other' }), detail('b', item)]);
    expect(recordOfPage(text, { item: ID, other: 'no id' })).toBeNull();
  });
});

describe('the head of a record’s page', () => {
  it('has the name as the only h1, the way back above it and the status beside it', async () => {
    const { get } = await open([BIG]);
    expect(h1()).toBe('Big deal');
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(trail()).toEqual([['Deal', `/p/${pageOf('deal_list').id}`]]);
    expect(head()?.querySelector('nav')?.getAttribute('aria-label')).toBe('Breadcrumb');
    expect(badge()?.textContent).toBe('Won');
    // What the word is, for who does not see that it is a status.
    expect(head()?.querySelector('[data-slot="page-badge"] .sr-only')?.textContent).toBe('Stage');
    expect(block()?.getAttribute('data-record-id')).toBe(ID);
    // The block's own read, and no second one.
    expect(get.mock.calls).toEqual([[{ typeId: DEAL, id: ID }]]);
  });

  it('asks for nothing more than the page with its own title does', async () => {
    const calls = async (ownTitle: boolean) => {
      const fake = await open([BIG], { ownTitle });
      const counts = Object.fromEntries(
        Object.entries(fake).flatMap(([k, v]) => ('mock' in v ? [[k, v.mock.calls.length]] : [])),
      );
      const title = h1();
      await app?.unmount();
      app = undefined;
      return { title, counts };
    };
    const plain = await calls(true);
    const named = await calls(false);
    expect([plain.title, named.title]).toEqual(['Deal', 'Big deal']);
    expect(plain.counts.get).toBe(1);
    expect(named.counts).toEqual(plain.counts);
  });

  it('the way back opens the list in the app', async () => {
    await open([BIG]);
    await click(head()?.querySelector('a'));
    expect(app?.navigate.mock.calls).toEqual([[`/p/${pageOf('deal_list').id}`]]);
    expect(h1()).toBe('Deals');
    expect(trail()).toEqual([]);
  });

  it('another record on the same page brings its own name, and no id between them', async () => {
    const fake = fakeApi([BIG, deal({ [NAME]: 'Small deal' }, OTHER)]);
    await open(fake);
    const wait = deferred<RecordRow>();
    fake.get.mockReturnValueOnce(wait.promise);
    await app?.go(`/p/${pageOf('deal_detail').id}?item=${OTHER}`);
    expect(h1()).toBe('Deal');
    expect(badge()).toBeNull();
    wait.resolve(deal({ [NAME]: 'Small deal' }, OTHER));
    await settle();
    expect(h1()).toBe('Small deal');
    // It has no stage.
    expect(badge()).toBeNull();
  });
});

describe('while there is no name to show the page’s own title stands there', () => {
  /** Neither the name, the status nor the id, and still the way back. */
  function expectOwnTitle() {
    expect(h1()).toBe('Deal');
    expect(badge()).toBeNull();
    expect(head()?.textContent).toBe('DealDeal');
    expect(trail()).toEqual([['Deal', `/p/${pageOf('deal_list').id}`]]);
    expect(head()?.outerHTML).not.toContain(ID);
  }

  it('while the record loads', async () => {
    const fake = fakeApi([]);
    const wait = deferred<RecordRow>();
    fake.get.mockReturnValue(wait.promise);
    await open(fake);
    expectOwnTitle();
    wait.resolve(BIG);
    await settle();
    expect(h1()).toBe('Big deal');
    expect(fake.get).toHaveBeenCalledTimes(1);
  });

  it('when the record is not found', async () => {
    await open([]);
    expect(block()?.textContent).toBe(i18n.t('records:detail.notFound'));
    expectOwnTitle();
  });

  it('when it may not be read, also after it was shown', async () => {
    const fake = await open([BIG]);
    expect(h1()).toBe('Big deal');
    await app?.unmount();
    fake.get.mockRejectedValue(new FakeApiError('FORBIDDEN'));
    await open(fake);
    expect(block()?.textContent).toBe(i18n.t('records:detail.loadFailed'));
    expectOwnTitle();
  });

  it('when it may not be read any more, or is gone, while it stands there', async () => {
    for (const answer of [
      async () => Promise.reject(new FakeApiError('FORBIDDEN')),
      async () => Promise.reject(new FakeApiError('NOT_FOUND')),
    ]) {
      const fake = await open([BIG]);
      expect(h1()).toBe('Big deal');
      fake.get.mockImplementation(answer);
      // The block reads it again: back in the tab.
      await act(async () => {
        window.dispatchEvent(new Event('visibilitychange'));
      });
      await settle();
      expect(fake.get).toHaveBeenCalledTimes(2);
      expect(document.body.textContent).not.toContain('Big deal');
      expectOwnTitle();
      await app?.unmount();
      app = undefined;
    }
  });

  it('when the name is hidden from this person, or empty; the status is there all the same', async () => {
    // The server leaves a hidden value out; one that came all the same is not shown either.
    for (const [cfg, values] of [
      [configOf([NAME]), { [STAGE]: 'won' }],
      [configOf([NAME]), { [NAME]: 'Big deal', [STAGE]: 'won' }],
      [crm, { [STAGE]: 'won' }],
      [crm, { [NAME]: '  ', [STAGE]: 'won' }],
    ] as const) {
      await open([deal(values)], { cfg });
      expect(h1()).toBe('Deal');
      expect(document.body.textContent).not.toContain('Big deal');
      expect(badge()?.textContent).toBe('Won');
      await app?.unmount();
      app = undefined;
    }
  });

  it('when the address names no record: the head as it was, without a way back', async () => {
    const { get } = await open([BIG], { href: `/p/${pageOf('deal_detail').id}?item=x` });
    expect(h1()).toBe('Deal');
    expect(trail()).toEqual([]);
    expect(get).not.toHaveBeenCalled();
  });
});

describe('the way back', () => {
  const openable = (cfg: ResolvedConfig) => ({ config: cfg, openable: openablePages(cfg) });
  const typeId = (key: string) => crm.recordTypes.find((t) => t.key === key)?.id as string;

  it('is the one page of the menu that lists this type and nothing else', () => {
    for (const [type, list] of [
      // "Today" shows deals and tasks, the dashboard tasks beside figures of the deals.
      ['deal', 'deal_list'],
      ['task', 'task_list'],
      ['company', 'company_list'],
      ['contact', 'contact_list'],
    ] as const) {
      expect(listPageOf(openable(crm), typeId(type)), type).toBe(pageOf(list).id);
    }
  });

  it('is none when two pages list it, or the only one is not in the menu or does not open', () => {
    const twice = structuredClone(crm);
    const list = pageOf('deal_list');
    twice.pages.push({ ...structuredClone(list), id: OTHER, key: 'mine' });
    const more = twice.navigation[0];
    twice.navigation.push({ ...structuredClone(more as never as object), pageId: OTHER } as never);
    expect(listPageOf(openable(twice), DEAL)).toBeUndefined();
    expect(listPageOf(openable({ ...crm, navigation: [] }), DEAL)).toBeUndefined();
    expect(listPageOf({ config: crm, openable: new Set() }, DEAL)).toBeUndefined();
    const gone = { ...crm, pages: crm.pages.filter((p) => p.id !== list.id) };
    expect(listPageOf(openable(gone), DEAL)).toBeUndefined();
  });

  it('is plain text then, and only above a name', async () => {
    const cfg = structuredClone(crm);
    const list = pageOf('deal_list', cfg);
    list.root = node('text', { text: { en: 'No list' } });
    await open([BIG], { cfg });
    expect(h1()).toBe('Big deal');
    expect(trail()).toEqual([['Deal', null]]);
    await app?.unmount();
    await open([], { cfg });
    expect(h1()).toBe('Deal');
    expect(trail()).toEqual([]);
  });
});

describe('the status', () => {
  const type = (...fields: [key: string, type?: string][]) =>
    ({ fields: fields.map(([key, t = 'choice']) => ({ id: key, key, type: t })) }) as never;
  const keyOf = (t: ResolvedRecordType) => statusFieldOf(t)?.key;

  it('is the choice field "status", "stage" or "state", in this order', () => {
    expect(keyOf(type(['state'], ['stage'], ['status']))).toBe('status');
    expect(keyOf(type(['state'], ['stage'], ['status', 'text']))).toBe('stage');
    expect(keyOf(type(['kind'], ['state']))).toBe('state');
    // A field people made themselves: their keys start with the prefix of a tenant.
    expect(keyOf(type(['x_status']))).toBe('x_status');
    expect(keyOf(type(['status_old'], ['x_my_status'], ['size']))).toBeUndefined();
  });

  it('looks as the list draws it', async () => {
    await open([BIG]);
    // The block below draws it with `FieldValue`, as a cell of the list does.
    const listed = block()?.querySelector(`[data-field="${STAGE}"] [data-type]`) as HTMLElement;
    const drawn = badge() as HTMLElement;
    expect(drawn.textContent).toBe(listed.textContent);
    expect(drawn.dataset.variant).toBe(listed.dataset.variant);
    // Beside the title it may shrink and wrap; everything else is the same.
    const own = ['max-w-full', 'shrink', 'whitespace-normal'];
    const classes = (el: HTMLElement) => [...el.classList].filter((c) => !own.includes(c)).sort();
    expect(classes(drawn)).toEqual(
      classes(listed).filter((c) => c !== 'shrink-0' && c !== 'whitespace-nowrap'),
    );
  });

  it('is not there when it is hidden, or for an option that is gone', async () => {
    await open([BIG], { cfg: configOf([STAGE]) });
    expect(h1()).toBe('Big deal');
    expect(badge()).toBeNull();
    await app?.unmount();
    await open([deal({ [NAME]: 'Big deal', [STAGE]: 'long_gone' })]);
    expect(badge()).toBeNull();
    expect(head()?.textContent).not.toContain('long_gone');
  });
});

it('after a change the head shows the new values without a reload', async () => {
  const fake = fakeApi([BIG]);
  const cfg = structuredClone(crm);
  pageOf('deal_detail', cfg).root.slots?.details?.push(node('x_change'));
  const own = registry();
  own.register({
    type: 'x_change',
    version: 1,
    feature: 'core',
    settings: z.object({}),
    migrate: () => ({}),
    component: async () => ({
      default: function Change() {
        const { updateRecord } = useAction();
        const values = { [NAME]: 'Bigger deal', [STAGE]: 'lost' };
        return (
          <button type="button" onClick={() => void updateRecord(DEAL, ID, 1, values)}>
            Change it
          </button>
        );
      },
    }),
  });
  app = await mountApp(cfg, `/p/${pageOf('deal_detail').id}?item=${ID}`, {
    api: fake.api,
    registry: own,
    children: <PageView />,
  });
  const shown = () => document.querySelector('[data-slot="page-badge"] [data-type]')?.textContent;
  expect([h1(), shown()]).toEqual(['Big deal', 'Won']);
  const saved = deal({ [NAME]: 'Bigger deal', [STAGE]: 'lost' }, ID, 2);
  fake.update.mockResolvedValue(saved);
  fake.get.mockResolvedValue(saved);
  await click([...document.querySelectorAll('button')].find((b) => b.textContent === 'Change it'));
  expect([h1(), shown()]).toEqual(['Bigger deal', 'Lost']);
});

it('a runtime without content of its own, the builder’s preview, keeps the page’s title', async () => {
  const href = `/p/${pageOf('deal_detail').id}?item=${ID}`;
  const fake = fakeApi([BIG]);
  app = await mountApp(crm, href, { api: fake.api, registry: registry() });
  expect(block()?.textContent).toContain('Big deal');
  expect(h1()).toBe('Deal');
  expect(document.querySelector('[data-slot="breadcrumb"], [data-slot="page-badge"]')).toBeNull();
});

it('a drawer and a window keep the title of their page, and so does the page under them', async () => {
  const [list, detail] = [pageOf('deal_list').id, pageOf('deal_detail').id];
  for (const part of ['drawer', 'modal']) {
    await open([BIG], { href: `/p/${list}?${part}=${detail}&${part}.item=${ID}` });
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.querySelector('h2')?.textContent).toBe('Deal');
    expect(dialog?.querySelector('[data-slot="detail-block"]')?.textContent).toContain('Big deal');
    expect(dialog?.querySelector('[data-slot="breadcrumb"]')).toBeNull();
    expect(h1()).toBe('Deals');
    await app?.unmount();
    app = undefined;
  }
});

it('right to left: the texts of that language, and the name in its own direction', async () => {
  const cfg = structuredClone(crm);
  pageOf('deal_detail', cfg).title['ar-XB'] = 'صفقة';
  const stage = cfg.recordTypes.find((t) => t.id === DEAL)?.fields.find((f) => f.id === STAGE);
  for (const option of stage?.options ?? []) option.label['ar-XB'] = `[${option.id}]`;
  await i18n.changeLanguage('ar-XB');
  await open([deal({ [NAME]: 'Acme Ltd.', [STAGE]: 'won' })], { cfg });
  expect(document.querySelector('h1 > bdi')?.textContent).toBe('Acme Ltd.');
  expect(trail()[0]?.[0]).toBe('صفقة');
  expect(badge()?.textContent).toBe('[won]');
});

it('a very long name is there whole, may break anywhere, and the badge stays after it', async () => {
  const long = `${'Verylongword'.repeat(30)} and a few words more`;
  await open([deal({ [NAME]: long, [STAGE]: 'won' })]);
  expect(h1()).toBe(long);
  const classes = document.querySelector('h1')?.className.split(' ');
  expect(classes).toEqual(expect.arrayContaining(['min-w-0', 'max-w-full', 'wrap-break-word']));
  expect(document.querySelector('h1')?.nextElementSibling?.getAttribute('data-slot')).toBe(
    'page-badge',
  );
});
