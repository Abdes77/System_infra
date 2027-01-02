// The alert `signin_rule_unmet` (J-3): workspaces have a saved sign-in rule that the client's
// deployment cannot meet, so people of theirs cannot sign in. The release that takes a method away is
// preceded by `pnpm signin:rules` (docs/RUNBOOK.md); this tells staff when one slipped through. The
// alert carries a count only; the command names the workspaces.
//
// Once an hour for each database the `rules` part of the fleet tick, on a host that reaches it, asks the
// client which methods it offers (./client-methods.ts), then reads the workspaces of that database,
// some at a time, for at most `BUDGET_MS`. A look that did not come to its end goes on where it
// stopped (the job cursor of the database holds the position), and starts anew when the methods
// changed. There is one alert: its count is the sum over the databases of the list, and what was found
// counts at once. "None" is said only when a look at every one of them came to its end within
// `LOOK_COUNTS_MS`, read every workspace and found nothing. Until then, and when the client does not
// answer, the rule throws, and the engine then opens nothing and resolves nothing: so a database that
// no host reaches (T12H) is never a "none".
import { getTenantDb, platformApi, TenantReachOffError } from '@erp/db';
import { answersWithin } from '@erp/jobs';
import { hasUnmetRule } from '@erp/server/auth';
import { type AlertRule, defineAlertRule } from './alerts.ts';
import { askClientMethods } from './client-methods.ts';
import { databaseCursor, readCursors, updateCursor } from './cursors.ts';
import { servedDatabaseIds } from './databases.ts';

const CODE = 'signin_rule_unmet';
/** How long one evaluation reads workspaces, after the client answered. */
const BUDGET_MS = 4_000;
/** How long some workspaces read together may take; then they count as not read. */
const GROUP_WAIT_MS = 3_000;
const PAGE = 100;
/** Workspaces read at once. */
const TOGETHER = 8;
/** How long a look that came to its end speaks for its database. */
export const LOOK_COUNTS_MS = 2 * 3_600_000;
/** How long one answer of the client serves, a missing one too: a round asks once, not per database. */
const ANSWER_KEPT_MS = 10_000;

/** The seams of the rule; each defaults to the product's own code. */
export interface SigninRuleSeams {
  /** The methods the client's deployment offers now. */
  deployed?: () => Promise<readonly string[]>;
  databases?: () => Promise<string[]>;
  /** The active workspaces of a database after `after`, in id order, at most `limit`. */
  tenants?: (databaseId: string, after: string | null, limit: number) => Promise<string[]>;
  unmet?: (tenantId: string, deployed: readonly string[]) => Promise<boolean>;
  /** The job cursors of the looks: this name with `:<database id>` behind it. */
  cursor?: string;
  clock?: () => number;
  budgetMs?: number;
}

/** A look at the workspaces of one database. */
interface Look {
  /** The last workspace read. */
  after: string | null;
  found: number;
  /** A workspace could not be read. */
  unread: boolean;
}

/** What is kept of one database: the methods it is about, the look under way, the last that ended. */
interface Kept extends Record<string, unknown> {
  methods: string;
  look: Look | null;
  ended: { at: string; found: number; unread: boolean } | null;
}

const isLook = (value: unknown): value is Look => {
  const look = value as Partial<Look> | null | undefined;
  return (
    typeof look?.found === 'number' &&
    typeof look.unread === 'boolean' &&
    (look.after === null || typeof look.after === 'string')
  );
};
const isEnded = (value: unknown): value is NonNullable<Kept['ended']> => {
  const ended = value as Partial<NonNullable<Kept['ended']>> | null | undefined;
  return (
    typeof ended?.found === 'number' &&
    typeof ended.unread === 'boolean' &&
    typeof ended.at === 'string' &&
    Number.isFinite(Date.parse(ended.at))
  );
};

/** What `old` says about `methods`; nothing when it is about others or cannot be read. */
function keptOf(old: Record<string, unknown> | undefined, methods: string): Kept {
  const same = old?.methods === methods ? old : {};
  return {
    methods,
    look: isLook(same.look) ? same.look : null,
    ended: isEnded(same.ended) ? same.ended : null,
  };
}

let answer: { at: number; methods: Promise<readonly string[]> } | null = null;
/** The client's answer, or its silence, of the last `ANSWER_KEPT_MS`. */
function clientMethods(): Promise<readonly string[]> {
  const now = performance.now();
  if (!answer || now - answer.at >= ANSWER_KEPT_MS) {
    answer = { at: now, methods: askClientMethods() };
  }
  return answer.methods;
}

