# TADO: what holds for every step

The spec is `autobuild/SPEC.md`. Print a requirement with `node autobuild/steps/tado-checks.mjs req Q41.1901 …`.
Below, `src/` is `packages/server-admin/src/`, `T/` is `packages/server-admin/test/advertising/overview/`.

## 1. The gate, and what you run

The gate runs the commands `autobuild/plan.json` lists for the step. Run them yourself first, in this order: the step's own tests,
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, `node autobuild/steps/tado-checks.mjs scope`. Then the full run:

- **Builder:** as the last thing before the report, in the background (15 to 35 minutes, nothing else may run beside it):
  `node autobuild/steps/tado-checks.mjs save <step>`. It runs the full `pnpm verify` and prints `Verify: exit 0 in <s> s (…)` only when
  that ended with exit 0. Copy that line into the report. Change no code afterwards, else run it again. Never write the line by hand.
- **A red run:** fix it. A test far from this track that fails under load: write file and test to `autobuild/FINDINGS.md` with an id that
  carries the step id, check that it passes alone, run `save` again. No test, limit or check is loosened. Red for time only:
  `autobuild/CHAIN_C.md`, difference 5.
- **Reviewer:** does not run the full `pnpm verify`, unless you changed product code: then `save <step>` again, as the builder does. Did you
  change only tests, name each file in the review report on one line `Changed after the full run: <path>, <path>`.
- **A step built beside another one** (its brief says "Beside:"): never `save` while the other one works. The session runs it when both
  are done. Unless its brief owns `docs/DECISIONS.md`, decision lines then go into the report under `Decisions:` and the session adds them.

## 2. Rules of the track

- No screen: a screen goes to `autobuild/UI_DEFERRED.md` (TADOS19). No call to a platform, no credential, nothing that spends money.
- Staff code only in the staff packages. **Never edited:** `packages/server/src/advertising/**`, `packages/ads*`, `apps/client`,
  `platform_api` functions, handlers of other tracks but for the two calls of Q41.1913. What is missing there goes into your report under
  `For the chain session:`; you never write a replacement.
- Tenant data only through `getTenantDb(tenantId, 'admin')`; platform tables through `authDb('admin')`. No statement names a platform
  table and a tenant table. No staff page opens a tenant's database (Q41.1942).
- Money: whole minor units with a currency; US cents only to sort, add and compare. `null` is "not known": never shown or added as 0.
- Nothing of Q41.1904 (names, texts, platform messages, free reasons, credentials) enters our seven tables, a log line or an error.
- Migrations: `4180` to `4182` only, additive, `docs/HOWTO.md` "Add a migration".
- A shared list or file (`contract.ts`, `index.ts`, `tick.ts`, `outside.ts`, `alert-rules.ts`, `en.json`, `schema/*.ts`): add lines, rewrite
  nothing.
- Existing code first (builder rule 14): `claimPage`, `claimSlot`, `readCursor`, `updateCursor` (`src/fleet/cursors.ts`), `defineAlertRule`
  (`src/fleet/alerts.ts`), `HEALTH_READ_CONCURRENCY` (`src/fleet/health.ts`), the cursor form of `src/procedures/tenants.ts`,
  `staffAudit` (`src/audit.ts`), the harness of `tools/perf` and `tools/kpi/fleet.mjs`. No new package is needed.

## 3. Steps marked "after"

They were written before TADH, TADS and TADM were code. **Merged code wins** over every name, column and path of another track in the spec
and in the brief. TADOS01 writes the differences to `docs/DECISIONS.md` ("TADO: names that differ from the spec"), and the session corrects
the briefs from its report. What is required (the numbers, the rules, the proofs) does not change. An optional source that is not in `main`
(TADY, TADI, TADV, TADC, TADX, parts 39, 43, 44): the answer is `null`, "not known", and a line `Hand-over:` in your report names file and
member for the later track.

## 4. Shapes the plan fixes

`src/advertising/health.ts` exports this, and TADOS02's cases have the same shape (declared again in `T/cases/types.ts`):

```ts
export type AdsHealth = 'ok' | 'watch' | 'bad';
export interface AdsHealthFacts {
  now: string;                    // ISO, UTC; "today", the month and every age are counted from it
  state: 'off' | 'starting' | 'on' | 'stopping';
  unreadable: boolean;            // could not be read this time
  alarms: readonly { code: string; day: string }[];         // UTC days; older ones may be in it
  platforms: readonly {
    platform: string;
    stoppedAt: string | null;     // the earliest standing stop over it: tenant, platform or all
    sealed: boolean; breakerOpen: boolean;
    campaigns: number; inFlight: number; readAt: string;    // ours that may be active; when read
  }[];
  figuresDay: string | null;      // the oldest day figures reach, over accounts with running campaigns; an account
                                  // without any figure counts with the day before its first campaign ran; null: none runs
  inDoubtSince: string | null;    // the oldest change `unknown` or `sending`
  pausedOther: number;            // accounts paused for a cause other than a stop
  budgetMinor: number | null; shareMinor: number | null; spentMinor: number | null; unlistedMinor: number | null;
  managedRunning: number; fundsLeftMinor: number | null;
  proposed: number; staffTasks: number;                     // staff tasks that people must end
  mixedCurrency: boolean;
}
export function adsHealth(facts: AdsHealthFacts): { health: AdsHealth | null; reasons: string[] };
```

Settled for Q41.1911: `unreadable` answers `watch` with that one reason, whatever else is known (Q41.1908). Else `state: 'off'` with no
campaign and nothing in flight: `health: null`, `reasons: []`. "More than" and "under" are strict, "at least" is not. The part of the month
that is over is the number of UTC days already ended divided by the days of the month. `near_budget` needs `spentMinor > 0`; an unknown share
counts as 0, any other unknown amount gives no reason. "More than 2 days back": `figuresDay` earlier than today less 2 days.

The answer of a stop is `Pausing` of Q41.1922, word for word. A case of a stop in `T/cases/stops.ts` (times in minutes from the stop, which is 0):

```ts
interface StopCase { path: number; name: string; platform: string | 'all'; moments: { at: number; pairs: StopPair[]; expect: Pausing }[] }
interface StopPair {
  tenant: string; active: boolean; switchedOff: boolean; platform: string;
  route: 'live' | 'kept_closed' | 'none' | { releasedAt: number };
  check: { readAt: number | null; structureAt: number | null; campaigns: number; inFlight: number; keyOff: boolean;
           problem: 'unreadable' | 'slow' | null } | null;   // null: no row
}
```

## 5. Databases in tests

`pg_ctlcluster 16 main start` first. `platform.ads_platforms`, `ads_overview_state` and the cursors are shared by every test file: a file that
stops a platform, sets a ceiling, switches the pass off or counts all rows works in a scratch database of its own
(`packages/server-admin/test/staff-roles/scratch.ts` for one platform database, `packages/server-admin/test/restore/scratch.ts` for the whole
layout); every other file names its own tenants (`tenantIds`, a `cursorPrefix` of its own). Races use real connections. Time comes from
`now`, never from sleeping. A run leaves no database, no server and no row behind.

## 6. The report

`autobuild/reports/<step>.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; each item of "Done when" with its command and output; `Rule 14:` what
existing code was used; `Provides:` the names later steps use, with their file; `For the chain session:` what another track must do, or
"nothing"; `Hand-over:` where it applies; the line `Verify: …`.
