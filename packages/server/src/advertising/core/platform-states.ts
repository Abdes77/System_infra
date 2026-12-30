// How a platform stands for a tenant that has no account there yet (Q41.1185, `status`): it is being
// prepared, it waits for the customer, or it is not used. Only the tracks that open accounts can say it. A
// platform with an account is answered from its row and never from here.
import type { AdsPlatform } from '@erp/ads';
import { schemas } from '@erp/api-contract';
import type { TenantDb } from '@erp/db';
import { readAccounts } from '../accounts/rows.ts';
import { noteMistake } from './mistake.ts';

/** The more a person has to do, the earlier: two providers may speak of one platform. */
const STATES = ['waiting_for_you', 'preparing', 'not_used'] as const;

export interface PlatformState {
  platform: AdsPlatform;
  state: (typeof STATES)[number];
  /** A code: why it waits. Null: it does not, or nobody can say. */
  because: string | null;
}
export type PlatformStatesProvider = (db: TenantDb) => Promise<readonly PlatformState[]>;

const providers = new Set<PlatformStatesProvider>();

/** Adds a provider; the same function again counts once. The answer takes it away again. */
export function registerPlatformStates(provider: PlatformStatesProvider): () => void {
  providers.add(provider);
  return () => {
    providers.delete(provider);
  };
}

const isState = ({ platform, state, because }: PlatformState): boolean =>
  schemas.advertisingPlatformSchema.safeParse(platform).success &&
  STATES.includes(state) &&
  (because === null || schemas.advertisingCodeSchema.safeParse(because).success);

/**
 * What the providers say of the platforms where the tenant has no account, closed ones aside; at most one
 * state each. A platform nobody speaks of is not in it. A provider that throws takes its own states alone.
 */
export async function platformStatesOf(db: TenantDb): Promise<PlatformState[]> {
  const { tenantId } = db;
  const withAccount = new Set((await readAccounts(db)).map(({ platform }) => platform));
  const states = new Map<AdsPlatform, PlatformState>();
  for (const provider of [...providers]) {
    try {
      for (const said of await provider(db)) {
        if (!isState(said)) {
          await noteMistake('platform_state', { tenantId });
          continue;
        }
        const { platform, state, because } = said;
        const before = states.get(platform);
        const isLater = before && STATES.indexOf(before.state) <= STATES.indexOf(state);
        if (!withAccount.has(platform) && !isLater) {
          states.set(platform, { platform, state, because });
        }
      }
    } catch (error) {
      await noteMistake('platform_state_provider', { tenantId }, error);
    }
  }
  return [...states.values()];
}
