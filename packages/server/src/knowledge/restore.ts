// What a tenant restore may not undo in the knowledge base (docs/design/part-45.md; TWS5S09): a
// restore puts `tenant.knowledge_items` and `tenant.module_settings` back as they were, and must
// never weaken a privacy setting (docs/HOWTO.md, "Add a tenant table"). Of what was in force
// before the restore and what the snapshot holds, the stricter stays:
// - a fact that was internal before the restore stays internal. One that is internal in the
//   snapshot stays internal too, also when it was made public since;
// - the setting `ai.sends` never comes back looser than it was (`off`, then `public`, then `all`).
//
// What was in force is read from the live rows, inside the swap's transaction and before a row is
// replaced (docs/DECISIONS.md KR3-11): they are the outcome of every committed change, a restore
// before this one included. Neither the audit log nor a time is asked. No text of a fact is read.
// The replay hook `knowledge.audience` of `@erp/server-admin` calls the one before and the other
// after the rows are replaced.
import type { TenantReadTx, TenantWriteTx } from '@erp/db';
import { aiSendsOf } from './may-leave.ts';
import { AI_SENDS, type AiSends, KNOWLEDGE_MODULE } from './settings.ts';

/** How much leaves at each value: the smaller number is the stricter one. */
const LEAVES: Readonly<Record<AiSends, number>> = { off: 0, public: 1, all: 2 };

/** What was in force in the live rows before a restore replaced them. */
export interface KnowledgeInForce {
  /** The ids of the internal facts, the archived ones too: the restore may bring them back. */
  internal: string[];
  /** The setting `ai.sends`, the version of its row (0: none) and who set it last. */
  sends: { value: AiSends; version: number; by: string | null };
}

type SettingRow = { value: unknown; version: number; cleared: boolean; by: string | null };

/** The tenant's row of the setting, a reset one too; undefined when there is none. */
async function sendsRow(tx: TenantReadTx | TenantWriteTx): Promise<SettingRow | undefined> {
  const [row] = await tx.query<SettingRow>(
    `select value, version, cleared_at is not null as cleared, updated_by::text as by
       from tenant.module_settings
      where tenant_id = $1::uuid and module = $2 and key = $3`,
    [tx.tenantId, KNOWLEDGE_MODULE, AI_SENDS],
  );
  return row;
}

const sendsOf = (tenantId: string, row: SettingRow | undefined): AiSends =>
  aiSendsOf(tenantId, row === undefined || row.cleared ? null : { value: row.value });

/** Reads what is in force; called before the restore replaces the rows, in its transaction. */
export async function knowledgeInForce(
  tx: TenantReadTx | TenantWriteTx,
): Promise<KnowledgeInForce> {
  const internal = await tx.query<{ id: string }>(
    `select id::text from tenant.knowledge_items
      where tenant_id = $1::uuid and audience = 'internal'`,
    [tx.tenantId],
  );
  const row = await sendsRow(tx);
  return {
    internal: internal.map(({ id }) => id),
    sends: {
      value: sendsOf(tx.tenantId, row),
      version: Number(row?.version ?? 0),
      by: row?.by ?? null,
    },
  };
}

/** Facts restored as public that were internal become internal. */
async function keepInternalFacts(tx: TenantWriteTx, internal: readonly string[]): Promise<void> {
  if (internal.length === 0) return;
  await tx.query(
    `update tenant.knowledge_items
        set audience = 'internal', version = version + 1, updated_at = now()
      where tenant_id = $1::uuid and id = any($2::uuid[]) and audience = 'public'`,
    [tx.tenantId, [...internal]],
  );
}

/** Writes the value of `ai.sends` in force before the restore when the restored one is looser. */
async function keepStricterSends(
  tx: TenantWriteTx,
  before: KnowledgeInForce['sends'],
): Promise<void> {
  const row = await sendsRow(tx);
  if (LEAVES[before.value] >= LEAVES[sendsOf(tx.tenantId, row)]) return;

  // A version above both, so an expected version read before the restore cannot write after it.
  const version = Math.max(before.version, Number(row?.version ?? 0)) + 1;
  await tx.query(
    `insert into tenant.module_settings
       (tenant_id, module, key, value, cleared_at, version, updated_by, updated_at)
     values ($1::uuid, $2, $3, $4::jsonb, null, $5, $6::uuid, now())
     on conflict (tenant_id, module, key) do update
       set value = excluded.value, cleared_at = null, version = excluded.version,
           updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    [tx.tenantId, KNOWLEDGE_MODULE, AI_SENDS, JSON.stringify(before.value), version, before.by],
  );
}

/**
 * Repairs the tenant's restored facts and its setting `ai.sends` in the transaction that replaced
 * them; `before` is what `knowledgeInForce` answered in it before that. Run again in the same
 * transaction it changes nothing.
 */
export async function keepStricterAfterRestore(
  tx: TenantWriteTx,
  before: KnowledgeInForce,
): Promise<void> {
  await keepInternalFacts(tx, before.internal);
  await keepStricterSends(tx, before.sends);
}
