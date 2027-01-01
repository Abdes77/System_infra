// The mode and the staff's list of limits of each kind of test (design part 43, 5.5 and 7.4), in a
// transaction of `authDb('admin')` that the caller opened. This is the only file that writes
// `platform.experiment_kinds` and `platform.experiment_limit_history` (only-writer.test.ts).
//
// Whoever decides by a mode or a list (a start, an apply) reads it with `policyIn`, which holds the
// rows until his transaction ends: a change at the same moment comes wholly before it or wholly
// after. All lock the rows one after the other in the order of their keys, and lock no test. A
// staff procedure writes its own audit row in the same transaction.
import { type ExperimentPolicyRow, platformApiIn, type Row, type SqlRunner } from '@erp/db';
import {
  checkFacts,
  ENGINE_LIMITS,
  type Facts,
  type FactValue,
  heldTo,
  type LimitSpec,
  type Mode,
  missingCodes,
  type StaffLimits,
  valueFaults,
} from '@erp/experiment-rules';
import type { Json, Scope } from '@erp/experiments';
import {
  type By,
  ExperimentError,
  type Family,
  isOpen,
  limitsOf,
  modeKeyOf,
  policyFrom,
  type Reader,
  TEST_COLUMNS,
  type TestKind,
  type TestRow,
  testKind,
  testKinds,
  testRowOf,
} from '@erp/server/experiments';
import { storableText } from '../audit.ts';
import { reasonOf } from './reason.ts';

type Values = StaffLimits['values'];
type Issue = { path: string; code: string };
type StoredRow = Row & ExperimentPolicyRow;

/** The columns of an `ExperimentPolicyRow`. */
const COLUMNS = `kind, mode, limits, limits_rev as "limitsRev",
  confirmed_at is not null as confirmed, rev`;
const LOCKS = { share: 'for share', update: 'for update' } as const;
const OPEN = `state in ('running', 'waits', 'watching')`;
/** The bytes a list may have as the database prints it (a check of both tables). */
const LIMITS_MOST = 16_384;
const FAMILIES = Object.keys({
  plan: 0,
  price: 0,
  offer: 0,
  text: 0,
  site: 0,
  automation: 0,
} satisfies Record<Family, 0>) as Family[];

const familyKey = (family: Family) => `family:${family}`;

/** The family a kind belongs to by itself, whomever it follows; null when nobody can say. */
function familyOf(kind: string): Family | null {
  const from = modeKeyOf(kind);
  return from?.key === kind ? from.family : (testKind(kind)?.family ?? null);
}

/** Whether a mode of `key` can hold for a kind: it is registered, or a registered one uses it. */
const isUsed = (key: string): boolean =>
  testKind(key) !== undefined || testKinds().some((kind) => modeKeyOf(kind.key)?.key === key);

/** How a kind reads the platform on this connection: inside a transaction never on a second one. */
export const readerOn = (conn: SqlRunner): Reader => ({
  scope: 'platform',
  platform: platformApiIn(conn),
});

const currenciesOf = async (conn: SqlRunner, kind: string): Promise<readonly string[]> =>
  (await testKind(kind)?.currencies?.(readerOn(conn))) ?? [];

/**
 * The rows of `keys`, locked one after the other in the order of the keys. A missing one is made at
 * its turn and not before, because an insert is a lock too; it has `rev` 0 and reads like no row.
 */
async function lockRows(
  tx: SqlRunner,
  keys: readonly string[],
  lock: keyof typeof LOCKS,
): Promise<StoredRow[]> {
  const rows: StoredRow[] = [];
  for (const key of [...new Set(keys)].sort()) {
    const find = async () =>
      (
        await tx.query<StoredRow>(
          `select ${COLUMNS} from platform.experiment_kinds where kind = $1 ${LOCKS[lock]}`,
          [key],
        )
      )[0];
    let row = await find();
    if (!row) {
      await tx.query(
        'insert into platform.experiment_kinds (kind) values ($1) on conflict do nothing',
        [key],
      );
      row = await find();
    }
    // Made since by another transaction that the snapshot of this one does not show.
    if (!row) throw new ExperimentError('changed_since');
    rows.push(row);
  }
  return rows;
}

/** The row of `key`, locked for a writer who saw `expectedRev`. */
function mustHaveSeen(rows: readonly StoredRow[], key: string, expectedRev: number): StoredRow {
  const row = rows.find(({ kind }) => kind === key);
  if (row?.rev !== expectedRev) throw new ExperimentError('changed_since');
  return row;
}

function staffIdOf(by: By): string {
  if (by.origin !== 'staff') throw new ExperimentError('staff_only');
  return by.staffId;
}

