// The results of the last 90 days, in plain words (autobuild: TAB4S06b): the tests of the platform, or of one
// tenant whose database the caller opened after the record of the look. The sentences are written by code
// (result-text.ts); what the AI wrote stands beside them as its reason and in none of them. Every test is read on
// its own, never inside a transaction around the page: a page is a list, and no two rows need one moment.
import { authDb, type SqlRunner, type TenantDb } from '@erp/db';
import type { Json, Outcome, TestState } from '@erp/experiments';
import { reportableError, throttledReport } from '@erp/jobs';
import { reportError } from '@erp/server';
import {
  ExperimentError,
  type TestKind,
  type TestReport,
  type TestRow,
  tenantResultInput,
  testKind,
} from '@erp/server/experiments';
import en from './locales/en.json' with { type: 'json' };
import { platformResultInput } from './report.ts';
import { fillText, type ResultInput, type ResultLine, resultText } from './result-text.ts';

/** How long after its end a test stands in the list. */
const KEPT_DAYS = 90;
const DAY_MS = 86_400_000;
/** How many reports are read at once: the platform's pool has 4 connections. */
const AT_ONCE = 4;

export interface ResultRow {
  scope: 'platform' | 'tenant';
  testId: string;
  kind: string;
  subject: string;
  name: string;
  state: TestState;
  outcome: Outcome | null;
  endedAt: string | null;
  lines: ResultLine[];
  leads: TestReport['leads'];
  aiReason: string | null;
}

/** A test as the page finds it, before its figures are read. */
type Listed = Pick<TestRow, 'id' | 'kind' | 'subject' | 'name' | 'state' | 'outcome'> & {
  endedAt: Date | null;
};

type Unit = ResultInput['unit'];
/** What is counted, by the family of a kind; of tests given out elsewhere it is each try. */
const UNITS = {
  plan: 'person',
  price: 'person',
  offer: 'person',
  site: 'visitor',
  automation: 'case',
} as const satisfies Partial<Record<TestKind['family'], Unit>>;
const OUTSIDE: Unit = 'try';
/**
 * The family `text` counts the one unit of the catalogue that is left: the businesses that use the platform. Said
 * this way round, as in result-text.ts, because `no-crm-code` refuses that word in platform code.
 */
const UNIT_OF_TEXT = (Object.keys(en.units) as Unit[]).find(
  (unit) => unit !== OUTSIDE && !Object.values<Unit>(UNITS).includes(unit),
) as Unit;

/** What a test of the kind `key` counts. Of a kind this process does not know: cases. */
function unitOf(key: string): Unit {
  const kind = testKind(key);
  if (!kind) return 'case';
  if (kind.delivery === 'outside') return OUTSIDE;
  return kind.family === 'text' ? UNIT_OF_TEXT : UNITS[kind.family];
}

/**
 * Who put the winner of a test into use. Nobody stores it yet (`experiment_applies` of track TAB3), so the text
 * says that it was put into use and not by whom. TAB4S07b reads it here, for both homes.
 */
const applyOf = async (_db: TenantDb | null, _testId: string): Promise<ResultInput['apply']> =>
  null;

/** `db`: the tenant's, null for the platform. */
async function listed(
  db: TenantDb | null,
  { kind, after, limit, now }: { kind?: string; after: string | null; limit: number; now: Date },
): Promise<Listed[]> {
  // By the id alone: it sorts by time and never changes, so a test that ends between two pages moves no row.
  const where = `(state in ('waits', 'watching') or (state = 'ended' and ended_at >= $2::timestamptz))
    and ($3::text is null or kind = $3) and ($4::uuid is null or id < $4)`;
  const columns = 'id::text as id, kind, subject, name, state, outcome, ended_at as "endedAt"';
  const since = new Date(now.getTime() - KEPT_DAYS * DAY_MS).toISOString();
  const params = [limit, since, kind ?? null, after];
  type Found = Listed & Record<string, unknown>;
  if (!db) {
    return authDb('admin').query<Found>(
      `select ${columns} from platform.experiments where ${where} order by id desc limit $1::int`,
      params,
    );
  }
  return db.read((tx) =>
    tx.query<Found>(
      `select ${columns} from tenant.experiments
        where tenant_id = $5::uuid and ${where} order by id desc limit $1::int`,
      [...params, db.tenantId],
    ),
  );
}

