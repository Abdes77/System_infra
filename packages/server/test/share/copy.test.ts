// `makeScreenCopy` and `mayExport`: a screen as a PDF on a real workspace, through the stand-in
// renderer. `admin` sees every field; `limited`'s role hides the deal's amount; `sales` reads every
// deal and may export the won ones only.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ConfigObject } from '@erp/config';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createAttributeCache, createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { exportAccess } from '../../src/print/access.ts';
import { mayExport, mayExportTypes } from '../../src/reports/may-export.ts';
import { makeScreenCopy, ScreenCopyError, type ScreenCopyInput } from '../../src/share/copy.ts';
import type { ScreenTree } from '../../src/share/page.ts';
import {
  accessOf,
  dealField,
  grantFeatures,
  type PrintWorkspace,
  printWorkspace,
} from '../print/support.ts';
import { COMPANY, objectOf } from '../procedures/support.ts';
import {
  AMOUNT,
  CLOSE,
  DEAL,
  DEAL_COMPANY,
  MARK,
  NAME,
  OWNER,
  reportEnv,
  STAGE,
} from '../reports/support.ts';
import { listFails } from './send-support.ts';
import { screenBlock as block, screenTree } from './support.ts';

const stubEnv = reportEnv();

type Who = 'admin' | 'limited' | 'sales' | 'viewer' | 'mover';
let ws: PrintWorkspace;
let features: readonly string[];
const access = {} as Record<Who, Awaited<ReturnType<typeof accessOf>>>;
const dealIds: string[] = [];

/** The amounts of the deals and their total, in minor units and as they may be printed. */
const AMOUNTS = [
  ...['123456', '654321', '777777', '1234.56', '6543.21', '7777.77'],
  ...['1,234', '6,543', '7,777', '1.2K', '6.5K', '7.8K'],
];

const mine = {
  v: 1,
  root: { op: 'startsWith', left: { field: NAME }, right: { value: MARK } },
};

const WON_EXPORT = newId();
const wonExport = {
  id: WON_EXPORT,
  kind: 'role',
  key: 'x_share_won_export',
  rev: 1,
  body: {
    name: { en: 'Exports won deals' },
    grants: {},
    rules: {
      [DEAL]: {
        read: { allow: true },
        actions: {
          export: {
            allow: true,
            when: { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'won' } } },
          },
        },
      },
    },
  },
} as ConfigObject;

/** Reads every deal and may export none; reads no company. */
const NO_EXPORT = newId();
const noExport = {
  id: NO_EXPORT,
  kind: 'role',
  key: 'x_share_no_export',
  rev: 1,
  body: {
    name: { en: 'Exports nothing' },
    grants: {},
    rules: { [DEAL]: { read: { allow: true }, actions: { export: { allow: false } } } },
  },
} as ConfigObject;
/** Reads and exports every deal; reads every company and may export none. */
const NO_COMPANY = newId();
const noCompany = {
  id: NO_COMPANY,
  kind: 'role',
  key: 'x_share_no_company',
  rev: 1,
  body: {
    name: { en: 'Exports no company' },
    grants: {},
    rules: {
      [DEAL]: { read: { allow: true } },
      [COMPANY]: { read: { allow: true }, actions: { export: { allow: false } } },
    },
  },
} as ConfigObject;
/** The same, but reads a deal through its company only. */
const LINKED = newId();
const linked = {
  ...noCompany,
  id: LINKED,
  key: 'x_share_linked',
  body: {
    name: { en: 'Reads deals of companies' },
    grants: {},
    rules: {
      [DEAL]: { read: { allow: true, via: [{ field: DEAL_COMPANY }] } },
      [COMPANY]: { read: { allow: true }, actions: { export: { allow: false } } },
    },
  },
} as ConfigObject;
/** The name of a deal's company, computed. */
const COMPANY_NAME = newId();
const companyName = dealField(COMPANY_NAME, 'x_share_company_name', {
  type: 'text',
  computed: { formula: 'company.name' },
});
/** The day a deal ends, for the calendars. */
const ENDS = newId();
const endsOn = dealField(ENDS, 'x_share_ends_on', { type: 'date' });
/** The line of a copy whose sender may not export all they read. */
const EXPORT_LINE =
  'Records that the sender may not export are not in this copy, and no figure counts them.';