/**
 * The mode in force and the limits of `kind`, which stay as they are until the transaction ends. The
 * rows of the kind, of the kind whose mode it uses and of that one's family are locked.
 */
export async function policyIn(
  tx: SqlRunner,
  kind: string,
  lock: 'share' | 'update',
): Promise<{ mode: Mode; limits: StaffLimits }> {
  const from = modeKeyOf(kind);
  const keys = [
    kind,
    ...(from ? [from.key] : []),
    ...(from?.family ? [familyKey(from.family)] : []),
  ];
  const rows = await lockRows(tx, keys, lock);
  return policyFrom(kind, rows, await currenciesOf(tx, kind));
}

/**
 * Stores the mode of a kind, or of a family as `family:<family>`, whose kinds then have none of their
 * own any more. `expectedRev`: the `rev` staff saw, 0 without a row. A kind that another one follows
 * need not be registered; the mode of a family cannot reach its row then.
 */
export async function setMode(
  tx: SqlRunner,
  input: { target: string; mode: Mode; expectedRev: number },
  by: By,
): Promise<{ rev: number }> {
  staffIdOf(by);
  const { target, mode, expectedRev } = input;
  const family = FAMILIES.find((one) => familyKey(one) === target);
  if (!family && !isUsed(target)) throw new ExperimentError('unknown_kind');
  let members: string[] = [];
  if (family) {
    const stored = await tx.query<{ kind: string }>('select kind from platform.experiment_kinds');
    members = stored.map(({ kind }) => kind).filter((kind) => familyOf(kind) === family);
  }
  mustHaveSeen(await lockRows(tx, [target, ...members], 'update'), target, expectedRev);
  if (members.length > 0) {
    await tx.query(
      `update platform.experiment_kinds set mode = null, rev = rev + 1, updated_at = now()
        where kind = any($1::text[]) and mode is not null`,
      [members],
    );
  }
  const [saved] = await tx.query<{ rev: number }>(
    `update platform.experiment_kinds set mode = $2, rev = rev + 1, updated_at = now()
      where kind = $1
      returning rev`,
    [target, mode],
  );
  return { rev: (saved as { rev: number }).rev };
}

/** The values staff set and the codes they remove; an issue of the input is `invalid`. */
function changesOf(
  kind: TestKind,
  values: Readonly<Record<string, FactValue | null>>,
): { set: Values; removed: string[] } {
  const named = Object.entries(values);
  const set = Object.fromEntries(
    named.filter((entry): entry is [string, FactValue] => entry[1] !== null),
  );
  const issues: Issue[] = valueFaults(limitsOf(kind), set);
  for (const [path, value] of Object.entries(set)) {
    const texts = Array.isArray(value) ? value : [];
    if (texts.some((text) => typeof text === 'string' && storableText(text) !== text)) {
      issues.push({ path, code: 'characters' });
    }
  }
  if (issues.length > 0) throw new ExperimentError('invalid', { issues });
  return { set, removed: named.flatMap(([code, value]) => (value === null ? [code] : [])) };
}

/** Whether a test of the kind is open, and of a kind of the platform the open tests themselves. */
async function openTestsOf(
  tx: SqlRunner,
  kind: TestKind,
): Promise<{ any: boolean; tests: readonly TestRow[] }> {
  if (kind.scope === 'tenant') {
    const [open] = await tx.query(
      `select 1 from platform.experiment_index where kind = $1 and ${OPEN} limit 1`,
      [kind.key],
    );
    return { any: open !== undefined, tests: [] };
  }
  const rows = await tx.query(
    `select ${TEST_COLUMNS} from platform.experiments where kind = $1 and ${OPEN}`,
    [kind.key],
  );
  return { any: rows.length > 0, tests: rows.map(testRowOf) };
}

type InUse = { subject: string; version: { ref: string; content: Json } };

/**
 * Every version of a kind of the platform that acts now or comes back with a return. `tests` was read
 * before: a return at the same moment is then seen in the test or in what is in use.
 */
async function versionsInUse(
  tx: SqlRunner,
  kind: TestKind,
  tests: readonly TestRow[],
): Promise<InUse[]> {
  const read = readerOn(tx);
  const applied = await tx.query<{ subject: string }>(
    `select distinct subject from platform.experiment_applies
      where kind = $1 and undone_at is null`,
    [kind.key],
  );
  const subjects = new Set([
    ...((await kind.subjects?.(read)) ?? []),
    ...tests.map(({ subject }) => subject),
    ...applied.map(({ subject }) => subject),
  ]);
  const found: InUse[] = [];
  for (const subject of subjects) {
    const version = await kind.current(read, subject);
    if (version) found.push({ subject, version });
  }
  for (const { subject, state, winner, versions } of tests) {
    for (const version of versions) {
      // In use are the versions the rules hold to no limit without a value.
      const isInUse =
        isOpen(state) && heldTo({ state, winner, waived: [] }, version.key) === 'skip';
      if (isInUse) found.push({ subject, version });
    }
  }
  return found;
}

