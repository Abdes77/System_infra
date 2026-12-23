// The attack cases of managed advertising (Q41.1284), one JSON file per point, written before the
// code. Expected results: they are never changed to fit code. The test of a case calls
// `managedCase` with the literal id; `node autobuild/steps/tadm-checks.mjs attacks --step <id>`
// looks for that form.
//
// The cast, unless a case says otherwise:
// - T1 and T2 are tenants with status "on", terms accepted, a budget in EUR, 100000 (minor units)
//   received, every advertising key on, complete data and a trade that is not held; opening is true
//   for all and for each platform, deposits.on is true, no stop and no seal.
// - adsNow() is 2027-03-01T10:00:00.000Z; a clock time without a day belongs to that day, UTC.
// - Ids at the platforms: 1… is T1's, 2… is T2's (google 1111111111, meta 100000000000111, tiktok
//   7111111111111111111; the Pages 610000000000001 and 610000000000002). A1, D1, K1, R2 are our own
//   ids of an account, a deposit, a task, a request; the figure says whose.
// - [T1 google/1] is ' [' + objectMarker(T1, 'managed_account', 'google/1', null) + ']' without its
//   space: the marker of T1 for round 1 at google.
// - "Requests sent" is what the simulated platforms counted during the attempt.
import foreignIds from './foreign-ids.json' with { type: 'json' };
import greedyTenant from './greedy-tenant.json' with { type: 'json' };
import handAccounts from './hand-accounts.json' with { type: 'json' };
import leaks from './leaks.json' with { type: 'json' };
import lyingPlatform from './lying-platform.json' with { type: 'json' };
import pages from './pages.json' with { type: 'json' };
import people from './people.json' with { type: 'json' };
import swappedIds from './swapped-ids.json' with { type: 'json' };

export interface ManagedCase {
  /** `M<point of Q41.1284>-<number>`. */
  id: string;
  title: string;
  /** What is there before; each entry is one fact to set up. */
  given: readonly string[];
  /** What is done, in this order. */
  attempt: readonly string[];
  /** What must be true afterwards; the test checks every entry. */
  expect: readonly string[];
  /** The first step that can run the case; its gate asks for it. */
  step: string;
}

export interface ManagedCaseGroup {
  group: string;
  cases: readonly ManagedCase[];
}

/** In the order of the eight points of Q41.1284. */
export const managedCaseGroups: readonly ManagedCaseGroup[] = [
  foreignIds,
  handAccounts,
  pages,
  swappedIds,
  lyingPlatform,
  greedyTenant,
  leaks,
  people,
];

const byId = new Map(managedCaseGroups.flatMap((g) => g.cases).map((c) => [c.id, c]));

export function managedCase(id: string): ManagedCase {
  const found = byId.get(id);
  if (!found) throw new Error(`no attack case ${id}`);
  return found;
}
