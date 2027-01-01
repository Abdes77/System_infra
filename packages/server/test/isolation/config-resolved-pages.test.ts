// K1, the pages of `config.resolved` name no hidden field (step TS10AS15; configuration.md §5.9,
// §5.8; FINDINGS 2026-12-18, found in T07D's review). On the CRM workspace the limited role reads
// deals without their amount (a field rule) and may not read companies at all (the record type's
// access). A page of the tenant names the amount and company fields in every place a page can
// name a field: list columns (a related-record path too), sort and filter, form sections
// (nested), starting values, a board, a display condition, an action's values, a block two
// levels down in a slot, and by its key in a formula and in a segment of a text. Through the API, the limited member's answer holds none of those ids,
// nor their keys, anywhere in its pages (the template's own pages included), from the first
// answer and from the cached one; what the member may read is kept. The admin, who may read
// them, gets the page as stored (the control).
// The same page in a draft (configuration.md §8.3): a preview names no field the published policy
// hides from the previewer, though the draft opens every field and type to their role; it does
// name the fields only the draft has, which it draws marked and empty.
// The template's deals board (TS10AS20): its optional sum names the amount, which goes alone, so
// the viewer keeps the board and its navigation item, without the amount, in a preview too.
// A report page and print lines (TUI10S03): what is made of the hidden amount (the calculated
// column over the measure, the sort by it, the total of the column) goes with it, headings and
// keys included, and a block that lost its whole needed list goes.
// A calendar, a list, a detail view and a form whose every source, column or section names the
// amount (TUI10S06a) go too: at the root with the page and its menu entry, else alone.
// A page of which the amount, or a block of the admins, left only layout (TUI10S06b) is not there, nor
// a button to it: its id, key, title, menu label and the button's label are nowhere in the answer.
// A tab whose label names the amount goes with the blocks of its slot, and a print button with its
// template of the admins (TUI10S06d): no id, label or word of either is in the answer.
import './faults.ts';
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, ROLE_PREVIEW_FEATURE } from '../../src/context.ts';
import { testApp } from '../../src/testing.ts';
import { type GrantWorkspace, grantWorkspace, type View } from '../permissions/support.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { callAs } from './api.ts';

const app = testApp();
let ws: Workspace;

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const INDUSTRY = objectOf('field', 'industry', COMPANY).id;
const CLOSE = objectOf('field', 'expected_close', DEAL).id;
const DEAL_COMPANY = objectOf('field', 'company', DEAL).id;
/** Hidden from the limited role: by its field rule, and by the record type's access. */
const HIDDEN = [
  {
    how: "a field rule (the deal's amount)",
    id: AMOUNT,
    key: 'amount',
    formula: 'amount * 2',
  },
  {
    how: "the record type's access (a company's industry)",
    id: INDUSTRY,
    key: 'industry',
    formula: '{= industry }',
  },
] as const;

const PAGE = newId();
const N = {
  root: newId(),
  list: newId(),
  companies: newId(),
  filtered: newId(),
  form: newId(),
  board: newId(),
  shown: newId(),
  value: newId(),
  segment: newId(),
  button: newId(),
  tabs: newId(),
  inner: newId(),
  deep: newId(),
};

interface Node {
  id: string;
  type: string;
  v: number;
  settings: Record<string, unknown>;
  on?: Record<string, unknown>;
  visibleWhen?: unknown;
  children?: Node[];
  slots?: Record<string, Node[]>;
}
interface Page {
  id: string;
  key: string;
  vars: unknown[];
  root: Node;
}
interface Resolved {
  pages: Page[];
  recordTypes: { id: string; fields: { id: string; key: string; unpublished?: boolean }[] }[];
  navigation: unknown[];
}

const text = (en: string) => ({ en });
const gt = (field: string) => ({
  v: 1,
  root: { op: 'gt', left: { field }, right: { value: 0 } },
});
const node = (id: string, type: string, settings: Record<string, unknown>, more = {}): Node => ({
  id,
  type,
  v: 1,
  settings,
  ...more,
});

/**
 * The page as stored, naming the hidden fields `a` (the amount) and `i` (the industry), and both
 * by their keys, as formulas do.
 */