/** Every block that could print an amount. */
const amountScreen = (): ScreenTree =>
  screenTree([
    block('figure', {
      typeId: DEAL,
      filter: mine,
      measure: { fn: 'sum', field: AMOUNT },
      label: { en: 'Pipeline' },
    }),
    block('figure', { typeId: DEAL, filter: mine, measure: { fn: 'count' } }),
    block('chart', {
      typeId: DEAL,
      filter: mine,
      groupBy: { field: STAGE },
      measure: { fn: 'sum', field: AMOUNT },
      label: { en: 'By stage' },
    }),
    block('list', {
      typeId: DEAL,
      filter: mine,
      columns: [{ field: NAME }, { field: AMOUNT, total: 'sum' }],
    }),
    block('board', {
      typeId: DEAL,
      filter: mine,
      columnFieldId: STAGE,
      titleFieldId: NAME,
      sumFieldId: AMOUNT,
    }),
    block('detail', {
      typeId: DEAL,
      recordId: { value: dealIds[0] },
      sections: [{ title: { en: 'Deal' }, fields: [NAME, AMOUNT] }],
    }),
  ]);

const userIdOf = (who: Who) => (who === 'mover' ? ws.mover : ws.members[who]).userId;

const input = (
  who: Who,
  screen: ScreenTree,
  more: Partial<ScreenCopyInput> = {},
): ScreenCopyInput => ({
  db: ws.db,
  tenantId: ws.tenantId,
  userId: userIdOf(who),
  access: access[who].access,
  features,
  screen,
  title: 'Shared figures',
  lang: 'en',
  timeZone: 'UTC',
  deadline: Date.now() + 30_000,
  ...more,
});

/** The copy and the HTML the renderer got for it. */
async function copy(who: Who, screen: ScreenTree, more: Partial<ScreenCopyInput> = {}) {
  const before = readFakePdfs().length;
  const made = await makeScreenCopy(input(who, screen, more));
  const kept = readFakePdfs().slice(before);
  expect(kept).toHaveLength(1);
  return { ...made, html: kept[0]?.html ?? '' };
}

const codeOf = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ScreenCopyError) return error.code;
    throw error;
  }
  throw new Error('no error');
};

/** A renderer on this machine that answers every request with `answer`. */
async function renderer(status: number, body: Buffer): Promise<Server> {
  const server = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(status, { 'content-type': 'application/pdf' });
      res.end(body);
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  vi.stubEnv('PDF_RENDERER_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  return server;
}

beforeAll(async () => {
  stubEnv();
  ws = await printWorkspace([wonExport, noExport, noCompany, linked, companyName, endsOn]);
  await grantFeatures(ws.tenantId, ['records.csv']);
  features = (await platformApi().tenant_runtime(ws.tenantId))?.features ?? [];
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'share-copy-seed' },
    ws.members.sales.userId,
    [WON_EXPORT],
  );
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'share-copy-seed' },
    ws.members.viewer.userId,
    [NO_EXPORT],
  );
  access.viewer = await accessOf(ws, ws.members.viewer.userId);
  access.admin = await accessOf(ws, ws.members.admin.userId);
  access.limited = await accessOf(ws, ws.members.limited.userId);
  access.sales = await accessOf(ws, ws.members.sales.userId);
  for (const [name, stage, amount, owner] of [
    ['Alpha', 'lead', 123456, ws.members.admin.userId],
    ['Beta', 'won', 654321, ws.members.limited.userId],
  ] as const) {
    const row = await access.admin.store.create(DEAL, {
      values: {
        [NAME]: `${MARK} ${name}`,
        [STAGE]: stage,
        [OWNER]: owner,
        [AMOUNT]: { amount, currency: 'EUR' },
      },
    });
    dealIds.push(row.id);
  }
}, 240_000);

