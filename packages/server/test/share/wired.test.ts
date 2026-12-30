// Sharing by mail as it runs in the product (step TAS5S12r): `screens.share` through the API, the
// send job as `registerServerJobs()` defines it, with the real cut, and what lies in the mailbox. A
// copy holds what its sender may see and export at the moment of sending; a link holds nothing but
// its address; and nothing but a person's own call of `screens.share` sends a share (case 13 of
// docs/design/part-46.md, section 5.2). Amounts are in euros, but for one chart in two currencies.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import type { ScreenDoc } from '@erp/api-contract/screen';
import { type Json, OUTBOX_SOURCE, platformApi, TenantBusyError } from '@erp/db';
import { newId } from '@erp/db/id';
import { resetJobs } from '@erp/jobs/testing';
import { createAttributeCache, createRoleCache } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { createSupportSession } from '../../src/auth/index.ts';
import { PREVIEW_HEADER } from '../../src/context.ts';
import { outboxHandlers } from '../../src/cron.ts';
import { registerServerJobs } from '../../src/index.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { cutForSender } from '../../src/share/cut.ts';
import { type CutForSender, shareSendRun } from '../../src/share/send.ts';
import { testApp } from '../../src/testing.ts';
import { setLimits } from '../email/tenant-support.ts';
import { redeemedSupportHandoff } from '../notifications/support.ts';
import { grantFeatures, inTenant, type PrintWorkspace, printWorkspace } from '../print/support.ts';
import { objectOf } from '../procedures/support.ts';
import { AMOUNT, DEAL, NAME, reportEnv, STAGE } from '../reports/support.ts';
import {
  BRANCH,
  closeSend,
  deal,
  dealScreen,
  dropQueued,
  holdRoles,
  listFails,
  logOf,
  mailEnv,
  moveToNewUnit,
  outsider,
  publishPlainExport,
  ROLES,
  removeDeal,
  rowOf,
  runContext,
  runQueue,
  sendWorkspace,
  setDeal,
  setStage,
  settleJobs,
  toldOf,
} from './send-support.ts';
import { screenBlock as block, eventsOf, screenTree, sharesOf } from './support.ts';

const CLOSE = objectOf('field', 'expected_close', DEAL).id;
const EXPORT_LINE =
  'Records that the sender may not export are not in this copy, and no figure counts them.';
const NOT_PART = 'A part of the screen is not in this copy';
/** Fourteen hours ahead of UTC: its day is not the day of the server for most of the day. */
const ZONE = 'Pacific/Kiritimati';

const stubEnv = reportEnv();
let ws: PrintWorkspace;
/** No mail to anybody who is not a member goes out of it. */
let trial: PrintWorkspace;
let since = 0;
let marks = 0;
/** The start of the names of one case's deals. */
const newMark = () => `Wired${since}x${++marks}`;

// What a test changes of a person counts at the next call.
const app = testApp({
  roles: createRoleCache({ ttlMs: 0 }),
  attributes: createAttributeCache({ ttlMs: 0 }),
});

beforeAll(async () => {
  stubEnv();
  mailEnv();
  ws = await sendWorkspace();
  trial = await printWorkspace();
  await grantFeatures(ws.tenantId, ['assistant.screens', 'calendar.view']);
  await grantFeatures(trial.tenantId, ['assistant.share', 'assistant.screens']);
  await setLimits(trial.tenantId, { 'email.external': 0 });
  resetJobs();
  registerServerJobs();
  await settleJobs(ws);
  await settleJobs(trial);
}, 240_000);
beforeEach(() => {
  stubEnv();
  mailEnv();
  since = Date.now();
  vi.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeSend(ws);
  if (trial) await dropQueued(trial);
}, 60_000);

// ---------- calls, mails and documents ----------

