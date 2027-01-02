// What stands before the website server in its process (track TWS1, apps/site; autobuild/SPEC.md
// Q45.106, Q45.112): `/api/health`, the 503 while the settings are unfit, and the plain refusal of a
// request whose address or host is written in a way no browser writes it.
//
// The process starts whatever is missing, and the health answer says what is wrong: a variable that
// is missing or does not belong here never takes the websites of all tenants away. This project
// holds the database addresses of the role `client` with `DATABASE_SECRET_KEYS`, the object store and
// the keys of the websites; `secrets.json` names every other secret and `foreignDbUrls` the addresses
// of other roles, and one that is set is a `foreign_key`, whose name is in the log. tools/dev and the deploy-build check read
// the same file.
import {
  appRegionProblem,
  assertSafeDbRole,
  foreignDbUrls,
  keepAlive,
  pingDb,
  type RoleHearer,
  UnsafeDbRoleError,
} from '@erp/db';
import { getPath } from 'hono/utils/url';
import { databaseKeysMissing } from '../domain.ts';
import { hostnameOf } from '../middleware/host.ts';
import { siteAssets } from './assets.ts';
import { doorState } from './door/index.ts';
import { plainAnswer, sealAnswer } from './headers.ts';
import { sitesDomain, sitesDomainProblem } from './host.ts';
import { PREVIEW_PATH } from './preview.ts';
import secrets from './secrets.json' with { type: 'json' };

/** Answered on every host before the order, so no website can show a page of its own there. */
export const SITE_HEALTH_PATH = '/api/health';

/** How long a database role found safe or unsafe is not asked again, when every database was seen. */
export const ROLE_TTL_MS = 60_000;

/**
 * How long a page waits, from its start, for the check that tells the role for the first time: it
 * takes less time than the first page needs of the database. A role found unsafe meanwhile refuses
 * at once. A database that does not answer is no reason to refuse: after this the page goes on, and
 * most likely ends as a 503 of its own.
 */
export const ROLE_WAIT_MS = 1_000;

/** How long after the start of a check that found nothing out a page starts the next one. */
export const ROLE_RETRY_MS = 1_000;

/**
 * How long a role found safe counts when the check could not see every database, and how long after
 * one that failed nothing is asked once the role was known: each look opens a connection to all of
 * them, so not as often as after one that found nothing out in a new process.
 */
export const ROLE_UNSEEN_MS = 5_000;

/** Every secret this process may hold; the last one comes with TWS15B. */
export const SITE_SECRETS: readonly string[] = secrets.allowed;
/**
 * Every secret that has no business here, without the addresses of our own roles (`foreignDbUrls`).
 * `DATABASE_URL`, `POSTGRES_...` and `PGPASSWORD` are set by a database's integration at the hosting
 * company without anybody asking, with the role that owns the database.
 */
export const FOREIGN_SECRETS: readonly string[] = Object.values(secrets.refused).flat();

/** The names of the variables that are set and do not belong here, sorted; never a value. */
export const foreignSecrets = (env: NodeJS.ProcessEnv = process.env): string[] =>
  [
    ...FOREIGN_SECRETS.filter((name) => (env[name] ?? '').trim() !== ''),
    ...foreignDbUrls(env),
  ].sort();

/** The names already told in the log of this process. */
const toldForeign = new Set<string>();

/**
 * `foreign_key` once, however many there are: the answer is public, so the names stand in the log, each
 * once in the life of the process.
 */
function foreignKeyProblem(): string[] {
  const names = foreignSecrets();
  for (const name of names) {
    if (toldForeign.has(name)) continue;
    toldForeign.add(name);
    console.error(`site app: ${name} does not belong here`);
  }
  return names.length === 0 ? [] : ['foreign_key'];
}

/** What makes every address of this process answer 503. */
function settingsProblems(): string[] {
  const problems: string[] = [];
  if (sitesDomain() === '') problems.push('sites_domain_missing');
  else if (sitesDomainProblem() !== null) problems.push('sites_domain_invalid');
  // Without this every website would be one of another region: a 404, which search engines believe.
  if (appRegionProblem() !== null) problems.push('app_region_invalid');
  return problems;
}

