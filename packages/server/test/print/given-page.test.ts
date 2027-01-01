// `buildPrint` with a page that is given (the paper form of a screen): a report page the server
// made for one build, in no configuration, printed as one person may see it. `admin` sees every
// field; `limited`'s role hides the deal's AMOUNT. The page's blocks print whatever report
// features the tenant has, because the caller has checked the right to export; a page by id is
// built as before and does not know the screen's two blocks.
import type { BlockNode, ResolvedPage } from '@erp/config';
import { newId } from '@erp/db/id';
import { QueryLimitError } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type BuildPrintInput, buildPrint, PrintDeadlineError } from '../../src/print/index.ts';
import {
  AMOUNT,
  block,
  DEAL,
  exportWorkspace,
  MARK,
  NAME,
  reportPage,
  STAGE,
  setFeatures,
  spyStore,
  totalsCalls,
} from '../reports/support.ts';
import { accessOf, type PrintWorkspace } from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const mine = {
  v: 1,
  root: { op: 'startsWith', left: { field: NAME }, right: { value: MARK } },
};

/** A figure over the suite's deals. */
const figure = (measure: object, more: object = {}) =>
  block('screen.figure', { typeId: DEAL, filter: mine, measure, ...more });

/** A page the server made: a text, two figures and a table; in no configuration. */
const givenPage = (): ResolvedPage => ({
  id: newId(),
  key: 'given',
  title: { en: 'Shared screen', ar: 'شاشة' },
  params: [],
  vars: [],
  root: block('stack', {}, [
    block('screen.text', { text: { en: '# Quarter\n\nRead [the plan](https://example.com/x).' } }),
    figure({ fn: 'count' }, { label: { en: 'Open deals' } }),
    figure({ fn: 'sum', field: AMOUNT }, { label: { en: 'Pipeline' } }),
    block('report.table', {
      typeId: DEAL,
      title: { en: 'By stage' },
      filter: mine,
      groupBy: { field: STAGE },
      measures: [
        { key: 'n', fn: 'count' },
        { key: 'total', fn: 'sum', field: AMOUNT },
      ],
    }),
  ]),
});

/** A stored report page with a list of the suite's deals. */
const LISTED = newId();
/** A stored report page that names one of the screen's blocks. */
const STORED = newId();

let ws: PrintWorkspace;
type As = Awaited<ReturnType<typeof accessOf>>;
let admin: As;
let limited: As;

const NOW = new Date('2026-03-05T10:00:00.000Z');
const build = (as: As, input: Partial<BuildPrintInput>) =>
  buildPrint({
    access: as.access,
    store: as.store,
    db: ws.db,
    tenantId: ws.tenantId,
    lang: 'en',
    timeZone: 'UTC',
    root: 'report',
    now: NOW,
    ...input,
  });

/** The amounts of the two deals and their total, in minor units and as printed. */
const AMOUNTS = ['123456', '654321', '777777', '1,234.56', '6,543.21', '7,777.77'];

beforeAll(async () => {
  ws = await exportWorkspace([
    reportPage(STORED, 'x_report_stored_screen', 'Stored page', [
      block('report.table', {
        typeId: DEAL,
        title: { en: 'By stage' },
        filter: mine,
        groupBy: { field: STAGE },
        measures: [{ key: 'n', fn: 'count' }],
      }),
      figure({ fn: 'count' }, { label: { en: 'Open deals' } }),
    ]),
    reportPage(LISTED, 'x_report_listed', 'Listed page', [
      block('report.list', {
        typeId: DEAL,
        title: { en: 'Every deal' },
        filter: mine,
        columns: [NAME, STAGE],
      }),
    ]),
  ]);
  admin = await accessOf(ws, ws.members.admin.userId);
  limited = await accessOf(ws, ws.members.limited.userId);
  for (const [name, stage, amount] of [
    ['Alpha', 'lead', 123456],
    ['Beta', 'won', 654321],
  ] as const) {
    await admin.store.create(DEAL, {
      values: {
        [NAME]: `${MARK} ${name}`,
        [STAGE]: stage,
        [AMOUNT]: { amount, currency: 'EUR' },
      },
    });
  }
}, 240_000);

afterEach(() => vi.restoreAllMocks());