/** The acts of a version of the kind; those of the engine's own limits are about a whole test. */
function actsOf(kind: TestKind): string[] {
  const engineActs = new Set(ENGINE_LIMITS.map(({ act }) => act));
  // Also an act the kind does not list but a limit names, `use` first of all: a value stops it too.
  const named = new Set([...kind.acts, ...kind.limits.map(({ act }) => act)]);
  return [...named].filter((act) => !engineActs.has(act));
}

/** Nothing is known of an act whose facts cannot be read, and then no limit lets it through. */
const factsOf = (
  kind: TestKind,
  read: Reader,
  version: InUse['version'],
  act: string,
): Promise<Facts> => (async () => kind.facts(read, version, act, null))().catch(() => ({}));

/** The versions that a list with `values` stops in an act of the kind, each once. */
async function broken(
  tx: SqlRunner,
  kind: TestKind,
  inUse: readonly InUse[],
  values: Values,
): Promise<{ subject: string; ref: string; code: string }[]> {
  const read = readerOn(tx);
  const acts = actsOf(kind);
  const breaks = new Map<string, { subject: string; ref: string; code: string }>();
  for (const { subject, version } of inUse) {
    const name = JSON.stringify([subject, version.ref]);
    for (const act of acts) {
      if (breaks.has(name)) break;
      const facts = await factsOf(kind, read, version, act);
      const limits = { rev: 0, values, complete: true };
      const answer = checkFacts(limitsOf(kind), limits, act, facts, 'skip');
      if (!answer.ok) breaks.set(name, { subject, ref: version.ref, code: answer.code });
    }
  }
  return [...breaks.values()];
}

/**
 * The codes of all limits that stop what is in use for a subject now, by the list as it is now; none
 * when nothing is in use. What cannot be read is not known to keep a limit. `read`: over the platform
 * or over the tenant whose own thing it is. It is asked outside a transaction and changes nothing.
 */
export async function brokenInUse(
  conn: SqlRunner,
  read: Reader,
  { kind: key, subject }: { kind: string; subject: string },
): Promise<string[]> {
  const kind = testKind(key);
  if (!kind) return [];
  const [row] = await conn.query<StoredRow>(
    `select ${COLUMNS} from platform.experiment_kinds where kind = $1`,
    [key],
  );
  const { limits } = policyFrom(key, row ? [row] : [], []);
  const version = await (async () => kind.current(read, subject))().catch(() => undefined);
  if (version === null) return [];
  const codes = new Set<string>();
  for (const act of actsOf(kind)) {
    const facts = version === undefined ? {} : await factsOf(kind, read, version, act);
    // Asked one by one, because of several limits the check names the first.
    for (const spec of kind.limits.filter((limit) => limit.act === act)) {
      const answer = checkFacts([spec], limits, act, facts, heldTo(null, 'a'));
      if (!answer.ok) codes.add(answer.code);
    }
  }
  return [...codes];
}

/**
 * Saves a part of the list of a kind and confirms the whole: a value sets, `null` removes, what is not
 * named stays. `expectedRev` as in `setMode`. Refused is a list that something in use breaks
 * (`in_use_breaks`, with each version in `detail`). A list of a kind of the tenants is not held
 * against their tests here (`checked_later`): each tenant's own process does that.
 */
