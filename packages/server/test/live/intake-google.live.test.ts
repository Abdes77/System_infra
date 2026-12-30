// The live check of the sources `google_sheets` and `google_contacts` (Q40.252): the connectors'
// own requests, sent through the real gate with an access token made by hand, to settle what the
// report of TIMPVGS01 lists under "Not confirmed", as far as reading can. It only reads, and prints
// counts, lengths, yes or no (1 or 0), statuses and our own codes: never a cell, a title, a name, a
// Google token or the access token.
//
// Run with `INTAKE_GOOGLE_ACCESS_TOKEN=... INTAKE_GOOGLE_SPREADSHEET=... pnpm test:live
// intake-google`: a token with the scopes spreadsheets.readonly and contacts.readonly (it lives one
// hour) and the link of a test sheet. Skipped without them (docs/HUMAN_TODO.md). For every answer to
// be seen, the sheet's first tab has at least 4 rows, among its first 20 rows a cell with 0, one with
// FALSE and one with a date and time, and the address book has at least 3 contacts.
//
// Not settled here, because reading cannot: what a revoke ends, the limits, the status of an expired
// sync token, whether a deleted person's answer carries the source id (the sync read below counts
// them, should one be deleted while the run lasts), an Excel file that only lies in Drive, the life of
// a new sync token and the classes of the scopes.
import { writeSync } from 'node:fs';
import { egressFromEnv } from '@erp/egress';
import { describe, expect, it } from 'vitest';
import { policyFor } from '../../src/connectors/index.ts';
import {
  GOOGLE_CONTACTS_HOST,
  GOOGLE_SHEETS_HOST,
  googleContacts,
  googleSheets,
  isTab,
  type SheetCell,
} from '../../src/connectors/types/google.ts';
import { readLink } from '../../src/intake/sources/google-sheets-cells.ts';

const token = process.env.INTAKE_GOOGLE_ACCESS_TOKEN;
const spreadsheet = process.env.INTAKE_GOOGLE_SPREADSHEET;
if (!token || !spreadsheet) {
  writeSync(
    2,
    'live intake-google sheets: skipped, INTAKE_GOOGLE_ACCESS_TOKEN or INTAKE_GOOGLE_SPREADSHEET is not set\n',
  );
}
if (!token) {
  writeSync(2, 'live intake-google contacts: skipped, INTAKE_GOOGLE_ACCESS_TOKEN is not set\n');
}

const say = (line: string) => writeSync(2, `live intake-google: ${line}\n`);
const yes = (value: unknown) => Number(Boolean(value));
/** Under the 60 reads a minute that are assumed for a person. */
const PAUSE_MS = 1_100;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One operation through the gate. A failure is reported by its code only. */
async function call(
  def: typeof googleSheets,
  host: string,
  operation: string,
  input: Record<string, unknown>,
) {
  const op = def.operations.find((o) => o.key === operation);
  if (!op) throw new Error(`${operation} missing`);
  await sleep(PAUSE_MS);
  const { policy: extra, ...req } = op.build({ host, settings: {} }, input as never);
  let res: Awaited<ReturnType<ReturnType<typeof egressFromEnv>['request']>>;
  try {
    res = await egressFromEnv().request(
      { ...req, secrets: { oauthAccessToken: token as string } },
      { ...policyFor(def, {}), ...extra },
    );
  } catch (error) {
    throw new Error(`${operation}: ${(error as { code?: string }).code ?? 'failed'}`);
  }
  const ok = res.status >= 200 && res.status < 300;
  // An error's body would read as an empty list, so only a good answer is read.
  const read = (ok ? op.read(res) : {}) as Record<string, unknown>;
  say(
    `${operation}: status ${res.status}, bytes ${res.body.length}` +
      (read.error ? `, ${read.error}` : ''),
  );
  return { res, ok: ok && !read.error, read };
}

interface Tab {
  title: string;
  type: string;
  hidden: boolean;
  rows: number;
  columns: number;
}
interface Block {
  from: number;
  rows: (SheetCell | null)[][];
}

