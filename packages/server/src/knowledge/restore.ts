// What a tenant restore may not undo in the knowledge base (docs/design/part-45.md; TWS5S09): a
// restore puts `tenant.knowledge_items` and `tenant.module_settings` back as they were, and must
// never weaken a privacy setting (docs/HOWTO.md, "Add a tenant table"). Of what was in force
// before the restore and what the snapshot holds, the stricter stays:
// - a fact that was internal stays internal, one that is archived too: facts are never deleted, so
//   it may come back active. One that is internal in the snapshot stays internal, also when it was
//   made public since;
// - the setting `ai.sends` never comes back looser than it was (`off`, then `public`, then `all`).
//
// Two steps, called by the replay hook `knowledge.audience` of `@erp/server-admin` inside the
// swap's transaction, while no other write of the tenant is under way: `readKnowledgeInForce`
// reads the live rows before they are replaced, `keepStricterAfterRestore` gets its answer after.
// Nothing here reads the audit log: its rows are dated when their transaction began, which does
// not say which of two overlapping changes came last (docs/DECISIONS.md KR3-9, KR3-11; finding
// TWS11-S05d-1). No text of a fact is read.
import type { TenantWriteTx } from '@erp/db';
import { aiSendsOf } from './may-leave.ts';
import { AI_SENDS, type AiSends, KNOWLEDGE_MODULE } from './settings.ts';

/** How much leaves at each value: the smaller number is the stricter one. */
const LEAVES: Readonly<Record<AiSends, number>> = { off: 0, public: 1, all: 2 };

/** What was in force before a restore replaced the tenant's rows. */
export interface KnowledgeInForce {
  /** The ids of the internal facts, archived ones included. */
  internal: readonly string[];
  /** `ai.sends`: the default without a row or after a reset, `off` for a value that is not valid. */
  sends: AiSends;
  /** The version of the setting's row (0 without one) and who wrote it. */
  version: number;
  actor: string | null;
}

type SettingRow = {
  value: unknown;
  version: number;
  cleared: boolean;
  actor: string | null;
};

/** The tenant's row of `ai.sends`, a reset one too. */
async function sendsRow(tx: TenantWriteTx): Promise<SettingRow | undefined> {
  const [row] = await tx.query<SettingRow>(
    `select value, version, cleared_at is not null as cleared, updated_by::text as actor
       from tenant.module_settings
      where tenant_id = $1::uuid and module = $2 and key = $3`,
    [tx.tenantId, KNOWLEDGE_MODULE, AI_SENDS],
  );
  return row;
}

/** The setting such a row puts in force. */
const sendsOf = (tx: TenantWriteTx, row: SettingRow | undefined): AiSends =>
  aiSendsOf(tx.tenantId, row === undefined || row.cleared ? null : { value: row.value });

/** Reads what is in force, from the live rows, before the restore replaces them. */
export async function readKnowledgeInForce(tx: TenantWriteTx): Promise<KnowledgeInForce> {
  const facts = await tx.query<{ id: string }>(
    `select id::text as id from tenant.knowledge_items
      where tenant_id = $1::uuid and audience = 'internal'`,
    [tx.tenantId],
  );
  const row = await sendsRow(tx);
  return {
    internal: facts.map((fact) => fact.id),
    sends: sendsOf(tx, row),
    version: Number(row?.version ?? 0),
    actor: row?.actor ?? null,
  };
}

/** Facts restored as public that were internal become internal. */
async function keepInternalFacts(tx: TenantWriteTx, internal: readonly string[]): Promise<void> {
  await tx.query(
    `update tenant.knowledge_items i
        set audience = 'internal', version = i.version + 1, updated_at = now()
      where i.tenant_id = $1::uuid and i.id = any($2::uuid[]) and i.audience = 'public'`,
    [tx.tenantId, internal],
  );
}

/** Writes the value of `ai.sends` in force before the restore when the restored one is looser. */
async function keepStricterSends(tx: TenantWriteTx, inForce: KnowledgeInForce): Promise<void> {
  const row = await sendsRow(tx);
  if (LEAVES[inForce.sends] >= LEAVES[sendsOf(tx, row)]) return;

  // A version above both, so an expected version read before the restore cannot write after it.
  const version = Math.max(inForce.version, Number(row?.version ?? 0)) + 1;
  await tx.query(
    `insert into tenant.module_settings
       (tenant_id, module, key, value, cleared_at, version, updated_by, updated_at)
     values ($1::uuid, $2, $3, $4::jsonb, null, $5, $6::uuid, now())
     on conflict (tenant_id, module, key) do update
       set value = excluded.value, cleared_at = null, version = excluded.version,
           updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    [
      tx.tenantId,
      KNOWLEDGE_MODULE,
      AI_SENDS,
      JSON.stringify(inForce.sends),
      version,
      inForce.actor,
    ],
  );
}

/**
 * Repairs the tenant's restored facts and its setting `ai.sends` in the transaction that replaced
 * them; `inForce` is what `readKnowledgeInForce` read there before. Run again in the same
 * transaction it changes nothing.
 */
export async function keepStricterAfterRestore(
  tx: TenantWriteTx,
  inForce: KnowledgeInForce,
): Promise<void> {
  await keepInternalFacts(tx, inForce.internal);
  await keepStricterSends(tx, inForce);
}
