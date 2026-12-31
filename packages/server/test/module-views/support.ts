// What the tests of the makers share: a view called without a server, on a table of the test or on
// the tenant's own database, with every statement kept; and a view beside its twin (`compareTwins`),
// which every later view of the product is given to.
import type { ViewOutput } from '@erp/api-contract';
import type { TenantReadTx } from '@erp/db';
import { withConn } from '@erp/db/testing';
import type { ModuleViewSpec } from '@erp/module-registry';
import { ORPCError } from '@orpc/server';
import { expect } from 'vitest';
import type { RequestContext } from '../../src/middleware/context.ts';
import type { ViewHandler } from '../../src/module-views/index.ts';

/** Random numbers with a seed, 0 to below 1 (mulberry32). */
export function prng(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const int = (n: number) => Math.floor(next() * n);
  return { next, int, pick: <T>(from: readonly T[]): T => from[int(from.length)] as T };
}

export interface Statement {
  text: string;
  params: unknown[];
}
type Read = <T>(fn: (tx: TenantReadTx) => Promise<T>) => Promise<T>;

/** A `read` that keeps the statements it runs. */
export function keeping(read: Read): { read: Read; statements: Statement[] } {
  const statements: Statement[] = [];
  return {
    statements,
    read: (fn) =>
      read((tx) =>
        fn({
          ...tx,
          query: (text: string, params: readonly unknown[] = []) => {
            statements.push({ text, params: [...params] });
            return tx.query(text, params);
          },
        } as TenantReadTx),
      ),
  };
}

export type Input = Record<string, unknown>;

/**
 * Calls the handler of a view as the user `userId`; `more` is what of the context the view reads
 * beside the user and the database.
 */
export async function callView<S extends ModuleViewSpec>(
  handler: ViewHandler<S>,
  {
    read,
    userId,
    input = {},
    more = {},
  }: { read: Read; userId: string; input?: Input; more?: object },
): Promise<ViewOutput<S>> {
  const some = {};
  const context = {
    tenant: some,
    user: { id: userId },
    db: { read },
    session: some,
    runtime: some,
    config: some,
    schema: some,
    policy: some,
    store: some,
    ...more,
  } as unknown as RequestContext;
  const errors = Object.fromEntries(
    ['VALIDATION', 'FORBIDDEN', 'NOT_FOUND'].map((code) => [
      code,
      (options?: object) => new ORPCError(code, { defined: true, ...options }),
    ]),
  );
  return handler({ input: { params: {}, ...input } as never, context, errors });
}

/** The issues a call is refused with; it fails for a call that is answered or breaks. */
export async function refusalOf(call: Promise<unknown>): Promise<unknown> {
  const error = await call.then(
    () => new Error('it was answered'),
    (e: unknown) => e,
  );
  if (!(error instanceof ORPCError)) throw error;
  return (error.data as { issues: unknown }).issues;
}

export const decoded = (cursor: string) =>
  JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
    v: 1;
    q: string;
    k: unknown[];
    id: string;
  };

export interface Fixture {
  query: TenantReadTx['query'];
  /** `read` of a tenant's database, on the connection of the table. */
  readAs: (tenantId: string) => Read;
  /** Ends the connection, and the table with it. */
  end: () => Promise<void>;
}

/**
 * A temporary table on one connection: no other test sees it, and it has no row-level security, so
 * a statement that does not name the tenant itself shows the rows of another one.
 */
export async function fixtureTable(ddl: string): Promise<Fixture> {
  let close = () => {};
  const ended = new Promise<void>((resolve) => {
    close = resolve;
  });
  let done: Promise<void> = Promise.resolve();
  const query = await new Promise<TenantReadTx['query']>((resolve, reject) => {
    done = withConn('migrator', 'tenant', async (conn) => {
      await conn.query(ddl);
      resolve((text, params) => conn.query(text, params));
      await ended;
    });
    done.catch(reject);
  });
  return {
    query,
    readAs: (tenantId) => async (fn) => {
      await query('begin');
      try {
        return await fn({ tenantId, query } as unknown as TenantReadTx);
      } finally {
        await query('rollback');
      }
    },
    end: () => {
      close();
      return done;
    },
  };
}

// ---------- a view beside its twin ----------

/** An answer of the API. */
export interface Answer {
  status: number;
  data: unknown;
}
export type Ask = (procedure: string, input: Input) => Promise<Answer>;

export interface TwinCase {
  /** What a failure says: the seed, the round and who asked what. */
  what: string;
  ask: Ask;
  view: { procedure: string; input: Input };
  twin: { procedure: string; input: Input };
  /** The rows of an answer of the twin, with the values by the columns the view has. */
  rowsOf: (data: unknown) => { id: string; version?: number; values: Record<string, unknown> }[];
  /** The columns the view has to name as hidden from who asks; `rowsOf` gives none of them. */
  hidden?: readonly string[];
  /** Pages at most; the rest is not asked for. */
  pages?: number;
}

/**
 * Asks both for the same, page by page, and expects the same rows, in the same order, with the same
 * values and the same ends of pages, or the same refusal. Gives the pages and rows it saw, or the
 * code of the refusal.
 */
export async function compareTwins({
  what,
  ask,
  view,
  twin,
  rowsOf,
  hidden = [],
  pages = 50,
}: TwinCase): Promise<{ pages: number; rows: number } | { refused: string }> {
  let cursors: [view: string | null, twin: string | null] = [null, null];
  let rows = 0;
  for (let page = 1; ; page++) {
    const after = (cursor: string | null) => (cursor === null ? {} : { cursor });
    const mine = await ask(view.procedure, { ...view.input, ...after(cursors[0]) });
    const theirs = await ask(twin.procedure, { ...twin.input, ...after(cursors[1]) });
    const codeOf = ({ data }: Answer) => (data as { code?: string }).code;
    expect([mine.status, codeOf(mine)], what).toEqual([theirs.status, codeOf(theirs)]);
    if (theirs.status !== 200) return { refused: String(codeOf(theirs)) };

    const answer = mine.data as ViewOutput<ModuleViewSpec & { kind: 'rows' }>;
    const expected = rowsOf(theirs.data);
    expect(
      answer.rows.map(({ id, version, values }) => ({ id, version, values })),
      `${what}, page ${page}`,
    ).toEqual(expected);
    expect(answer.hidden, what).toEqual(hidden);
    rows += expected.length;
    cursors = [answer.nextCursor, (theirs.data as { nextCursor: string | null }).nextCursor];
    expect(cursors[0] === null, `${what}, the end of page ${page}`).toBe(cursors[1] === null);
    if (cursors[0] === null || page === pages) return { pages: page, rows };
  }
}
