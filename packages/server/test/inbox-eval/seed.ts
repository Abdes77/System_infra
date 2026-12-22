// The tenant the inbox evaluation runs in the name of (TEVL2S02). The conversations exist only in
// memory; the turn needs a tenant for its id, because the daily counter of AI requests is kept in
// the database.
import { grantFeatures, inboxTenant } from '../inbox/support.ts';

/** Seeds a tenant with the inbox and its AI replies on; answers its id. */
export async function seedInboxEvalTenant(): Promise<string> {
  const { tenantId } = await inboxTenant('ineval');
  await grantFeatures(tenantId, ['inbox.core', 'inbox.ai.reply']);
  return tenantId;
}
