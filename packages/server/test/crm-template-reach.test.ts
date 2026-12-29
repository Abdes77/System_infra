// The reach of the CRM template's quote, quote line and interaction (step T10DS05): every API
// place a person reaches them without a new screen keeps the role rules of `templates/crm` and
// the viewer's hidden money fields (`quote.total`, `quote_line.unit_price` and `amount`).
// `records.list`, `records.get`, `records.totals`, `records.search` across types,
// `records.exportCsv`, `print.preview` of the quote template and the AI chat's tools are each
// asked as `viewer` (and `limited`, which has no rule on the new types), with `admin` as the
// control that the money is really there to leak. One CRM workspace, made once.
// The page Today (TUI01S06) is asked the same way: what each member's blocks read, with the filter
// of their settings as a block sends it, and what is left of it for a role the company made.

import type { BlockNode, ConfigObject, ResolvedConfig } from '@erp/config';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type AskModelInput, setMockFixtures } from '../src/adapters/model.ts';
import { registerServerJobs } from '../src/index.ts';
import { testApp } from '../src/testing.ts';
import { grantFeatures } from './print/support.ts';
import {
  answer,
  COMPANY,
  crmWorkspace,
  type Member,
  objectOf,
  type Workspace,
} from './procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

// Every model turn goes through this spy, so the test reads the tool results the model was given.
const seen = vi.hoisted((): AskModelInput[] => []);
vi.mock('../src/adapters/model.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/adapters/model.ts')>();
  return {
    ...real,
    askModel: vi.fn((input: AskModelInput) => {
      seen.push({ ...input, messages: structuredClone(input.messages) });
      return real.askModel(input);
    }),
  };
});

const QUOTE = objectOf('record_type', 'quote').id;
const QUOTE_LINE = objectOf('record_type', 'quote_line').id;
const INTERACTION = objectOf('record_type', 'interaction').id;
const PAGE = objectOf('page', 'quote_print').id;
const F = {
  companyName: objectOf('field', 'name', COMPANY).id,
  number: objectOf('field', 'number', QUOTE).id,
  company: objectOf('field', 'company', QUOTE).id,
  status: objectOf('field', 'status', QUOTE).id,
  total: objectOf('field', 'total', QUOTE).id,
  quote: objectOf('field', 'quote', QUOTE_LINE).id,
  position: objectOf('field', 'position', QUOTE_LINE).id,
  product: objectOf('field', 'product', QUOTE_LINE).id,
  quantity: objectOf('field', 'quantity', QUOTE_LINE).id,
  unitPrice: objectOf('field', 'unit_price', QUOTE_LINE).id,
  amount: objectOf('field', 'amount', QUOTE_LINE).id,
  subject: objectOf('field', 'subject', INTERACTION).id,
  happenedAt: objectOf('field', 'happened_at', INTERACTION).id,
} as const;
const HIDDEN: Record<string, string[]> = {
  [QUOTE]: [F.total],
  [QUOTE_LINE]: [F.unitPrice, F.amount],
  [INTERACTION]: [],
};

/** One line: 3 × 4,321.09 EUR = 12,963.27 EUR, which is also the quote's stored total. */
const PRICE = 432109;
const SUM = 3 * PRICE;
/** Every way the money could appear in an answer: minor units and the printed amounts. */
const MONEY_TEXTS = ['432109', '4321.09', '4,321.09', '1296327', '12963.27', '12,963.27'];
const PRODUCT = 'Zirconreach widget';
const SUBJECT = 'Zirconreach call';
/** The CSV columns of the hidden money fields (short key, and the currency beside it). */
const MONEY_COLUMNS = [
  'total',
  'total_currency',
  'unit_price',
  'unit_price_currency',
  'amount',
  'amount_currency',
];