beforeEach(() => stubEnv());
afterEach(() => vi.unstubAllEnvs());

describe('mayExport', () => {
  it('is true with records.csv', () => {
    expect(mayExport({ features: ['core', 'records.csv'] })).toBe(true);
  });
  it('is true with reports.export', () => {
    expect(mayExport({ features: ['reports.export'] })).toBe(true);
  });
  it('is false without features', () => {
    expect(mayExport({ features: [] })).toBe(false);
  });
  it('is false with other report or file features', () => {
    expect(mayExport({ features: ['reports.pages', 'print.templates', 'records'] })).toBe(false);
  });
});

describe('the copy', () => {
  it('is made for a workspace that has records.csv and no report feature', () => {
    expect(features).toContain('records.csv');
    expect(features).not.toContain('reports.export');
    expect(features).not.toContain('reports.pages');
    expect(mayExport({ features })).toBe(true);
  });

  it('holds the values admin sees', async () => {
    const { pdf, html, missing } = await copy('admin', amountScreen());
    expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe('%PDF-');
    expect(html).toContain('Shared figures');
    expect(html).not.toContain('Screen title');
    expect(html).toContain('Pipeline');
    expect(html).toContain('€7,777.77');
    expect(html).toContain('€1,234.56');
    expect(html).toContain('€6,543.21');
    expect(html).toContain(`${MARK} Alpha`);
    expect(html).toContain('<svg');
    expect(missing).toBe(0);
  });

  it('holds no amount for a person who never sees one, in text or attribute', async () => {
    const { html } = await copy('limited', amountScreen());
    expect(html).toContain(`${MARK} Alpha`);
    for (const amount of AMOUNTS) expect(html, amount).not.toContain(amount);
  });

  it('holds no row and no figure of a record the person reads but may not export', async () => {
    const { store } = access.sales;
    expect((await store.list({ typeId: DEAL, filter: mine as never })).rows).toHaveLength(2);
    const { html } = await copy('sales', amountScreen());
    expect(html).toContain(`${MARK} Beta`);
    expect(html).toContain('€6,543.21');
    expect(html).not.toContain(`${MARK} Alpha`);
    for (const amount of ['1,234.56', '7,777.77']) expect(html, amount).not.toContain(amount);
  });

  it('reads a condition on user.id as the given person', async () => {
    const screen = screenTree([
      block('list', {
        typeId: DEAL,
        columns: [{ field: NAME }],
        filter: {
          v: 1,
          root: {
            op: 'and',
            args: [mine.root, { op: 'eq', left: { field: OWNER }, right: { var: 'user.id' } }],
          },
        },
      }),
    ]);
    const first = await copy('admin', screen);
    expect(first.html).toContain(`${MARK} Alpha`);
    expect(first.html).not.toContain(`${MARK} Beta`);
    const second = await copy('limited', screen);
    expect(second.html).toContain(`${MARK} Beta`);
    expect(second.html).not.toContain(`${MARK} Alpha`);
  });

  it('prints of a detail the named record only', async () => {
    const detail = block('detail', {
      typeId: DEAL,
      recordId: { value: dealIds[0] },
      sections: [{ title: { en: 'One deal' }, fields: [NAME, AMOUNT] }],
    });
    const { html, missing } = await copy('admin', screenTree([detail]));
    expect(html).toContain('One deal');
    expect(html).toContain(`${MARK} Alpha`);
    expect(html).toContain('€1,234.56');
    expect(html).not.toContain(`${MARK} Beta`);
    expect(missing).toBe(0);
  });

  it('prints no row for a condition on a field the person never sees', async () => {
    const over = { op: 'gt', left: { field: AMOUNT }, right: { value: 500000 } };
    const screen = screenTree([
      block('list', {
        typeId: DEAL,
        columns: [{ field: NAME }],
        filter: { v: 1, root: { op: 'and', args: [mine.root, over] } },
      }),
    ]);
    const { html, missing } = await copy('limited', screen);
    expect(html).not.toContain(`${MARK} Beta`);
    expect(missing).toBe(1);
  });

  it("prints the sender's texts as text, not as HTML", async () => {
    const hostile = '<img src=x onerror=alert(1)> <script>alert(2)</script>';
    const { html } = await copy('admin', screenTree([block('text', { text: { en: hostile } })]), {
      title: '<b>bold title</b>',
    });
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script>alert');
    expect(html).not.toContain('<b>bold title');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;b&gt;bold title');
  });

  it('counts what is missing: parts with no paper form and reads that are refused', async () => {
    const screen = screenTree([
      block('button', {}),
      block('list', {
        typeId: DEAL,
        columns: [{ field: NAME }],
        filter: mine,
        sort: [{ field: newId(), dir: 'asc' }],
      }),
    ]);
    const made = await copy('admin', screen);
    expect(made.missing).toBe(2);
    expect(made.html).toContain('A part of the screen is not in this copy: button');
    const unfit = screenTree([block('figure', { typeId: 'x' })]);
    expect((await copy('admin', unfit)).missing).toBe(1);
  });

  it('is too_large when the deadline has passed, and nothing is rendered', async () => {
    const before = readFakePdfs().length;
    const passed = input('admin', amountScreen(), { deadline: Date.now() - 1 });
    expect(await codeOf(makeScreenCopy(passed))).toBe('too_large');
    const textOnly = input('admin', screenTree([]), { deadline: Date.now() - 1 });
    expect(await codeOf(makeScreenCopy(textOnly))).toBe('too_large');
    expect(readFakePdfs()).toHaveLength(before);
  });

  it('is too_large for more on paper than one document may hold, and nothing is rendered', async () => {
    const before = readFakePdfs().length;
    const items = '- a\n'.repeat(4_900);
    const long = Array.from({ length: 5 }, () => block('text', { text: { en: items } }));
    expect(await codeOf(makeScreenCopy(input('admin', screenTree(long))))).toBe('too_large');
    expect(readFakePdfs()).toHaveLength(before);
  });

  it('says renderer_missing without a renderer', async () => {
    vi.stubEnv('PDF_RENDERER_URL', 'ftp://nowhere');
    expect(await codeOf(makeScreenCopy(input('admin', screenTree([]))))).toBe('renderer_missing');
  });

  it('says renderer_refused, and the error holds nothing of the screen', async () => {
    const server = await renderer(400, Buffer.from('no'));
    try {
      const screen = screenTree([block('text', { text: { en: 'secret words' } })]);
      const error = await makeScreenCopy(input('admin', screen)).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ScreenCopyError);
      expect((error as ScreenCopyError).code).toBe('renderer_refused');
      expect(String((error as Error).message)).toBe('screen copy: renderer_refused');
    } finally {
      server.close();
    }
  });

  it('is too_large for a PDF above the attachment limit', async () => {
    const big = Buffer.alloc(10 * 1024 * 1024 + 1);
    big.write('%PDF-1.7\n');
    const server = await renderer(200, big);
    try {
      expect(await codeOf(makeScreenCopy(input('admin', screenTree([]))))).toBe('too_large');
    } finally {
      server.close();
    }
  });

  it('ends with a line on records that may not be exported, for a sender whose right is narrower', async () => {
    const { html, missing } = await copy('sales', amountScreen());
    expect(html.split(EXPORT_LINE)).toHaveLength(2);
    expect(html.indexOf(EXPORT_LINE)).toBeGreaterThan(html.lastIndexOf(`${MARK} Beta`));
    // Which records were left out is not counted.
    expect(missing).toBe(0);
  });

  it('has no such line for a sender who may export all they read', async () => {
    for (const who of ['admin', 'limited'] as const) {
      expect((await copy(who, amountScreen())).html).not.toContain(EXPORT_LINE);
    }
  });

  it('gives no row of a type of which nothing may be exported, says so and counts it', async () => {
    const list = block('list', { typeId: DEAL, columns: [{ field: NAME }], filter: mine });
    const { html, missing } = await copy('viewer', screenTree([list]));
    expect(html).not.toContain(MARK);
    expect(html).toContain(EXPORT_LINE);
    expect(missing).toBe(1);
  });

  // ---------- a right that is narrower for another type ----------

  const seed = { userId: null, staffId: null, requestId: 'share-copy-seed' };
  /** The copy of a list of `columns` for `mover`, who holds `roleId` alone. */
  async function copyAs(roleId: string, columns: string[]) {
    await setUserRoles(ws.db, seed, ws.mover.userId, [roleId]);
    const found = await recipientAccess(ws.db, ws.tenantId, ws.mover.userId, newId(), null, {
      roles: createRoleCache(),
      attributes: createAttributeCache(),
    });
    if (!found) throw new Error('no member');
    access.mover = found;
    const list = block('list', {
      typeId: DEAL,
      columns: columns.map((field) => ({ field })),
      filter: mine,
    });
    return copy('mover', screenTree([list]));
  }
  /** Gives the first deal a company. */
  async function companyOfAlpha(): Promise<string> {
    const { store } = access.admin;
    const name = `Company ${newId()}`;
    const { id } = await store.create(COMPANY, {
      values: { [objectOf('field', 'name', COMPANY).id]: name },
    });
    const { version } = await store.get(DEAL, dealIds[0] as string);
    await store.update(DEAL, dealIds[0] as string, {
      expectedVersion: version,
      values: { [DEAL_COMPANY]: id },
    });
    return name;
  }

  it('has no such line when the right is narrower only for a type that is not on the screen', async () => {
    const { html } = await copyAs(NO_COMPANY, [NAME, AMOUNT]);
    expect(html).toContain(`${MARK} Alpha`);
    expect(html).toContain(`${MARK} Beta`);
    expect(html).not.toContain(EXPORT_LINE);
  });

  it('has the line when the right is narrower for the type of a reference on the screen', async () => {
    const company = await companyOfAlpha();
    const list = block('list', {
      typeId: DEAL,
      columns: [{ field: NAME }, { field: DEAL_COMPANY }],
      filter: mine,
    });
    expect((await copy('admin', screenTree([list]))).html).toContain(company);
    const { html } = await copyAs(NO_COMPANY, [NAME, DEAL_COMPANY]);
    expect(html).toContain(`${MARK} Alpha`);
    expect(html).not.toContain(company);
    expect(html).toContain(EXPORT_LINE);
  });

  it('counts a rule for all types for each type of the screen', async () => {
    const own = access.sales.access;
    const rules = own.policy.types[DEAL];
    if (!rules) throw new Error('no rules');
    const list = block('list', { typeId: DEAL, columns: [{ field: NAME }], filter: mine });
    const under = (all: typeof rules) =>
      copy('sales', screenTree([list]), { access: { ...own, policy: { types: {}, all } } });
    const { actions: _narrower, ...plain } = rules;
    expect((await under(rules)).html).toContain(EXPORT_LINE);
    expect((await under(plain)).html).not.toContain(EXPORT_LINE);
  });

  it('has the line when a formula over such a type is on the screen', async () => {
    const company = await companyOfAlpha();
    const { html } = await copyAs(NO_COMPANY, [NAME, COMPANY_NAME]);
    expect(html).not.toContain(company);
    expect(html).toContain(EXPORT_LINE);
  });

  it('has the line when the records of the screen are read through such a type', async () => {
    await companyOfAlpha();
    const { html } = await copyAs(LINKED, [NAME]);
    const { store } = access.mover;
    expect((await store.list({ typeId: DEAL, filter: mine as never })).rows).toHaveLength(1);
    expect(html).not.toContain(MARK);
    expect(html).toContain(EXPORT_LINE);
  });

  // ---------- the period of a calendar ----------

  /** The day of the copies of a calendar. */
  const now = new Date('2026-05-14T12:00:00.000Z');
  const MAY = 'Entries from May 1, 2026 to May 31, 2026';
  let calendars = 0;
  /** Deals of a calendar of their own, by the last word of their name, and that calendar. */
  async function calendarOf(deals: Record<string, Record<string, string>>) {
    calendars += 1;
    const mark = `Cal${MARK}x${calendars}`;
    for (const [word, values] of Object.entries(deals)) {
      await access.admin.store.create(DEAL, {
        values: { [NAME]: `${mark} ${word}`, [STAGE]: 'lead', ...values },
      });
    }
    const source = {
      ...{ typeId: DEAL, startFieldId: CLOSE, endFieldId: ENDS, titleFieldId: NAME },
      filter: { v: 1, root: { op: 'startsWith', left: { field: NAME }, right: { value: mark } } },
    };
    return { mark, screen: screenTree([block('calendar', { sources: [source] })]) };
  }

  it('holds the entries of a calendar whose end field the policy alone hides', async () => {
    const { mark, screen } = await calendarOf({
      today: { [CLOSE]: '2026-05-14', [ENDS]: '2026-05-15' },
      before: { [CLOSE]: '2026-04-30', [ENDS]: '2026-05-02' },
    });
    const own = access.admin.access;
    expect(own.config.recordTypes.find((t) => t.id === DEAL)?.fields.map((f) => f.id)).toContain(
      ENDS,
    );
    const rules = own.policy.types[DEAL];
    if (!rules) throw new Error('no rules');
    const types = { ...own.policy.types, [DEAL]: { ...rules, hidden: [...rules.hidden, ENDS] } };
    const { html, missing } = await copy('admin', screen, {
      access: { ...own, policy: { ...own.policy, types } },
      now,
    });
    expect(html).toContain(MAY);
    expect(html).toContain(`${mark} today`);
    // That this one reaches into the month is not theirs to know.
    expect(html).not.toContain(`${mark} before`);
    expect(html).not.toContain('May 15, 2026');
    expect(missing).toBe(0);
  });

  it('holds the entry of today behind 1,001 entries of last year, and none of those', async () => {
    const { mark, screen } = await calendarOf({ today: { [CLOSE]: '2026-05-14' } });
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const [layout] = await c.query<{ value: string }>(
        `select coalesce(
           (select value from tenant.storage_state where tenant_id = $1::uuid and key = 'records'),
           (select value from storage.defaults where key = 'records')) as value`,
        [ws.tenantId],
      );
      const table = layout?.value === 'split' ? 'tenant.records_v2' : 'tenant.records';
      await c.query(
        `insert into ${table} (tenant_id, id, type_id, data)
         select $1::uuid, gen_random_uuid(), $2::uuid,
                jsonb_build_object($3::text, $4::text || ' old ' || g, $5::text, '2025-05-14')
           from generate_series(1, 1001) as g`,
        [ws.tenantId, DEAL, NAME, mark, CLOSE],
      );
      await c.query('commit');
    });
    const filter = {
      v: 1,
      root: { op: 'startsWith', left: { field: NAME }, right: { value: mark } },
    } as const;
    const measures = [{ fn: 'count' as const }];
    const { groups } = await access.admin.store.totals({ typeId: DEAL, filter, measures });
    expect(groups[0]?.values[0]).toBe(1002);
    const { html, missing } = await copy('admin', screen, { now });
    expect(html).toContain(MAY);
    expect(html).toContain(`${mark} today`);
    expect(html).not.toContain(`${mark} old`);
    expect(html).not.toContain('2025');
    expect(missing).toBe(0);
  });

  it('holds an entry that began last month and reaches into this one', async () => {
    const { mark, screen } = await calendarOf({
      reaches: { [CLOSE]: '2026-04-20', [ENDS]: '2026-05-01' },
      over: { [CLOSE]: '2026-04-20', [ENDS]: '2026-04-30' },
      next: { [CLOSE]: '2026-06-01', [ENDS]: '2026-06-02' },
    });
    const { html } = await copy('admin', screen, { now });
    expect(html).toContain(`${mark} reaches`);
    expect(html).not.toContain(`${mark} over`);
    expect(html).not.toContain(`${mark} next`);
  });

  it('prints amounts as entered where the screen converts them, and says so', async () => {
    const mark = `Money${MARK}`;
    for (const [currency, amount] of Object.entries({ EUR: 123400, USD: 567800 })) {
      const values = { [NAME]: `${mark} ${currency}`, [STAGE]: 'lead' };
      await access.admin.store.create(DEAL, {
        values: { ...values, [AMOUNT]: { amount, currency } },
      });
    }
    const screen = screenTree([
      block('figure', {
        typeId: DEAL,
        filter: { v: 1, root: { op: 'startsWith', left: { field: NAME }, right: { value: mark } } },
        measure: { fn: 'sum', field: AMOUNT },
        convertMoney: true,
      }),
    ]);
    const line = 'Amounts in this copy stand in their own currencies.';
    const { html, missing } = await copy('admin', screen, {
      features: [...features, 'money.currencies'],
    });
    expect(html).toContain('€1,234.00');
    expect(html).toContain('$5,678.00');
    expect(html.split(line)).toHaveLength(2);
    expect(html.indexOf(line)).toBeGreaterThan(html.indexOf('$5,678.00'));
    expect(missing).toBe(0);
    // Without the feature the screen converts nothing.
    expect(features).not.toContain('money.currencies');
    expect((await copy('admin', screen)).html).not.toContain(line);
  });

  it('is not made when a board, a list on paper, cannot be read: the error comes out as it is', async () => {
    const board = block('board', {
      typeId: DEAL,
      filter: mine,
      columnFieldId: STAGE,
      titleFieldId: NAME,
    });
    expect((await copy('admin', screenTree([board]))).html).toContain(`${MARK} Alpha`);
    const before = readFakePdfs().length;
    const lost = new Error('connection lost');
    const { db, failed } = listFails(ws, MARK, lost);
    await expect(makeScreenCopy(input('admin', screenTree([board]), { db }))).rejects.toBe(lost);
    expect(failed()).toBe(1);
    expect(readFakePdfs()).toHaveLength(before);
  });
});

describe('the right to export a type', () => {
  const may = (who: Who, typeIds: string[]) =>
    mayExportTypes(
      exportAccess(ws.db, access[who].access, {
        userId: userIdOf(who),
        staffId: null,
        requestId: 'share-copy-types',
      }),
      typeIds,
    );

  it('is there with one of two types, also when only some of its records may be exported', async () => {
    expect(await may('sales', [COMPANY, DEAL])).toBe(true);
    expect(await may('sales', [DEAL])).toBe(true);
  });

  it('is not there with none of the types: unreadable, not exportable or unknown', async () => {
    expect(await may('sales', [COMPANY])).toBe(false);
    expect(await may('viewer', [DEAL, COMPANY])).toBe(false);
    expect(await may('admin', [newId()])).toBe(false);
    expect(await may('admin', [newId(), DEAL])).toBe(true);
  });

  it('is there when no type is named', async () => {
    expect(await may('viewer', [])).toBe(true);
  });
});
