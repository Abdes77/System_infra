// The alert `signin_rule_unmet` (J-3): workspaces have a saved sign-in rule that the client's
// deployment cannot meet, so people of theirs cannot sign in. The release that takes a method away is
// preceded by `pnpm signin:rules` (docs/RUNBOOK.md); this tells staff when one slipped through. The
// alert carries a count only; the command names the workspaces.
//
// Once an hour the `rules` part of the fleet tick asks the client which methods it offers
// (./client-methods.ts), then reads the workspaces database by database, some at a time, for at most
// `BUDGET_MS`. A look that did not come to its end goes on where it stopped (a job cursor holds the
// position), and starts anew when the methods changed. What was found counts at once; "none" is
// said only by a look that reached every workspace. Until then, and when the client does not answer,
// the rule throws, and the engine then opens nothing and resolves nothing.
import { getTenantDb, platformApi } from '@erp/db';
import { answersWithin } from '@erp/jobs';
import { hasUnmetRule } from '@erp/server/auth';
import { type AlertRule, defineAlertRule } from './alerts.ts';
import { askClientMethods } from './client-methods.ts';
import { readCursor, updateCursor } from './cursors.ts';
import { servedDatabaseIds } from './databases.ts';

const CODE = 'signin_rule_unmet';
/** How long one evaluation reads workspaces, after the client answered. */
const BUDGET_MS = 4_000;
/** How long some workspaces read together may take; then they count as not read. */
const GROUP_WAIT_MS = 3_000;
const PAGE = 100;
/** Workspaces read at once. */
const TOGETHER = 8;

/** The seams of the rule; each defaults to the product's own code. */
export interface SigninRuleSeams {
  /** The methods the client's deployment offers now. */
  deployed?: () => Promise<readonly string[]>;
  databases?: () => Promise<string[]>;
  /** The active workspaces of a database after `after`, in id order, at most `limit`. */
  tenants?: (databaseId: string, after: string | null, limit: number) => Promise<string[]>;
  unmet?: (tenantId: string, deployed: readonly string[]) => Promise<boolean>;
  /** The job cursor of the position. */
  cursor?: string;
  clock?: () => number;
  budgetMs?: number;
}

/** Where a look stands: the methods it is about, the databases left, and the last workspace read. */
interface Look extends Record<string, unknown> {
  methods: string;
  todo: string[];
  after: string | null;
  found: number;
  /** A workspace could not be read. */
  unread: boolean;
}

/** The look under way about `methods`; null when there is none. */
function lookOf(old: Record<string, unknown> | null, methods: string): Look | null {
  if (!old || old.methods !== methods) return null;
  const { todo, after, found, unread } = old;
  if (!Array.isArray(todo) || todo.length === 0) return null;
  if (!todo.every((id) => typeof id === 'string')) return null;
  if (after !== null && typeof after !== 'string') return null;
  if (typeof found !== 'number' || typeof unread !== 'boolean') return null;
  return { methods, todo, after, found, unread };
}

const readsUnmet = (tenantId: string, deployed: readonly string[]): Promise<boolean> =>
  hasUnmetRule(
    getTenantDb(tenantId, 'admin'),
    deployed,
    async () => (await platformApi('admin').tenant_runtime(tenantId))?.features ?? [],
  );

export function signinRuleUnmetRule(seams: SigninRuleSeams = {}): AlertRule {
  const deployedNow = seams.deployed ?? (() => askClientMethods());
  // Every database in use: one without a usable credential is not left out, its workspaces are unread.
  const databases = seams.databases ?? (() => servedDatabaseIds());
  const tenants =
    seams.tenants ??
    ((id, after, limit) => platformApi('admin').database_tenants(id, after, limit));
  const unmet = seams.unmet ?? readsUnmet;
  const cursor = seams.cursor ?? `fleet.${CODE}`;
  const clock = seams.clock ?? (() => performance.now());
  const budgetMs = seams.budgetMs ?? BUDGET_MS;

  /** Reads one group of workspaces into `look`. */
  async function readGroup(
    look: Look,
    ids: readonly string[],
    deployed: readonly string[],
  ): Promise<void> {
    const reads = ids.map((id) => answersWithin(GROUP_WAIT_MS, unmet(id, deployed)));
    for (const read of await Promise.allSettled(reads)) {
      if (read.status === 'rejected') look.unread = true;
      else if (read.value) look.found++;
    }
    look.after = ids.at(-1) ?? look.after;
  }

  /** Takes `look` on until its end or the end of the budget. */
  async function goOn(look: Look, deployed: readonly string[]): Promise<void> {
    const ends = clock() + budgetMs;
    while (look.todo.length > 0 && clock() < ends) {
      const page = await tenants(look.todo[0] as string, look.after, PAGE);
      for (let i = 0; i < page.length; i += TOGETHER) {
        if (clock() >= ends) return;
        await readGroup(look, page.slice(i, i + TOGETHER), deployed);
      }
      if (page.length < PAGE) {
        look.todo.shift();
        look.after = null;
      }
    }
  }

  return defineAlertRule({
    code: CODE,
    severity: 'warning',
    subjectKind: 'platform',
    everySeconds: 3600,
    params: { count: 'count' },
    async evaluate() {
      const deployed = await deployedNow();
      const methods = [...deployed].sort().join(',');
      const look = lookOf(await readCursor(cursor), methods) ?? {
        methods,
        todo: await databases(),
        after: null,
        found: 0,
        unread: false,
      };
      await goOn(look, deployed);
      await updateCursor(cursor, () => look);
      if (look.found > 0) return [{ key: CODE, subjectId: null, params: { count: look.found } }];
      if (look.todo.length > 0 || look.unread) {
        throw new Error('sign-in rules: not every workspace could be looked at yet');
      }
      return [];
    },
  });
}

export const SIGNIN_RULE_UNMET_RULE = signinRuleUnmetRule();