const storedRoot = (a: string, i: string): Node =>
  node(
    N.root,
    'stack',
    {},
    {
      children: [
        node(N.list, 'list', {
          typeId: DEAL,
          columns: [
            { field: NAME },
            { field: a, total: 'sum' },
            { field: STAGE },
            { field: `${DEAL_COMPANY}.${i}` },
          ],
          sort: [
            { field: a, dir: 'desc' },
            { field: NAME, dir: 'asc' },
          ],
        }),
        node(N.companies, 'list', {
          typeId: COMPANY,
          columns: [{ field: i }, { field: COMPANY_NAME }],
        }),
        node(N.filtered, 'list', { typeId: DEAL, columns: [{ field: NAME }], filter: gt(a) }),
        node(N.form, 'form', {
          typeId: DEAL,
          mode: 'create',
          sections: [
            { title: text('Main'), fields: [NAME, a, STAGE] },
            { title: text('Money'), fields: [a] },
          ],
          defaults: [{ field: a, from: { value: 1 } }],
        }),
        node(N.board, 'board', {
          typeId: DEAL,
          columnFieldId: STAGE,
          titleFieldId: NAME,
          cardFieldIds: [a, CLOSE],
        }),
        node(N.shown, 'text', { text: text('Big industry') }, { visibleWhen: gt(i) }),
        node(N.value, 'print.value', { formula: 'amount * 2' }),
        node(N.segment, 'print.text', { text: text('In {= industry }') }),
        node(
          N.button,
          'button',
          { label: text('New deal') },
          {
            on: {
              click: {
                do: 'createRecord',
                typeId: DEAL,
                values: { [NAME]: { value: 'n' }, [a]: { value: 5 } },
              },
            },
          },
        ),
        node(
          N.tabs,
          'tabs',
          { tabs: [{ key: 'one', label: text('One') }] },
          {
            slots: {
              one: [
                node(
                  N.inner,
                  'stack',
                  {},
                  {
                    children: [
                      node(N.deep, 'list', {
                        typeId: DEAL,
                        columns: [{ field: a }, { field: NAME }],
                      }),
                    ],
                  },
                ),
              ],
            },
          },
        ),
      ],
    },
  );

/** What the limited member is given: the stored page without any part that names a hidden field. */
const limitedRoot = (): Node =>
  node(
    N.root,
    'stack',
    {},
    {
      children: [
        node(N.list, 'list', {
          typeId: DEAL,
          columns: [{ field: NAME }, { field: STAGE }],
          sort: [{ field: NAME, dir: 'asc' }],
        }),
        node(N.form, 'form', {
          typeId: DEAL,
          mode: 'create',
          sections: [{ title: text('Main'), fields: [NAME, STAGE] }],
          defaults: [],
        }),
        node(N.board, 'board', {
          typeId: DEAL,
          columnFieldId: STAGE,
          titleFieldId: NAME,
          cardFieldIds: [CLOSE],
        }),
        node(
          N.button,
          'button',
          { label: text('New deal') },
          {
            on: {
              click: { do: 'createRecord', typeId: DEAL, values: { [NAME]: { value: 'n' } } },
            },
          },
        ),
        node(
          N.tabs,
          'tabs',
          { tabs: [{ key: 'one', label: text('One') }] },
          {
            slots: {
              one: [
                node(
                  N.inner,
                  'stack',
                  {},
                  {
                    children: [node(N.deep, 'list', { typeId: DEAL, columns: [{ field: NAME }] })],
                  },
                ),
              ],
            },
          },
        ),
      ],
    },
  );

const page = {
  id: PAGE,
  kind: 'page',
  key: 'x_ts10a_pages',
  rev: 1,
  body: {
    title: text('Hidden fields'),
    params: [],
    vars: [{ name: 'picked', type: 'id', initial: AMOUNT }],
    root: storedRoot(AMOUNT, INDUSTRY),
  },
} as unknown as ConfigObject;

/** A page whose blocks are made of the amount in every way a report or a print list can be. */
const REPORT_PAGE = newId();
const R = {
  root: newId(),
  params: newId(),
  onlyParam: newId(),
  table: newId(),
  onlyMeasure: newId(),
  list: newId(),
  onlyColumn: newId(),
  lines: newId(),
};
const salaries = { key: 'pay_sum', fn: 'sum', field: AMOUNT, label: text('Sum of pay') };
const band = {
  kind: 'choice',
  var: 'band',
  typeId: DEAL,
  fieldId: AMOUNT,
  label: text('Pay band'),
};
const deals = { key: 'deals', fn: 'count' };
const twice = { key: 'twice', label: text('Twice'), formula: 'deals * 2', format: 'number' };
const tableOf = (id: string, settings: Record<string, unknown>) =>
  node(id, 'report.table', { typeId: DEAL, groupBy: { field: STAGE }, ...settings });
const linesOf = (columns: unknown[], totals: unknown[]) =>
  node(R.lines, 'print.lines', { typeId: DEAL, refFieldId: DEAL_COMPANY, columns, totals });
