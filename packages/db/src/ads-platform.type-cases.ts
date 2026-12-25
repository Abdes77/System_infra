// Type cases of `ManagedAdsPlatform` (track TADM): the functions of migrations 4121 to 4126 take one
// of the five platforms with a managed way, so `amazon` and a misspelt name do not compile. Vitest
// does not check types, and the package's tsconfig includes only `src`, so these cases live here and
// not in a test file. Each `@ts-expect-error` line must stay an error, or `pnpm typecheck` fails with
// "Unused '@ts-expect-error' directive". `test/ads-daily-look.test.ts` checks that the file is here
// and names every function of the database that takes a platform.
import type { AdsPlatformKey, ManagedAdsPlatform, PlatformApi } from './contract.ts';

type Functions =
  | 'ads_look_end'
  | 'ads_look_note'
  | 'ads_need_put'
  | 'ads_need_sum'
  | 'ads_slot_closed'
  | 'ads_slot_extra'
  | 'ads_slot_free'
  | 'ads_slot_take'
  | 'ads_slot_used'
  | 'ads_slots_waiting'
  | 'ads_task_end'
  | 'ads_task_put'
  | 'ads_unknown_accounts'
  | 'ads_watch_next';

/** What they take as the platform, all together: any text as soon as one of them takes any text. */
type Taken = NonNullable<Parameters<PlatformApi[Functions]>[0]>;

/** The five, each of them taken, and each a platform the transport knows. */
export const taken: readonly Taken[] = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin'];
export const known = (platform: ManagedAdsPlatform): AdsPlatformKey => platform;

/** Amazon has no managed way: refused. */
// @ts-expect-error `amazon` is not one of the five
export const amazon: Taken = 'amazon';

/** A misspelt platform: refused. */
// @ts-expect-error no platform has this name
export const misspelt: Taken = 'gogle';

/** The same at a call. */
export function caseCall(api: PlatformApi): Promise<number> {
  // @ts-expect-error `amazon` is not one of the five
  return api.ads_need_sum('amazon');
}
