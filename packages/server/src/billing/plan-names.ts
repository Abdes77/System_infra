// The name of a plan as staff wrote it, for `billing.status`: the names of the public, active
// plans (`platform_api.plans_public`), kept five minutes per process because the billing page
// polls. Platform data only, the same for every tenant. A plan that is not public shows its key:
// a private plan's name may say more than the customer should read. The answer never fails: when
// the read does, the key names the plan, and the next call reads again.
import { type PlatformApi, platformApi } from '@erp/db';
import { PLAN_LIST_TTL_MS } from './plugin.ts';

export interface PlanNamesOptions {
  /** Default: `platformApi()` of the process role. */
  platform?: Pick<PlatformApi, 'plans_public'>;
  /** How long the names are kept; default `PLAN_LIST_TTL_MS`. */
  ttlMs?: number;
  now?: () => number;
}

/** A reader of plan names with a kept list of its own; calls made during a read share it. */
export function planNames({
  platform,
  ttlMs = PLAN_LIST_TTL_MS,
  now = Date.now,
}: PlanNamesOptions = {}): (key: string) => Promise<string> {
  let kept: { names: ReadonlyMap<string, string>; at: number } | null = null;
  let reading: Promise<ReadonlyMap<string, string>> | null = null;

  const read = async (): Promise<ReadonlyMap<string, string>> => {
    const list = await (platform ?? platformApi()).plans_public();
    const names = new Map(list.map((plan) => [plan.key, plan.name]));
    kept = { names, at: now() };
    return names;
  };

  return async (key) => {
    try {
      if (kept && now() - kept.at < ttlMs) return kept.names.get(key) || key;
      reading ??= read().finally(() => {
        reading = null;
      });
      return (await reading).get(key) || key;
    } catch {
      // The name is a convenience: the state of the payment is shown without it.
      return key;
    }
  };
}

/** The names this process shows. */
export const planName = planNames();
