// The live check of the source `monday` (Q40.292): the account, the boards by kind, the fields and two
// pages of each of the first boards, a cursor made with a small page and used with a large one,
// `items_count` against the rows, subitems against `subitems_ids`, one group by itself and the users,
// read from a real account through the real gate, the real runner and, for what the runner does not
// show, `callConnector` with `source: 'import'`. It only reads, and prints counts, our own codes and
// lengths: never a name, an id or the token. The boards and objects are named by their place.
//
// IT MUST NOT BE RUN BEFORE MONDAY.COM'S TERMS ARE ANSWERED (autobuild/archive/TIMPVD/VENDOR_TERMS.md): until the
// owner has the answer of a lawyer, no account is made and no token is created or asked for.
//
// Run with `INTAKE_MONDAY_TOKEN=... pnpm test:live intake-monday`, the personal token of a test
// account with sample data (a multi-level board and a classic board with subitems, over 100 items);
// skipped without it. It needs the local database (`pnpm db:setup`): the token is sealed there in a
// connection of a tenant made for the run, removed at the end. The smallest plan has 200 calls a day,
// so the boards walked to their end are few and the walks are bounded.
//
// Not settled by reading, and left for the person of 12.TIMPVD-4: whether `updated_at` moves with a
// change of group or place.
import { writeSync } from 'node:fs';
import type { Json, JsonObject } from '@erp/config';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { egressFromEnv } from '@erp/egress';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { callConnector, createConnection, removeConnection } from '../../src/connectors/index.ts';
import {
  askSource,
  getIntakeSource,
  joinFields,
  type OpenSource,
  openSource,
  type Paged,
  type ReadPage,
  readPage,
  type SourceField,
  type SourceObject,
} from '../../src/intake/sources/index.ts';
import { boardFields, childBoardsIn } from '../../src/intake/sources/monday-cells.ts';
import { seedTenant } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const token = process.env.INTAKE_MONDAY_TOKEN;
if (!token) {
  writeSync(2, 'live intake-monday: skipped, INTAKE_MONDAY_TOKEN is not set\n');
}

/** The first boards of the list whose fields and two pages are read. */
const FIRST_BOARDS = 3;
/** The page of boards that is asked, the largest the source takes. */
const BOARDS_A_PAGE = 100;
/** A bound for what is walked page by page; more is reported, never cut without a word. */
const MOST_PAGES = 20;
/** Parents of one call, the largest the connector takes. */
const PARENTS = 100;

