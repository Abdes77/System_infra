// The live check of the source `notion` (Q40.282): the account, the tables, their fields, one page of
// each and the users, read from a real workspace through the real gate and the real runner, and the
// facts no page of the vendor states. It only reads, and prints counts, codes, statuses and lengths:
// never a token, a value, a name, a title, an address or an id.
//
// IT MUST NOT BE RUN BEFORE NOTION'S TERMS ARE ANSWERED (docs/HUMAN_TODO.md, TIMPVN-1). Developer
// Terms, last updated 2 April 2026, clause 3.1(l): "You may not: ... solicit or receive End User
// tokens, credentials, or Bot tokens from End User". A pasted token is exactly that.
//
// Three locks, read before anything else: the token; the item TIMPVN-1 ticked AND holding the line
// `Answer: yes`; and `ERP_LIVE=1`, which only `pnpm test:live` sets, so `pnpm verify`, which also
// collects this file, never calls Notion, whatever stands in the shell. Locked means: no connection,
// no request, no database.
//
// Run with `INTAKE_NOTION_TOKEN=... pnpm test:live intake-notion`, the token of an internal
// integration with read rights in a test workspace with made-up data. It needs the local database
// (`pnpm db:setup`): the token is sealed there in a connection of a tenant made for the run, removed
// at the end. It takes more than ten minutes, as one question is how long a cursor lives. Not asked
// here, to be tried by hand before a second run: a row archived, a row restored from the trash (does
// its `last_edited_time` move), a column renamed, a relation whose table is not shared.
import { readFileSync, writeSync } from 'node:fs';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import {
  type Egress,
  EgressError,
  type EgressPolicy,
  type EgressRequest,
  egressFromEnv,
} from '@erp/egress';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { createConnection, removeConnection } from '../../src/connectors/index.ts';
import { CURSOR, NOTION_HOST } from '../../src/connectors/types/notion.ts';
import {
  askSource,
  getIntakeSource,
  joinFields,
  type OpenSource,
  openSource,
  type Paged,
  readPage,
  type SourceField,
} from '../../src/intake/sources/index.ts';
import { propertiesOf } from '../../src/intake/sources/notion-cells.ts';
import { groupsOf, isPropertyId } from '../../src/intake/sources/notion-ids.ts';
import { seedTenant } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// ---------- the locks ----------

const NO_TOKEN = 'live intake-notion: skipped, INTAKE_NOTION_TOKEN is not set';
const NO_TERMS =
  'live intake-notion: skipped, the terms are not answered (docs/HUMAN_TODO.md, TIMPVN-1)';

