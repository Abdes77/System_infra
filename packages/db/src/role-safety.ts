// assertSafeDbRole (docs/contracts/tenancy.md §4.3): refuses a database role that could see
// across tenants. Called at start-up and by the health route of each API entry. The check itself,
// `unsafeRoleReason` (role-check.ts), takes the role to check as a parameter (the connection's own
// role when it is null), so the standby switch-over (tools/standby/switch.mjs,
// docs/design/part-31.md 2.7) checks the application roles of a database it opens with the same
// query over its own connection.
import type { DatabaseEntry, DbRole, UnsafeDbRoleReason } from './contract.ts';
import { UnsafeDbRoleError } from './contract.ts';
import { dbLimits } from './db-limits.ts';
import { commandEnv, type DbEnv, type Env, loadDbEnv } from './env.ts';
import { answerWithin, NoAnswerError } from './no-answer.ts';
import { isPostgresError } from './pg-error.ts';
import { opsAddressed } from './reach.ts';
import { errorFields, isStaffSide, type ListWait, roleCheckIds } from './region-sweep.ts';
import { appRegionProblem } from './regions.ts';
import { databaseUrl, listDatabases } from './registry.ts';
import { type CheckedKind, unsafeReason } from './role-check.ts';
import { databaseUsedAt } from './tenant-db.ts';
import { scrubUrlError } from './url-scrub.ts';

export {
  type PlainRoleProblem,
  plainRoleProblem,
  roleAdministrators,
  unsafeReason,
  unsafeRoleReason,
} from './role-check.ts';

const ORDER: UnsafeDbRoleReason[] = [
  'superuser',
  'bypassrls',
  'wrong-role',
  'createrole',
  'createdb',
  'replication',
  'member-of-role',
  'has-member',
  'owns-tenant-table',
  'tenant-privilege',
  'owns-table',
  'owns-object',
  'platform-privilege',
  'replica-mode',
  'table-privilege',
  'system-function',
  'parameter-privilege',
  'has-setting',
  'may-create',
];

/**
 * What a check says while it runs, beside its answer. `unsafe`: a role is unsafe; the answer, which
 * waits for other databases a little longer, will be the refusal. `unseen`, said at the end: something
 * was not looked at, which refuses nobody: the answer speaks for the rest only. `databaseId` is a
 * database that only the registry knows; null is, for `unsafe`, one the environment names, and for
 * `unseen` whatever the registry's list would have named. Not told are one whose credential does not
 * open, which this process cannot read, and a dedicated one left out because it is asleep.
 */
export interface RoleWord {
  found: 'unsafe' | 'unseen';
  databaseId: string | null;
}
export type RoleHearer = (word: RoleWord) => void;

interface Running {
  done: Promise<void>;
  /** What was said so far, for those who come later, and who hears the next. */
  said: RoleWord[];
  hearers: RoleHearer[];
}

// Checks that are running, by kind and connection URLs. Callers that arrive while one runs
// share it, so a burst of health requests opens one set of connections, not one per request.
const running = new Map<string, Running>();

type Look = (signal: AbortSignal) => Promise<UnsafeDbRoleReason | null>;

/**
 * How long the other databases may still take once one had an unsafe role or could not be reached. The
 * readiness route gives up at 5 s: one that hangs must not hide the unsafe role of another.
 */
const REST_MS = 2000;
/** And how long a dropped one may take to say that it was not checked. */
const LAST_WORD_MS = 500;

/** Runs `work` as soon as fewer than `most` others run, in order of arrival. */
type InTurn = <T>(work: () => Promise<T>) => Promise<T>;
function atMost(most: number): InTurn {
  let busy = 0;
  const waiting: (() => void)[] = [];
  return async (work) => {
    if (busy < most) busy += 1;
    else await new Promise<void>((go) => waiting.push(go));
    try {
      return await work();
    } finally {
      // The place goes to the next one, or is free.
      const next = waiting.shift();
      if (next) next();
      else busy -= 1;
    }
  };
}

/**
 * Looks at every database, side by side; in a process that called `setDbLimits` only at as many at once
 * as it may have connections to tenant databases, for the registry may name any number. An unsafe role
 * is told although another database cannot be reached or hangs, in whatever order; only when none is
 * unsafe is an error told, the first in the order of `looks`, then of `later`. What still runs then is
 * dropped with its connection. The price of that limit: behind databases that do not answer an unsafe
 * role is found that much later.
 *
 * `later`: the databases that are known only once the list was read. The first ones do not wait for
 * it, so a platform that does not answer costs its wait once, not once more for the list. An error
 * does wait for it, and for every look: each has `REST_MS` from then, or from its own start. Told
 * before, it would hide the unsafe role of a database nobody had looked at yet.
 */
