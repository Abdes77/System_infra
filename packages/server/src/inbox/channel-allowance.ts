// What a provider delivers (a message of a messaging channel, an email) is recorded whatever the
// billing state takes away, so that nothing a customer sent is lost (docs/ARCHITECTURE.md, "The rule
// at the open doors"). Nothing acts on it meanwhile: the reply job and the assessment of leads ask
// here whether the conversation's channel stands on a feature that is taken away now. The features of
// those jobs themselves are asked by the runner (`jobFeatures` of `@erp/jobs`), which knows no channel.
import type { TenantDb, TenantRuntime } from '@erp/db';
import { tenantAllowance } from '../middleware/allowance.ts';
import { CHANNEL_KIND_FEATURES } from './channels/store.ts';

/**
 * Whether the billing state takes away `inbox.core` or the feature of the channel `conversationId` is
 * on. False for a feature the tenant does not have at all: that is the plan's, not the billing state's.
 */
export async function channelTakenAway(
  db: TenantDb,
  runtime: TenantRuntime,
  conversationId: string,
): Promise<boolean> {
  const { features } = await tenantAllowance(db.tenantId, runtime);
  const taken = new Set(runtime.features.filter((key) => !features.includes(key)));
  if (taken.has('inbox.core')) return true;
  if (!Object.values(CHANNEL_KIND_FEATURES).some((key) => taken.has(key))) return false;
  const [row] = await db.read((tx) =>
    tx.query<{ kind: keyof typeof CHANNEL_KIND_FEATURES }>(
      `select c.kind from tenant.inbox_threads t
         join tenant.inbox_channels c on c.tenant_id = t.tenant_id and c.id = t.channel_id
        where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid`,
      [tx.tenantId, conversationId],
    ),
  );
  return row !== undefined && taken.has(CHANNEL_KIND_FEATURES[row.kind]);
}
