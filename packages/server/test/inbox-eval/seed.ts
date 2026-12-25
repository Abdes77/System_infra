// The tenant the inbox evaluation runs in the name of (TEVL2S02). The conversations exist only in
// memory; the turn needs a tenant for its id, because the daily counter of AI requests is kept in
// the database.
import { grantFeatures, inboxTenant } from '../inbox/support.ts';

/**
 * The features of the evaluation's tenant: a workspace on day one of the AI replies. Not on, though
 * a reply turn has them since the merge of main b069e2035: `knowledge.core` (core facts and the tool
 * `look_up_facts`), `knowledge.playbooks` (the published playbook of the trade) and `schedule.core`
 * (the booking tools). The fixtures hold no rows for them: a business's facts are in its AI settings
 * (`fixtures/businesses.ts`), and one tenant's knowledge base could not speak for six businesses.
 * Nor `inbox.ai.leads`: it turns on the job of the lead assessment, which `bot.ts` does not run; it
 * calls what the job calls.
 */
export const EVAL_FEATURES = ['inbox.core', 'inbox.ai.reply'] as const;

/** Seeds a tenant with the inbox and its AI replies on; answers its id. */
export async function seedInboxEvalTenant(): Promise<string> {
  const { tenantId } = await inboxTenant('ineval');
  await grantFeatures(tenantId, EVAL_FEATURES);
  return tenantId;
}