const readsUnmet = (tenantId: string, deployed: readonly string[]): Promise<boolean> =>
  hasUnmetRule(
    getTenantDb(tenantId),
    deployed,
    async () => (await platformApi('admin').tenant_runtime(tenantId))?.features ?? [],
  );

export function signinRuleUnmetRule(seams: SigninRuleSeams = {}): AlertRule {
  const deployedNow = seams.deployed ?? clientMethods;
  // Every database in use: one without a usable credential is not left out, its workspaces are unread.
  const databases = seams.databases ?? (() => servedDatabaseIds());
  const tenants =
    seams.tenants ??
    ((id, after, limit) => platformApi('admin').database_tenants(id, after, limit));
  const unmet = seams.unmet ?? readsUnmet;
  const cursor = seams.cursor ?? `fleet.${CODE}`;
  const clock = seams.clock ?? (() => performance.now());
  const budgetMs = seams.budgetMs ?? BUDGET_MS;

  /** Reads one group of workspaces into `look`; false when their database is not reached from here. */
  async function readGroup(
    look: Look,
    ids: readonly string[],
    deployed: readonly string[],
  ): Promise<boolean> {
    let reached = true;
    const reads = ids.map((id) => answersWithin(GROUP_WAIT_MS, unmet(id, deployed)));
    for (const read of await Promise.allSettled(reads)) {
      if (read.status === 'rejected') {
        look.unread = true;
        if (read.reason instanceof TenantReachOffError) reached = false;
      } else if (read.value) look.found++;
    }
    look.after = ids.at(-1) ?? look.after;
    return reached;
  }

  /** Takes `look` at `databaseId` on until its end, or until `ends`; `off`: it is not reached. */
  async function goOn(
    databaseId: string,
    look: Look,
    deployed: readonly string[],
    ends: number,
  ): Promise<'ended' | 'later' | 'off'> {
    while (clock() < ends) {
      const page = await tenants(databaseId, look.after, PAGE);
      for (let i = 0; i < page.length; i += TOGETHER) {
        if (clock() >= ends) return 'later';
        if (!(await readGroup(look, page.slice(i, i + TOGETHER), deployed))) return 'off';
      }
      if (page.length < PAGE) return 'ended';
    }
    return 'later';
  }

  /** What is kept of each of `ids`. */
  async function keptOfAll(ids: readonly string[], methods: string): Promise<Map<string, Kept>> {
    const held = await readCursors(ids.map((id) => databaseCursor(cursor, id)));
    return new Map(ids.map((id) => [id, keptOf(held.get(databaseCursor(cursor, id)), methods)]));
  }

  return defineAlertRule({
    code: CODE,
    severity: 'warning',
    subjectKind: 'platform',
    everySeconds: 3600,
    params: { count: 'count' },
    databases,
    // `databaseIds`: where to look now. Without them wherever a look is open, else everywhere anew.
    async evaluate(ctx) {
      const deployed = await deployedNow();
      const methods = [...deployed].sort().join(',');
      const listed = await databases();
      const before = await keptOfAll(listed, methods);
      const open = listed.filter((id) => before.get(id)?.look || !before.get(id)?.ended);
      const at = ctx.databaseIds
        ? listed.filter((id) => ctx.databaseIds?.includes(id))
        : open.length > 0
          ? open
          : listed;
      const ends = clock() + budgetMs;
      for (const id of at) {
        if (clock() >= ends) break;
        const kept = before.get(id) as Kept;
        const look = kept.look ?? { after: null, found: 0, unread: false };
        const how = await goOn(id, look, deployed, ends);
        // Nobody looked: what another host found stays.
        if (how === 'off') {
          ctx.leftOut?.(id);
          continue;
        }
        const { found, unread } = look;
        const ended = how === 'ended' ? { at: ctx.now.toISOString(), found, unread } : kept.ended;
        const next: Kept = { methods, look: how === 'ended' ? null : look, ended };
        await updateCursor(databaseCursor(cursor, id), () => next);
      }

      // Read again after the looks: other hosts look at other databases at the same time.
      const now = [...(await keptOfAll(listed, methods)).values()];
      const count = now.reduce(
        (sum, { look, ended }) => sum + Math.max(look?.found ?? 0, ended?.found ?? 0),
        0,
      );
      if (count > 0) return [{ key: CODE, subjectId: null, params: { count } }];
      const none = now.every(
        ({ ended }) =>
          ended !== null &&
          !ended.unread &&
          ctx.now.getTime() - Date.parse(ended.at) <= LOOK_COUNTS_MS,
      );
      if (!none) throw new Error('sign-in rules: not every workspace could be looked at yet');
      return [];
    },
  });
}

export const SIGNIN_RULE_UNMET_RULE = signinRuleUnmetRule();
