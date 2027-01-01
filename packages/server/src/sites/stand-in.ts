// The stand-in for the look at suspicious websites (track TWS1; autobuild/SPEC.md Q45.104), for the
// tests, the browser suite, the local stack and the measurements. Not in testing.ts, which no product
// file may load: `registerSites()` sets it when `SITES_RISK_CHECK` is `stand-in`.
import { setRiskCheck } from './store.ts';

const norm = (value: string | undefined): string => (value ?? '').trim().toLowerCase();

/**
 * Whether the environment says by name that the stand-in may be used: `APP_ENV` is `development` or
 * `test` and `VERCEL_ENV` is unset, blank or `development` (the rule of SCRIPT_SANDBOX=local). One
 * that is missing or mistyped counts as production: else every website would go online unlooked at.
 */
export function standInAllowed(env: Record<string, string | undefined> = process.env): boolean {
  return (
    ['development', 'test'].includes(norm(env.APP_ENV)) &&
    ['', 'development'].includes(norm(env.VERCEL_ENV))
  );
}

/** From now on every version passes the look, unlooked at. Throws where `standInAllowed` says no. */
export function passEveryLook(): void {
  if (!standInAllowed()) throw new Error('passEveryLook: not in production');
  setRiskCheck(() => []);
}