export interface SiteHealth {
  ok: boolean;
  /** Only when there is one. */
  problems?: string[];
  /** Told, and no reason for a 503: pages are served with a closed door. */
  door: ReturnType<typeof doorState>;
  /** Told as `door` is: which of the script and the fonts are not there. */
  assets: { missing: readonly string[] };
}

/** The database as the health answer asks it; tests give others. */
export interface SiteDatabase {
  /**
   * Throws `UnsafeDbRoleError` for a role that could see across tenants. `hear` is told of it at
   * once, and of what was not looked at.
   */
  role(hear?: RoleHearer): Promise<void>;
  ping(): Promise<void>;
}

interface DatabaseCheck {
  /** Whether the database answers and the role is safe; many questions at once are one. */
  answers(): Promise<boolean>;
  /**
   * Whether the role was found unsafe, asked before each page. Until a check came to an end it is
   * waited for, `ROLE_WAIT_MS` at most, and an unsafe role counts from the moment it is found. Later
   * no page waits: a finding that is older than it may be is checked beside the pages, and one that
   * refuses stands until a check says otherwise.
   */
  refused(): Promise<boolean>;
}

function databaseCheck({ role, ping }: SiteDatabase): DatabaseCheck {
  // A clock nobody sets: with the time of day one set back would stop the retries and keep a finding.
  const now = (): number => performance.now();
  /** What was found last, and until when it is not asked again. */
  let safe: boolean | undefined;
  let countsUntil = Number.NEGATIVE_INFINITY;
  /** Until when a check that failed is not made again; the role was known before. */
  let failedUntil = Number.NEGATIVE_INFINITY;
  /** The databases the refusal is about: each found unsafe and not seen safe since. */
  let unsafeAt: ReadonlySet<string | null> = new Set();
  /** The check that runs, and what ends with its finding or after `ROLE_WAIT_MS`. */
  let checking: { done: Promise<boolean>; waited: Promise<void> } | undefined;
  let asking: Promise<boolean> | undefined;
  let pagesAskFrom = Number.NEGATIVE_INFINITY;

  const check = async (found: () => void): Promise<boolean> => {
    const unsafe = new Set<string | null>();
    const unseen = new Set<string | null>();
    /** Those the refusal is about that this check did not look at. */
    const left = (): (string | null)[] =>
      [...unsafeAt].filter((id) => unseen.has(null) || unseen.has(id));
    const settle = (isSafe: boolean, ms: number): boolean => {
      safe = isSafe;
      countsUntil = now() + ms;
      return isSafe;
    };
    try {
      await role((word) => {
        if (word.found !== 'unsafe') {
          unseen.add(word.databaseId);
          return;
        }
        unsafe.add(word.databaseId);
        safe = false;
        found();
      });
    } catch (error) {
      if (!(error instanceof UnsafeDbRoleError)) {
        if (safe !== undefined) failedUntil = now() + ROLE_UNSEEN_MS;
        throw error;
      }
      console.error(`site app: unsafe database role (${error.reason})`);
      unsafeAt = new Set([...unsafe, ...left()]);
      return settle(false, ROLE_TTL_MS);
    }
    // Nothing unsafe among what was seen; a database the refusal is about may not have been.
    unsafeAt = new Set(left());
    return settle(unsafeAt.size === 0, unseen.size === 0 ? ROLE_TTL_MS : ROLE_UNSEEN_MS);
  };
  const roleIsSafe = async (): Promise<boolean> => {
    if (safe !== undefined && now() < countsUntil) return safe;
    if (now() < failedUntil) throw new Error('site app: the database role could not be checked');
    if (checking === undefined) {
      let go = (): void => {};
      const waited = new Promise<void>((resolve) => {
        go = resolve;
      });
      const limit = setTimeout(go, ROLE_WAIT_MS);
      const done = check(go).finally(() => {
        clearTimeout(limit);
        checking = undefined;
        go();
      });
      checking = { done, waited };
      // A hosted function may be frozen once it has answered the page that started the check.
      keepAlive(done.catch(() => {}));
    }
    return checking.done;
  };
  const ask = async (): Promise<boolean> => {
    try {
      if (!(await roleIsSafe())) return false;
      await ping();
      return true;
    } catch {
      return false;
    }
  };
  return {
    answers() {
      asking ??= ask().finally(() => {
        asking = undefined;
      });
      return asking;
    },
    async refused() {
      if (now() >= Math.max(countsUntil, pagesAskFrom)) {
        pagesAskFrom = now() + ROLE_RETRY_MS;
        // A database that is away is no reason to refuse: the app says so itself.
        roleIsSafe().catch(() => {});
      }
      if (safe === undefined) await checking?.waited;
      return safe === false;
    },
  };
}

