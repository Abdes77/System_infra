// The one place that decides what a reader may be given (Q45.505): the reader of `readers.ts`
// together with the setting `ai.sends` of the tenant. The feature key is not checked here.
//
// The row of `tenant.module_settings` is read directly, not through the settings reader, whose
// preset layer costs two platform calls and does not apply. No row, or a reset one, is the default
// `public`. A live row that is not one of the three words is `off` (with one warning): when it is
// not clear what may leave, nothing leaves. The settings screen shows the default with an issue in
// that case.
import type { TenantDb, TenantReadTx } from '@erp/db';
import { assertKnowledgeReader, type KnowledgeReader } from './readers.ts';
import {
  AI_SENDS,
  AI_SENDS_DEFAULT,
  AI_SENDS_VALUES,
  type AiSends,
  KNOWLEDGE_MODULE,
} from './settings.ts';

export type MayLeave = 'nothing' | 'public' | 'all';

/** What this reader may be given at this setting. Pure. */
export function mayLeaveAt(sends: AiSends, reader: KnowledgeReader): MayLeave {
  const members = reader.speaksTo === 'members';
  // What a person reads on a screen does not leave for a provider: the setting does not matter.
  if (!reader.toModel) return members ? 'all' : 'public';
  if (sends === 'all') return members ? 'all' : 'public';
  return sends === 'public' ? 'public' : 'nothing';
}

/**
 * The live row of the setting as a scalar sub-select, `$1` being the tenant id: null when there is
 * none or it was reset, else `{ "value": <stored> }`. Its result is read with `aiSendsOf`.
 */
export const AI_SENDS_SQL = `(select jsonb_build_object('value', value) from tenant.module_settings
    where tenant_id = $1::uuid and module = '${KNOWLEDGE_MODULE}' and key = '${AI_SENDS}'
      and cleared_at is null)`;

/** The setting in force, from what `AI_SENDS_SQL` selected. */
export function aiSendsOf(tenantId: string, row: { value: unknown } | null): AiSends {
  if (row === null) return AI_SENDS_DEFAULT;
  const sends = AI_SENDS_VALUES.find((value) => value === row.value);
  if (sends !== undefined) return sends;
  console.warn('knowledge.ai_sends.invalid', {
    tenantId,
    module: KNOWLEDGE_MODULE,
    key: AI_SENDS,
  });
  return 'off';
}

/** The setting in force, read in the caller's transaction (one query). */
export async function readAiSends(tx: TenantReadTx): Promise<AiSends> {
  const [found] = await tx.query<{ sends: { value: unknown } | null }>(
    `select ${AI_SENDS_SQL} as sends`,
    [tx.tenantId],
  );
  return aiSendsOf(tx.tenantId, found?.sends ?? null);
}

/** What this reader may be given now; refuses a reader that is not of the list. */
export async function mayLeave(db: TenantDb, reader: KnowledgeReader): Promise<MayLeave> {
  assertKnowledgeReader(reader);
  return mayLeaveAt(await db.read(readAiSends), reader);
}