const nameColumn = { key: 'title', fieldId: NAME };
const who = { kind: 'user', var: 'who' };
const reportRoot = node(
  R.root,
  'stack',
  {},
  {
    children: [
      node(R.params, 'report.params', { items: [band, who] }),
      node(R.onlyParam, 'report.params', { items: [band] }),
      tableOf(R.table, {
        measures: [deals, salaries],
        calculated: [
          {
            key: 'pay_avg',
            label: text('Average salary'),
            formula: 'pay_sum / deals',
            format: 'money',
          },
          twice,
        ],
        sort: { by: 'pay_avg', dir: 'desc' },
      }),
      tableOf(R.onlyMeasure, { measures: [salaries], title: text('Only pay') }),
      node(R.list, 'report.list', { typeId: DEAL, columns: [NAME, AMOUNT] }),
      node(R.onlyColumn, 'report.list', { typeId: DEAL, columns: [AMOUNT] }),
      linesOf(
        [nameColumn, { key: 'pay_line', formula: 'amount * 1', label: text('Pay line') }],
        [{ columnKey: 'pay_line', label: text('Pay in all') }],
      ),
    ],
  },
);
/** Four blocks made of the amount alone, and beside each one of its kind that keeps a part. */
const LISTS_PAGE = newId();
const payTitle = text('Pay section');
const paySource = { typeId: DEAL, startFieldId: AMOUNT };
const closeSource = { typeId: DEAL, startFieldId: CLOSE };
const record = { recordId: { value: null } };
const kinds = (label: string) => ({
  calendar: (sources: unknown[]) => node(newId(), 'calendar', { sources, label: text(label) }),
  list: (columns: unknown[]) => node(newId(), 'list', { typeId: DEAL, columns }),
  detail: (sections: unknown[]) => node(newId(), 'detail', { typeId: DEAL, ...record, sections }),
  form: (sections: unknown[]) => node(newId(), 'form', { typeId: DEAL, mode: 'create', sections }),
});
const goingKinds = kinds('Pay days');
const going: Node[] = [
  goingKinds.calendar([paySource, { ...closeSource, endFieldId: AMOUNT }]),
  goingKinds.list([{ field: AMOUNT, total: 'sum' }]),
  goingKinds.detail([{ title: payTitle, fields: [AMOUNT] }]),
  goingKinds.form([
    { title: payTitle, fields: [AMOUNT] },
    { title: text('Paysum {= amount }'), fields: [NAME] },
  ]),
];
const keptKinds = kinds('Closing days');
const keepingStored: Node[] = [
  keptKinds.calendar([paySource, closeSource]),
  keptKinds.list([{ field: AMOUNT }, { field: NAME }]),
  keptKinds.detail([
    { title: payTitle, fields: [AMOUNT] },
    { title: text('Main'), fields: [NAME, AMOUNT] },
  ]),
  keptKinds.form([{ title: text('Main'), fields: [NAME] }, { fields: [AMOUNT] }]),
];
const keepingSettings = [
  { sources: [closeSource] },
  { columns: [{ field: NAME }] },
  { sections: [{ title: text('Main'), fields: [NAME] }] },
  { sections: [{ title: text('Main'), fields: [NAME] }] },
];
const keepingSeen = keepingStored.map((n, i) => ({
  ...n,
  settings: { ...n.settings, ...keepingSettings[i] },
}));
const [LISTS_ROOT, LISTS_TABS] = [newId(), newId()];
/** `going` stands under the stack and in a slot (with ids of its own there). */
const listsRoot = (under: Node[], inSlot: Node[]) =>
  node(
    LISTS_ROOT,
    'stack',
    {},
    {
      children: [
        ...under,
        node(
          LISTS_TABS,
          'tabs',
          { tabs: [{ key: 'one', label: text('One') }] },
          { slots: { one: inSlot } },
        ),
      ],
    },
  );
const inSlot = going.map((n) => ({ ...n, id: newId() }));
const storedLists = listsRoot([...going, ...keepingStored], inSlot);
const object = (id: string, kind: string, key: string, body: object) =>
  ({ id, kind, key, rev: 1, body }) as unknown as ConfigObject;
const listsPage = object(LISTS_PAGE, 'page', 'x_tui10_lists', {
  title: text('Lists'),
  params: [],
  vars: [],
  root: storedLists,
});
/** Per block a page with it as the root, and the page's menu entry. */
const rootPages = going.map((n) => ({
  pageId: newId(),
  navId: newId(),
  root: { ...n, id: newId() },
}));
const rootObjects = rootPages.flatMap(({ pageId, navId, root }) => [
  object(pageId, 'page', `x_tui10_root_${root.type}`, {
    title: text(`Root ${root.type}`),
    params: [],
    vars: [],
    root,
  }),
  object(navId, 'nav_item', `x_tui10_nav_${root.type}`, {
    label: text(`Menu ${root.type}`),
    order: 90,
    pageId,
  }),
]);

