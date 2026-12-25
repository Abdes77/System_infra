// What the child processes of KTB7 (experiments-guard-child.ts) and of KTB8 and KTB9 (experiments-times-child.ts)
// share: the harness's own kind, whose things in use are rows of a table beside the product's, who acts on a test, and
// how a child answers the harness.
import { createInterface } from 'node:readline';
import postgres from 'postgres';
import { type Actor, authDb, type SqlRunner } from '../../../packages/db/src/index.ts';
import { JSON_TYPES } from '../../../packages/db/src/json-types.ts';
import type { Json, Stage, TestInput } from '../../../packages/experiments/src/index.ts';
import {
  type By,
  ExperimentError,
  type Family,
  type TestKind,
} from '../../../packages/server/src/experiments/index.ts';
import { thingsTable } from '../../../packages/server-admin/test/experiments/apply-kinds.ts';
import { writeLine } from './child-tools.mjs';
import {
  ACTS,
  CURRENCIES,
  contentOf,
  factsOf,
  goalsOf,
  limitsOf,
  MAX_DAYS,
  MIN_DAYS,
  plantedValue,
  SUBJECT,
} from './guard-histories.mjs';

/** The head of a plan (`historyPlan`), as far as the kind and its rows hang on it. */
export interface Head {
  home: 'platform' | 'tenant';
  figures: 'stored' | 'measured';
  watchedBy: TestKind['watchedBy'];
  isAutomation: boolean;
  confirms: boolean;
  list: 'full' | 'none' | 'part';
  mode: 'ai_applies' | 'staff_first' | 'unset';
  family: 'ai_applies' | 'staff_first';
  measure: 'share' | 'amount';
}
export const REASON = 'the harness says so';
export const ACTOR: Actor = { userId: null, staffId: null, requestId: 'kpi-experiments' };
/** The kind reads and writes its own things on connections of its own, never on those of the product. */
export const own = postgres(process.env.MIGRATOR_PLATFORM_DATABASE_URL as string, {
  max: 2,
  idle_timeout: 2,
  onnotice: () => {},
  types: JSON_TYPES,
});
export const runner = (sql: Pick<typeof own, 'unsafe'>): SqlRunner => ({
  query: async <R>(text: string, params: readonly unknown[] = []) =>
    [...(await sql.unsafe(text, params as never[]))] as unknown as R[],
});

export const thingOf = async (kind: string, subject: string): Promise<string | null> => {
  const [row] = await own<{ ref: string }[]>`
    select ref from things_of_tests.in_use where kind = ${kind} and subject = ${subject}`;
  return row?.ref ?? null;
};
export const putThing = (sql: SqlRunner, kind: string, subject: string, ref: string) =>
  sql.query(
    `insert into things_of_tests.in_use (kind, subject, ref) values ($1, $2, $3)
     on conflict (kind, subject) do update set ref = excluded.ref`,
    [kind, subject, ref],
  );

export async function setup() {
  await thingsTable();
  // In production a tenant's kind changes its own thing as the role of the client.
  await own`grant usage on schema things_of_tests to erp_client`;
  await own`grant select, insert, update on things_of_tests.in_use to erp_client`;
}

export const asStaff = <T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> =>
  authDb('admin').transaction(fn);
export const staffOf = (staffId: string): Extract<By, { origin: 'staff' }> => ({
  origin: 'staff',
  staffId,
});