const TASK = objectOf('record_type', 'task').id;
const T = {
  title: objectOf('field', 'title', TASK).id,
  due: objectOf('field', 'due', TASK).id,
  done: objectOf('field', 'done', TASK).id,
  assignee: objectOf('field', 'assignee', TASK).id,
} as const;
/** Roles the company made: one without a right on task or deal, one that reads the tasks. */
const companyRole = (id: string, key: string, rules: Record<string, unknown>): ConfigObject =>
  ({ id, kind: 'role', key, rev: 1, body: { name: { en: key }, grants: {}, rules } }) as never;
const PLAIN_ROLE = '0190f300-0000-7000-8000-000000002002';
const TASKS_ROLE = '0190f300-0000-7000-8000-000000002003';
const COMPANY_ROLES = [
  companyRole(PLAIN_ROLE, 'x_plain', { [COMPANY]: { read: { allow: true } } }),
  companyRole(TASKS_ROLE, 'x_tasks', { [TASK]: { read: { allow: true } } }),
];

interface Row {
  id: string;
  typeId: string;
  values: Record<string, unknown>;
}

const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let ws: Workspace;
let quote: Row;
let line: Row;
let interaction: Row;
const as = (m: Member) => app.as(m.session, ws.host);
const ok = async <T>(m: Member, procedure: string, input: unknown): Promise<T> => {
  const res = await answer<T>(as(m).call(procedure, input));
  expect(res.status, `${m.role} ${procedure} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
};
const leaks = (text: string) => MONEY_TEXTS.filter((t) => text.includes(t));
/** The tool results the model was given over all the turns of the last question. */
const lastResults = () =>
  (seen.at(-1)?.messages ?? []).flatMap((m) => (m.role === 'tool' ? m.results : []));

beforeAll(async () => {
  delete process.env.ANTHROPIC_API_KEY;
  resetJobs();
  registerServerJobs();
  ws = await crmWorkspace('standard', COMPANY_ROLES);
  await grantFeatures(ws.tenantId, ['print.templates', 'records.csv', 'records.search', 'ai.chat']);
  const admin = ws.members.admin;
  const company = await ok<Row>(admin, 'records.create', {
    typeId: COMPANY,
    values: { [F.companyName]: 'Harbour Trading Ltd' },
  });
  quote = await ok<Row>(admin, 'records.create', {
    typeId: QUOTE,
    values: { [F.company]: company.id, [F.status]: 'draft' },
  });
  line = await ok<Row>(admin, 'records.create', {
    typeId: QUOTE_LINE,
    values: {
      [F.quote]: quote.id,
      [F.position]: 1,
      [F.product]: PRODUCT,
      [F.quantity]: 3,
      [F.unitPrice]: { amount: PRICE, currency: 'EUR' },
    },
  });
  interaction = await ok<Row>(admin, 'records.create', {
    typeId: INTERACTION,
    values: { [F.subject]: SUBJECT, [F.happenedAt]: '2026-12-01T09:30:00.000Z' },
  });
  // The formula job stores the quote's total.
  await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  setMockFixtures([
    {
      match: 'quote money',
      steps: [
        { toolCalls: [{ name: 'describe_schema', input: {} }] },
        {
          toolCalls: [
            { name: 'list_records', input: { typeId: QUOTE } },
            { name: 'list_records', input: { typeId: QUOTE_LINE } },
            { name: 'totals', input: { typeId: QUOTE, measures: [{ fn: 'sum', field: F.total }] } },
            {
              name: 'totals',
              input: { typeId: QUOTE_LINE, measures: [{ fn: 'sum', field: F.amount }] },
            },
          ],
        },
        { text: 'Quotes: {{last}}' },
      ],
    },
  ]);
}, 120_000);

afterAll(async () => {
  setMockFixtures([]);
  await closeJobsHarness();
  resetJobs();
});

describe('the quote, quote line and interaction as each role reaches them', () => {
  it('admin reaches the money the viewer must not (control)', async () => {
    const got = await ok<Row>(ws.members.admin, 'records.get', { typeId: QUOTE, id: quote.id });
    expect(got.values[F.total]).toEqual({ amount: SUM, currency: 'EUR' });
    const gotLine = await ok<Row>(ws.members.admin, 'records.get', {
      typeId: QUOTE_LINE,
      id: line.id,
    });
    expect(gotLine.values[F.unitPrice]).toEqual({ amount: PRICE, currency: 'EUR' });
    expect(gotLine.values[F.amount]).toEqual({ amount: SUM, currency: 'EUR' });
    const found = await ok<{ rows: Row[] }>(ws.members.admin, 'records.search', {
      query: 'zirconreach',
    });
    expect(found.rows.map((r) => r.id).sort()).toEqual([line.id, interaction.id].sort());
    const csv = await ok<{ csv: string }>(ws.members.admin, 'records.exportCsv', {
      typeId: QUOTE_LINE,
    });
    expect(csv.csv.split('\r\n')[0]?.split(',')).toEqual(
      expect.arrayContaining(['unit_price', 'amount']),
    );
    expect(leaks(csv.csv).length).toBeGreaterThan(0);
    const sum = await ok<{ groups: { values: unknown[] }[] }>(ws.members.admin, 'records.totals', {
      typeId: QUOTE_LINE,
      measures: [{ fn: 'sum', field: F.amount }],
    });
    expect(JSON.stringify(sum)).toContain(String(SUM));
  });

  it('records.get, list, totals and search give the viewer no money field of quote or quote_line', async () => {
    const viewer = ws.members.viewer;
    for (const [typeId, row] of [
      [QUOTE, quote],
      [QUOTE_LINE, line],
      [INTERACTION, interaction],
    ] as const) {
      const hidden = HIDDEN[typeId] ?? [];
      const got = await ok<Row>(viewer, 'records.get', { typeId, id: row.id });
      expect(got.id).toBe(row.id);
      for (const f of hidden) expect(got.values, `get ${typeId}`).not.toHaveProperty(f);
      expect(leaks(JSON.stringify(got))).toEqual([]);

      const list = await ok<{ rows: Row[] }>(viewer, 'records.list', { typeId });
      expect(list.rows.map((r) => r.id)).toContain(row.id);
      for (const r of list.rows) {
        for (const f of hidden) expect(r.values, `list ${typeId}`).not.toHaveProperty(f);
      }
      expect(leaks(JSON.stringify(list))).toEqual([]);

      const count = await ok<{ groups: { values: number[] }[] }>(viewer, 'records.totals', {
        typeId,
        measures: [{ fn: 'count' }],
      });
      expect(count.groups[0]?.values[0]).toBe(1);

      // A hidden field may not be summed, grouped by, filtered on or sorted by.
      for (const f of hidden) {
        const refused = [
          ['records.totals', { typeId, measures: [{ fn: 'sum', field: f }] }],
          ['records.totals', { typeId, groupBy: { field: f }, measures: [{ fn: 'count' }] }],
          [
            'records.list',
            {
              typeId,
              filter: {
                v: 1,
                root: {
                  op: 'gt',
                  left: { field: f },
                  right: { value: { amount: 1, currency: 'EUR' } },
                },
              },
            },
          ],
          ['records.list', { typeId, sort: [{ field: f, dir: 'desc' }] }],
        ] as const;
        for (const [procedure, input] of refused) {
          const res = await answer(as(viewer).call(procedure, input));
          expect(res.status, `${procedure} ${JSON.stringify(input)}`).toBe(422);
          expect(leaks(JSON.stringify(res.data))).toEqual([]);
        }
      }
    }

    // Search across every type: the line is found by its product, without its money; its money
    // finds nothing.
    const found = await ok<{ rows: Row[] }>(viewer, 'records.search', { query: 'zirconreach' });
    expect(found.rows.map((r) => r.id).sort()).toEqual([line.id, interaction.id].sort());
    const foundLine = found.rows.find((r) => r.id === line.id);
    expect(foundLine?.values).not.toHaveProperty(F.unitPrice);
    expect(foundLine?.values).not.toHaveProperty(F.amount);
    expect(leaks(JSON.stringify(found))).toEqual([]);
    for (const text of ['432109', '1296327', '4321.09']) {
      const none = await ok<{ rows: Row[] }>(viewer, 'records.search', { query: text });
      expect(none.rows, `search ${text}`).toEqual([]);
    }

    // limited has no rule on the new types: it reads none of them.
    for (const typeId of [QUOTE, QUOTE_LINE, INTERACTION]) {
      const res = await answer<{ rows?: Row[] }>(
        as(ws.members.limited).call('records.list', { typeId }),
      );
      expect(res.status, `limited list ${typeId}`).toBe(403);
      expect(leaks(JSON.stringify(res.data))).toEqual([]);
    }
    const limitedFound = await ok<{ rows: Row[] }>(ws.members.limited, 'records.search', {
      query: 'zirconreach',
    });
    expect(limitedFound.rows).toEqual([]);
  });

  it('records.exportCsv writes the viewer no money column of quote or quote_line', async () => {
    for (const typeId of [QUOTE, QUOTE_LINE, INTERACTION]) {
      const out = await ok<{ csv: string; rows: number }>(ws.members.viewer, 'records.exportCsv', {
        typeId,
      });
      expect(out.rows).toBe(1);
      const header = out.csv.split('\r\n')[0]?.split(',') ?? [];
      expect(header).toContain('id');
      for (const column of MONEY_COLUMNS) expect(header, `${typeId}`).not.toContain(column);
      expect(leaks(out.csv)).toEqual([]);
    }
    const lines = await ok<{ csv: string }>(ws.members.viewer, 'records.exportCsv', {
      typeId: QUOTE_LINE,
    });
    expect(lines.csv).toContain(PRODUCT);
  });

  it('print.preview of the quote template prints the viewer no money and refuses limited', async () => {
    const preview = (m: Member) =>
      answer<{ html: string }>(as(m).call('print.preview', { pageId: PAGE, recordId: quote.id }));
    const shown = await preview(ws.members.admin);
    expect(shown.status, JSON.stringify(shown.data)).toBe(200);
    expect(shown.data.html).toContain('12,963.27');
    const number = String(
      (
        await ok<Row>(ws.members.admin, 'records.get', {
          typeId: QUOTE,
          id: quote.id,
        })
      ).values[F.number],
    );
    expect(shown.data.html).toContain(number);

    const seenByViewer = await preview(ws.members.viewer);
    expect(seenByViewer.status, JSON.stringify(seenByViewer.data)).toBe(200);
    expect(seenByViewer.data.html).toContain(number);
    expect(seenByViewer.data.html).toContain(PRODUCT);
    expect(leaks(seenByViewer.data.html)).toEqual([]);

    const refused = await preview(ws.members.limited);
    expect(refused.status).toBe(404);
    expect(JSON.stringify(refused.data)).toContain('NOT_FOUND');
  });

  it("the AI chat's tools give the viewer no money field of quote or quote_line", async () => {
    const ask = (m: Member) =>
      ok<{ answer: string }>(m, 'ai.ask', {
        messages: [{ role: 'user', content: 'quote money please' }],
      });
    type Schema = { recordTypes: { id: string; fields: { id: string }[] }[] };
    const fieldsOf = (schema: Schema, typeId: string) =>
      schema.recordTypes.find((t) => t.id === typeId)?.fields.map((f) => f.id) ?? [];

    const adminAnswer = await ask(ws.members.admin);
    const adminResults = lastResults();
    const adminSchema = adminResults.find((r) => r.name === 'describe_schema')?.output as Schema;
    expect(fieldsOf(adminSchema, QUOTE)).toContain(F.total);
    expect(fieldsOf(adminSchema, QUOTE_LINE)).toEqual(
      expect.arrayContaining([F.unitPrice, F.amount]),
    );
    expect(adminResults.every((r) => !r.isError)).toBe(true);
    expect(leaks(JSON.stringify(adminResults) + adminAnswer.answer).length).toBeGreaterThan(0);

    const viewerAnswer = await ask(ws.members.viewer);
    const results = lastResults();
    expect(results.map((r) => r.name)).toEqual([
      'describe_schema',
      'list_records',
      'list_records',
      'totals',
      'totals',
    ]);
    const schema = results[0]?.output as Schema;
    expect(fieldsOf(schema, QUOTE)).toContain(F.number);
    expect(fieldsOf(schema, QUOTE)).not.toContain(F.total);
    expect(fieldsOf(schema, QUOTE_LINE)).toContain(F.product);
    expect(fieldsOf(schema, QUOTE_LINE)).not.toContain(F.unitPrice);
    expect(fieldsOf(schema, QUOTE_LINE)).not.toContain(F.amount);
    expect(fieldsOf(schema, INTERACTION)).toContain(F.subject);
    // The lists answer without the money; the sums over a hidden field are tool errors.
    expect(results.slice(1, 3).every((r) => !r.isError)).toBe(true);
    expect(JSON.stringify(results[2]?.output)).toContain(PRODUCT);
    expect(results.slice(3).every((r) => r.isError)).toBe(true);
    const all = JSON.stringify(results) + viewerAnswer.answer;
    expect(leaks(all)).toEqual([]);
    for (const f of [F.total, F.unitPrice, F.amount]) expect(all).not.toContain(`"${f}":`);
  });
});

describe('the page Today of each member', () => {
  /** Every block of a page, parents first. */
  const nodesOf = (node: BlockNode): BlockNode[] => [
    node,
    ...(node.children ?? []).flatMap(nodesOf),
  ];
  const todayOf = async (m: Member) => {
    const { config } = await ok<{ config: ResolvedConfig }>(m, 'config.resolved', undefined);
    const page = config.pages.find((p) => p.key === 'today');
    expect(page, m.role).toBeDefined();
    expect(config.navigation[0]?.pageId, m.role).toBe(page?.id);
    return nodesOf(page?.root as BlockNode);
  };
  type Reads = { typeId: string; filter: unknown; label?: { en: string }; sort?: unknown };
  const readsOf = (n: BlockNode) => n.settings as unknown as Reads;
  const found = (node: BlockNode | undefined): Reads => {
    if (!node) throw new Error('the page has no such block');
    return readsOf(node);
  };
  /** What the member sees on Today, read as its blocks read it. */
  const seenBy = async (m: Member) => {
    const nodes = await todayOf(m);
    const tasks = found(nodes.find((n) => n.type === 'list' && readsOf(n).typeId === TASK));
    const due = found(nodes.find((n) => readsOf(n).label?.en === 'My tasks due'));
    const list = await ok<{ rows: Row[] }>(m, 'records.list', {
      typeId: tasks.typeId,
      filter: tasks.filter,
      sort: tasks.sort,
    });
    const totals = await ok<{ groups: { values: unknown[] }[] }>(m, 'records.totals', {
      typeId: due.typeId,
      filter: due.filter,
      measures: [{ fn: 'count' }],
    });
    return { waiting: list.rows.map((r) => r.values[T.title]), due: totals.groups[0]?.values[0] };
  };
  const day = (offset: number) =>
    new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

  beforeAll(async () => {
    const { admin, sales } = ws.members;
    const make = (title: string, m: Member, more: Record<string, unknown>) =>
      ok(admin, 'records.create', {
        typeId: TASK,
        values: { [T.title]: title, [T.assignee]: m.userId, ...more },
      });
    await make('Admin, next month', admin, { [T.due]: day(30), [T.done]: false });
    await make('Admin, late', admin, { [T.due]: day(-2), [T.done]: false });
    await make('Admin, done', admin, { [T.due]: day(-2), [T.done]: true });
    await make('Sales, late, never ticked', sales, { [T.due]: day(-1) });
    await make('Mover, late', ws.mover, { [T.due]: day(-1), [T.done]: false });
  });

  it('two people of one workspace see their own open tasks, by due date', async () => {
    expect(await seenBy(ws.members.admin)).toEqual({
      waiting: ['Admin, late', 'Admin, next month'],
      due: 1,
    });
    expect(await seenBy(ws.members.sales)).toEqual({
      waiting: ['Sales, late, never ticked'],
      due: 1,
    });
  });

  it('a member with only a role of the company has Today, with no block that reads what the role may not', async () => {
    const mover = ws.mover;
    const actor = { userId: null, staffId: null, requestId: 'crm-today' };
    await setUserRoles(ws.db, actor, mover.userId, [PLAIN_ROLE]);
    // Neither task nor deal may be read: the blocks on them are gone, headings included, and the
    // text that says why is left. Nothing on the page names a record type, so it asks for none.
    const plain = await todayOf(mover);
    expect(plain.map((n) => n.type)).toEqual(['text']);
    expect(JSON.stringify(plain)).toContain('What your role cannot open is not listed here.');
    expect(JSON.stringify(plain)).not.toContain('typeId');
    const refused = await answer(as(mover).call('records.list', { typeId: TASK }));
    expect(refused.status).not.toBe(200);

    // With the right on tasks: the member's own tasks, and still nothing of the deals.
    await setUserRoles(ws.db, actor, mover.userId, [TASKS_ROLE]);
    expect((await todayOf(mover)).map((n) => n.type)).toEqual(['text', 'figure', 'text', 'list']);
    expect(await seenBy(mover)).toEqual({ waiting: ['Mover, late'], due: 1 });

    // `limited` may read deals and no task.
    const limited = await todayOf(ws.members.limited);
    expect(limited.map((n) => n.type)).toEqual(['text', 'figure', 'list']);
  });
});

// The pages of the inbox and the meetings (step TUI17S16, QU17.25). Last in the file: it switches
// two features on for the workspace.
describe('the pages Inbox, Conversation and Meetings as each role reaches them', () => {
  const PAGES = ['conversation', 'inbox', 'meeting', 'meetings'].map(
    (key) => objectOf('page', key).id,
  );
  const ENTRIES = ['nav_inbox', 'nav_meetings'].map((key) => objectOf('nav_item', key).id);
  interface Resolved {
    config: { pages: { id: string }[]; navigation: { id: string; pageId?: string }[] };
  }
  /** What `config.resolved` gives the member of them, through an app that starts now. */
  const reached = async (m: Member) => {
    const res = await answer<Resolved>(
      testApp({ roles: createRoleCache({ ttlMs: 0 }) })
        .as(m.session, ws.host)
        .call('config.resolved', undefined),
    );
    expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(200);
    const { pages, navigation } = res.data.config;
    return {
      pages: PAGES.filter((id) => pages.some((p) => p.id === id)),
      entries: ENTRIES.filter((id) => navigation.some((i) => i.id === id)),
    };
  };
  const TEMPLATE_ROLES = ['admin', 'sales', 'viewer'] as const;

  it('no role reaches one while the features are off', async () => {
    for (const role of [...TEMPLATE_ROLES, 'limited'] as const) {
      expect(await reached(ws.members[role]), role).toEqual({ pages: [], entries: [] });
    }
  });

  it('each role of the template reaches all of them with the features on', async () => {
    await grantFeatures(ws.tenantId, ['inbox.core', 'schedule.core']);
    for (const role of TEMPLATE_ROLES) {
      expect(await reached(ws.members[role]), role).toEqual({ pages: PAGES, entries: ENTRIES });
    }
    // A role of the workspace's own is not among the roles of the template's pages.
    expect(await reached(ws.members.limited)).toEqual({ pages: [], entries: [] });
  });
});