describe.skipIf(!token || !spreadsheet)('live intake-google sheets', () => {
  const sheets = (operation: string, input: Record<string, unknown> = {}) =>
    call(googleSheets, GOOGLE_SHEETS_HOST, operation, input);

  it('reads the structure, the first rows and the edges of a tab', async () => {
    const id = readLink(spreadsheet as string);
    if (id === null) throw new Error('INTAKE_GOOGLE_SPREADSHEET is not a link to a spreadsheet');
    const failures: string[] = [];
    const expectThat = (what: string, holds: boolean) => {
      if (!holds) failures.push(what);
    };

    const access = await sheets('check_access');
    expectThat('check_access is not 404', access.res.status === 404);

    const listed = await sheets('import_spreadsheet', { spreadsheet: id });
    if (!listed.ok) throw new Error(`import_spreadsheet: status ${listed.res.status}`);
    const all = listed.read.tabs as Tab[];
    const grids = all.filter(
      (tab) => tab.type === 'GRID' && tab.rows > 0 && tab.columns > 0 && isTab(tab.title),
    );
    say(
      `structure: tabs ${all.length}, grid with cells ${grids.length}, ` +
        `hidden ${all.filter((tab) => tab.hidden).length}`,
    );
    for (const [i, tab] of grids.entries()) {
      say(`grid ${i + 1}: rows ${tab.rows}, columns ${tab.columns}`);
    }
    const first = grids[0];
    if (!first) throw new Error('the test sheet has no tab with cells');
    const columnsOf = (tab: Tab) => Math.min(500, tab.columns);

    const heads = await sheets('import_heads', {
      spreadsheet: id,
      tabs: grids.slice(0, 20).map((tab) => ({
        tab: tab.title,
        columns: columnsOf(tab),
        to: Math.min(20, tab.rows),
      })),
    });
    expectThat('import_heads failed', heads.ok);
    if (heads.ok) {
      const found = heads.read.heads as { filled: boolean }[];
      say(`heads: tabs ${found.length}, filled ${found.filter((head) => head.filled).length}`);
    }

    const page = (tab: string, columns: number, rows: { from: number; to: number }[]) =>
      sheets('import_page', { spreadsheet: id, tab, columns, rows });
    const shape = (blocks: Block[]) =>
      blocks.map((block) => `from ${block.from} rows ${block.rows.length}`).join('; ');

    // The first 20 rows of up to 5 tabs: the kinds of cells.
    const count = { cells: 0, empty: 0, zero: 0, no: 0, date: 0, time: 0, dateTime: 0, parts: 0 };
    for (const tab of grids.slice(0, 5)) {
      const got = await page(tab.title, columnsOf(tab), [{ from: 1, to: Math.min(20, tab.rows) }]);
      expectThat('the first rows failed', got.ok);
      if (!got.ok) continue;
      for (const cell of (got.read.blocks as Block[]).flatMap((block) => block.rows).flat()) {
        if (cell === null) count.empty += 1;
        if (cell === null || !('v' in cell)) continue;
        count.cells += 1;
        if (cell.v === 0) count.zero += 1;
        if (cell.v === false) count.no += 1;
        if (cell.t === 'DATE') count.date += 1;
        if (cell.t === 'TIME') count.time += 1;
        if (cell.t !== 'DATE_TIME') continue;
        count.dateTime += 1;
        if (typeof cell.v === 'number' && !Number.isInteger(cell.v)) count.parts += 1;
      }
    }
    say(
      `first rows: cells ${count.cells}, empty between ${count.empty}, zero ${count.zero}, ` +
        `false ${count.no}, DATE ${count.date}, TIME ${count.time}, DATE_TIME ${count.dateTime}, ` +
        `DATE_TIME as a number with a fraction ${count.parts}`,
    );

    // The order of blocks, two of them equal.
    if (first.rows >= 4) {
      const asked = [
        { from: 3, to: 4 },
        { from: 1, to: 2 },
        { from: 1, to: 2 },
      ];
      const got = await page(first.title, columnsOf(first), asked);
      const blocks = got.ok ? (got.read.blocks as Block[]) : [];
      const inOrder =
        blocks.length === asked.length && asked.every(({ from }, i) => blocks[i]?.from === from);
      const alike = JSON.stringify(blocks[1]) === JSON.stringify(blocks[2]);
      say(`blocks: ${shape(blocks)}; in the order asked ${yes(inOrder)}, equal ${yes(alike)}`);
      expectThat('the blocks are not as asked', inOrder && alike);
    } else {
      say('blocks: not asked, the first tab has fewer than 4 rows');
    }

    // What no source asks: only reported.
    const past = await page(first.title, columnsOf(first), [
      { from: Math.max(1, first.rows - 1), to: first.rows + 2 },
    ]);
    if (past.ok) say(`range ending past the grid: ${shape(past.read.blocks as Block[])}`);
    const beyond = await page(first.title, columnsOf(first), [
      { from: first.rows + 1, to: first.rows + 2 },
    ]);
    if (beyond.ok) say(`range starting past the grid: ${shape(beyond.read.blocks as Block[])}`);
    await page('erp-live-no-such-tab', 1, [{ from: 1, to: 1 }]);

    expect(failures).toEqual([]);
  }, 600_000);
});