const say = (line: string) => writeSync(2, `live intake-monday: ${line}\n`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const isObject = (value: Json | undefined): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const objectsIn = (value: Json | undefined): JsonObject[] =>
  Array.isArray(value) ? value.filter(isObject) : [];
const idsIn = (value: Json | undefined): string[] => objectsIn(value).map(({ id }) => String(id));
const repeated = (ids: readonly string[]) => ids.length - new Set(ids).size;
const missing = (ids: readonly string[], from: readonly string[]) => {
  const here = new Set(ids);
  return from.filter((id) => !here.has(id)).length;
};

describe.skipIf(!token)('live intake-monday', () => {
  let remove: (() => Promise<void>) | undefined;

  afterAll(async () => {
    try {
      await remove?.();
    } finally {
      setEgressForTests(null);
    }
  });

  it('reads the account, boards, fields, rows, subitems and users', async () => {
    const source = getIntakeSource('monday');
    if (source === undefined) throw new Error('the source monday is not registered');
    const pace = source.pace;

    // The test environment writes connector calls into a folder; here they must leave.
    setEgressForTests(egressFromEnv(process.env));
    const tag = newId().replaceAll('-', '').slice(-10);
    const owner = `owner${tag}@example.test`;
    const tenant = await seedTenant({
      subdomain: `live${tag}`,
      plan: `plan${tag}`,
      users: [owner],
    });
    const db = getTenantDb(tenant.tenantId);
    const actor = { userId: tenant.users[owner] ?? null, staffId: null, requestId: `req-${tag}` };
    const features = ['connectors.core', source.feature];
    const connectionId = newId();
    await createConnection(
      db,
      actor,
      {
        id: connectionId,
        key: `k_${tag}`,
        name: 'Live check',
        connector: 'monday',
        settings: {},
        secrets: { token: token as string },
      },
      { features },
    );
    remove = () => removeConnection(db, actor, connectionId);

    const opened = await openSource(db, actor, { connectionId, source, features });
    if (!opened.ok) throw new Error(`openSource: ${opened.code}`);
    const open: OpenSource = opened.value;

    const failures: string[] = [];
    const failed = (what: string, code: string) => {
      failures.push(`${what}: ${code}`);
      say(`${what}: failed, ${code}`);
    };

    /** The wait the last answer asked for, beside the pace of the source. */
    let wait = 0;
    const pause = async () => {
      await sleep(Math.max(pace.minIntervalMs, wait));
      wait = 0;
    };

    /** One read operation as the runner calls it; `null` when it failed, which is noted. */
    async function call(
      what: string,
      operation: string,
      input: JsonObject,
    ): Promise<JsonObject | null> {
      await pause();
      const result = await callConnector(db, actor, {
        connectionId,
        operation,
        input,
        source: 'import',
        features,
      });
      if (!result.ok) {
        failed(what, result.code);
        return null;
      }
      const output = result.output as JsonObject;
      if (typeof output.error === 'string') {
        failed(what, output.error);
        return null;
      }
      if (output.field_limit === true) {
        failed(what, 'field_limit');
        return null;
      }
      if (output.empty === true) {
        failed(what, 'empty_body');
        return null;
      }
      if (typeof output.waitMs === 'number') wait = output.waitMs;
      return output;
    }

    const account = await askSource(open, 'account', {});
    // Without an account the token is no good, and nothing else is tried.
    if (!account.ok) throw new Error(`account: ${account.code}`);
    say(`account: id ${Number(account.value.id !== null)}`);

    // ---------- the boards, 100 a page: a short page with more behind it is a lower cap ----------

    const boards: JsonObject[] = [];
    const sizes: number[] = [];
    for (let page = 1; page <= MOST_PAGES; page += 1) {
      const got = await call('boards', 'import_objects', { limit: BOARDS_A_PAGE, page });
      if (got === null) break;
      const rows = objectsIn(got.rows);
      sizes.push(rows.length);
      boards.push(...rows);
      if (rows.length === 0) break;
    }
    if (sizes.length === MOST_PAGES && sizes.at(-1) !== 0) {
      failed('boards', `more than ${MOST_PAGES} pages`);
    }
    const shortWithMore = sizes.filter(
      (size, i) => size < BOARDS_A_PAGE && (sizes[i + 1] ?? 0) > 0,
    ).length;
    say(
      `boards: ${boards.length}, rows of the pages ${sizes.join(' ')}, short with more behind ${shortWithMore}`,
    );
    const countOf = (value: Json | undefined) => boards.filter(({ type }) => type === value).length;
    const multi = boards.filter((board) => board.hierarchy_type === 'multi_level');
    say(
      `boards by kind: board ${countOf('board')}, sub_items_board ${countOf('sub_items_board')}, ` +
        `other ${boards.length - countOf('board') - countOf('sub_items_board')}, ` +
        `multi_level ${multi.length}`,
    );
    const plain = boards.filter((board) => board.type === 'board');
    const classic = plain.filter((board) => board.hierarchy_type !== 'multi_level');
    const itemsCount = (board: JsonObject) =>
      typeof board.items_count === 'number' ? board.items_count : 0;

    // ---------- the runner: the objects, the fields and two pages of each of the first ----------

    const listed: SourceObject[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      await pause();
      const got: Awaited<ReturnType<typeof askSource<'objects'>>> = await askSource(
        open,
        'objects',
        { cursor, params: {} },
      );
      if (!got.ok) {
        failed('objects', got.code);
        break;
      }
      const value: Paged<SourceObject> = got.value;
      listed.push(...value.items);
      for (const { code, count } of value.notices ?? []) say(`objects: ${code} ${count}`);
      cursor = value.cursor;
      pages += 1;
    } while (cursor !== null && pages < MOST_PAGES);
    if (cursor !== null) failed('objects', `more than ${MOST_PAGES} pages`);
    const subitemObjects = listed.filter((object) => object.key.includes('.'));
    say(`objects: ${listed.length}, of subitems ${subitemObjects.length}`);

    const boardObjects = listed.filter((object) => !object.key.includes('.'));
    const multiKeys = new Set(multi.map((board) => String(board.id)));
    const chosen = new Set(boardObjects.slice(0, FIRST_BOARDS));
    const firstMulti = boardObjects.find((object) => multiKeys.has(object.key));
    if (firstMulti) chosen.add(firstMulti);
    if (subitemObjects[0]) chosen.add(subitemObjects[0]);

    let n = 0;
    for (const object of chosen) {
      n += 1;
      const what = `object ${n} (${object.key.includes('.') ? 'subitems' : 'board'})`;
      await pause();
      const answer = await askSource(open, 'fields', {
        object: object.key,
        cursor: null,
        params: {},
      });
      if (!answer.ok) {
        failed(`fields of ${what}`, answer.code);
        continue;
      }
      const { fields, notices } = joinFields([answer.value]);
      const custom = fields.filter((field: SourceField) => field.custom).length;
      say(`fields of ${what}: ${fields.length}, custom ${custom}`);
      for (const { code, count } of notices) say(`fields of ${what}: ${code} ${count}`);

      const ids: string[] = [];
      let at: string | null = null;
      for (let page = 1; page <= 2; page += 1) {
        await pause();
        const read: Awaited<ReturnType<typeof readPage>> = await readPage(open, {
          object: object.key,
          fields,
          cursor: at,
          params: {},
          size: pace.pageSize,
          since: null,
        });
        // A page that is too large shows here as `too_large`.
        if (!read.ok) {
          failed(`page ${page} of ${what}`, read.code);
          break;
        }
        const got: ReadPage = read.value;
        const { table, changedAt = [], notices: noted = [] } = got.page;
        ids.push(...got.page.ids);
        wait = got.page.waitMs ?? 0;
        at = got.page.cursor;
        const filled = table.columns.filter((_, i) =>
          table.rows.some((row) => (row[i] ?? '') !== ''),
        ).length;
        say(
          `page ${page} of ${what}: rows ${got.page.ids.length}, columns ${table.columns.length}, ` +
            `filled ${filled}, without changedAt ${changedAt.filter((t) => t === null).length}, ` +
            `cut cells ${got.cutCells}, cursor length ${at?.length ?? 0}`,
        );
        for (const { code, count } of noted) say(`page ${page} of ${what}: ${code} ${count}`);
        if (at === null) break;
      }
      say(`two pages of ${what}: rows ${ids.length}, twice ${repeated(ids)}`);
    }

    // ---------- one board read page by page with the connector ----------

    interface Walk {
      ids: string[];
      rows: JsonObject[];
      count: number | null;
      ended: boolean;
      cursorLength: number;
    }
    /** Every page of a board or of one group; the first asks `first` rows, the rest `later`. */
    async function walk(
      what: string,
      input: JsonObject,
      first: number,
      later: number,
    ): Promise<Walk> {
      const out: Walk = { ids: [], rows: [], count: null, ended: false, cursorLength: 0 };
      let next: string | null = null;
      for (let page = 0; page < MOST_PAGES; page += 1) {
        const got: JsonObject | null = await call(what, 'import_page', {
          ...input,
          limit: page === 0 ? first : later,
          ...(next !== null && { cursor: next }),
        });
        if (got === null) return out;
        const count = isObject(got.board) ? got.board.items_count : undefined;
        if (typeof count === 'number') out.count = count;
        if (got.group_gone === true) {
          failed(what, 'group_gone');
          return out;
        }
        const rows = objectsIn(got.rows);
        out.rows.push(...rows);
        out.ids.push(...idsIn(rows));
        next = typeof got.next === 'string' ? got.next : null;
        out.cursorLength = Math.max(out.cursorLength, next?.length ?? 0);
        if (next === null) {
          out.ended = true;
          return out;
        }
      }
      say(`${what}: not read to its end, more than ${MOST_PAGES} pages`);
      return out;
    }

    // The smallest classic board over 100 rows: a cursor made with 100 and used with 500.
    const [long] = classic
      .filter((board) => itemsCount(board) > 100)
      .sort((a, b) => itemsCount(a) - itemsCount(b));
    /** One classic board as it was read whole, for the check of one group. */
    let whole: { board: string; read: Walk } | null = null;
    if (long === undefined) {
      say('cursor: no classic board of over 100 items, not settled');
    } else {
      const input = { board: String(long.id), columns: [] };
      const mixed = await walk('cursor 100 then 500', input, 100, 500);
      const straight = await walk('pages of 500', input, 500, 500);
      whole = { board: input.board, read: straight };
      say(
        `cursor 100 then 500: rows ${mixed.ids.length}, twice ${repeated(mixed.ids)}, ` +
          `cursor length ${mixed.cursorLength}`,
      );
      say(`pages of 500: rows ${straight.ids.length}, twice ${repeated(straight.ids)}`);
      if (mixed.ended && straight.ended) {
        const lost = missing(mixed.ids, straight.ids);
        const extra = missing(straight.ids, mixed.ids);
        say(`cursor: lost ${lost}, only with it ${extra}`);
        say(`items_count ${mixed.count}, rows ${new Set(mixed.ids).size}`);
        if (lost + extra + repeated(mixed.ids) > 0) failed('cursor', 'rows_moved');
      }
    }

    // One group by itself, against the same group in the whole read. Its first page asks for half of
    // its rows at most, so that a cursor of a group is used however small the group is.
    const [filled] = classic.filter((board) => itemsCount(board) > 0);
    if (whole === null && filled !== undefined) {
      const board = String(filled.id);
      whole = { board, read: await walk('a board for a group', { board, columns: [] }, 500, 500) };
    }
    const groupOf = (row: JsonObject) => (isObject(row.group) ? String(row.group.id) : null);
    const members = new Map<string, string[]>();
    for (const row of whole?.read.rows ?? []) {
      const group = groupOf(row);
      if (group !== null) members.set(group, [...(members.get(group) ?? []), String(row.id)]);
    }
    const [largest] = [...members].sort(([, one], [, other]) => other.length - one.length);
    if (whole === null || largest === undefined) {
      say('one group: no group with rows, not settled');
    } else {
      const [group, expected] = largest;
      const read = await walk(
        'one group',
        { board: whole.board, columns: [], group },
        Math.min(100, Math.ceil(expected.length / 2)),
        500,
      );
      const foreign = read.rows.filter((row) => groupOf(row) !== group).length;
      say(
        `one group: rows ${read.ids.length}, twice ${repeated(read.ids)}, ` +
          `of another group ${foreign}, with a cursor ${Number(read.cursorLength > 0)}, ` +
          `ended ${Number(read.ended)}`,
      );
      if (whole.read.ended && read.ended) {
        const lost = missing(read.ids, expected);
        const extra = missing(expected, read.ids);
        say(`one group: lost ${lost}, only by itself ${extra}`);
        if (lost + extra + repeated(read.ids) > 0) failed('one group', 'rows_moved');
      }
    }

    // The first multi-level board: items_count against all rows and the top rows, the keys of leaves.
    const [levels] = multi;
    if (levels === undefined) {
      say('multi-level: no such board, not settled');
    } else {
      const fields = await call('multi-level fields', 'import_fields', {
        board: String(levels.id),
      });
      const about = fields !== null && isObject(fields.board) ? fields.board : null;
      const made = about === null ? null : boardFields(String(levels.id), about);
      const options = new Map(
        made?.ok
          ? made.value.items.map(
              (field) => [field.key, field.options?.map((o) => o.value)] as const,
            )
          : [],
      );
      const read = await walk(
        'multi-level',
        {
          board: String(levels.id),
          // Only the columns with options: with all of them 500 rows may be too large an answer.
          columns: [...options].flatMap(([key, known]) =>
            known === undefined || key.includes('.') ? [] : [key],
          ),
          all_levels: true,
        },
        100,
        500,
      );
      const top = read.rows.filter((row) => !isObject(row.parent_item)).length;
      say(
        `multi-level: items_count ${read.count}, rows ${read.ids.length}, top rows ${top}, ` +
          `ended ${Number(read.ended)}`,
      );
      let keys = 0;
      let unknown = 0;
      for (const row of read.rows) {
        for (const value of objectsIn(row.column_values)) {
          if (value.is_leaf !== true) continue;
          const known = options.get(String(value.id));
          for (const one of objectsIn(value.battery_value)) {
            keys += 1;
            if (!known?.includes(String(one.key))) unknown += 1;
          }
        }
      }
      say(`keys of leaf items: ${keys}, no id in the column's settings ${unknown}`);
    }

    // ---------- the board of subitems: boards(ids:), then subitems against subitems_ids ----------

    const childOf = classic.flatMap((board) =>
      objectsIn(board.columns)
        .flatMap(({ settings }) => childBoardsIn(settings) ?? [])
        .filter((child) => child !== String(board.id))
        .map((child) => ({ board: String(board.id), child })),
    )[0];
    if (childOf === undefined) {
      say('subitems: no board with subitems, not settled');
    } else {
      const sub = await call('boards(ids:) of a sub-item board', 'import_fields', {
        board: childOf.child,
        parent: childOf.board,
      });
      const same = sub !== null && isObject(sub.board) && sub.board.id === childOf.child;
      say(`boards(ids:) of a sub-item board: answered ${Number(same)}`);
      if (sub !== null && !same) failed('boards(ids:) of a sub-item board', 'another_board');

      let next: string | null = null;
      let parents = 0;
      let unsaid = 0;
      let listedIds = 0;
      let nested = 0;
      let short = 0;
      let unlisted = 0;
      let ended = false;
      for (let page = 0; page < MOST_PAGES && !ended; page += 1) {
        const got: JsonObject | null = await call('subitems', 'import_children', {
          ...childOf,
          limit: PARENTS,
          columns: [],
          ...(next !== null && { cursor: next }),
        });
        if (got === null) break;
        for (const parent of objectsIn(got.parents)) {
          parents += 1;
          const rows = idsIn(parent.rows);
          nested += rows.length;
          if (!Array.isArray(parent.ids)) {
            unsaid += 1;
            continue;
          }
          const ids = parent.ids.map(String);
          listedIds += ids.length;
          const gap = missing(rows, ids);
          if (gap > 0) short += 1;
          unlisted += missing(ids, rows);
        }
        next = typeof got.next === 'string' ? got.next : null;
        ended = next === null;
      }
      say(
        `subitems: parents ${parents}, with ids null ${unsaid}, listed ${listedIds}, ` +
          `nested ${nested}, parents with fewer rows ${short}, rows not listed ${unlisted}, ` +
          `ended ${Number(ended)}`,
      );
    }

    // ---------- the users ----------

    let users = 0;
    let after: string | null = null;
    let userPages = 0;
    do {
      await pause();
      const got: Awaited<ReturnType<typeof askSource<'users'>>> = await askSource(open, 'users', {
        cursor: after,
        params: {},
      });
      if (!got.ok) {
        failed('users', got.code);
        break;
      }
      users += got.value.items.length;
      for (const { code, count } of got.value.notices ?? []) say(`users: ${code} ${count}`);
      after = got.value.cursor;
      userPages += 1;
    } while (after !== null && userPages < MOST_PAGES);
    if (after !== null) failed('users', `more than ${MOST_PAGES} pages`);
    say(`users: ${users}`);

    expect(failures).toEqual([]);
  }, 1_800_000);
});