/** The same page for a member who may not read the amount. */
const reportRootWithoutAmount = node(
  R.root,
  'stack',
  {},
  {
    children: [
      node(R.params, 'report.params', { items: [who] }),
      tableOf(R.table, { measures: [deals], calculated: [twice] }),
      node(R.list, 'report.list', { typeId: DEAL, columns: [NAME] }),
      linesOf([nameColumn], []),
    ],
  },
);
const reportPage = {
  id: REPORT_PAGE,
  kind: 'page',
  key: 'x_tui10_report',
  rev: 1,
  body: { title: text('Report'), params: [], vars: [], root: reportRoot },
} as unknown as ConfigObject;

/** Pages of layout around one block, and the page with the ways to them (TUI10S06b). */
const [WAYS_PAGE, PAY_PAGE, ADMIN_PAGE, CHAIN_PAGE] = [newId(), newId(), newId(), newId()];
const [WAYS_LIST, WAYS_ROOT] = [newId(), newId()];
const button = (label: string, pageId: string) =>
  node(newId(), 'button', { label: text(label) }, { on: { click: { do: 'openPage', pageId } } });
const openPay = { do: 'openDrawer', pageId: PAY_PAGE };
const dealNames = { typeId: DEAL, columns: [{ field: NAME }] };
const closingPages = [
  {
    pageId: PAY_PAGE,
    key: 'x_tui10_closing_pay',
    root: node(newId(), 'text', { text: text(' ') }, { children: [going[1]] }),
  },
  {
    pageId: ADMIN_PAGE,
    key: 'x_tui10_closing_admin',
    root: node(
      newId(),
      'tabs',
      { tabs: [{ id: 'one', label: text('Closing tab') }], variable: 'tab' },
      { slots: { one: [node(newId(), 'list', dealNames, { roles: [ROLE_IDS.admin] })] } },
    ),
  },
  {
    pageId: CHAIN_PAGE,
    key: 'x_tui10_closing_chain',
    root: node(
      newId(),
      'text',
      { text: text('') },
      { children: [button('Closing button one', PAY_PAGE)] },
    ),
  },
].map((p) => ({ ...p, navId: newId(), title: `Closing title ${p.key}`, menu: `Closing ${p.key}` }));
const waysRoot = node(
  WAYS_ROOT,
  'text',
  { text: text('Ways') },
  {
    children: [
      button('Closing button two', CHAIN_PAGE),
      button('Closing button three', ADMIN_PAGE),
      node(WAYS_LIST, 'list', dealNames, { on: { rowClick: openPay } }),
    ],
  },
);
const closingObjects = [
  object(WAYS_PAGE, 'page', 'x_tui10_ways', {
    title: text('Ways'),
    params: [],
    vars: [],
    root: waysRoot,
  }),
  ...closingPages.flatMap(({ pageId, key, root, navId, title, menu }) => [
    object(pageId, 'page', key, {
      title: text(title),
      params: [],
      vars: key.endsWith('admin') ? [{ name: 'tab', type: 'text' }] : [],
      root,
    }),
    object(navId, 'nav_item', `${key}_nav`, { label: text(menu), order: 91, pageId }),
  ]),
];

/** A page with a tab and a print button that go with something hidden (TUI10S06d). */
const [BESIDE_PAGE, SHEET_PAGE, GOING_TEXT, GOING_LIST] = [newId(), newId(), newId(), newId()];
const [BESIDE_ROOT, BESIDE_TABS, BESIDE_LIST, BESIDE_PRINT] = [newId(), newId(), newId(), newId()];
const besideRoot = node(
  BESIDE_ROOT,
  'stack',
  {},
  {
    children: [
      node(
        BESIDE_TABS,
        'tabs',
        {
          tabs: [
            { id: 'beside_pay', label: text('Beside pay {= amount }') },
            { id: 'beside_rest', label: text('Beside rest') },
          ],
          variable: 'tab',
        },
        {
          slots: {
            beside_pay: [
              node(GOING_TEXT, 'text', { text: text('Beside words of the slot') }),
              node(GOING_LIST, 'list', dealNames),
            ],
            beside_rest: [node(BESIDE_LIST, 'list', dealNames)],
          },
        },
      ),
      node(BESIDE_PRINT, 'print.button', {
        typeId: DEAL,
        recordId: { value: null },
        templatePageId: SHEET_PAGE,
        label: text('Beside print'),
      }),
    ],
  },
);
/** The same page for a member who may not read the amount and is no admin. */
const besideRootSeen = node(
  BESIDE_ROOT,
  'stack',
  {},
  {
    children: [
      node(
        BESIDE_TABS,
        'tabs',
        { tabs: [{ id: 'beside_rest', label: text('Beside rest') }], variable: 'tab' },
        { slots: { beside_rest: [node(BESIDE_LIST, 'list', dealNames)] } },
      ),
    ],
  },
);
const besideObjects = [
  object(BESIDE_PAGE, 'page', 'x_tui10_beside', {
    title: text('Beside'),
    params: [],
    vars: [{ name: 'tab', type: 'text' }],
    root: besideRoot,
  }),
  object(SHEET_PAGE, 'page', 'x_tui10_sheet', {
    title: text('Beside sheet'),
    params: [{ name: 'id', type: 'id', required: true }],
    vars: [],
    roles: [ROLE_IDS.admin],
    root: node(
      newId(),
      'print.document',
      { typeId: DEAL },
      { slots: { header: [], body: [], footer: [] } },
    ),
  }),
];