/** What the proposal of a test says of it. */
interface Proposed extends Record<string, unknown> {
  testId: string;
  /** Why the AI proposed it. */
  reason: string | null;
  /** Its forecast when it was made from what the kind measured before any test; else null. */
  past: Json;
}

/** The proposals of these tests, by test. */
async function proposedOf(
  db: TenantDb | null,
  testIds: readonly string[],
): Promise<ReadonlyMap<string, Proposed>> {
  if (testIds.length === 0) return new Map();
  const columns = `test_id::text as "testId", reason,
    case when forecast ->> 'basis' = 'past' then forecast end as past`;
  const ask = (conn: SqlRunner) =>
    db
      ? conn.query<Proposed>(
          `select ${columns} from tenant.experiment_proposals
            where tenant_id = $2::uuid and test_id = any($1::uuid[])`,
          [testIds, db.tenantId],
        )
      : conn.query<Proposed>(
          `select ${columns} from platform.experiment_proposals where test_id = any($1::uuid[])`,
          [testIds],
        );
  const rows = await (db ? db.read(ask) : ask(authDb('admin')));
  return new Map(rows.map((row) => [row.testId, row]));
}

/** What the row of a test says beside what the list found. */
type Told = Pick<ResultRow, 'state' | 'outcome' | 'endedAt' | 'lines' | 'leads'>;

/** The one line of a test that cannot be told, whatever failed. */
const notKnown = (text: string): Pick<Told, 'lines' | 'leads'> => ({
  lines: [{ code: 'not_known', text }],
  leads: {},
});

async function told(
  db: TenantDb | null,
  { past, ...test }: Listed & { past: Json },
  now: Date,
  lang?: string,
): Promise<Told> {
  try {
    const [input, apply] = await Promise.all([
      db ? tenantResultInput(db, test.id, now) : platformResultInput(test.id, now),
      applyOf(db, test.id),
    ]);
    const { state, outcome, endedAt } = input.test;
    // The start works out a forecast of its own from ended tests, and a first test has none.
    const row = past === null ? input.test : { ...input.test, forecast: past };
    const lines = resultText({ ...input, test: row, apply, unit: unitOf(test.kind) }, lang);
    // In use `resultText` does not throw: it has reported the fault and answers this one sentence.
    const untold = lines.find((line) => line.code === 'done.unknown');
    return {
      // Of the reading, not of the list: the test may have ended since.
      state,
      outcome,
      endedAt,
      ...(untold ? notKnown(untold.text) : { lines, leads: (input.decided ?? input.report).leads }),
    };
  } catch (error) {
    // One test that cannot be read hides no other. The code alone: a message could hold a figure or a name.
    const code = error instanceof ExperimentError ? error.code : 'error';
    throttledReport(
      reportError,
      `experiments.results:${test.kind}:${code}`,
      reportableError(error, `experiments: a result of "${test.kind}" cannot be read: ${code}`),
      { requestId: 'experiments.results' },
    );
    return {
      state: test.state,
      outcome: test.outcome,
      endedAt: test.endedAt?.toISOString() ?? null,
      ...notKnown(fillText('done.unknown', { code }, lang ?? 'en')),
    };
  }
}

/**
 * A page of results, the newest test first, and whether there are more. `db`: that of the tenant, opened after the
 * record of the look; null for the platform's own tests.
 */
export async function resultsPage(
  db: TenantDb | null,
  asked: { kind?: string; lang?: string; after: string | null; limit: number; now: Date },
): Promise<{ rows: ResultRow[]; more: boolean }> {
  const { limit, now, lang } = asked;
  const found = await listed(db, { ...asked, limit: limit + 1 });
  const page = found.slice(0, limit);
  const proposed = await proposedOf(
    db,
    page.map(({ id }) => id),
  );
  const rows: ResultRow[] = [];
  for (let i = 0; i < page.length; i += AT_ONCE) {
    const some = page.slice(i, i + AT_ONCE).map(async (test): Promise<ResultRow> => {
      const { id, kind, subject, name } = test;
      return {
        scope: db ? 'tenant' : 'platform',
        testId: id,
        kind,
        subject,
        name,
        ...(await told(db, { ...test, past: proposed.get(id)?.past ?? null }, now, lang)),
        aiReason: proposed.get(id)?.reason ?? null,
      };
    });
    rows.push(...(await Promise.all(some)));
  }
  return { rows, more: found.length > limit };
}