const ITEM = /^- \[[xX]\] \*\*TIMPVN-1 \(/;

/**
 * Whether the item TIMPVN-1 itself is ticked and holds `Answer: yes`, and no other answer. An item
 * runs to the next line that does not begin with a space.
 */
function termsAnswered(text: string | null): boolean {
  if (text === null) return false;
  const lines = text.split(/\r?\n/);
  return lines.some((line, at) => {
    if (!ITEM.test(line)) return false;
    const rest = lines.slice(at + 1);
    const end = rest.findIndex((one) => /^\S/.test(one));
    const answers = rest
      .slice(0, end < 0 ? rest.length : end)
      .flatMap((one) => /^\s+(?:- )?Answer:(.*)$/.exec(one)?.[1]?.trim() ?? []);
    return answers.length > 0 && answers.every((answer) => answer === 'yes');
  });
}

interface Way {
  token: string | undefined;
  todo: string | null;
  erpLive: string | undefined;
}

/** `null`: open. Else locked, with the line to print, or none. */
function lockOf({ token, todo, erpLive }: Way): { line: string | null } | null {
  if (!token) return { line: NO_TOKEN };
  if (!termsAnswered(todo)) return { line: NO_TERMS };
  return erpLive === '1' ? null : { line: null };
}

function readTodo(): string | null {
  try {
    return readFileSync(new URL('../../../../docs/HUMAN_TODO.md', import.meta.url), 'utf8');
  } catch {
    return null;
  }
}

const way: Way = {
  token: process.env.INTAKE_NOTION_TOKEN,
  todo: readTodo(),
  erpLive: process.env.ERP_LIVE,
};
const lock = lockOf(way);
if (lock?.line) writeSync(2, `${lock.line}\n`);

// ---------- what a run notes ----------

const say = (line: string) => writeSync(2, `live intake-notion: ${line}\n`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** An end of the run whose words are ours; any other error could quote what was read. */
class Stopped extends Error {}

type Obj = Record<string, unknown>;
const isObj = (value: unknown): value is Obj =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const listed = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Counts by a name of ours. */
class Tally {
  readonly counts = new Map<string, number>();
  add(name: string, n = 1) {
    this.counts.set(name, (this.counts.get(name) ?? 0) + n);
  }
  most(name: string, n: number) {
    this.counts.set(name, Math.max(this.counts.get(name) ?? 0, n));
  }
  lines(): string[] {
    return [...this.counts].map(([name, n]) => `${name} ${n}`).sort();
  }
}

/** A character as its code point, which names no id and no cursor. */
const codePoint = (char: string) => `U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase()}`;

const CURSOR_CHAR = /[!#-&(-Z^-z|~]/;
const ID_CHAR = /[A-Za-z0-9_~.!'()*%-]/;
/** The most entries the vendor's schema allows in one list of a value. */
const LIST_MOST = 100;
/** How many mentions of a text a row holds, by the vendor. */
const MENTIONS = 25;

/** The object an answer holds; an empty one for any other body, whose status still counts. */
function jsonOf(body: Uint8Array): Obj {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(body).toString());
    return isObj(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** What is seen in the answers: the facts the runner and the connector do not hand on. */
class Seen {
  readonly tally = new Tally();
  readonly idChars = new Set<string>();
  readonly cursorChars = new Set<string>();

  /** Walks a whole answer. */
  private walk(value: unknown): void {
    if (Array.isArray(value)) {
      for (const one of value) this.walk(one);
      return;
    }
    if (!isObj(value)) return;
    for (const [name, one] of Object.entries(value)) {
      if ((name === 'created_time' || name === 'last_edited_time') && typeof one === 'string') {
        this.tally.add('times');
        if (Date.parse(one) % 60_000 !== 0) this.tally.add('times not on the minute');
      }
      if (name === 'date' && isObj(one) && 'time_zone' in one) {
        this.tally.add(one.time_zone === null ? 'time_zone empty' : 'time_zone filled');
      }
      if (name === 'title' || name === 'rich_text') this.pieces(listed(one));
      if (name === 'multi_select' && Array.isArray(one)) this.length('options of a row', one);
      if (name === 'files' && Array.isArray(one)) this.length('files of a row', one);
      this.walk(one);
    }
  }

  private length(what: string, list: readonly unknown[]): void {
    this.tally.most(`most ${what}`, list.length);
    if (list.length === LIST_MOST) this.tally.add(`${what}: exactly ${LIST_MOST}`);
    if (list.length > LIST_MOST) this.tally.add(`${what}: over ${LIST_MOST}`);
  }

  /** The pieces of one text, and what stands behind the last mention a row holds. */
  private pieces(list: readonly unknown[]): void {
    const pieces = list.filter((one) => isObj(one) && typeof one.plain_text === 'string') as Obj[];
    if (pieces.length === 0) return;
    this.length('pieces of a text', pieces);
    const mentions = pieces.flatMap((piece, at) => (piece.type === 'mention' ? [at] : []));
    this.tally.most('most mentions in a text', mentions.length);
    if (mentions.length < MENTIONS) return;
    const behind = pieces.slice((mentions[MENTIONS - 1] as number) + 1);
    this.tally.add('texts with 25 mentions or more');
    this.tally.most('pieces behind the 25th mention', behind.length);
    for (const piece of behind) {
      this.tally.add(`behind the 25th mention: a ${piece.type === 'mention' ? 'mention' : 'text'}`);
      if (piece.plain_text === 'Untitled') this.tally.add('behind the 25th mention: Untitled');
    }
  }

  private cursor(next: unknown): void {
    if (typeof next !== 'string') return;
    this.tally.most('longest cursor', next.length);
    if (CURSOR.test(next)) return;
    this.tally.add('cursors our pattern refuses');
    if (next.includes('://')) this.tally.add('cursors with a scheme');
    for (const char of next) if (!CURSOR_CHAR.test(char)) this.cursorChars.add(codePoint(char));
  }

  private schema(properties: unknown): void {
    const all = Object.values(isObj(properties) ? properties : {}).filter(isObj);
    const ids = all.flatMap(({ id }) => (typeof id === 'string' ? [id] : []));
    this.tally.most('most columns of a table', all.length);
    const decoded = (id: string) => {
      try {
        return decodeURIComponent(id);
      } catch {
        return id;
      }
    };
    for (const id of ids) {
      this.tally.add('property ids');
      if (id.includes('%')) this.tally.add('property ids with %');
      // Typed: the guard would else narrow a refused id to `never`.
      const taken: boolean = isPropertyId(id);
      if (taken) continue;
      this.tally.add('property ids our pattern refuses');
      for (const char of id) if (!ID_CHAR.test(char)) this.idChars.add(codePoint(char));
    }
    for (const property of all) {
      if (property.type !== 'rollup') continue;
      const over = isObj(property.rollup) ? property.rollup.relation_property_id : undefined;
      if (typeof over === 'string' && ids.includes(over)) {
        this.tally.add('rollups: relation in the schema, written alike');
      } else if (typeof over === 'string' && ids.map(decoded).includes(decoded(over))) {
        this.tally.add('rollups: relation in the schema, written otherwise');
      } else this.tally.add('rollups: relation not in the schema');
    }
  }

  /** The values of one property of a row, from the property endpoint. */
  private values(body: Obj, asked: string): void {
    // An answer that is no list is the property itself: its id says nothing about the items.
    if (body.object !== 'list') return;
    const property = body.property_item;
    if (!isObj(property) || property.type !== 'rollup') return;
    for (const item of listed(body.results).filter(isObj)) {
      this.tally.add(
        item.id === asked ? 'rollup items with its id' : 'rollup items with another id',
      );
      // A title is a text too, and what most rollups show.
      const text = item.type === 'title' ? item.title : item.rich_text;
      if (Array.isArray(text)) this.tally.add('rollup text items: a whole text');
      else if (isObj(text)) this.tally.add('rollup text items: one piece');
    }
  }

  answer(path: string, body: unknown): void {
    if (!isObj(body)) return;
    this.walk(body);
    this.cursor(body.next_cursor);
    if (body.object === 'list') {
      const kind = path.endsWith('/query') ? 'query' : 'other list';
      const status = body.request_status;
      this.tally.add(`${kind}: request_status ${isObj(status) ? 'present' : 'missing'}`);
      if (isObj(status) && status.type === 'incomplete') this.tally.add(`${kind}: incomplete`);
    }
    if (body.object === 'data_source') this.schema(body.properties);
    const property = /\/properties\/([^/?]+)$/.exec(path)?.[1];
    if (property !== undefined) this.values(body, property);
  }

  /** The longest wait a refusal asked for is honoured before the next request. */
  private waitMs = 0;
  private last = 0;

  /** The real gate, with every status and answer noted, at the pace of the source. */
  watched(gate: Egress, paceMs: number): Egress {
    return {
      check: (url, policy) => gate.check(url, policy),
      request: async (req: EgressRequest, policy: EgressPolicy) => {
        await sleep(Math.max(this.waitMs, this.last + paceMs - Date.now()));
        this.waitMs = 0;
        try {
          const res = await gate.request(req, policy);
          this.tally.add(`status ${res.status}`);
          if (res.status === 429 || res.status === 529) {
            this.waitMs = Math.min(60, Number(res.headers['retry-after']) || 1) * 1_000;
          }
          try {
            this.answer(new URL(req.url).pathname, jsonOf(res.body));
          } catch {
            this.tally.add('answers that could not be looked at');
          }
          return res;
        } catch (error) {
          this.tally.add(`gate: ${error instanceof EgressError ? error.code : 'fault'}`);
          throw error;
        } finally {
          this.last = Date.now();
        }
      },
    };
  }
}

// ---------- the run ----------

interface Run {
  /** The gate that reaches the vendor. */
  gate: Egress;
  /** How long a cursor is left lying before it is used again. */
  cursorWaitMs: number;
}

/** A query or a property of ours, asked past the connector, whose limits are what is in question. */
interface Probed {
  status: number;
  ms: number;
  chars: number;
  rows: Obj[];
  next: string | null;
  code: unknown;
}

interface Table {
  id: string;
  fields: SourceField[];
  /** The ids of its properties, as `read` asks for them. */
  properties: string[];
  firstRow: string | null;
  rows: number;
}

/** Takes the connection with the sealed token away; also after a run that its time limit ended. */
let removeLeft: (() => Promise<void>) | null = null;
async function removeToken(): Promise<void> {
  const remove = removeLeft;
  removeLeft = null;
  await remove?.();
}

async function readNotion(token: string, run: Run): Promise<string[]> {
  const source = getIntakeSource('notion');
  if (source === undefined) throw new Stopped('the source notion is not registered');
  const seen = new Seen();
  const gate = seen.watched(run.gate, source.pace.minIntervalMs);
  // The test environment writes connector calls into a folder; here they must leave.
  setEgressForTests(gate);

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
      connector: 'notion',
      settings: {},
      secrets: { token },
    },
    { features },
  );
  removeLeft = () => removeConnection(db, actor, connectionId);

  const failures: string[] = [];
  const failed = (what: string, code: string) => {
    failures.push(`${what}: ${code}`);
    say(`${what}: failed, ${code}`);
  };
  const notices = new Tally();
  const note = (list: readonly { code: string; count: number }[] = []) => {
    for (const { code, count } of list) notices.add(code, count);
  };

  try {
    const opened = await openSource(db, actor, { connectionId, source, features });
    if (!opened.ok) throw new Stopped(`openSource: ${opened.code}`);
    const open: OpenSource = opened.value;

    const account = await askSource(open, 'account', {});
    // Without an account the token is no good, and nothing else is tried.
    if (!account.ok) throw new Stopped(`account: ${account.code}`);
    say(`account: id ${Number(account.value.id !== null)}`);

    async function all<T>(
      what: string,
      ask: (
        cursor: string | null,
      ) => Promise<{ ok: true; value: Paged<T> } | { ok: false; code: string }>,
    ): Promise<Paged<T>[]> {
      const pages: Paged<T>[] = [];
      let cursor: string | null = null;
      do {
        const got = await ask(cursor);
        if (!got.ok) {
          failed(what, got.code);
          return pages;
        }
        pages.push(got.value);
        note(got.value.notices);
        cursor = got.value.cursor;
      } while (cursor !== null && pages.length < 300);
      if (cursor !== null) failed(what, 'too many pages');
      return pages;
    }

    const objects = await all('objects', (cursor) =>
      askSource(open, 'objects', { cursor, params: {} }),
    );
    const keys = objects.flatMap((page) => page.items).map((item) => item.key);
    say(`tables: ${keys.length}, pages of the list: ${objects.length}`);

    const tables: Table[] = [];
    for (const [i, key] of keys.entries()) {
      const what = `table ${i + 1}`;
      const pages = await all(`fields of ${what}`, (cursor) =>
        askSource(open, 'fields', { object: key, cursor, params: {} }),
      );
      const joined = joinFields(pages);
      note(joined.notices);
      const { fields } = joined;
      const table: Table = {
        id: key,
        fields,
        properties: [...new Set(propertiesOf(fields))],
        firstRow: null,
        rows: 0,
      };
      tables.push(table);
      const answer = await readPage(open, {
        object: key,
        fields,
        cursor: null,
        params: {},
        size: source.pace.pageSize,
        since: null,
      });
      if (!answer.ok) {
        failed(`page of ${what}`, answer.code);
        continue;
      }
      const { page, cutCells } = answer.value;
      note(page.notices);
      table.firstRow = page.ids[0] ?? null;
      table.rows = page.ids.length;
      const { columns, rows } = page.table;
      const filled = columns.filter((_, c) => rows.some((row) => (row[c] ?? '') !== '')).length;
      say(
        `${what}: fields ${fields.length}, custom ${fields.filter((f) => f.custom).length}, ` +
          `rows ${page.ids.length}, filled columns ${filled}, deleted ${page.deleted?.length ?? 0}, ` +
          `cut cells ${cutCells}, more ${Number(page.cursor !== null)}, wait ${page.waitMs ?? 0}`,
      );
    }

    const users = await all('users', (cursor) => askSource(open, 'users', { cursor, params: {} }));
    say(`users: ${users.reduce((n, page) => n + page.items.length, 0)}`);

    // ---------- the facts no page states ----------

    async function probe(address: string, body?: Obj): Promise<Probed | null> {
      const url = `https://${NOTION_HOST}${address}`;
      try {
        const res = await gate.request(
          {
            method: body === undefined ? 'GET' : 'POST',
            url,
            headers: {
              Authorization: 'Bearer {{secret:token}}',
              'Notion-Version': '2026-12-01',
              ...(body !== undefined && { 'Content-Type': 'application/json' }),
            },
            ...(body !== undefined && { body: JSON.stringify(body) }),
            secrets: { token },
          },
          { hosts: [NOTION_HOST], timeoutMs: 15_000, maxResponseBytes: 4_194_304 },
        );
        const answer = jsonOf(res.body);
        return {
          status: res.status,
          ms: res.ms,
          chars: url.length,
          rows: listed(answer.results).filter(isObj),
          next: typeof answer.next_cursor === 'string' ? answer.next_cursor : null,
          code: answer.code,
        };
      } catch (error) {
        say(`a probe: gate ${error instanceof EgressError ? error.code : 'fault'}`);
        return null;
      }
    }
    /** The query of the connector, with any property list. */
    const query = (table: Table, ids: readonly string[], size: number, cursor?: string) =>
      probe(
        `/v1/data_sources/${table.id}/query?${ids.map((id) => `filter_properties=${id}`).join('&')}`,
        {
          sorts: [{ timestamp: 'created_time', direction: 'ascending' }],
          archive_status: 'all',
          result_type: 'page',
          page_size: size,
          ...(cursor !== undefined && { start_cursor: cursor }),
        },
      );
    const statusOf = (answer: Probed | null) => answer?.status ?? 0;

    const widest = [...tables].sort((a, b) => b.properties.length - a.properties.length)[0];
    const longest = [...tables].sort((a, b) => b.rows - a.rows)[0];
    if (widest === undefined || longest === undefined) throw new Stopped('no table to probe');

    // An encoded id in a query: as it arrived, and encoded once more.
    const encodedIn = tables.find((table) => table.properties.some((id) => id.includes('%')));
    const encoded = encodedIn?.properties.find((id) => id.includes('%'));
    if (encodedIn === undefined || encoded === undefined) say('encoded id: none in any table');
    else {
      for (const [how, sent] of [
        ['as it arrived', encoded],
        ['encoded once more', encodeURIComponent(encoded)],
      ] as const) {
        const answer = await query(encodedIn, [sent], 100);
        const came = (answer?.rows ?? []).filter((row) =>
          Object.values(isObj(row.properties) ? row.properties : {}).some(
            (value) => isObj(value) && value.id === encoded,
          ),
        ).length;
        say(
          `encoded id ${how}: status ${statusOf(answer)}, rows ${answer?.rows.length ?? 0}, ` +
            `rows with the property ${came}`,
        );
      }
    }

    const unknown = await query(longest, ['zzzz_no_such_property'], 1);
    say(
      `unknown property id: status ${statusOf(unknown)}, ` +
        `validation_error ${Number(unknown?.code === 'validation_error')}`,
    );

    // 100 ids in one address, then longer ones until one is refused. A table with fewer ids names
    // them again.
    if (widest.properties.length > 0) {
      for (const count of [100, 200, 400, 600, 900, 1_200]) {
        const ids = Array.from(
          { length: count },
          (_, i) => widest.properties[i % widest.properties.length] as string,
        );
        const answer = await query(widest, ids, 1);
        say(
          `${count} ids (${Math.min(count, widest.properties.length)} different): ` +
            `address ${answer?.chars ?? 0}, status ${statusOf(answer)}`,
        );
        if (statusOf(answer) !== 200) break;
      }
    }

    // The widest table, 100 rows of each of its groups of columns, against the source's 3,000 ms.
    for (const [i, ids] of groupsOf(widest.properties).groups.entries()) {
      const answer = await query(widest, ids, 100);
      say(
        `widest table, group ${i + 1}: columns ${ids.length}, status ${statusOf(answer)}, ` +
          `rows ${answer?.rows.length ?? 0}, ms ${Math.round(answer?.ms ?? 0)} of ${source.pace.timeoutMs}`,
      );
    }

    // Two queries with different properties: the same order, also for rows of one minute?
    const wide = tables.find((table) => groupsOf(table.properties).groups.length > 1);
    if (wide === undefined) say('order: no table with more than 100 columns');
    else {
      const [one, two] = groupsOf(wide.properties).groups as [string[], string[]];
      const answers = [await query(wide, one, 100), await query(wide, two, 100)];
      const [first, second] = answers.map((answer) => (answer?.rows ?? []).map((row) => row.id));
      const minutes = (answers[0]?.rows ?? []).map((row) => row.created_time);
      // Two refusals, or two empty tables, are no order.
      const same = first?.length ? JSON.stringify(first) === JSON.stringify(second) : false;
      say(
        `order: statuses ${answers.map(statusOf).join(' and ')}, ` +
          `rows ${first?.length ?? 0} and ${second?.length ?? 0}, ` +
          `rows sharing a minute ${minutes.filter((m) => minutes.indexOf(m) !== minutes.lastIndexOf(m)).length}, ` +
          `same order ${Number(same)}`,
      );
    }

    // Cursors: a second page with a smaller size, and one used again after it has lain.
    const some = longest.properties.slice(0, 1);
    const opening = await query(longest, some, 2);
    const kept = opening?.next;
    if (!kept) say('cursor: no table with more than two rows');
    else {
      const smaller = await query(longest, some, 1, kept);
      say(`second page with a smaller page_size: status ${statusOf(smaller)}`);
      await sleep(run.cursorWaitMs);
      const later = await query(longest, some, 2, kept);
      say(
        `cursor after ${Math.round(run.cursorWaitMs / 1_000)} s: status ${statusOf(later)}, ` +
          `rows ${later?.rows.length ?? 0}`,
      );
    }

    // The rollups of the first row of each table, from the property endpoint.
    for (const table of tables) {
      if (table.firstRow === null) continue;
      const rollups = table.fields.filter((field) => field.type === 'other');
      for (const id of propertiesOf(rollups)) {
        await probe(`/v1/pages/${table.firstRow}/properties/${id}?page_size=100`);
      }
    }

    for (const line of notices.lines()) say(`notice ${line}`);
    for (const line of seen.tally.lines()) say(line);
    say(`characters of property ids not taken: ${[...seen.idChars].sort().join(' ') || 'none'}`);
    say(`characters of cursors not taken: ${[...seen.cursorChars].sort().join(' ') || 'none'}`);
    return failures;
  } finally {
    await removeToken();
  }
}

/** The one way to the run: nothing stands before the locks. */
async function liveRun(asked: Way, run: Run): Promise<'locked' | string[]> {
  if (lockOf(asked) !== null) return 'locked';
  try {
    return await readNotion(asked.token as string, run);
  } catch (error) {
    if (error instanceof Stopped) throw error;
    // The message of another error could quote what was read.
    throw new Error(`live intake-notion: stopped by ${(error as Error).constructor.name}`);
  }
}

// ---------- the tests ----------

const item = (tick: string, id: string, ...more: string[]) =>
  [`- [${tick}] **${id} (owner, first): the terms.** Words.`, ...more].join('\n');
const OPENED = item('x', 'TIMPVN-1', '  Confirm: a line.', '  Answer: yes');
const CLOSED: readonly (readonly [string, string | null])[] = [
  ['no file', null],
  ['no line', '# To do\n\nNothing about TIMPVN-1 (not an item).\n'],
  ['unticked', item(' ', 'TIMPVN-1', '  Answer: yes')],
  ['a ticked line of another track', item('x', 'TIMPV1-1', '  Answer: yes')],
  ['TIMPVN-10', item('x', 'TIMPVN-10', '  Answer: yes')],
  [
    'an item that only mentions it',
    '- [x] **TIMPVN-2 (only after TIMPVN-1)** a workspace\n  Answer: yes',
  ],
  ['ticked without an answer', item('x', 'TIMPVN-1', '  Answer:')],
  ['ticked without the line', item('x', 'TIMPVN-1', '  Confirm: a yes or no.')],
  ['Answer: no', item('x', 'TIMPVN-1', '  Answer: no')],
  ['a yes and a no', item('x', 'TIMPVN-1', '  Answer: no', '  Answer: yes')],
  [
    'Answer: yes in another item',
    `${item('x', 'TIMPVN-1', '  Answer:')}\n${item('x', 'TIMPVN-2', '  Answer: yes')}`,
  ],
  ['Answer: yes after the item ends', `${item('x', 'TIMPVN-1')}\n\n## Next\n\n  Answer: yes`],
];

describe('live intake-notion: the locks', () => {
  afterAll(() => setEgressForTests(null));

  it('the terms are answered only by the ticked item itself with a yes', () => {
    expect(termsAnswered(OPENED)).toBe(true);
    expect(termsAnswered(`## Notion\n\n${OPENED}\n${item(' ', 'TIMPVN-2')}\n`)).toBe(true);
    expect(termsAnswered(OPENED.replace('[x]', '[X]').replaceAll('\n', '\r\n'))).toBe(true);
    for (const [what, text] of CLOSED) expect(termsAnswered(text), what).toBe(false);
  });

  it('locked: no request', async () => {
    let requests = 0;
    const refuse = () => {
      requests += 1;
      throw new Error('locked: a request');
    };
    const gate: Egress = { check: refuse, request: refuse };
    setEgressForTests(gate);
    const token = 'made-up';
    const ways: Way[] = [
      { token: undefined, todo: OPENED, erpLive: '1' },
      { token: '', todo: OPENED, erpLive: '1' },
      ...CLOSED.map(([, todo]) => ({ token, todo, erpLive: '1' })),
      { token, todo: OPENED, erpLive: undefined },
      { token, todo: OPENED, erpLive: '0' },
    ];
    for (const locked of ways) {
      expect(await liveRun(locked, { gate, cursorWaitMs: 0 })).toBe('locked');
    }
    expect(requests).toBe(0);
    expect(lockOf({ token: undefined, todo: OPENED, erpLive: '1' })?.line).toBe(NO_TOKEN);
    expect(lockOf({ token, todo: null, erpLive: '1' })?.line).toBe(NO_TERMS);
    expect(lockOf({ token, todo: OPENED, erpLive: undefined })).toEqual({ line: null });
    expect(lockOf({ token, todo: OPENED, erpLive: '1' })).toBeNull();
  });
});

describe.skipIf(lock !== null)('live intake-notion', () => {
  afterAll(async () => {
    try {
      await removeToken();
    } finally {
      setEgressForTests(null);
    }
  });

  it('reads tables, fields, a page of each and the users, and asks what no page states', async () => {
    const gate = egressFromEnv(process.env);
    expect(await liveRun(way, { gate, cursorWaitMs: 601_000 })).toEqual([]);
  }, 1_800_000);
});