/** What the adapter knows of a request besides the `Request`: the message as it was sent. */
export interface SentMessage {
  incoming?: { url?: string | undefined; rawHeaders: readonly string[] };
}

/** `.` or `..` as a part of a path, also written `%2e`: resolved before the app sees the address. */
const DOT_PART = /(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i;

/**
 * Whether the message names two hosts, or an address no browser sends as it stands. The network
 * keeps an answer under the address as it was sent, and may go by another of the two hosts than we.
 */
function notToBeRead({ incoming }: SentMessage): boolean {
  if (incoming === undefined) return false;
  const hosts = incoming.rawHeaders.filter((name, i) => i % 2 === 0 && /^host$/i.test(name));
  const [path = ''] = (incoming.url ?? '').split(/[?#]/, 1);
  // `GET http://other/ HTTP/1.1` names a second host in its address.
  return hosts.length > 1 || !path.startsWith('/') || DOT_PART.test(path);
}

/**
 * Whether the address of `request` is one. The adapter takes some hosts by their letters that are none
 * (`xn--` with nothing real behind it): whoever read the address later would throw, and each such
 * request would be told as an error of ours.
 */
function hasAddress(request: Request): boolean {
  try {
    return hostnameOf(request) !== '';
  } catch {
    return false;
  }
}

/** The answer to a request that is not read; kept by nobody, whatever address it named. */
export const unreadable = (status: 400 | 500 = 400): Response =>
  sealAnswer(plainAnswer(status), { hostname: '', secretAddress: true });

/** The whole process: the app of the websites with what is answered before it. */
export function siteEntry(
  app: { fetch(request: Request): Response | Promise<Response> },
  database: SiteDatabase = {
    role: (hear) => assertSafeDbRole('client', hear),
    ping: () => pingDb('client'),
  },
): (request: Request, sent?: SentMessage) => Promise<Response> {
  const { answers, refused } = databaseCheck(database);

  async function health(): Promise<Response> {
    const problems = [
      ...settingsProblems(),
      ...(appRegionProblem() === null && databaseKeysMissing() ? ['database_keys_missing'] : []),
      ...foreignKeyProblem(),
      ...((await answers()) ? [] : ['database']),
    ];
    const ok = problems.length === 0;
    const told: SiteHealth = {
      ok,
      ...(ok ? {} : { problems }),
      door: doorState(),
      assets: { missing: siteAssets().missing },
    };
    return Response.json(told, { status: ok ? 200 : 503 });
  }

  return async (request, sent = {}) => {
    if (notToBeRead(sent) || !hasAddress(request)) return unreadable();
    const path = getPath(request);
    const sealed = (answer: Response, secretAddress: boolean): Response =>
      sealAnswer(answer, { hostname: hostnameOf(request), secretAddress });
    if (path === SITE_HEALTH_PATH && (request.method === 'GET' || request.method === 'HEAD')) {
      return sealed(await health(), true);
    }
    // An unsafe role is the one thing a hosted function refuses for, which has no `start()` that
    // would end (tenancy.md 4.3): from there row security would no longer keep the tenants apart.
    if (settingsProblems().length > 0 || (await refused())) {
      return sealed(plainAnswer(503), path.startsWith(PREVIEW_PATH));
    }
    return app.fetch(request);
  };
}
