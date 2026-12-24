// The stand-in for the look at suspicious websites (track TWS1; autobuild/SPEC.md Q45.104), for the
// tests, the browser suite, the local stack and the measurements. Not in testing.ts, which no product
// file may load: `registerSites()` sets it when `SITES_RISK_CHECK` is `stand-in`.
import { refusalApplies } from '../domain.ts';
import { setRiskCheck } from './store.ts';

/** From now on every version passes the look, unlooked at. Throws in production. */
export function passEveryLook(): void {
  if (refusalApplies()) throw new Error('passEveryLook: not in production');
  setRiskCheck(() => []);
}