describe('a given page', () => {
  it('in no configuration prints a table, a figure and a text for admin', async () => {
    const page = givenPage();
    expect(admin.access.config.pages.some((p) => p.id === page.id)).toBe(false);
    const built = await build(admin, { page });
    const html = built.document?.html ?? '';
    expect(built.title).toBe('Shared screen');
    expect(html).toContain('Quarter');
    expect(html).toContain('Read the plan.');
    expect(html).not.toContain('example.com');
    expect(built.parts.body).toMatchObject({
      children: [
        { kind: 'stack' },
        { children: [{ rows: [{ label: 'Open deals', value: '2', strong: true }] }] },
        { children: [{ rows: [{ label: 'Pipeline', value: '€7,777.77', strong: true }] }] },
        { kind: 'stack' },
      ],
    });
    expect(html).toContain('By stage');
    expect(html).toContain('€1,234.56');
    expect(html).toContain('€6,543.21');
    expect(built.notices).toEqual([]);
    expect(built.hiddenFieldIds).toEqual([]);
  });

  it('prints the amount empty for a role that never sees it, and the document holds none', async () => {
    const built = await build(limited, { page: givenPage() });
    const html = built.document?.html ?? '';
    expect(built.parts.body).toMatchObject({
      children: [
        {},
        { children: [{ rows: [{ label: 'Open deals', value: '2' }] }] },
        { children: [{ rows: [{ label: 'Pipeline', value: '' }] }] },
        {},
      ],
    });
    expect(html).toContain('By stage');
    const printed = html + JSON.stringify(built.parts.body);
    for (const amount of AMOUNTS) expect(printed, amount).not.toContain(amount);
    expect(built.hiddenFieldIds).toEqual([AMOUNT]);
    // The document does not say that something is hidden.
    expect(built.notices).toEqual([]);
  });

  it('asks the store of the person for exact totals only', async () => {
    const spied = spyStore(admin.store);
    await build(admin, { page: givenPage(), store: spied.store });
    const totals = totalsCalls(spied.calls);
    expect(totals).toHaveLength(3);
    for (const query of totals) expect(query.exactCount).toBe(true);
  });

  it.each(['pdf', 'xlsx'] as const)(
    'as %s is the page without the tab whose feature is off',
    async (format) => {
      // Each table asks something of its own: the same question is asked once.
      const table = (title: string, measure: object = { fn: 'count' }) =>
        block('report.table', {
          typeId: DEAL,
          title: { en: title },
          filter: mine,
          groupBy: { field: STAGE },
          measures: [{ key: 'n', ...measure }],
        });
      const whenSet: BlockNode = {
        ...table('A period is set', { fn: 'avg', field: AMOUNT }),
        visibleWhen: {
          v: 1,
          root: { op: 'not', arg: { op: 'empty', arg: { var: 'vars.from' } } },
        } as never,
      };
      const off = [
        block('report.params', {
          items: [
            {
              kind: 'period',
              label: { en: 'P' },
              fromVar: 'from',
              toVar: 'to',
              initial: 'thisYear',
            },
            { kind: 'user', label: { en: 'Who' }, var: 'who' },
          ],
        }),
        block('report.export', { formats: ['pdf', 'xlsx'], orientation: 'landscape' }),
        table('Switched off', { fn: 'sum', field: AMOUNT }),
        block('kanban', {}),
      ];
      const made = async (feature: string | null) => {
        const list = [
          { id: 'on', label: { en: 'On' } },
          ...(feature === null ? [] : [{ id: 'off', label: { en: 'Off' }, feature }]),
        ];
        const slots = { on: [table('By stage'), whenSet], ...(feature === null ? {} : { off }) };
        const vars = ['from', 'to', 'who'].map((name) => ({ name, initial: null }));
        const root = block('stack', {}, [{ ...block('tabs', { tabs: list }), slots }]);
        const spied = spyStore(admin.store);
        const built = await build(admin, {
          page: { ...givenPage(), vars: vars as never, root },
          store: spied.store,
          format,
        });
        const said = JSON.stringify([built.document?.html, built.sheets]);
        return { built, asked: totalsCalls(spied.calls).length, said };
      };
      const without = await made(null);
      expect(without).toMatchObject({ asked: 1, built: { notices: [] } });
      expect(await made('not.a.feature')).toEqual(without);
      // With the feature all of it is there.
      const on = await made('reports.pages');
      expect(on.asked).toBe(3);
      expect(on.said).toContain('Switched off');
      expect(on.said).toContain('A period is set');
      expect(on.built.parts.settings).toMatchObject({ orientation: 'landscape' });
      expect(on.built.notices).toEqual([{ key: 'reports:notice.leftOut', count: 1 }]);
    },
  );

  it('is the same document for a tenant without reports.pages', async () => {
    const page = givenPage();
    const before = await build(admin, { page });
    await setFeatures(ws.tenantId, { 'reports.pages': false, 'reports.export': false });
    try {
      const without = await accessOf(ws, ws.members.admin.userId);
      const after = await build(without, { page });
      expect(after.document?.html).toBe(before.document?.html);
      expect(after.notices).toEqual(before.notices);
      // The features are really off: a page by id prints no report block for this tenant.
      const stored = await build(
        {
          ...without,
          access: {
            ...without.access,
            config: { ...without.access.config, pages: admin.access.config.pages },
          },
        },
        { pageId: STORED },
      );
      expect(stored.document?.html).not.toContain('By stage');
    } finally {
      await setFeatures(ws.tenantId, { 'reports.pages': true, 'reports.export': true });
    }
  });

  it('throws when both or neither of pageId and page are given, for every root', async () => {
    for (const root of ['report', 'print.document', 'email.document'] as const) {
      await expect(build(admin, { root })).rejects.toThrow(/exactly one of pageId and page/);
      await expect(build(admin, { root, pageId: STORED, page: givenPage() })).rejects.toThrow(
        /exactly one of pageId and page/,
      );
    }
  });

  it('throws with another root than report', async () => {
    for (const root of ['print.document', 'email.document'] as const) {
      await expect(build(admin, { root, page: givenPage() })).rejects.toThrow(
        /with the root report only/,
      );
    }
  });

  it('throws PrintDeadlineError past its deadline', async () => {
    const spied = spyStore(admin.store);
    await expect(
      build(admin, { page: givenPage(), store: spied.store, deadline: Date.now() - 1 }),
    ).rejects.toBeInstanceOf(PrintDeadlineError);
    expect(spied.calls).toEqual([]);
  });

  it('leaves a screen.figure of a page by id out and counts it', async () => {
    const built = await build(admin, { pageId: STORED });
    const html = built.document?.html ?? '';
    expect(html).toContain('By stage');
    expect(html).not.toContain('Open deals');
    expect(built.notices).toEqual([{ key: 'reports:notice.leftOut', count: 1 }]);
    // The same blocks on a given page print, also after the page by id was built.
    const stored = admin.access.config.pages.find((p) => p.id === STORED);
    if (!stored) throw new Error('the stored page is missing');
    const given = await build(admin, { page: stored });
    expect(given.document?.html).toContain('Open deals');
    expect(given.notices).toEqual([]);
  });

  it('counts a block it has no paper form for, and needs no report block', async () => {
    const page = givenPage();
    page.root = block('stack', {}, [
      block('screen.text', { text: { en: 'Only words' } }),
      block('board', { typeId: DEAL }),
    ]);
    const built = await build(admin, { page });
    expect(built.document?.html).toContain('Only words');
    expect(built.notices).toEqual([{ key: 'reports:notice.leftOut', count: 1 }]);
  });

  it("does not change the caller's page object", async () => {
    const page = givenPage();
    const copy = structuredClone(page);
    const freeze = (value: unknown): void => {
      if (typeof value !== 'object' || value === null) return;
      Object.freeze(value);
      for (const v of Object.values(value)) freeze(v);
    };
    freeze(page);
    await build(admin, { page });
    expect(page).toEqual(copy);
  });
});

