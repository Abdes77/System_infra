// The United States pack (design part 14, P7; T14U): assembled from the JSON files of `packs/us/`.
// US sales tax is rated only by the provider (Stripe Tax): the codes say "taxed", "exempt" or "not
// collected" and never carry a rate. The chart is `us-gaap-starter` (T14US01). The two reports are in
// `reports.json` (T14US04). Later steps add the invoice section.
import chart from '../../packs/us/chart.json' with { type: 'json' };
import pack from '../../packs/us/pack.json' with { type: 'json' };
import reports from '../../packs/us/reports.json' with { type: 'json' };
import tax from '../../packs/us/tax.json' with { type: 'json' };
import type { CountryPack } from '../format.ts';

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/**
 * The United States pack, a deep-frozen copy of the JSON files of `packs/us/`. Its shape is proven
 * by `validatePack` in the tests and by the registry (T14US05).
 */
export const US_PACK: CountryPack = deepFreeze(
  structuredClone({ ...pack, tax, chart, reports }) as unknown as CountryPack,
);