beforeAll(async () => {
  ws = await crmWorkspace('standard', [
    ...[page, reportPage, listsPage],
    ...rootObjects,
    ...closingObjects,
    ...besideObjects,
  ]);
}, 180_000);

const resolvedAs = async (m: Member): Promise<Resolved> => {
  const answer = await callAs(app, { host: ws.host, cookie: m.session.cookie }, 'config.resolved');
  expect(answer.status, JSON.stringify(answer.data)).toBe(200);
  return (answer.data as { config: Resolved }).config;
};
const pageOf = (r: Resolved): Page => {
  const found = r.pages.find((p) => p.id === PAGE);
  if (found === undefined) throw new Error('the page is not given');
  return found;
};
const fieldIds = (r: Resolved): Set<string> =>
  new Set(r.recordTypes.flatMap((t) => t.fields.map((f) => f.id)));

/** Every field of the CRM template and of the tenant's stack. */
const crmFieldIds = (r: Resolved): string[] => [
  ...new Set([
    ...r.recordTypes.flatMap((t) => t.fields.map((f) => f.id)),
    AMOUNT,
    INDUSTRY,
    COMPANY_NAME,
  ]),
];

/** The CRM template's deals board, a page whose root is a board with the amount as its sum. */
const DEALS_BOARD = objectOf('page', 'deals_board');
const boardOf = (r: Resolved) => r.pages.find((p) => p.id === DEALS_BOARD.id)?.root;
/** The board as stored, and as a role that may not read the amount is given it. */
const storedBoard = (DEALS_BOARD.body as unknown as { root: Node }).root;
const boardWithoutAmount = (): Node => {
  const { sumFieldId, cardFieldIds, ...settings } = storedBoard.settings;
  expect(sumFieldId).toBe(AMOUNT);
  expect(cardFieldIds).toContain(AMOUNT);
  const cards = (cardFieldIds as string[]).filter((f) => f !== AMOUNT);
  return { ...storedBoard, settings: { ...settings, cardFieldIds: cards } };
};
/** `r` holds the deals board without the amount and its navigation item, and names it nowhere. */
const hasBoardWithoutAmount = (r: Resolved) => {
  expect(boardOf(r)).toEqual(boardWithoutAmount());
  expect(JSON.stringify(r.navigation)).toContain(`"pageId":"${DEALS_BOARD.id}"`);
  const answer = JSON.stringify(r);
  expect(answer).not.toContain(AMOUNT);
  expect(answer).not.toMatch(/\bamount\b/);
};

