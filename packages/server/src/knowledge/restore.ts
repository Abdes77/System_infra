// What a tenant restore may not undo in the knowledge base (docs/design/part-45.md; TWS5S09): a
// restore puts `tenant.knowledge_items` and `tenant.module_settings` back as they were, and must
// never weaken a privacy setting (docs/HOWTO.md, "Add a tenant table"). Of what was in force
// before the restore and what the snapshot holds, the stricter stays:
// - a fact marked internal after the restore point stays internal. One that is internal in the
//   snapshot stays internal too, also when it was made public since;
// - the setting `ai.sends` never comes back looser than it was (`off`, then `public`, then `all`).
//
// What was in force before is read from the audit log, which a restore never rewinds: the last
// entry after the restore point, or shortly before it (`STRADDLE_MS`). No text of a fact is read.
// The replay hook `knowledge.audience` of `@erp/server-admin` calls this inside the swap's
// transaction, after the rows were replaced.
import { AUDIT_LOG_SOURCE, type TenantWriteTx } from '@erp/db';
import { aiSendsOf } from './may-leave.ts';
import { AI_SENDS, AI_SENDS_DEFAULT, type AiSends, KNOWLEDGE_MODULE } from './settings.ts';

/**
 * How long before the restore point an entry of the audit log still counts (F-4543). An entry is
 * dated when its transaction began, and the snapshot holds what was committed by the point: a mark
 * begun before the point and committed after it is dated before the point and missing in the
 * snapshot. No write of a tenant lasts longer than the workers' 30 s and the server's 2 s on top.
 * An older entry does no harm: the last one that names an audience, or sets the setting, says what
 * was in force, whenever it was written, and only the stricter of it and the snapshot is kept.
 */
const STRADDLE_MS = 60_000;

/** How much leaves at each value: the smaller number is the stricter one. */
const LEAVES: Readonly<Record<AiSends, number>> = { off: 0, public: 1, all: 2 };

/** Facts restored as public whose last named audience since `at` is internal become internal. */
async function keepInternalFacts(tx: TenantWriteTx, at: string): Promise<void> {
  await tx.query(
    `update tenant.knowledge_items i
        set audience = 'internal', version = i.version + 1, updated_at = now()
       from (select distinct on (a.object_id) a.object_id, a.detail ->> 'audience' as audience
               from ${AUDIT_LOG_SOURCE} a
              where a.tenant_id = $1::uuid and a.at > $2::timestamptz
                and a.object_kind = 'knowledge_item' and a.detail ? 'audience'
              order by a.object_id, a.at desc, a.id desc) last
      where i.tenant_id = $1::uuid and i.id::text = last.object_id
        and i.audience = 'public' and last.audience = 'internal'`,
    [tx.tenantId, at],
  );
}

/** Writes the value of `ai.sends` in force before the restore when the restored one is looser. */
async function keepStricterSends(tx: TenantWriteTx, at: string): Promise<void> {
  const [last] = await tx.query<{
    reset: boolean;
    value: unknown;
    version: number;
    actor: string | null;
  }>(
    `select a.action = 'settings.module.reset' as reset, a.detail -> 'after' as value,
            coalesce((a.detail ->> 'version')::int, 0) as version, a.actor_user_id::text as actor
       from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.at > $2::timestamptz
        and a.object_kind = 'module_setting' and a.object_id = $3
        and a.action in ('settings.module.set', 'settings.module.reset')
      order by a.at desc, a.id desc limit 1`,
    [tx.tenantId, at, `${KNOWLEDGE_MODULE}.${AI_SENDS}`],
  );
  // Not changed since then: the restored value was in force.
  if (last === undefined) return;
  const before = last.reset ? AI_SENDS_DEFAULT : aiSendsOf(tx.tenantId, { value: last.value });

  const [row] = await tx.query<{ value: unknown; version: number; cleared: boolean }>(
    `select value, version, cleared_at is not null as cleared from tenant.module_settings
      where tenant_id = $1::uuid and module = $2 and key = $3
      for update`,
    [tx.tenantId, KNOWLEDGE_MODULE, AI_SENDS],
  );
  const live = row === undefined || row.cleared ? null : { value: row.value };
  if (LEAVES[before] >= LEAVES[aiSendsOf(tx.tenantId, live)]) return;

  // A version above both, so an expected version read before the restore cannot write after it.
  const version = Math.max(Number(last.version), Number(row?.version ?? 0)) + 1;
  await tx.query(
    `insert into tenant.module_settings
       (tenant_id, module, key, value, cleared_at, version, updated_by, updated_at)
     values ($1::uuid, $2, $3, $4::jsonb, null, $5, $6::uuid, now())
     on conflict (tenant_id, module, key) do update
       set value = excluded.value, cleared_at = null, version = excluded.version,
           updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    [tx.tenantId, KNOWLEDGE_MODULE, AI_SENDS, JSON.stringify(before), version, last.actor],
  );
}

/**
 * Repairs the tenant's restored facts and its setting `ai.sends` in the transaction that replaced
 * them; `at` is the restore point. Run again in the same transaction it changes nothing.
 */
export async function keepStricterAfterRestore(tx: TenantWriteTx, at: Date): Promise<void> {
  const since = new Date(at.getTime() - STRADDLE_MS).toISOString();
  await keepInternalFacts(tx, since);
  await keepStricterSends(tx, since);
}