interface Person {
  metadata?: { deleted?: boolean; sources?: { type?: string; id?: string }[] };
}

describe.skipIf(!token)('live intake-google contacts', () => {
  const contacts = (operation: string, input: Record<string, unknown> = {}) =>
    call(googleContacts, GOOGLE_CONTACTS_HOST, operation, input);
  /** The page size of a full read, as the source asks for it, and a bound of pages. */
  const SIZE = 200;
  const MOST_PAGES = 50;

  it('reads pages, both tokens, the account and the groups', async () => {
    const failures: string[] = [];
    const expectThat = (what: string, holds: boolean) => {
      if (!holds) failures.push(what);
    };
    const rowsOf = (read: Record<string, unknown>) => (read.rows ?? []) as Person[];

    const access = await contacts('check_access');
    expectThat('check_access failed', access.ok);

    const counted = await contacts('import_count');
    expectThat('import_count failed', counted.ok);
    if (counted.ok) say(`contacts: ${counted.read.count}`);

    const small = await contacts('import_page', { size: 2 });
    expectThat('a page of 2 failed', small.ok);
    const next = small.read.next as string | undefined;
    say(
      `page of 2: rows ${rowsOf(small.read).length}, ` +
        `page token length ${next?.length ?? 0}, sync token ${yes(small.read.sync)}`,
    );
    if (next !== undefined) {
      const same = await contacts('import_page', { size: 2, page_token: next });
      expectThat('the next page failed', same.ok);
      if (same.ok) say(`next page, same size: rows ${rowsOf(same.read).length}`);
      // Only reported: the source keeps the size unless an answer was too large.
      const other = await contacts('import_page', { size: 3, page_token: next });
      if (other.ok) say(`next page, another size: rows ${rowsOf(other.read).length}`);
    } else {
      say('page token: none given, the address book has at most 2 contacts');
    }

    // A full read to its end, where alone the sync token is given.
    let pageToken: string | undefined;
    let sync: string | undefined;
    let pages = 0;
    do {
      const got = await contacts('import_page', {
        size: SIZE,
        ...(pageToken !== undefined && { page_token: pageToken }),
      });
      expectThat('a page of the full read failed', got.ok);
      if (!got.ok) break;
      pages += 1;
      pageToken = got.read.next as string | undefined;
      sync = got.read.sync as string | undefined;
    } while (pageToken !== undefined && pages < MOST_PAGES);
    // `more 1`: the read stopped early, so a sync token of length 0 says nothing about Google.
    say(
      `full read: pages ${pages}, more ${yes(pageToken)}, sync token length ${sync?.length ?? 0}`,
    );
    if (pageToken === undefined) {
      expectThat('the full read gave no sync token', sync !== undefined);
    }

    if (sync !== undefined) {
      const changed = await contacts('import_page', { size: SIZE, sync_token: sync });
      expectThat('the read with the sync token failed', changed.ok);
      if (changed.ok) {
        const deleted = rowsOf(changed.read).filter((row) => row.metadata?.deleted === true);
        const withId = deleted.filter((row) =>
          row.metadata?.sources?.some((source) => source.type === 'CONTACT' && source.id),
        );
        say(
          `changes: rows ${rowsOf(changed.read).length}, deleted ${deleted.length}, ` +
            `deleted with a source id ${withId.length}, ` +
            `new sync token ${yes(changed.read.sync)}`,
        );
      }
    }

    const account = await contacts('import_account');
    say(`people/me: id ${yes(account.read.id)}, name ${yes(account.read.label)}`);
    expectThat('people/me failed', account.ok);

    const groups = await contacts('import_groups', { size: 1000 });
    expectThat('the groups failed', groups.ok);
    if (groups.ok) {
      const rows = (groups.read.rows ?? []) as { groupType?: string }[];
      const own = rows.filter((row) => row.groupType === 'USER_CONTACT_GROUP').length;
      const system = rows.filter((row) => row.groupType === 'SYSTEM_CONTACT_GROUP').length;
      // The source takes an answer without rows for the end only when it has a token of either kind.
      say(
        `groups: ${rows.length}, own ${own}, system ${system}, more ${yes(groups.read.next)}, ` +
          `sync token ${yes(groups.read.last)}`,
      );
    }

    expect(failures).toEqual([]);
  }, 600_000);
});