export async function saveLimits(
  tx: SqlRunner,
  input: {
    kind: string;
    values: Readonly<Record<string, FactValue | null>>;
    expectedRev: number;
    reason: string;
  },
  by: By,
): Promise<{
  rev: number;
  limitsRev: number;
  complete: boolean;
  openTests: 'checked' | 'checked_later';
}> {
  const staffId = staffIdOf(by);
  const kind = testKind(input.kind);
  if (!kind) throw new ExperimentError('unknown_kind');
  const { reason, issues } = reasonOf(input.reason);
  if (issues.length > 0) throw new ExperimentError('invalid', { issues });
  const { set, removed } = changesOf(kind, input.values);

  const locked = await lockRows(tx, [kind.key], 'update');
  const stored = mustHaveSeen(locked, kind.key, input.expectedRev).limits as Values;
  const open = await openTestsOf(tx, kind);
  const inTest = open.any ? removed.filter((code) => Object.hasOwn(stored, code)) : [];
  if (inTest.length > 0) {
    throw new ExperimentError('in_test', {
      issues: inTest.map((path) => ({ path, code: 'in_test' })),
    });
  }
  const values: Values = Object.fromEntries(
    Object.entries({ ...stored, ...set }).filter(([code]) => !removed.includes(code)),
  );
  const json = JSON.stringify(values);
  const [printed] = await tx.query<{ bytes: number }>(
    'select octet_length($1::text::jsonb::text) as bytes',
    [json],
  );
  if ((printed as { bytes: number }).bytes > LIMITS_MOST) {
    throw new ExperimentError('invalid', { issues: [{ path: 'values', code: 'size' }] });
  }
  if (kind.scope === 'platform') {
    const inUse = await versionsInUse(tx, kind, open.tests);
    const breaks = await broken(tx, kind, inUse, values);
    if (breaks.length > 0) throw new ExperimentError('in_use_breaks', { detail: breaks });
  }
  // Read before the writes, so that nothing a kind does can fail after them.
  const currencies = await currenciesOf(tx, kind.key);

  const [saved] = await tx.query<StoredRow>(
    `update platform.experiment_kinds
        set limits = $2::text::jsonb, limits_rev = limits_rev + 1, rev = rev + 1,
            confirmed_at = now(), confirmed_by = $3::uuid, updated_at = now()
      where kind = $1
      returning ${COLUMNS}`,
    [kind.key, json, staffId],
  );
  const row = saved as StoredRow;
  await tx.query(
    `insert into platform.experiment_limit_history (kind, limits_rev, limits, by, reason)
     values ($1, $2::int, $3::text::jsonb, $4::uuid, $5)`,
    [kind.key, row.limitsRev, json, staffId, reason],
  );
  return {
    rev: row.rev,
    limitsRev: row.limitsRev,
    complete: policyFrom(kind.key, [row], currencies).limits.complete,
    openTests: kind.scope === 'tenant' ? 'checked_later' : 'checked',
  };
}

/** What is stored as a mode; `rev` is what `setMode` compares, 0 when nobody saved anything yet. */
interface StoredMode {
  stored: Mode | null;
  rev: number;
}

/** One registered kind as staff see it. */
export interface KindPolicyRow {
  kind: string;
  family: Family;
  scope: Scope;
  watchedBy: TestKind['watchedBy'];
  mode: Mode;
  /** The mode stored for the kind itself. `saveLimits` compares the same `rev`. */
  own: StoredMode;
  /** The kind whose mode this one uses, registered or not; `own` then does nothing. */
  follows: (StoredMode & { kind: string }) | null;
  /** The family that decides when the kind, or the one it follows, has no mode. */
  byFamily: (StoredMode & { family: Family }) | null;
  limitsRev: number;
  values: Values;
  complete: boolean;
  /** The codes without a value. */
  missing: readonly string[];
  /** What the kind suggests, by code; of a limit per currency for each currency in use. */
  suggested: Values;
}

/** The suggested values of these limits, under the codes `saveLimits` takes them. */
function suggestedOf(specs: readonly LimitSpec[], currencies: readonly string[]): Values {
  const pairs = specs.flatMap((spec) => {
    if (!('staff' in spec.value) || spec.value.suggested === undefined) return [];
    const { suggested } = spec.value;
    return missingCodes([spec], {}, currencies)
      .filter((code) => valueFaults([spec], { [code]: suggested }).length === 0)
      .map((code) => [code, suggested] as const);
  });
  return Object.fromEntries(pairs);
}

/** The stored mode of a kind or family in `rows`. */
function storedModeOf(rows: readonly StoredRow[], key: string): StoredMode {
  const row = rows.find((one) => one.kind === key);
  return { stored: row?.mode ?? null, rev: row?.rev ?? 0 };
}

/** The six families with their stored mode, also one that no registered kind is of. */
export async function listFamilies(
  conn: SqlRunner,
): Promise<readonly (StoredMode & { family: Family })[]> {
  const rows = await conn.query<StoredRow>(
    `select ${COLUMNS} from platform.experiment_kinds where kind = any($1::text[])`,
    [FAMILIES.map(familyKey)],
  );
  return FAMILIES.map((family) => ({ family, ...storedModeOf(rows, familyKey(family)) }));
}