async function lookAll(
  looks: readonly Look[],
  later: Promise<readonly Look[]> = Promise.resolve([]),
): Promise<void> {
  const found = new Set<UnsafeDbRoleReason>();
  const errors: { error: unknown }[] = [];
  const stop = new AbortController();
  const inTurn = atMost(dbLimits()?.tenantConnections ?? Number.POSITIVE_INFINITY);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let hurry = () => {};
  let hurried = () => {};
  /** Over once one database was unsafe or failed. */
  const hurrying = new Promise<void>((resolve) => {
    hurried = resolve;
  });
  let listed = () => {};
  /** Over once the list was read or failed: until then a slow look costs the check no time. */
  const listRead = new Promise<void>((resolve) => {
    listed = resolve;
  });
  let seen = () => {};
  /** Over once one database was unsafe. */
  const unsafeSeen = new Promise<void>((resolve) => {
    seen = resolve;
  });
  const inAHurry = new Promise<void>((resolve) => {
    hurry = () => {
      hurried();
      timer ??= setTimeout(resolve, REST_MS);
    };
  });
  /**
   * The signal of one look and what ends with the look. It is dropped `REST_MS` after the hurry
   * began, the list was there and the look had started, whichever came last; and with all others
   * once the answer stands.
   */
  const signalOf = (): { signal: AbortSignal; over: () => void } => {
    const own = new AbortController();
    const drop = () => own.abort();
    stop.signal.addEventListener('abort', drop, { once: true });
    let rest: ReturnType<typeof setTimeout> | undefined;
    let ended = false;
    void Promise.all([hurrying, listRead]).then(() => {
      if (!ended) rest = setTimeout(drop, REST_MS);
    });
    return {
      signal: own.signal,
      over: () => {
        ended = true;
        clearTimeout(rest);
        stop.signal.removeEventListener('abort', drop);
      },
    };
  };
  const run = (look: Look, i: number): Promise<void> => inTurn(() => lookOnce(look, i));
  const lookOnce = async (look: Look, i: number): Promise<void> => {
    // Nothing is opened any more once the answer stands.
    if (stop.signal.aborted) return;
    const { signal, over } = signalOf();
    try {
      const reason = await look(signal);
      if (!reason) return;
      found.add(reason);
      seen();
    } catch (error) {
      // One that was dropped failed by our hand: what brought the hurry is the error to tell.
      if (!signal.aborted) errors[i] = { error };
    } finally {
      over();
    }
    hurry();
  };
  const runLater = async (): Promise<void> => {
    let rest: readonly Look[];
    try {
      rest = await later;
    } catch (error) {
      errors[looks.length] = { error };
      hurry();
      return;
    } finally {
      listed();
    }
    await Promise.all(rest.map((look, i) => run(look, looks.length + i)));
  };
  const all = Promise.all([...looks.map(run), runLater()]);
  await Promise.race([all, inAHurry]);
  clearTimeout(timer);
  // An error does not speak for those that were not looked at yet.
  await Promise.race([all, unsafeSeen]);
  const failed = errors.find((e) => e !== undefined);
  stop.abort();
  let last: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    all,
    new Promise<void>((resolve) => {
      last = setTimeout(resolve, LAST_WORD_MS);
    }),
  ]);
  clearTimeout(last);
  refuse(found);
  if (failed) throw failed.error;
}

/**
 * How long a database that the environment names may take for the check, and before it the list of
 * databases. One that goes silent after the sign-in never answers, and every later caller would share
 * that one wait: the check must end, with an error, so that a later call looks again. The list and the
 * credentials are asked for the whole process (registry.ts); one of those that never came is asked
 * again once `PENDING_SHARE_MS` is over.
 */
const CHECK_MS = 10_000;

const lookAt =
  (kind: CheckedKind, say: RoleHearer = () => {}) =>
  (url: string): Look =>
  async (signal) => {
    const reason = await unsafeReason(url, kind, CHECK_MS, signal);
    if (reason) say({ found: 'unsafe', databaseId: null });
    return reason;
  };

/** Each URL once, in order. */
const distinct = (named: readonly (readonly [string, string])[]): string[] => [
  ...new Set(named.map(([, url]) => url)),
];

/**
 * The same reason whichever database is checked first: the most serious one wins. One that `ORDER`
 * does not name refuses too, after those it names.
 */
function refuse(found: ReadonlySet<UnsafeDbRoleReason>): void {
  const reason = ORDER.find((r) => found.has(r)) ?? [...found][0];
  if (reason) throw new UnsafeDbRoleError(reason);
}

/**
 * How long a database of the registry may take for the check. One that does not answer stops no
 * app, so it must not use up the readiness route's 5 s either; they are checked side by side, so
 * several that do not answer take no longer than one, and hide no unsafe role on another.
 */
const REGISTRY_CHECK_MS = 3000;