export const kindOf = ({
  head,
  kind,
  family,
  subjects = [SUBJECT],
}: {
  head: Head;
  kind: string;
  family: Family;
  /** Of a platform's kind: the things it knows. */
  subjects?: readonly string[];
}): TestKind => ({
  key: kind,
  family: head.isAutomation ? 'automation' : family,
  scope: head.home,
  delivery: 'drawn',
  watchedBy: head.watchedBy,
  confirmsMissing: head.confirms,
  acts: ACTS,
  limits: limitsOf(head.home) as TestKind['limits'],
  goals: () => goalsOf(head.measure) as ReturnType<TestKind['goals']>,
  minDays: MIN_DAYS,
  maxDays: MAX_DAYS,
  current: async (_read, subject) => {
    const ref = await thingOf(kind, subject);
    return ref === null ? null : { ref, content: contentOf(ref) as Json };
  },
  facts: async (_read, { ref }, _act, input) => factsOf(ref, input),
  amounts: async (_read, { ref }) => {
    const { price } = contentOf(ref);
    return { lowMinor: price, highMinor: price, currency: 'EUR' };
  },
  ...(head.home === 'platform'
    ? {
        subjects: async () => [...subjects],
        currencies: async () => ((await thingOf(kind, CURRENCIES)) ?? 'EUR').split(','),
      }
    : {}),
  ...(head.figures === 'measured'
    ? {
        measure: async (_read, goal, units) =>
          new Map(units.map(({ unit }) => [unit, plantedValue(unit, goal.key)])),
      }
    : {}),
});

/** Switches tests off, or on again, as the procedure of the staff writes it. */
export const setSwitch = (
  { scope, tenantId, off }: { scope: string; tenantId: string | null; off: boolean },
  staffId: string,
) =>
  own`insert into platform.experiment_switches (scope, tenant_id, off, reason, set_by)
    values (${scope}, ${tenantId}, ${off}, ${REASON}, ${staffId})
    on conflict (scope) do update set off = excluded.off`;

/** Who acts. */
interface Who {
  by?: 'staff' | 'ai' | 'kind' | undefined;
  staffId: string;
}
/** Who acts in a tenant: a staff member, or the system, which says what it is. */
export const actsAs = ({ by = 'staff', staffId }: Who) =>
  by === 'staff'
    ? { actor: { ...ACTOR, staffId }, opts: {} }
    : { actor: ACTOR, opts: { by } as { by: 'ai' | 'kind' } };
export const byOf = ({ by = 'staff', staffId }: Who): By =>
  by === 'staff' ? staffOf(staffId) : { origin: by };

/** The draft of a test of this kind. `versions`: their refs, that of version `a` first. */
export const inputOf = (
  { head, kind, subject = SUBJECT }: { head: Head; kind: string; subject?: string },
  versions: readonly string[],
  shares: Stage['shares'],
): TestInput => ({
  ...{ kind, subject, name: 'A test of the harness' },
  versions: versions.map((ref) => ({ ref, content: contentOf(ref) as Json })),
  shares,
  goals: goalsOf(head.measure) as TestInput['goals'],
  minDays: MIN_DAYS,
  maxDays: MAX_DAYS,
});

/** An answer as the harness hears it. `code` is null for an error the product does not name. */
export const refusalOf = (error: unknown) => ({
  code: error instanceof ExperimentError ? error.code : null,
  message: error instanceof Error ? (error.stack ?? error.message) : String(error),
  detail: error instanceof ExperimentError ? (error.detail ?? error.issues ?? null) : null,
});

/** What a child can be asked, by name: `no` is the number of the call. */
export type Ops = Record<string, (input: never, no: number) => unknown>;

/** Answers the calls of the harness, one JSON line each on the input. `report`: hears what the product prints. */
export function serve(ops: Ops, report: (line: string) => void): void {
  console.error = (...said: unknown[]) => report(said.map(String).join(' ').slice(0, 300));
  const input = createInterface({ input: process.stdin });
  input.on('line', async (line) => {
    const { no, op, ...rest } = JSON.parse(line) as { no: number; op: string };
    try {
      const run = ops[op];
      if (!run) throw new Error(`no such call: ${op}`);
      writeLine(`DONE ${no} ${JSON.stringify((await run(rest as never, no)) ?? null)}`);
    } catch (error) {
      const { message, detail } = refusalOf(error);
      writeLine(`FAIL ${no} ${JSON.stringify(`${message} ${JSON.stringify(detail)}`)}`);
    }
  });
  input.on('close', () => process.exit(0));
  writeLine('READY');
}