describe('config.resolved pages name no hidden field', () => {
  it('TS10A pages: the viewer keeps the deals board of the template and its navigation item, and the amount is nowhere in the answer', async () => {
    hasBoardWithoutAmount(await resolvedAs(ws.members.viewer));
    // Control: who may read the amount gets the board as stored.
    const sales = await resolvedAs(ws.members.sales);
    expect(boardOf(sales)).toEqual(storedBoard);
    expect(JSON.stringify(sales)).toMatch(/\bamount\b/);
  });

  it.each(HIDDEN)(
    'TS10A pages: a field hidden by $how is named nowhere in the pages of the limited member',
    async ({ id, key, formula }) => {
      const limited = await resolvedAs(ws.members.limited);
      // The rest of `config.resolved` hides it with the same policy.
      expect(fieldIds(limited).has(id)).toBe(false);
      const ours = JSON.stringify(pageOf(limited));
      expect(ours).not.toContain(id);
      expect(ours).not.toMatch(new RegExp(`\\b${key}\\b`));
      // Not in any page, the template's own pages included.
      expect(JSON.stringify(limited.pages)).not.toContain(id);
      // Control: the admin may read it, and it is in the page as stored.
      const admin = await resolvedAs(ws.members.admin);
      expect(fieldIds(admin).has(id)).toBe(true);
      expect(JSON.stringify(pageOf(admin))).toContain(id);
      expect(JSON.stringify(pageOf(admin))).toContain(formula);
    },
  );

  it('TS10A pages: the limited member gets the page without the parts naming a hidden field, and keeps what it may read', async () => {
    const limited = pageOf(await resolvedAs(ws.members.limited));
    expect(limited.root).toEqual(limitedRoot());
    expect(limited.vars).toEqual([]);
    const admin = pageOf(await resolvedAs(ws.members.admin));
    expect(admin.root).toEqual(storedRoot(AMOUNT, INDUSTRY));
    expect(admin.vars).toEqual([{ name: 'picked', type: 'id', initial: AMOUNT }]);
  });

  it('TUI10 report page: nothing made of a hidden measure or column is in the answer, its headings and keys included', async () => {
    const words = [
      ...[AMOUNT, 'amount', 'pay_sum', 'pay_avg', 'pay_line'],
      ...['Sum of pay', 'Average salary', 'Only pay', 'Pay band', 'Pay line', 'Pay in all'],
    ];
    const reportOf = (r: Resolved) => r.pages.find((p) => p.id === REPORT_PAGE)?.root;
    // Asked in turn, so the cached answers of both are compared too.
    for (let round = 0; round < 2; round++) {
      const admin = await resolvedAs(ws.members.admin);
      expect(reportOf(admin)).toEqual(reportRoot);
      const whole = JSON.stringify(admin);
      for (const word of words) expect(whole).toContain(word);
      for (const member of [ws.members.limited, ws.members.viewer]) {
        const answer = await resolvedAs(member);
        expect(reportOf(answer)).toEqual(reportRootWithoutAmount);
        const seen = JSON.stringify(answer);
        for (const word of words) expect(seen, word).not.toMatch(new RegExp(`\\b${word}\\b`));
      }
    }
  });

  it('TUI10 lists page: a calendar, list, detail view or form made of a hidden field alone is not in the answer, nor its page and menu entry', async () => {
    // What only the blocks that go hold: their ids, and every word of them.
    const words = [
      ...[AMOUNT, 'amount', 'Pay section', 'Pay days', 'Paysum'],
      ...[...going, ...inSlot].map((n) => n.id),
      ...rootPages.flatMap(({ pageId, navId, root }) => [
        ...[pageId, navId, root.id],
        ...[`x_tui10_root_${root.type}`, `Root ${root.type}`, `Menu ${root.type}`],
      ]),
    ];
    const rootOf = (r: Resolved, id: string) => r.pages.find((p) => p.id === id)?.root;
    for (let round = 0; round < 2; round++) {
      const admin = await resolvedAs(ws.members.admin);
      expect(rootOf(admin, LISTS_PAGE)).toEqual(storedLists);
      for (const { pageId, root } of rootPages) expect(rootOf(admin, pageId)).toEqual(root);
      const whole = JSON.stringify(admin);
      for (const word of words) expect(whole).toContain(word);
      for (const member of [ws.members.limited, ws.members.viewer]) {
        const answer = await resolvedAs(member);
        expect(rootOf(answer, LISTS_PAGE)).toEqual(listsRoot(keepingSeen, []));
        const seen = JSON.stringify(answer);
        for (const word of words) expect(seen, word).not.toMatch(new RegExp(`\\b${word}\\b`));
      }
    }
  });

  it('TUI10 emptied pages: a page left with layout alone, its menu entry and every way to it are not in the answer', async () => {
    const rootOf = (r: Resolved, id: string) => r.pages.find((p) => p.id === id)?.root;
    const words = [
      ...closingPages.flatMap((p) => [p.pageId, p.navId, p.root.id, p.key, p.title, p.menu]),
      ...['Closing tab', 'Closing button one', 'Closing button two', 'Closing button three'],
    ];
    for (let round = 0; round < 2; round++) {
      const admin = await resolvedAs(ws.members.admin);
      expect(rootOf(admin, WAYS_PAGE)).toEqual(waysRoot);
      const whole = JSON.stringify(admin);
      for (const word of words) expect(whole).toContain(word);
      // As stored; that a block is of a role is told to nobody.
      for (const { pageId, root } of closingPages) {
        const stored = JSON.parse(JSON.stringify(root, (k, v) => (k === 'roles' ? undefined : v)));
        expect(rootOf(admin, pageId)).toEqual(stored);
      }
      for (const member of [ws.members.limited, ws.members.viewer]) {
        const answer = await resolvedAs(member);
        expect(rootOf(answer, WAYS_PAGE)).toStrictEqual({
          ...waysRoot,
          children: [node(WAYS_LIST, 'list', dealNames)],
        });
        const seen = JSON.stringify(answer);
        for (const word of words) expect(seen, word).not.toContain(word);
      }
    }
  });

  it('TUI10 beside a hidden thing: the slot of a tab that went and a print button to a sheet of another role are not in the answer', async () => {
    const rootOf = (r: Resolved, id: string) => r.pages.find((p) => p.id === id)?.root;
    const words = [
      ...['beside_pay', 'Beside pay', 'Beside words of the slot', GOING_TEXT, GOING_LIST],
      ...[BESIDE_PRINT, 'print.button', 'Beside print', SHEET_PAGE, 'Beside sheet'],
      'x_tui10_sheet',
    ];
    for (let round = 0; round < 2; round++) {
      const admin = await resolvedAs(ws.members.admin);
      expect(rootOf(admin, BESIDE_PAGE)).toEqual(besideRoot);
      const whole = JSON.stringify(admin);
      for (const word of words) expect(whole).toContain(word);
      for (const member of [ws.members.limited, ws.members.viewer]) {
        const answer = await resolvedAs(member);
        expect(rootOf(answer, BESIDE_PAGE)).toStrictEqual(besideRootSeen);
        const seen = JSON.stringify(answer);
        for (const word of words) expect(seen, word).not.toContain(word);
      }
    }
  });

  it("TS10A pages: no page of the limited member names a field outside its record types' fields", async () => {
    const admin = await resolvedAs(ws.members.admin);
    const limited = await resolvedAs(ws.members.limited);
    const readable = fieldIds(limited);
    const hidden = crmFieldIds(admin).filter((f) => !readable.has(f));
    expect(hidden).toEqual(expect.arrayContaining([AMOUNT, INDUSTRY, COMPANY_NAME]));
    const pages = JSON.stringify(limited.pages);
    for (const f of hidden) expect(pages, f).not.toContain(f);
    // Control: the template's deal pages name the amount for the admin.
    const adminPages = JSON.stringify(admin.pages.filter((p) => p.id !== PAGE));
    expect(adminPages).toContain(AMOUNT);
    // And the limited member keeps the deal pages, with what it may read.
    expect(pages).toContain(NAME);
  });

  it('TS10A pages: the cached answer, asked in turn by the admin and the limited member, is the same and names no hidden field', async () => {
    const first = { limited: await resolvedAs(ws.members.limited), admin: undefined as unknown };
    first.admin = await resolvedAs(ws.members.admin);
    for (const who of ['admin', 'limited', 'admin', 'limited', 'limited'] as const) {
      const again = await resolvedAs(ws.members[who]);
      expect(again).toEqual(first[who]);
      const text = JSON.stringify(again.pages);
      if (who === 'limited') {
        expect(text).not.toContain(AMOUNT);
        expect(text).not.toContain(INDUSTRY);
      } else {
        expect(text).toContain(AMOUNT);
        expect(text).toContain(INDUSTRY);
      }
    }
  });
});