/**
 * How long after its last use a dedicated database still counts as in use here, in milliseconds.
 * An idle one suspends itself after five minutes without a query (Neon, hosts/neon.ts) and would be
 * woken by this check, which every new process and every look at the health routes makes.
 */
const IN_USE_MS = 300_000;
const lately = (at: number | undefined): boolean =>
  at !== undefined && Math.abs(Date.now() - at) < IN_USE_MS;

/** The registry's databases a check of this process found unsafe and none saw safe since, by role and id. */
const unsafeSince = new Set<string>();
/** Starts as a new process does; for tests. Internal to this package. */
export const forgetUnsafeRoles = (): void => unsafeSince.clear();

/**
 * `ids` without the dedicated databases of `listed` nobody wrote to lately (`touched_at`, touch.ts)
 * and this process did not use lately either: they are asleep or about to be. One that is used again
 * is looked at by the next check. One that was found unsafe is looked at by every check, asleep or
 * not: a refusal about it stands and ends by what was seen.
 */
function withoutIdle(
  kind: CheckedKind,
  ids: readonly string[],
  listed: readonly DatabaseEntry[],
): string[] {
  // Both logins of the staff side are checked where either works: in state B (ops-reach.ts) the work is
  // that of erp_ops alone, and the check of erp_admin is what sees that it holds nothing there.
  const users: readonly DbRole[] = isStaffSide(kind) ? ['admin', 'ops'] : [kind];
  const idle = listed.filter(
    (entry) =>
      entry.kind === 'dedicated' &&
      !lately(entry.touchedAt?.getTime()) &&
      !users.some((role) => lately(databaseUsedAt(entry.id, role))) &&
      !unsafeSince.has(`${kind}:${entry.id}`),
  );
  return ids.filter((id) => !idle.some((entry) => entry.id === id));
}

/**
 * The platform connection; each tenant database the environment names (for the client except one
 * whose listed region another deployment serves, which the guard of tenant-db.ts refuses it anyway);
 * and by its sealed credential each database only the registry knows, of the regions served here,
 * for staff of all (`roleCheckIds`).
 *
 * An unsafe role on any of them refuses the process, on one of the registry with a line that names
 * the database: taking that one out of service (`disabled`) ends the refusal. Only of the registry's
 * may one fail to answer: that is one log line, and so is a list that cannot be read. An
 * `APP_REGION` that is unfit leaves out none that is named: nothing tells whose they are.
 *
 * A list that is not there in time is not taken for an unreadable one alone: what it names is not
 * known, so the check refuses, after it looked at what the environment names. A credential that the
 * platform never answers for refuses as the list does: the role in it was not seen.
 */
async function checkAll(
  kind: CheckedKind,
  { platformUrl, tenantUrls }: DbEnv,
  env: Env,
  say: RoleHearer,
): Promise<void> {
  const look = lookAt(kind, say);
  const own = Object.entries(tenantUrls).filter(([, url]) => url !== platformUrl);
  /** What nothing was found out about yet: the list of the registry (null), then what it names. */
  const unseen = new Set<string | null>([null]);
  const listed =
    (id: string): Look =>
    async (signal) => {
      let url = '';
      try {
        url = await answerWithin(REGISTRY_CHECK_MS, databaseUrl(id, kind, env));
        const reason = await unsafeReason(url, kind, REGISTRY_CHECK_MS, signal);
        unseen.delete(id);
        unsafeSince[reason ? 'add' : 'delete'](`${kind}:${id}`);
        if (reason) {
          say({ found: 'unsafe', databaseId: id });
          console.error(`db.role_unsafe ${JSON.stringify({ id, reason })}`);
        }
        return reason;
      } catch (error) {
        if (url === '' && error instanceof NoAnswerError) throw error;
        console.error(
          `db.role_unchecked ${JSON.stringify({ id, ...errorFields(scrubUrlError(error, url)) })}`,
        );
        return null;
      }
    };
  const lookUp = async (): Promise<Look[]> => {
    const late: Look[] = [];
    let listFailed = false;
    const wait: ListWait = {
      limitMs: CHECK_MS,
      onListFailed: (error) => {
        listFailed = true;
        if (error instanceof NoAnswerError) late.push(() => Promise.reject(error));
      },
    };
    // The one question that `roleCheckIds` asks too; a list that cannot be read leaves nothing out.
    const list = answerWithin(CHECK_MS, listDatabases({ role: kind, env })).catch(() => []);
    const ids = await roleCheckIds(kind, env, wait);
    if (!listFailed) unseen.delete(null);
    // Which of the named ones are the client's to look at is known only now.
    const named = own.filter(([id]) => ids.includes(id) || appRegionProblem(env) !== null);
    const others = ids.filter((id) => !Object.hasOwn(tenantUrls, id));
    const awake = others.length > 0 ? withoutIdle(kind, others, await list) : [];
    for (const id of awake) unseen.add(id);
    return [...late, ...(kind === 'client' ? distinct(named).map(look) : []), ...awake.map(listed)];
  };
  try {
    await lookAll([platformUrl, ...(isStaffSide(kind) ? distinct(own) : [])].map(look), lookUp());
  } finally {
    // Also those that got no turn, or whose look was dropped, because the refusal stood already.
    for (const databaseId of unseen) say({ found: 'unseen', databaseId });
  }
}

