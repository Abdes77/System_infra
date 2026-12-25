// Where words of the Business Profile stand, and how they go (Q41.2304): Google allows storing for at
// most 30 days, we keep for 28. `PROFILE_COPIES` is the only place that knows the tables. The daily job
// (`clean-job.ts`), the closing of a tenant and the hourly part of the lifecycle tick (`forget.ts`) all
// go through it: a table that takes words of a profile is added here and nowhere else.
//
// This file imports nothing of the connectors or the gate: server-admin loads it through `index.ts`.
import {
  type Actor,
  type Change,
  commitChange,
  type JsonObject,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';

/** How long words of a profile are kept, from when they were read. */
export const PROFILE_KEEP_MS = 28 * 86_400_000;
/** The action of the audit rows and the topic of the events: how many rows of which table. */
export const BUSINESS_PROFILE_FORGOTTEN = 'advertising.business_profile.forgotten';

/** What was read at this time or earlier is too old at `now`. */
export const tooOldAt = (now: Date): Date => new Date(now.getTime() - PROFILE_KEEP_MS);

export interface ProfileCopy {
  /** The table, in the schema `tenant`. */
  table: string;
  /** The rows that `forget` would change, as a query: `$1` is the tenant, `$2` is `before`. */
  holds: string;
  /** Deletes what was read at `before` or earlier, null: everything. Answers the rows changed. */
  forget(tx: TenantWriteTx, before: Date | null): Promise<number>;
}

const OLD_FACTS = '(p.facts is not null and p.read_at <= $2::timestamptz)';
const OLD_LIST = '(p.candidates is not null and p.listed_at <= $2::timestamptz)';

/** Our own row. Its state and what belongs to it change in one update, or a check refuses it. */
const profileRow: ProfileCopy = {
  table: 'ads_business_profiles',
  holds: `select 1 from tenant.ads_business_profiles p
           where p.tenant_id = $1::uuid and ($2::timestamptz is null or ${OLD_FACTS} or ${OLD_LIST})`,
  async forget(tx, before) {
    if (before === null) {
      const gone = await tx.query(
        'delete from tenant.ads_business_profiles where tenant_id = $1::uuid returning 1',
        [tx.tenantId],
      );
      return gone.length;
    }
    // T4 and T5 of the table "States", in every state.
    const changed = await tx.query(
      `update tenant.ads_business_profiles p
          set state = case when ${OLD_FACTS} and p.state = 'ready' then 'failed'
                           when ${OLD_LIST} and p.state = 'choose' then 'listing'
                           else p.state end,
              error_code = case when ${OLD_FACTS} and p.state = 'ready' then 'expired'
                                else p.error_code end,
              facts = case when ${OLD_FACTS} then null else p.facts end,
              candidates = case when ${OLD_LIST} then null else p.candidates end,
              tried_at = case when ${OLD_LIST} then null else p.tried_at end,
              version = p.version + 1,
              updated_at = now()
        where p.tenant_id = $1::uuid and (${OLD_FACTS} or ${OLD_LIST})
        returning 1`,
      [tx.tenantId, before.toISOString()],
    );
    return changed.length;
  },
};

export const PROFILE_COPIES: readonly ProfileCopy[] = [profileRow];

/** Tables `tenant.ads_*` that hold no word of a profile, each with the reason. */
export const COPY_EXCEPTIONS: readonly { table: string; reason: string }[] = [];

/** An error of the database can quote the row or the parameters: only its code goes on. */
export function withoutText(error: unknown, what: string): unknown {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code !== 'string' || !/^[0-9A-Z]{5}$/.test(code)) return error;
  return Object.assign(new Error(`${what}: a write failed (${code})`), { code });
}

/** The words went between the look and the change: nothing is written. */
class NothingLeft extends Error {}

export interface Forgetting {
  db: TenantDb;
  actor: Actor;
  /** Null: everything. */
  before: Date | null;
  /** How the change is written; a job gives that of its run. */
  commit?: <T>(change: Change<T>) => Promise<T>;
}

/**
 * Deletes the tenant's copies in one transaction. One query looks whether there is something to
 * delete; when there is not, nothing is written, no audit row either. True: something was deleted.
 */
export async function forgetCopies({ db, actor, before, commit }: Forgetting): Promise<boolean> {
  const holds = PROFILE_COPIES.map((copy) => `exists (${copy.holds})`).join(' or ');
  const [found] = await db.read((tx) =>
    tx.query<{ holds: boolean }>(`select ${holds} as holds`, [
      tx.tenantId,
      before?.toISOString() ?? null,
    ]),
  );
  if (!found?.holds) return false;
  const change: Change<JsonObject> = {
    actor,
    action: BUSINESS_PROFILE_FORGOTTEN,
    object: { kind: 'business_profile', id: db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    async apply(tx) {
      const rows: Record<string, number> = {};
      for (const copy of PROFILE_COPIES) {
        const changed = await copy.forget(tx, before);
        if (changed > 0) rows[copy.table] = changed;
      }
      if (Object.keys(rows).length === 0) throw new NothingLeft();
      return { all: before === null, rows };
    },
    audit: (detail) => detail,
    events: (detail) => [{ topic: BUSINESS_PROFILE_FORGOTTEN, payload: detail }],
  };
  try {
    await (commit ? commit(change) : commitChange(db, change));
    return true;
  } catch (error) {
    if (error instanceof NothingLeft) return false;
    throw withoutText(error, BUSINESS_PROFILE_FORGOTTEN);
  }
}