describe('a read that fails', () => {
  const lost = new Error('connection lost');
  const listed = () => {
    const page = admin.access.config.pages.find((p) => p.id === LISTED);
    if (!page) throw new Error('the stored page is missing');
    return page;
  };

  it('stops a given page with that error, and not the same page by its id', async () => {
    const whole = await build(admin, { page: listed() });
    expect(whole.document?.html).toContain(`${MARK} Alpha`);
    const list = vi.fn(() => Promise.reject(lost));
    const store = { ...admin.store, list };
    await expect(build(admin, { page: listed(), store })).rejects.toBe(lost);
    const stored = await build(admin, { pageId: LISTED, store });
    expect(list).toHaveBeenCalledTimes(2);
    expect(stored.document?.html).toContain('Every deal');
    expect(stored.document?.html).not.toContain(`${MARK} Alpha`);
    expect(stored.notices).toEqual([]);
  });

  it('is no limit: a list the guard stopped is counted on a given page as on one by id', async () => {
    const slow = () => Promise.reject(new QueryLimitError('QUERY_TOO_SLOW', DEAL));
    const store = { ...admin.store, list: slow };
    for (const which of [{ page: listed() }, { pageId: LISTED }]) {
      const built = await build(admin, { ...which, store });
      expect(built.notices).toEqual([{ key: 'reports:notice.tooSlow', count: 1 }]);
    }
  });
});