/**
 * Rejects with UnsafeDbRoleError when the role of `kind` connects as a superuser, has
 * `BYPASSRLS`, owns a table of schema `tenant`, or (client) holds a privilege on a table of
 * `platform` or `staff`; for the admin when `erp_admin` still holds a right in the tenant schemas of a
 * database in state B (`tenant-privilege`); when its sessions start without the guard triggers
 * (`replica-mode`); and when a connection of kind `ops` is not signed in and acting as
 * `erp_ops`, or one of another kind is either. `ops` is refused as well when it is not a plain role
 * (`plainRoleProblem`), when a role other than the migrator is a member of it with more than the
 * ADMIN option alone of a role that manages roles and is none of the application's, when it owns
 * anything, holds a privilege on a table of `staff`, `auth` or `platform`, may set
 * `session_replication_role`, holds what walks past row security (TRUNCATE, REFERENCES or TRIGGER on a
 * table, a function of the server that PUBLIC may not call, a right on a parameter), has a setting of its own, or may create anything (`OPS_CHECK` of
 * role-check.ts).
 * Checks the platform connection, every tenant connection of the environment and the registry's
 * databases, for the client those its region serves (`checkAll`). `unsafeRoleReason` is the same
 * check of a named role over an open connection. The environment is read at call time. No answer is
 * remembered once a check has finished. `hear` is told what the answer does not say or says later
 * (`RoleWord`), also of a check that was running already.
 */
export function assertSafeDbRole(kind: CheckedKind, hear?: RoleHearer): Promise<void> {
  // A copy: the check reads it again after its first wait.
  const env: Env = { ...process.env };
  let urls: DbEnv;
  try {
    urls = loadDbEnv(kind, commandEnv(undefined, env));
  } catch (error) {
    return Promise.reject(error);
  }
  const all = [urls.platformUrl, ...Object.values(urls.tenantUrls)];
  const key = [kind, env.APP_REGION, env.DATABASE_SECRET_KEYS, ...all].join('\n');
  let check = running.get(key);
  if (!check) {
    const said: RoleWord[] = [];
    const hearers: RoleHearer[] = [];
    const say: RoleHearer = (word) => {
      said.push(word);
      for (const hearer of hearers) hearer(word);
    };
    const started: Running = {
      done: checkAll(kind, urls, env, say).finally(() => {
        if (running.get(key) === started) running.delete(key);
      }),
      said,
      hearers,
    };
    running.set(key, started);
    check = started;
  }
  if (hear) {
    check.said.forEach(hear);
    check.hearers.push(hear);
  }
  return check.done;
}

/**
 * Tells the operator of a staff process why its `erp_ops` is not safe, in one line of the kind and the
 * reason, or that it could not be looked at; nothing when it is safe or the environment names no
 * address of it. It never rejects and refuses nothing: the reach leaves an unsafe `erp_ops` out by
 * itself (reach.ts).
 */
export async function tellUnsafeOps(): Promise<void> {
  try {
    if (!opsAddressed()) return;
    await assertSafeDbRole('ops');
  } catch (error) {
    if (error instanceof UnsafeDbRoleError) {
      console.error(`db.ops_unsafe ${JSON.stringify({ kind: 'ops', reason: error.reason })}`);
      return;
    }
    // Never the message: it may hold an address.
    const code = errorFields(error).code ?? (error instanceof Error ? error.name : 'error');
    console.error(`db.ops_unchecked ${JSON.stringify({ kind: 'ops', code })}`);
  }
}

/**
 * The check of `assertSafeDbRole` on the given URLs of a `kind` role, for a database that is not
 * in the environment yet. Rejects with UnsafeDbRoleError; with a fixed sentence when a URL could
 * not be checked, because the error of a malformed URL holds the URL and its password.
 */
export async function assertSafeDbRoleAt(
  kind: CheckedKind,
  urls: readonly string[],
): Promise<void> {
  if (urls.length === 0) throw new Error('no database URL to check the login role at');
  try {
    await lookAll([...new Set(urls)].map(lookAt(kind)));
  } catch (error) {
    if (error instanceof UnsafeDbRoleError) throw error;
    const state = isPostgresError(error) ? ` (SQLSTATE ${error.code})` : '';
    throw new Error(`the login role of a database URL could not be checked${state}`);
  }
}