/** Every registered kind, in the order of definition. */
export async function listKinds(conn: SqlRunner): Promise<KindPolicyRow[]> {
  const rows = await conn.query<StoredRow>(`select ${COLUMNS} from platform.experiment_kinds`);
  const storedOf = (key: string) => storedModeOf(rows, key);
  const list: KindPolicyRow[] = [];
  for (const kind of testKinds()) {
    const { key, scope, watchedBy } = kind;
    const currencies = await currenciesOf(conn, key);
    const { mode, limits } = policyFrom(key, rows, currencies);
    const from = modeKeyOf(key);
    list.push({
      kind: key,
      family: familyOf(key) ?? kind.family,
      scope,
      watchedBy,
      mode,
      own: storedOf(key),
      follows: from && from.key !== key ? { kind: from.key, ...storedOf(from.key) } : null,
      byFamily: from?.family ? { family: from.family, ...storedOf(familyKey(from.family)) } : null,
      limitsRev: limits.rev,
      values: limits.values,
      complete: limits.complete,
      missing: missingCodes(limitsOf(kind), limits.values, currencies),
      suggested: suggestedOf(limitsOf(kind), currencies),
    });
  }
  return list;
}

/** One limit of a kind as staff see it. */
export interface KindLimitRow extends Pick<LimitSpec, 'kind' | 'act' | 'fact' | 'op'> {
  /** What `saveLimits` takes a value under: of a limit per currency `<code>:<currency>`. */
  code: string;
  /** Null for a limit that is fixed in code. */
  type: 'number' | 'switch' | 'list' | null;
  min: number | null;
  max: number | null;
  per: 'currency' | null;
  fixed: FactValue | null;
  /** What staff saved. */
  value: FactValue | null;
  suggested: FactValue | null;
}

/** The limits of a kind with what staff saved, and who confirmed the list last. */
export interface KindLimits {
  kind: string;
  limits: readonly KindLimitRow[];
  limitsRev: number;
  /** What `saveLimits` and `setMode` compare. */
  rev: number;
  /** ISO, UTC. */
  confirmedAt: string | null;
  confirmedBy: string | null;
}

/**
 * Every limit of a kind, the engine's two among them. A limit per currency has a row for each currency
 * in use or with a value; while there is none, one under its bare code, which takes no value.
 */
export async function kindLimits(conn: SqlRunner, key: string): Promise<KindLimits> {
  const kind = testKind(key);
  if (!kind) throw new ExperimentError('unknown_kind');
  const [row] = await conn.query<StoredRow & { at: Date | null; by: string | null }>(
    `select ${COLUMNS}, confirmed_at as at, confirmed_by::text as by
       from platform.experiment_kinds where kind = $1`,
    [key],
  );
  const values = (row?.limits ?? {}) as Values;
  const inUse = await currenciesOf(conn, key);
  const limits = limitsOf(kind).flatMap((spec): KindLimitRow[] => {
    const { act, fact, op, value } = spec;
    const about = { kind: spec.kind, act, fact, op };
    if ('fixed' in value) {
      const none = { type: null, min: null, max: null, per: null, value: null, suggested: null };
      return [{ code: spec.code, ...about, ...none, fixed: value.fixed }];
    }
    const { type, min = null, max = null, per = null } = value;
    const saved = Object.keys(values).filter((code) => code.startsWith(`${spec.code}:`));
    const currencies = [...inUse, ...saved.map((code) => code.slice(spec.code.length + 1))];
    const suggested = suggestedOf([spec], currencies);
    // Without any value each code of the limit is a missing one.
    return missingCodes([spec], {}, currencies).map((code) => ({
      ...{ code, ...about, type, min, max, per, fixed: null },
      value: values[code] ?? null,
      suggested: suggested[code] ?? null,
    }));
  });
  return {
    ...{ kind: key, limits, limitsRev: row?.limitsRev ?? 0, rev: row?.rev ?? 0 },
    confirmedAt: row?.at?.toISOString() ?? null,
    confirmedBy: row?.by ?? null,
  };
}

/** One saved list. */
export interface LimitHistoryRow {
  limitsRev: number;
  limits: Values;
  /** The staff member. */
  by: string;
  reason: string;
  /** ISO, UTC. */
  at: string;
}

/** The saved lists of a kind, newest first; `before`: only those with a lower `limitsRev`. */
export async function limitHistory(
  conn: SqlRunner,
  kind: string,
  page: { before?: number; limit: number },
): Promise<readonly LimitHistoryRow[]> {
  const rows = await conn.query<Row & Omit<LimitHistoryRow, 'at'> & { at: Date }>(
    `select limits_rev as "limitsRev", limits, by::text as by, reason, at
       from platform.experiment_limit_history
      where kind = $1 and ($2::int is null or limits_rev < $2::int)
      order by limits_rev desc
      limit $3::int`,
    [kind, page.before ?? null, page.limit],
  );
  return rows.map((row) => ({ ...row, at: row.at.toISOString() }));
}