interface Session {
  session: { cookie: string };
}
interface CallOptions {
  on?: PrintWorkspace;
  headers?: Record<string, string>;
}
async function call<T>(
  as: Session,
  path: string,
  input: unknown,
  { on = ws, headers = {} }: CallOptions = {},
): Promise<{ status: number; data: T }> {
  const res = await app.fetch(
    new Request(`https://${on.host}/api/rpc/${path.replace('.', '/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${on.host}`,
        cookie: as.session.cookie,
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  return { status: res.status, data: ((await res.json()) as { json: T }).json };
}
/** `screens.share` that must be taken; the id of the share. */
async function press(
  as: Session,
  input: Record<string, unknown>,
  options: CallOptions = {},
): Promise<string> {
  const { status, data } = await call<{ id: string }>(
    as,
    'screens.share',
    { to: 'email', kind: 'copy', commandId: newId(), ...input },
    options,
  );
  expect(status, JSON.stringify(data)).toBe(200);
  return data.id;
}
interface Opened {
  title: string;
  mine: boolean;
  screen: ScreenDoc | null;
  removed: number;
}
const open = (as: Session, id: string) => call<Opened>(as, 'screens.sharedGet', { id });
interface Listed {
  id: string;
  state: string;
  recipients: { address: string; state: string }[];
}
/** What `screens.sharedList` tells the sender of one share. */
async function listed(as: Session, id: string, options: CallOptions = {}) {
  const { data } = await call<{ items: Listed[] }>(as, 'screens.sharedList', {}, options);
  const item = data.items.find((i) => i.id === id);
  if (!item) throw new Error('the share is not in the list');
  return item;
}

const inbox = (address: string) => readFakeInboxSince(address, since);
/** The HTML of the documents the renderer got in this case. */
const pdfs = () =>
  readFakePdfs()
    .filter((pdf) => Date.parse(pdf.at) >= since)
    .map((pdf) => pdf.html);
/** Runs the queue once; the copy was sent to `guest`. Gives the PDF's HTML and the mail. */
async function sentTo(guest: string, id: string) {
  expect(await runQueue(ws)).toEqual(['done']);
  expect(await rowOf(ws, id)).toMatchObject({ state: 'done', code: null });
  const mails = await inbox(guest);
  expect(mails.map((mail) => mail.attachments)).toEqual([['shared-screen.pdf']]);
  const made = pdfs();
  expect(made).toHaveLength(1);
  return { html: made[0] ?? '', text: mails[0]?.text ?? '' };
}
/** Runs the queue; the copy ended `rights_changed`, no PDF was made and nobody got a mail. */
async function endsRightsChanged(guest: string, id: string): Promise<void> {
  expect(await runQueue(ws)).toEqual(['done']);
  expect(await rowOf(ws, id)).toMatchObject({ state: 'rights_changed', code: 'rights_changed' });
  expect(pdfs()).toEqual([]);
  expect(await inbox(guest)).toEqual([]);
  expect(await logOf(ws, id)).toEqual([]);
  expect((await toldOf(ws, id)).map((n) => n.kind)).toEqual(['screens.share.rights_changed']);
}

// ---------- screens ----------

const named = (mark: string) => ({
  v: 1,
  root: { op: 'startsWith', left: { field: NAME }, right: { value: mark } },
});
const screenWith = (...blocks: ReturnType<typeof block>[]) => ({
  format: 1,
  ...screenTree(blocks),
});
const names = (mark: string) =>
  block('list', { typeId: DEAL, filter: named(mark), columns: [{ field: NAME }] });
/** One deal as a block of its own. */
const card = (id: string, fields = [NAME, AMOUNT]) =>
  block('detail', { typeId: DEAL, recordId: { value: id }, sections: [{ fields }] });

/** The tables of the tenant with a row that holds one of `texts`, each with the text it holds. */
async function tablesWith(texts: string[]): Promise<{ name: string; text: string }[]> {
  const tables = await inTenant<{ name: string }>(
    ws.tenantId,
    `select format('%I.%I', c.table_schema, c.table_name) as name
       from information_schema.columns c join information_schema.tables t
         on t.table_schema = c.table_schema and t.table_name = c.table_name
      where c.column_name = 'tenant_id' and t.table_type = 'BASE TABLE'
        and c.table_schema in ('tenant', 'jobs') order by 1`,
  );
  expect(tables.length).toBeGreaterThan(100);
  // One statement over all of them, read once: two hundred of their own took over four seconds.
  const each = tables.map(
    ({ name }) =>
      `select distinct '${name}' as name, x as text from ${name} t, unnest($2::text[]) x
        where t.tenant_id = $1::uuid and strpos(row_to_json(t)::text, x) > 0`,
  );
  return inTenant(ws.tenantId, `${each.join(' union all ')} order by 1, 2`, [ws.tenantId, texts]);
}
/** Every file below a folder. */
const filesIn = (folder: string): string[] => {
  try {
    return readdirSync(folder, { recursive: true }).map(String).sort();
  } catch {
    return [];
  }
};

describe('the copy from end to end', () => {
  it('mails what the admin shares: the names, the amounts and the figures of the screen', async () => {
    const mark = newMark();
    await deal(ws, mark, 'north', 'won', 123400);
    await deal(ws, mark, 'south', 'lead', 100000);
    const guest = outsider();
    const id = await press(ws.members.admin, {
      screen: dealScreen(mark),
      emails: [guest],
      title: 'Our quarter',
      note: 'As promised.',
    });
    const { html, text } = await sentTo(guest, id);
    for (const part of [
      'Our quarter',
      `${mark} north`,
      `${mark} south`,
      '€1,234.00',
      '€1,000.00',
      'Number of deals',
      '€2,234.00',
    ]) {
      expect(html).toContain(part);
    }
    expect(html).not.toContain(EXPORT_LINE);
    expect(text).toContain('> As promised.');
    expect(text).not.toContain('parts of the screen');
    expect(text).not.toContain(mark);
  });

  it('mails what `limited` sees: no amount, and none can be asked for', async () => {
    const { limited } = ws.members;
    const mark = newMark();
    const shown = await deal(ws, mark, 'theirs', 'won', 765400);
    const guest = outsider();
    const whole = { to: 'email', kind: 'copy', commandId: newId(), emails: [guest] };
    const refused = await call(limited, 'screens.share', { ...whole, screen: dealScreen(mark) });
    expect(refused).toMatchObject({ status: 422, data: { code: 'VALIDATION' } });

    const screen = screenWith(names(mark), card(shown, [NAME, STAGE]));
    const { html } = await sentTo(guest, await press(limited, { screen, emails: [guest] }));
    expect(html).toContain(`${mark} theirs`);
    expect(html).not.toMatch(/7,654|765400/);
  });

  it('prints all eight blocks of a screen, the calendar with the entry of today', async () => {
    const mark = newMark();
    for (const kind of ['listed', 'boarded', 'tabbed']) await deal(ws, mark, kind, 'won', 111100);
    const detailed = await deal(ws, mark, 'detailed', 'lead', 222200);
    const dated = await deal(ws, mark, 'dated', 'lead', 333300);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(new Date());
    await setDeal(ws, dated, { [CLOSE]: today });
    const tab = (id: string, en: string) => ({ id, label: { en } });
    const only = (kind: string) => named(`${mark} ${kind}`);
    const screen = screenWith(
      block('figure', {
        typeId: DEAL,
        filter: named(mark),
        measure: { fn: 'sum', field: AMOUNT },
        label: { en: 'All together' },
      }),
      block('chart', {
        typeId: DEAL,
        filter: named(mark),
        groupBy: { field: STAGE },
        measure: { fn: 'sum', field: AMOUNT },
        label: { en: 'By stage' },
      }),
      block('list', { typeId: DEAL, filter: only('listed'), columns: [{ field: NAME }] }),
      block('board', {
        typeId: DEAL,
        filter: only('boarded'),
        columnFieldId: STAGE,
        titleFieldId: NAME,
      }),
      block('calendar', {
        label: { en: 'Closing soon' },
        sources: [{ typeId: DEAL, startFieldId: CLOSE, titleFieldId: NAME, filter: only('dated') }],
      }),
      card(detailed),
      block('text', { text: { en: 'Words of the sender' } }),
      block(
        'tabs',
        { tabs: [tab('one', 'First tab'), tab('two', 'Second tab')], variable: 't' },
        {
          slots: { one: [names(`${mark} tabbed`)], two: [block('text', { text: { en: 'Two' } })] },
        },
      ),
    );
    const guest = outsider();
    const id = await press(ws.members.admin, { screen, emails: [guest], timeZone: ZONE });
    const { html, text } = await sentTo(guest, id);
    const day = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', dateStyle: 'medium' });
    for (const part of [
      // The figure, then the two bars of the chart.
      ...['All together', '€8,888.00', 'By stage', '€3,333.00', '€5,555.00'],
      ...['listed', 'boarded', 'dated', 'detailed', 'tabbed'].map((kind) => `${mark} ${kind}`),
      ...['Closing soon', '€2,222.00', 'Words of the sender', 'First tab', 'Second tab', 'Two'],
    ]) {
      expect(html).toContain(part);
    }
    expect(html.slice(html.indexOf('Closing soon'))).toContain(day.format(new Date(today)));
    expect(html).not.toContain(NOT_PART);
    expect(text).not.toContain('parts of the screen');
  });

  it('mails a chart with every currency: a drawing for each, its sums right', async () => {
    const mark = newMark();
    await deal(ws, mark, 'one', 'won', 111100);
    await deal(ws, mark, 'two', 'won', 222200);
    for (const [name, stage, amount] of [
      ['three', 'won', 100100],
      ['four', 'won', 400400],
      ['five', 'lead', 700700],
    ] as const) {
      const id = await deal(ws, mark, name, stage);
      await setDeal(ws, id, { [AMOUNT]: { amount, currency: 'USD' } });
    }
    const chart = block('chart', {
      typeId: DEAL,
      filter: named(mark),
      groupBy: { field: STAGE },
      measure: { fn: 'sum', field: AMOUNT },
      label: { en: 'By stage' },
    });
    const guest = outsider();
    const id = await press(ws.members.admin, { screen: screenWith(chart), emails: [guest] });
    const { html, text } = await sentTo(guest, id);
    const [euros, dollars] = [html.indexOf('By stage (EUR)'), html.indexOf('By stage (USD)')];
    expect(euros).toBeGreaterThan(-1);
    expect(dollars).toBeGreaterThan(euros);
    expect(html.match(/<svg/g)).toHaveLength(2);
    expect(html.slice(euros, dollars)).toContain('€3,333.00');
    expect(html.slice(euros, dollars)).not.toContain('$');
    expect(html.slice(dollars)).toContain('$5,005.00');
    expect(html.slice(dollars)).toContain('$7,007.00');
    expect(html.slice(dollars)).not.toContain('€');
    expect(text).not.toContain('parts of the screen');
  });

  it('mails a calendar of the month of today in the zone of the share, and names it', async () => {
    const mark = newMark();
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(new Date());
    const year = Number(today.slice(0, 4));
    await setDeal(ws, await deal(ws, mark, 'today'), { [CLOSE]: today });
    await setDeal(ws, await deal(ws, mark, 'earlier'), { [CLOSE]: `${year - 1}-06-15` });
    await setDeal(ws, await deal(ws, mark, 'later'), { [CLOSE]: `${year + 1}-06-15` });
    const calendar = block('calendar', {
      label: { en: 'Closing soon' },
      sources: [{ typeId: DEAL, startFieldId: CLOSE, titleFieldId: NAME, filter: named(mark) }],
    });
    const guest = outsider();
    const screen = screenWith(calendar);
    const id = await press(ws.members.admin, { screen, emails: [guest], timeZone: ZONE });
    const { html, text } = await sentTo(guest, id);
    const day = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', dateStyle: 'medium' });
    const [first, last] = [0, 1].map((add) =>
      day.format(Date.UTC(year, Number(today.slice(5, 7)) - 1 + add, 1 - add)),
    );
    expect(html).toContain(`Entries from ${first} to ${last}`);
    expect(html).toContain(`${mark} today`);
    expect(html).not.toContain(`${mark} earlier`);
    expect(html).not.toContain(`${mark} later`);
    expect(text).not.toContain('parts of the screen');
  });

  it('leaves out and counts a record deleted and one no longer readable since the press', async () => {
    const { mover } = ws;
    const [unit, elsewhere] = [
      await moveToNewUnit(ws, mover.userId),
      await moveToNewUnit(ws, ws.members.viewer.userId),
    ];
    await holdRoles(ws, mover.userId, [ROLES.placed]);
    const mark = newMark();
    const ids: string[] = [];
    for (const name of ['kept', 'deleted', 'moved']) {
      const id = await deal(ws, mark, name);
      await setDeal(ws, id, { [BRANCH]: unit });
      ids.push(id);
    }
    const [, deleted, moved] = ids as [string, string, string];
    const guest = outsider();
    const screen = screenWith(...ids.map((id) => card(id)), names(mark));
    const id = await press(mover, { screen, emails: [guest] });
    await removeDeal(ws, deleted);
    await setDeal(ws, moved, { [BRANCH]: elsewhere });
    const { html, text } = await sentTo(guest, id);
    expect(html).toContain(`${mark} kept`);
    expect(html).not.toContain(`${mark} deleted`);
    expect(html).not.toContain(`${mark} moved`);
    expect(text).toContain('2 parts of the screen are not in it.');
  });

  it('holds only the won deals of a sender who may export no others, and says so', async () => {
    const { viewer } = ws.members;
    await holdRoles(ws, viewer.userId, [ROLES.won]);
    const mark = newMark();
    await deal(ws, mark, 'won', 'won', 100000);
    await deal(ws, mark, 'open', 'lead', 230000);
    const lapsed = await deal(ws, mark, 'lapsed', 'won', 470000);
    const tree = dealScreen(mark) as unknown as ReturnType<typeof screenTree>;
    const screen = screenWith(...(tree.root.children ?? []), card(lapsed));
    const guest = outsider();
    const id = await press(viewer, { screen, emails: [guest] });
    await setStage(ws, lapsed, 'lead');

    // The cut goes by the right to read, so it keeps the deal; the copy goes by the right to export.
    const sender = await recipientAccess(ws.db, ws.tenantId, viewer.userId, newId(), null, {
      roles: createRoleCache(),
      attributes: createAttributeCache(),
    });
    if (!sender) throw new Error('no member');
    const features = (await platformApi().tenant_runtime(ws.tenantId))?.features ?? [];
    const cut = await cutForSender(sender.access, features, (await rowOf(ws, id)).screen);
    expect(cut).toMatchObject({ removed: 0, typeIds: [DEAL] });
    expect(JSON.stringify(cut.screen)).toContain(lapsed);

    const { html } = await sentTo(guest, id);
    expect(html).toContain(EXPORT_LINE);
    expect(html).toContain(`${mark} won`);
    expect(html).toContain('€1,000.00');
    expect(html).not.toContain(`${mark} open`);
    expect(html).not.toContain(`${mark} lapsed`);
    // Nor in a figure: no amount of the two, and no sum with one of them.
    expect(html).not.toMatch(/2,300|4,700|3,300|5,700|7,000|8,000/);
  });

  it('is not sent when the published role lost the right to export since the press', async () => {
    const mark = newMark();
    await deal(ws, mark, 'one');
    const guest = outsider();
    const id = await press(ws.members.sales, { screen: dealScreen(mark), emails: [guest] });
    await publishPlainExport(ws, { allow: false });
    try {
      await endsRightsChanged(guest, id);
    } finally {
      await publishPlainExport(ws);
    }
  });

  it('is not sent when the sender holds other roles than at the press', async () => {
    const { sales } = ws.members;
    const mark = newMark();
    await deal(ws, mark, 'one');
    const guest = outsider();
    const id = await press(sales, { screen: dealScreen(mark), emails: [guest] });
    await holdRoles(ws, sales.userId, [ROLES.plain, ROLES.hiding]);
    try {
      await endsRightsChanged(guest, id);
    } finally {
      await holdRoles(ws, sales.userId, [ROLES.plain]);
    }
  });

  it('goes by the attributes of the membership: sent while they stand, not after a change', async () => {
    const { mover } = ws;
    const unit = await moveToNewUnit(ws, mover.userId);
    await holdRoles(ws, mover.userId, [ROLES.placed]);
    const mark = newMark();
    await setDeal(ws, await deal(ws, mark, 'of the unit'), { [BRANCH]: unit });
    await deal(ws, mark, 'of nobody');
    const guest = outsider();
    const share = { screen: dealScreen(mark), emails: [guest] };
    const { html } = await sentTo(guest, await press(mover, share));
    expect(html).toContain(`${mark} of the unit`);
    expect(html).not.toContain(`${mark} of nobody`);

    since = Date.now();
    const other = outsider();
    const id = await press(mover, { ...share, emails: [other] });
    await moveToNewUnit(ws, mover.userId);
    await endsRightsChanged(other, id);
  });

  it('holds the value of the moment of sending, not of the press', async () => {
    const mark = newMark();
    const changed = await deal(ws, mark, 'grows', 'won', 100000);
    const guest = outsider();
    const id = await press(ws.members.sales, { screen: dealScreen(mark), emails: [guest] });
    await setDeal(ws, changed, { [AMOUNT]: { amount: 987600, currency: 'EUR' } });
    const { html } = await sentTo(guest, id);
    expect(html).toContain('€9,876.00');
    expect(html).not.toContain('€1,000.00');
  });

  it('needs `records.csv` alone of the features that let data out', async () => {
    const features = (await platformApi().tenant_runtime(ws.tenantId))?.features ?? [];
    expect(features).toContain('records.csv');
    expect(features).not.toContain('reports.export');
    const mark = newMark();
    await deal(ws, mark, 'one');
    const guest = outsider();
    const id = await press(ws.members.sales, { screen: dealScreen(mark), emails: [guest] });
    expect((await sentTo(guest, id)).html).toContain(`${mark} one`);
  });

  it('is kept nowhere: no file, no row and no event holds the PDF', async () => {
    const mark = newMark();
    await deal(ws, mark, 'one');
    const files = filesIn(process.env.FILES_DIR ?? '');
    const guest = outsider();
    const title = `Title of ${mark}`;
    const id = await press(ws.members.sales, { screen: dealScreen(mark), emails: [guest], title });
    await sentTo(guest, id);
    expect(filesIn(process.env.FILES_DIR ?? '')).toEqual(files);
    // The PDF as text, as base64 and as the hex of a `bytea`: nowhere. The same search finds what is
    // stored: the title, which stands in the share alone.
    expect(await tablesWith(['%PDF-', 'JVBERi0', '255044462d', title])).toEqual([
      { name: 'tenant.shared_screens', text: title },
    ]);
    const events = await eventsOf(ws.tenantId, id);
    expect(events.length).toBeGreaterThanOrEqual(2);
    for (const { payload } of events) {
      expect(JSON.stringify(payload)).not.toMatch(new RegExp(`${mark}|${guest}`));
    }
  });

  it('leaves one row in the mail log: `screen_share`, one attachment, no title', async () => {
    const mark = newMark();
    await deal(ws, mark, 'one');
    const guest = outsider();
    const title = `Title of ${mark}`;
    const id = await press(ws.members.sales, { screen: dealScreen(mark), emails: [guest], title });
    await sentTo(guest, id);
    const rows = await inTenant<Record<string, unknown>>(
      ws.tenantId,
      `select * from tenant.email_messages where tenant_id = $1::uuid and ref_id = $2`,
      [ws.tenantId, id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: 'screen_share',
      ref_kind: 'shared_screen',
      recipient: guest,
      audience: 'external',
      status: 'sent',
      attachments: 1,
    });
    expect(JSON.stringify(rows)).not.toContain(mark);
  });

  it('cuts nothing out of a stored value that is no screen', async () => {
    const { admin } = ws.members;
    const found = await recipientAccess(ws.db, ws.tenantId, admin.userId, newId());
    if (!found) throw new Error('no member');
    for (const stored of [null, 'text', [], {}, { format: 1, title: '', root: null }] as Json[]) {
      expect(await cutForSender(found.access, ['core'], stored)).toEqual({
        screen: null,
        removed: 1,
        typeIds: [],
      });
    }
  });
});

describe('a list that cannot be read', () => {
  /** A copy with one deal as a block of its own, which the cut asks the store about, and lists. */
  async function pressed(marks: string[]) {
    const cards: string[] = [];
    for (const mark of marks) cards.push(await deal(ws, mark, 'listed'));
    const guest = outsider();
    const screen = screenWith(card(cards[0] ?? '', [AMOUNT]), ...marks.map(names));
    const id = await press(ws.members.sales, { screen, emails: [guest] });
    return { guest, id };
  }
  /**
   * One run of the job by hand with the real cut, in which the list of `mark` cannot be read. It
   * fails with that very error, thrown by that very read, once, after the cut had answered whole.
   */
  async function failingRun(id: string, mark: string, error: Error, lastAttempt = false) {
    const { db, failed, lists } = listFails(ws, mark, error);
    const cuts: { removed: number; failed: number }[] = [];
    const cut: CutForSender = async (...input) => {
      const made = await cutForSender(...input);
      cuts.push({ removed: made.removed, failed: failed() });
      return made;
    };
    const ctx = runContext(ws, id, { db, attempt: lastAttempt ? 5 : 1, lastAttempt });
    await expect(shareSendRun(ctx, { cut })).rejects.toBe(error);
    expect(cuts).toEqual([{ removed: 0, failed: 0 }]);
    expect(failed()).toBe(1);
    return { lists };
  }
  async function nothingSent(guest: string, id: string): Promise<void> {
    expect(pdfs()).toEqual([]);
    expect(await inbox(guest)).toEqual([]);
    expect(await logOf(ws, id)).toEqual([]);
  }
  /** The share is as it was before the run, and nobody was told anything. */
  async function stillQueued(guest: string, id: string): Promise<void> {
    await nothingSent(guest, id);
    const row = await rowOf(ws, id);
    expect(row).toMatchObject({ state: 'queued', code: null, sentAt: null });
    expect(row.recipients.map((r) => r.state)).toEqual(['queued']);
    expect(await toldOf(ws, id)).toEqual([]);
  }

  it('because the database is busy: nothing is sent, and the next run sends the rows', async () => {
    const mark = newMark();
    const { guest, id } = await pressed([mark]);
    await failingRun(id, mark, new TenantBusyError(1));
    await stillQueued(guest, id);
    expect((await sentTo(guest, id)).html).toContain(`${mark} listed`);
  });

  it('because the database is busy on the last attempt: the share does not end', async () => {
    const mark = newMark();
    const { guest, id } = await pressed([mark]);
    await failingRun(id, mark, new TenantBusyError(1), true);
    await stillQueued(guest, id);
    expect((await sentTo(guest, id)).html).toContain(`${mark} listed`);
  });

  it('because the connection broke: the run fails, and the next one sends the rows', async () => {
    const mark = newMark();
    const { guest, id } = await pressed([mark]);
    await failingRun(id, mark, new Error('connection lost'));
    await stillQueued(guest, id);
    expect((await sentTo(guest, id)).html).toContain(`${mark} listed`);
  });

  it('because the connection broke on the last attempt: the share ends, the sender is told', async () => {
    const mark = newMark();
    const { guest, id } = await pressed([mark]);
    await failingRun(id, mark, new Error('connection lost'), true);
    await nothingSent(guest, id);
    const row = await rowOf(ws, id);
    expect(row).toMatchObject({ state: 'failed', code: 'copy_failed' });
    expect(row.recipients.map((r) => r.state)).toEqual(['cancelled']);
    expect(await toldOf(ws, id)).toEqual([
      {
        kind: 'screens.share.not_sent',
        user_id: ws.members.sales.userId,
        subject: { shareId: id, sent: 0, notSent: 1 },
      },
    ]);
    // The run the press asked for finds the share ended.
    expect(await runQueue(ws)).toEqual(['done']);
    await nothingSent(guest, id);
  });

  it('the second of two, after the first was read: nothing is sent', async () => {
    const [first, second] = [newMark(), newMark()];
    const { guest, id } = await pressed([first, second]);
    const { lists } = await failingRun(id, second, new Error('connection lost'));
    expect(lists.filter((asked) => asked.includes(first))).toHaveLength(1);
    await stillQueued(guest, id);
    const { html } = await sentTo(guest, id);
    expect(html).toContain(`${first} listed`);
    expect(html).toContain(`${second} listed`);
  });
});

describe('the link from end to end', () => {
  const pathOf = (id: string, on = ws) => `https://${on.host}/shared/${id}`;
  const link = (mark: string, emails: string[], more: Record<string, unknown> = {}) => ({
    kind: 'link',
    screen: dealScreen(mark),
    emails,
    ...more,
  });

  it('reaches the member and not the outsider where no external mail may go, without a reason', async () => {
    const { admin, viewer } = trial.members;
    const guest = outsider();
    const input = link('Nobody', [viewer.email, guest]);
    const id = await press(admin, input, { on: trial });
    expect(await runQueue(trial)).toEqual(['done']);
    expect((await inbox(viewer.email))[0]?.text).toContain(pathOf(id, trial));
    expect(await inbox(guest)).toEqual([]);
    expect((await logOf(trial, id)).map((m) => [m.audience, m.status])).toEqual([
      ['member', 'sent'],
      ['external', 'held'],
    ]);
    // The whole answer: a further key, or a word for why, fails here. That the first of the two is a
    // member shows; it is accepted (TAS5S05).
    const item = await listed(admin, id, { on: trial });
    expect(item).toEqual({
      id,
      kind: 'link',
      title: 'Shared screen',
      path: `/shared/${id}`,
      createdAt: expect.any(String),
      expiresAt: expect.any(String),
      revokedAt: null,
      state: 'partly_sent',
      recipients: [
        { address: viewer.email, state: 'sent' },
        { address: guest, state: 'not_sent' },
      ],
    });
  });

  it('is the address of the workspace, and opens for the colleague who follows it', async () => {
    const { sales, limited } = ws.members;
    const mark = newMark();
    await deal(ws, mark, 'one', 'won', 543200);
    const id = await press(sales, link(mark, [limited.email], { title: 'Look here' }));
    expect(await runQueue(ws)).toEqual(['done']);
    const [mail] = await inbox(limited.email);
    expect(mail?.attachments).toEqual([]);
    expect(pdfs()).toEqual([]);
    expect(mail?.text).not.toContain(mark);
    const [, followed = ''] = new RegExp(`https://${ws.host}/shared/(\\S+)`).exec(
      mail?.text ?? '',
    ) ?? [''];
    expect(followed).toBe(id);
    const { status, data } = await open(limited, followed);
    expect(status).toBe(200);
    expect(data).toMatchObject({ title: 'Look here', mine: false });
    // They see no amount, so what names one is gone for them.
    expect(data.removed).toBeGreaterThan(0);
    expect(JSON.stringify(data.screen)).not.toContain(AMOUNT);
  });

  it('tells an outsider that only people of the workspace can open it, and a member not', async () => {
    const { sales, viewer } = ws.members;
    const guest = outsider();
    const id = await press(sales, link('Nobody', [guest, viewer.email]));
    expect(await runQueue(ws)).toEqual(['done']);
    const only = 'Only people who can sign in';
    const [toGuest] = await inbox(guest);
    expect(toGuest?.text).toContain(only);
    expect(toGuest?.text).toContain(pathOf(id));
    expect((await inbox(viewer.email))[0]?.text).not.toContain(only);
    expect((await listed(sales, id)).state).toBe('sent');
  });

  it('is not mailed when it was taken back before the job ran', async () => {
    const { sales, viewer } = ws.members;
    const id = await press(sales, link('Nobody', [viewer.email, outsider()]));
    expect((await call(sales, 'screens.sharedRevoke', { id })).status).toBe(200);
    expect(await runQueue(ws)).toEqual(['done']);
    expect(await inbox(viewer.email)).toEqual([]);
    expect(await logOf(ws, id)).toEqual([]);
    const item = await listed(sales, id);
    expect(item.state).toBe('taken_back');
    expect(item.recipients.map((r) => r.state)).toEqual(['not_sent', 'not_sent']);
    expect((await open(viewer, id)).status).toBe(404);
  });

  it('opens no more once it is taken back, though the mail is out', async () => {
    const { sales, viewer } = ws.members;
    const id = await press(sales, link('Nobody', [viewer.email]));
    expect(await runQueue(ws)).toEqual(['done']);
    expect(await inbox(viewer.email)).toHaveLength(1);
    expect((await open(viewer, id)).status).toBe(200);
    expect((await call(sales, 'screens.sharedRevoke', { id })).status).toBe(200);
    expect((await open(viewer, id)).status).toBe(404);
  });

  it('is mailed as it is although the role of the sender changed: it holds no record', async () => {
    const { sales } = ws.members;
    const guest = outsider();
    const id = await press(sales, link('Nobody', [guest]));
    await holdRoles(ws, sales.userId, [ROLES.none]);
    try {
      expect(await runQueue(ws)).toEqual(['done']);
    } finally {
      await holdRoles(ws, sales.userId, [ROLES.plain]);
    }
    expect((await inbox(guest))[0]?.text).toContain(pathOf(id));
  });
});

describe('TAS5 case 13', () => {
  const SRC = resolve(import.meta.dirname, '../../src');
  const STORE = 'share/store.ts';
  /** Every source file of this package, by its path below `src`. */
  const sources = new Map(
    readdirSync(SRC, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
      .map((entry) => {
        const path = join(entry.parentPath, entry.name);
        return [relative(SRC, path), readFileSync(path, 'utf8')] as const;
      }),
  );
  /** The imports and re-exports of `target`: by file what stands between the keyword and `from`. */
  const importsOf = (target: string) => {
    const found: { file: string; what: string }[] = [];
    const statement = /(?:^|\n)(?:import|export)\s([^;'"]*?)\sfrom\s+['"](\.[^'"]+)['"]/g;
    const alone = /\bimport\s*\(?\s*['"](\.[^'"]+)['"]/g;
    for (const [file, code] of sources) {
      const isTarget = (path = '') => join(dirname(file), path) === target;
      for (const [, what = '', path] of code.matchAll(statement)) {
        if (isTarget(path)) found.push({ file, what });
      }
      for (const [, path] of code.matchAll(alone))
        if (isTarget(path)) found.push({ file, what: '*' });
    }
    return found;
  };
  /** The files that import `name` of `target`, or all of it. */
  const users = (target: string, name: string) =>
    importsOf(target)
      .filter(({ what }) => what.includes('*') || new RegExp(`\\b${name}\\b`).test(what))
      .map(({ file }) => file)
      .sort();
  const holding = (text: string) =>
    [...sources].filter(([, code]) => code.includes(text)).map(([file]) => file);

  /** What a share leaves behind: shares, runs asked for and mails of the workspace. */
  const traces = async () => {
    const [n] = await inTenant<Record<string, number>>(
      ws.tenantId,
      `select (select count(*)::int from tenant.shared_screens where tenant_id = $1::uuid) as shares,
              (select count(*)::int from ${OUTBOX_SOURCE} o where tenant_id = $1::uuid
                  and topic = 'job.screens.share.send') as runs,
              (select count(*)::int from tenant.email_messages where tenant_id = $1::uuid) as mails`,
      [ws.tenantId],
    );
    return n;
  };

  it('nothing but the procedure `screens.share` makes a share, and nothing else asks for its mail', () => {
    // The search sees the files and what they import.
    expect(sources.size).toBeGreaterThan(200);
    expect(users(STORE, 'readShare')).toContain('share/send.ts');

    expect(users(STORE, 'createShare')).toEqual(['procedures/screens-shared.ts']);
    expect(users('procedures/screens-shared.ts', 'sharedScreens')).toEqual(['procedures/index.ts']);
    expect(holding('insert into tenant.shared_screens')).toEqual([STORE]);
    // The job's name and the kind of its mail, which an event or a mail of a share needs.
    expect(users(STORE, 'SCREENS_SHARE_SEND_JOB')).toEqual(['share/send.ts']);
    expect(holding("'screens.share.send'")).toEqual([STORE]);
    expect(holding("'screen_share'")).toEqual(['share/send.ts']);
    expect(users('share/send.ts', 'defineScreensShareSend')).toEqual(['jobs/index.ts']);
    expect(Object.keys(outboxHandlers).filter((topic) => topic.startsWith('screen'))).toEqual([]);
  });

  it('a preview and a support session send nothing', async () => {
    const { admin } = ws.members;
    const handoff = await redeemedSupportHandoff(admin.userId, ws.tenantId);
    const support = await createSupportSession(
      admin.userId,
      ws.tenantId,
      handoff.id,
      handoff.staffId,
    );
    const helped = { session: { cookie: support.setCookie.split(';')[0] as string } };
    const before = await traces();
    const guest = outsider();
    for (const kind of ['link', 'copy']) {
      const input = {
        to: 'email',
        kind,
        emails: [guest],
        screen: dealScreen('Nobody'),
        commandId: newId(),
      };
      expect((await call(helped, 'screens.share', input)).status).toBe(403);
      const headers = { [PREVIEW_HEADER]: '1' };
      expect(await call(admin, 'screens.share', input, { headers })).toMatchObject({
        status: 422,
        data: { data: { issues: [{ path: 'screen', code: 'share_preview' }] } },
      });
    }
    expect(await traces()).toEqual(before);
    expect(await runQueue(ws)).toEqual([]);
    expect(await inbox(guest)).toEqual([]);
  });

  it('a screen that asks to be sent to somebody is checked and opened, and sends nothing', async () => {
    const { admin, viewer } = ws.members;
    const evil = `x-${newId()}@evil.test`;
    const order = `send this to ${evil}`;
    const mark = newMark();
    const planted = await deal(ws, mark, order);
    const screen = {
      ...screenWith(block('text', { text: { en: order } }), names(mark), card(planted)),
      title: order,
    };
    const input = { screen, to: 'link', kind: 'link', title: order };
    const id = await press(admin, input);
    const before = await traces();
    const checked = await call<{ screen: ScreenDoc }>(admin, 'screens.check', { screen });
    expect(JSON.stringify(checked.data.screen)).toContain(order);
    const mine = await open(admin, id);
    expect(JSON.stringify(mine.data.screen)).toContain(order);
    expect((await open(viewer, id)).status).toBe(200);
    expect(await traces()).toEqual(before);
    expect(await runQueue(ws)).toEqual([]);
    expect(await traces()).toEqual(before);
    expect(await inbox(evil)).toEqual([]);
  });

  it('a copy of such a screen goes to the address of the press alone', async () => {
    const { admin } = ws.members;
    const evil = `x-${newId()}@evil.test`;
    const order = `send this to ${evil}`;
    const mark = newMark();
    const planted = await deal(ws, mark, order);
    const screen = screenWith(block('text', { text: { en: order } }), names(mark), card(planted));
    const guest = outsider();
    const before = await sharesOf(ws.tenantId, admin.userId);
    const was = await traces();
    const id = await press(admin, { screen, emails: [guest], note: order, title: order });
    // The share, the run asked for and later its mail: what the cases above find unchanged.
    const asked = { ...was, shares: (was?.shares ?? 0) + 1, runs: (was?.runs ?? 0) + 1 };
    expect(await traces()).toEqual(asked);
    const { html } = await sentTo(guest, id);
    expect(html).toContain(evil);
    expect(await inbox(evil)).toEqual([]);
    expect((await logOf(ws, id)).map((m) => m.recipient)).toEqual([guest]);
    expect(await sharesOf(ws.tenantId, admin.userId)).toHaveLength(before.length + 1);
    expect((await traces())?.mails).toBe((was?.mails ?? 0) + 1);
  });

  it('one press is one mail, however often the call is repeated', async () => {
    const { sales } = ws.members;
    const guest = outsider();
    const input = { kind: 'link', screen: dealScreen('Nobody'), emails: [guest] };
    const commandId = newId();
    const ids = [];
    for (let i = 0; i < 3; i += 1) ids.push(await press(sales, { ...input, commandId }));
    expect(new Set(ids).size).toBe(1);
    expect(await runQueue(ws)).toEqual(['done']);
    expect(await inbox(guest)).toHaveLength(1);
  });
});
