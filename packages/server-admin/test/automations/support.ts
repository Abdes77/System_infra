// Shared by the tests of the automations' rows (TSI1S05): made-up definitions, ticks with a clock
// of the test, and reads of the rows. The rows belong to no tenant and every worker shares one
// database, so each case has a key of its own and removes nothing.
import { randomBytes } from 'node:crypto';
import { type AutomationDef, type Content, defineAutomation } from '@erp/automations';
import { type AuthDb, authDb, type SqlRunner } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { registerBases } from '../../src/automations/register.ts';
import { insertVersion, lockAutomation, movePointer } from '../../src/automations/store.ts';

/** A made-up key: `t<16 random letters>.unit`. */
export const newKey = (): string =>
  `t${[...randomBytes(16)].map((b) => String.fromCharCode(97 + (b % 26))).join('')}.unit`;

/** The definition of one build: format 1 has the part `prompt`, a higher one `tone` as well. */
export function build(
  key: string,
  prompt: string,
  over: { format?: number; upgrade?: AutomationDef['upgrade']; samePartsAsOne?: boolean } = {},
): AutomationDef {
  const format = over.format ?? 1;
  const withTone = format > 1 && !over.samePartsAsOne;
  return defineAutomation({
    key,
    format,
    unit: 'case',
    parts: [
      { key: 'prompt', purpose: 'What is asked', kind: 'text', maxChars: 200 },
      ...(withTone
        ? [
            {
              key: 'tone',
              purpose: 'How it is said',
              kind: 'choice' as const,
              of: ['kind', 'formal'],
            },
          ]
        : []),
    ],
    base: { prompt, ...(withTone ? { tone: 'kind' } : {}) },
    acts: ['store'],
    limits: [],
    figures: [
      { key: 'kept', type: 'share', better: 'more', after: 24, names: 'winner', early: true },
    ],
    ...(over.upgrade ? { upgrade: over.upgrade } : {}),
  });
}

const T0 = Date.parse('2026-12-24T08:00:00.000Z');
/** The clock of the test: `seconds` after its start. */
export const at = (seconds: number): Date => new Date(T0 + seconds * 1000);
export const MINUTE = 60;
export const FIVE = 5 * MINUTE;

/** One tick of a process that has the build `def`. */
export const tick = (def: AutomationDef, seconds: number, db?: AuthDb) =>
  registerBases([def], { now: at(seconds), left: () => 1_000, ...(db ? { db } : {}) });

/** Ticks every 30 seconds from `from` to `to`, both included. */
export async function ticks(def: AutomationDef, from: number, to: number): Promise<void> {
  for (let s = from; s <= to; s += 30) await tick(def, s);
}

export const query = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  authDb('admin').query<R>(text, params);

export interface Row extends Record<string, unknown> {
  in_use: number | null;
  previous: number | null;
  base: number | null;
  rev: number;
  burst_put_in_use: number | null;
  base_seen: string | null;
  base_seen_since: Date | null;
}
export async function rowOf(key: string): Promise<Row> {
  const [row] = await query<Row>('select * from platform.automations where key = $1', [key]);
  if (!row) throw new Error(`no row of ${key}`);
  return row;
}

export interface Version extends Record<string, unknown> {
  number: number;
  parent: number | null;
  origin: string;
  format: number;
  content: Content;
  state: string;
  set_aside: boolean;
  last_in_use_at: Date | null;
}
export const versionsOf = (key: string) =>
  query<Version>('select * from platform.automation_versions where key = $1 order by number', [
    key,
  ]);
export async function versionOf(key: string, number: number): Promise<Version> {
  const found = (await versionsOf(key)).find((v) => v.number === number);
  if (!found) throw new Error(`no version ${number} of ${key}`);
  return found;
}
/** The text of the version in use. */
export async function textInUse(key: string): Promise<unknown> {
  const { in_use } = await rowOf(key);
  return in_use === null ? null : (await versionOf(key, in_use)).content.prompt;
}

/** The events in their order, as `event number<-from`. */
export async function eventsOf(key: string): Promise<string[]> {
  const rows = await query<{
    event: string;
    number: number;
    from: number | null;
    code: string | null;
  }>(
    `select event, number, (detail ->> 'from')::int as "from", code
       from platform.automation_events where key = $1 order by id`,
    [key],
  );
  return rows.map((e) => {
    const from = e.event === 'code_ready' ? '' : `<-${e.from}`;
    return `${e.event} ${e.number}${from}${e.code ? ` ${e.code}` : ''}`;
  });
}

export const auditOf = (key: string) =>
  query<{ staff_id: string | null; action: string; detail: Record<string, unknown> }>(
    'select staff_id, action, detail from platform.staff_audit where target = $1 order by id',
    [`automation:${key}`],
  );

/** A version that staff or the improver wrote. */
export const write = (
  key: string,
  content: Content,
  over: { origin?: 'staff' | 'improver' | 'code'; format?: number; parent?: number } = {},
): Promise<number> =>
  authDb('admin').transaction(async (tx) => {
    await lockAutomation(tx, key);
    const { number } = await insertVersion(tx, {
      key,
      parent: over.parent ?? 1,
      origin: over.origin ?? 'staff',
      format: over.format ?? 1,
      content,
      state: 'written',
      createdBy: null,
    });
    return number;
  });

/** Puts a version in use, as staff (`putBack`) or not. */
export const put = (key: string, to: number, byStaff = true) =>
  authDb('admin').transaction(async (tx) => {
    const row = await lockAutomation(tx, key);
    if (row === null) throw new Error(`no row of ${key}`);
    return movePointer(tx, { key, rev: row.rev, to, byStaff });
  });

export const setState = (key: string, number: number, state: string) =>
  query('update platform.automation_versions set state = $3 where key = $1 and number = $2', [
    key,
    number,
    state,
  ]);

/** The admin role on a connection of its own, as another process has it. */
export const ownConnection = <T>(fn: (db: AuthDb) => Promise<T>): Promise<T> =>
  withConn('admin', 'platform', (conn) =>
    fn({
      query: (text, params) => conn.query(text, params),
      async transaction<R>(run: (tx: SqlRunner) => Promise<R>): Promise<R> {
        await conn.query('begin');
        try {
          const result = await run(conn);
          await conn.query('commit');
          return result;
        } catch (error) {
          await conn.query('rollback');
          throw error;
        }
      },
    }),
  );

/** `count` processes at once, each with a connection that is open before the first one begins. */
export async function atOnce<T>(
  count: number,
  fn: (db: AuthDb, i: number) => Promise<T>,
): Promise<T[]> {
  let ready = 0;
  let go = (): void => {};
  const all = new Promise<void>((resolve) => {
    go = resolve;
  });
  return Promise.all(
    Array.from({ length: count }, (_, i) =>
      ownConnection(async (db) => {
        await db.query('select 1');
        ready += 1;
        if (ready === count) go();
        await all;
        return fn(db, i);
      }),
    ),
  );
}