describe('config.resolved pages of a preview name no field the published policy hides', () => {
  let g: GrantWorkspace;
  const DRAFT_PAGE = newId();
  const DRAFT_FIELD = newId();
  const DRAFT_TYPE = newId();
  const DRAFT_TYPE_FIELD = newId();
  const onDraftField = node(newId(), 'list', {
    typeId: DEAL,
    columns: [{ field: NAME }, { field: DRAFT_FIELD }],
  });
  const onDraftType = node(newId(), 'list', {
    typeId: DRAFT_TYPE,
    columns: [{ field: DRAFT_TYPE_FIELD }],
  });
  const withDraftBlocks = (root: Node): Node => ({
    ...root,
    children: [...(root.children ?? []), onDraftField, onDraftType],
  });
  const headersOf = (value: string, ...roles: string[]): Record<string, string> => ({
    [PREVIEW_HEADER]: value,
    ...(roles.length === 0 ? {} : { [PREVIEW_ROLES_HEADER]: roles.join(',') }),
  });
  const seen = async (m: Member, headers: Record<string, string> = {}): Promise<Resolved> => {
    const answer = await g.call(m, 'config.resolved', undefined, headers);
    expect(answer.status, JSON.stringify(answer.data)).toBe(200);
    return (answer.data as { config: Resolved }).config;
  };
  const draftPageOf = (r: Resolved) => r.pages.find((p) => p.id === DRAFT_PAGE);
  /** Nothing of the answer names what the published limited role may not read. */
  const namesNothingHidden = (r: Resolved) => {
    const pages = JSON.stringify(r.pages);
    for (const id of [AMOUNT, INDUSTRY, COMPANY_NAME]) {
      expect(fieldIds(r).has(id), id).toBe(false);
      expect(pages, id).not.toContain(id);
    }
  };

  beforeAll(async () => {
    g = await grantWorkspace({ features: { [ROLE_PREVIEW_FEATURE]: true } });
    const allow = { allow: true };
    const all = { read: allow, create: allow, update: allow, delete: allow };
    const textField = (id: string, key: string, typeId: string) => ({
      op: 'add',
      object: {
        id,
        kind: 'field',
        key,
        body: { typeId, type: 'text', name: text(key), order: 90 },
      },
    });
    const d = await g.draft();
    const applied = await g.call(g.ws.members.admin, 'builder.draftApply', {
      expectedRev: d.rev,
      ops: [
        {
          op: 'add',
          object: {
            id: DRAFT_TYPE,
            kind: 'record_type',
            key: 'x_draft_type',
            body: { name: text('Draft'), pluralName: text('Drafts'), storage: 'json' },
          },
        },
        textField(DRAFT_TYPE_FIELD, 'x_draft_type_name', DRAFT_TYPE),
        textField(DRAFT_FIELD, 'x_draft_field', DEAL),
        // The limited role as the draft has it reads the amount, companies and the new type.
        {
          op: 'update',
          id: LIMITED_ROLE,
          body: {
            name: text('Limited'),
            grants: {},
            rules: { [DEAL]: all, [COMPANY]: all, [DRAFT_TYPE]: all },
          },
        },
        {
          op: 'add',
          object: {
            id: DRAFT_PAGE,
            kind: 'page',
            key: 'x_ts10a_draft_page',
            body: {
              ...(page.body as object),
              root: withDraftBlocks(storedRoot(AMOUNT, INDUSTRY)),
            },
          },
        },
      ],
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    expect((applied.data as View).open).toBe(true);
  }, 180_000);
  afterAll(async () => {
    await g.discard();
  });
  const hold = (...roleIds: string[]) =>
    setUserRoles(
      g.ws.db,
      { userId: null, staffId: null, requestId: 'config-resolved-pages-test' },
      g.ws.mover.userId,
      roleIds,
    );

  it.each(['1', 'live'])(
    'TS10A pages: a publisher whose published role hides them, previewing the whole draft (%s), is told of none and sees the fields only the draft has',
    async (value) => {
      await hold(g.roleOf['config.publish'], LIMITED_ROLE);
      const r = await seen(g.ws.mover, headersOf(value));
      namesNothingHidden(r);
      expect(draftPageOf(r)?.root).toEqual(withDraftBlocks(limitedRoot()));
      expect(draftPageOf(r)?.vars).toEqual([]);
      const deal = r.recordTypes.find((t) => t.id === DEAL);
      expect(deal?.fields.filter((f) => f.unpublished).map((f) => f.id)).toEqual([DRAFT_FIELD]);
      // The type only the draft has, and companies, stay types the previewer cannot read.
      expect(r.recordTypes.map((t) => t.id)).toEqual([DEAL]);
    },
  );

  it('TS10A pages: a page editor, previewing the published configuration with the draft pages, is told of none', async () => {
    await hold(g.roleOf['config.edit.pages'], LIMITED_ROLE);
    const r = await seen(g.ws.mover, headersOf('1'));
    namesNothingHidden(r);
    expect(draftPageOf(r)?.root.children?.slice(0, -2)).toEqual(limitedRoot().children);
    expect(r.recordTypes.flatMap((t) => t.fields).filter((f) => f.unpublished)).toEqual([]);
  });

  it('TS10A pages: the admin, previewing as the limited role, is told of none that role hides as published', async () => {
    const admin = g.ws.members.admin;
    const r = await seen(admin, headersOf('1', LIMITED_ROLE));
    namesNothingHidden(r);
    expect(draftPageOf(r)?.root).toEqual(withDraftBlocks(limitedRoot()));
    // Control: the admin's own preview has the page as the draft stores it, save the list on the
    // new type, for which the draft gives the admin's role no rule: it lost its only column.
    const own = await seen(admin, headersOf('1'));
    const stored = withDraftBlocks(storedRoot(AMOUNT, INDUSTRY));
    expect(draftPageOf(own)?.root).toEqual({
      ...stored,
      children: (stored.children ?? []).slice(0, -1),
    });
  });

  it.each(['1', 'live'])(
    'TS10A pages: a publisher who holds the viewer role, previewing (%s), keeps the deals board without the amount',
    async (value) => {
      await hold(g.roleOf['config.publish'], ROLE_IDS.viewer);
      hasBoardWithoutAmount(await seen(g.ws.mover, headersOf(value)));
    },
  );

  it('TS10A pages: a page editor who holds the viewer role, and the admin previewing as the viewer, keep the deals board without the amount', async () => {
    await hold(g.roleOf['config.edit.pages'], ROLE_IDS.viewer);
    hasBoardWithoutAmount(await seen(g.ws.mover, headersOf('1')));
    const admin = g.ws.members.admin;
    hasBoardWithoutAmount(await seen(admin, headersOf('1', ROLE_IDS.viewer)));
    // Control: the admin's own preview has the board as stored.
    expect(boardOf(await seen(admin, headersOf('1')))).toEqual(storedBoard);
  });

  it('TS10A pages: previews leave the cached published answers as they were', async () => {
    await hold(g.roleOf['config.publish'], LIMITED_ROLE);
    const before = await seen(g.ws.mover);
    namesNothingHidden(before);
    expect(draftPageOf(before)).toBeUndefined();
    await seen(g.ws.mover, headersOf('1'));
    await seen(g.ws.members.admin, headersOf('1', LIMITED_ROLE));
    expect(await seen(g.ws.mover)).toEqual(before);
  });
});
