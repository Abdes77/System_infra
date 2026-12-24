# TADO: what holds for every step

The spec is `autobuild/SPEC.md`. Print a requirement with `node autobuild/steps/tado-checks.mjs req Q41.1901 …`.
Below, `src/` is `packages/server-admin/src/`, `T/` is `packages/server-admin/test/advertising/overview/`.

## 1. The gate, and what you run

The gate runs the commands `autobuild/plan.json` lists for the step. Run them yourself first: `pg_ctlcluster 16 main start`, the step's own
tests, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, `node autobuild/steps/tado-checks.mjs scope`. Then the full run:

- **Builder**, last thing before the report, when every other "Done when" item holds; nothing else may run beside it (15 to 35 minutes):
  `mkdir -p .tmp; nohup node autobuild/steps/tado-checks.mjs save <step> > .tmp/save.log 2>&1 &`. Wait for it in calls of under ten
  minutes; never end your turn while it runs. It runs the full `pnpm verify` and prints `Verify: exit 0 in <s> s (…)` only when that ended
  with exit 0. Copy that line into the report, never write it by hand. Any change of code afterwards makes it void: run it again.
- **A brief with "Beside:"**: you do not run `save`; the session does (section 7). You write the report without the line `Verify:`.
- **A red run:** mend it at its cause. A test far from this track that fails under load: write file and test to the end of
  `autobuild/FINDINGS.md` with an id that carries the step id, check that it passes alone, run `save` again. No test, limit or check is
  loosened.
- **Reviewer:** you do not run the full `pnpm verify`. This replaces rule 4 for reviewers in `autobuild/RULES.md` and point 4 of your
  prompt. Only when you changed product code do you run `save <step>` again, as above. Did you change only tests, name each file in the review
  report on one line `Changed after the full run: <path>, <path>`.
- **A slow KPI** (TADOS16, 17, 19) runs through `node autobuild/steps/tado-checks.mjs once <step> "<command>"`: on exactly the same code a green
  record counts, and the gate takes it.
- Besides your report you may write under `autobuild/` only what `save` and `once` write, `kpi.json` through a measurement, and
  `FINDINGS.md`.

## 2. Rules of the track

- No screen: a screen goes to `autobuild/UI_DEFERRED.md` (TADOS19). No call to a platform, no credential, nothing that spends money.
- Staff code only in the staff packages. **Never edited:** `packages/server/src/advertising/**`, `packages/ads*`, `apps/client`,
  `platform_api` functions, handlers of other tracks but for the two calls of Q41.1913. What is missing there goes into your report under
  `For the chain session:`; you never write a replacement.
- Tenant data only through `getTenantDb(tenantId, 'admin')`; platform tables through `authDb('admin')`. No statement names a platform
  table and a tenant table. No staff page opens a tenant's database (Q41.1942).
- Money: whole minor units with a currency; US cents only to sort, add and compare. `null` is "not known": never shown or added as 0.
- Nothing of Q41.1904 (names, texts, platform messages, free reasons, credentials) enters our seven tables, a log line or an error.
- Migrations: `4180` to `4182`; a further one takes the next number up to `4189`. Additive, `docs/HOWTO.md` "Add a migration". An applied
  file cannot change (`MigrationChangedError`): until this track is merged a mistake is corrected **in the file itself** and the local
  databases are rebuilt, with no other process at work:
  `for d in erp_dev erp_test erp_test_platform erp_test_tenant erp_test_tenant_b erp_perf; do runuser -u postgres -- psql -qc "drop database if exists $d with (force)"; done; pnpm db:setup && pnpm db:migrate && pnpm db:migrate --target test`.
  (`erp_perf` is made again by the measurement that needs it.) After the merge only a further file corrects.
- **One number with TADR.** TADR (Q41.2209) keeps the staff setting `dailyRequests` per platform; it and `daily_limit` of
  `ads_platform_facts` are one number. The later track reads the other's. A step that reads or writes `daily_limit` looks whether TADR is in
  `main`: if so, it uses TADR's setting and leaves the column unused; if not, it uses the column, and its report has `Hand-over: TADR reads
  daily_limit`. Nothing is built for it now.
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

TADOS02a writes these types into `T/cases/types.ts`; `src/advertising/health.ts` exports the first two again with the same shape.

```ts
export type AdsHealth = 'ok' | 'watch' | 'bad';
export interface AdsHealthFacts {
  now: string;                    // ISO, UTC; "today", the month and every age are counted from it
  state: 'off' | 'starting' | 'on' | 'stopping' | null;     // null: never read
  unreadable: boolean;            // could not be read this time
  alarms: readonly { code: string; day: string }[];         // UTC days; older ones may be in it
  platforms: readonly {
    platform: string;
    stoppedAt: string | null;     // the earliest standing stop over it: tenant, platform or all
    sealed: boolean; breakerOpen: boolean;
    campaigns: number; inFlight: number; readAt: string | null;   // ours that may be active; when read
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
// adsHealth(facts: AdsHealthFacts): { health: AdsHealth | null; reasons: string[] }

export interface StopCase {       // times in seconds; the first stop is at 0
  path: number | null;            // 1 to 15 of KAD34, null for a further case; 12 is not here (read-tenant.test.ts)
  name: string;
  stops: { platform: string; at: number }[];                // 'all' or one of the six
  moments: { at: number; pairs: StopPair[]; expect: Pausing[] }[];      // one Pausing per stop, in their order
}
export interface StopPair {
  tenant: string; active: boolean; switchedOff: boolean; platform: string;
  route: 'live' | 'kept_closed' | 'none' | { releasedAt: number };
  check: { readAt: number | null; structureAt: number | null; openAccounts: number | null; campaigns: number | null;
           inFlight: number | null; quietSince: number | null; keyOff: boolean | null;
           problem: 'unreadable' | 'slow' | null } | null;  // null: no row
  reallyActive: boolean;          // the truth at the platform: something of ours can spend now
}
export interface SwitchCase {
  name: string; via: 'command' | 'procedure';
  command: 'stop' | 'start' | 'seal' | 'unseal' | 'close-breaker' | 'exposure' | 'set-switch';
  before: { platforms: PlatformRow[];                       // rows and columns not named are null
            tenants: { tenant: string; active: boolean; routes: { platform: string; kind: 'live' | 'kept_closed' | 'released' }[];
                       worstUsdCents: number | null; connectedBudgetUsdCents: number | null }[] };
  input: Record<string, string | number | boolean | null>;  // the words of Q41.1920, Q41.1923, Q41.1924
  killed: 'before_commit' | 'after_commit' | null;
  expect: { answer: { changed: boolean; tenants?: number } | null;                  // null: killed or refused
            refusal: { code: 'CONFLICT' | 'VALIDATION'; reason: string; count?: number } | null;
            columns: { platform: string; column: string; value: string | number | null }[];  // changed; 'NOW' for its time
            wakes: string[];                                // tenants, the first handed out first
            audit: { target: string; reason: string; woken: number } | null };
}
export type PlatformRow = { platform: string } & Partial<Record<'stopped_at' | 'stopped_by' | 'reason' | 'sealed_at' | 'breaker_until'
  | 'breaker_reason' | 'leads_off_at' | 'events_off_at' | 'public_off_at' | 'results_off_at' | 'updated_at', string | null>>
  & { exposure_max_usd_cents?: number | null };
export type Caller = 'owner' | 'support' | 'only advertising.read' | 'only advertising.manage' | 'only advertising.money' | 'no permission'
  | 'no session' | 'no second factor';
export interface PermissionCase {
  procedure: string; permission: 'advertising.read' | 'advertising.manage' | 'advertising.money'; changes: boolean;
  answers: Record<Caller, 'passes' | 'FORBIDDEN' | 'UNAUTHENTICATED'>;               // as src/gate.ts answers
}
```

`Pausing` is that of Q41.1922, word for word.

Settled for Q41.1911. **Unreadable** (Q41.1908): only the reasons that rest on platform tables are judged (alarms, `sealed`, `breaker`,
`waits_for_staff` by `staffTasks`), `unreadable` is added, the worst decides; never null. Else `state` `off` or null with no campaign and nothing
in flight: `health: null`, `reasons: []`. `runs_though_stopped`: `readAt > stoppedAt + 180 minutes` and `campaigns` or `inFlight` above 0 at that
platform. "More than" and "under" are strict, "at least" is not. The part of the month that is over is the number of UTC days already ended
divided by the days of the month. `near_budget` needs `spentMinor > 0`; an unknown share counts as 0, any other unknown amount gives no reason.
"More than 2 days back": `figuresDay` earlier than today less 2 days.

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

## 7. For the session

Steps have no part in this section. It wins over `autobuild/ORCHESTRATOR.md` where they differ.

**Models.** The plan's strongest model is Opus, so no retry and no third review starts Fable; an agent that corrects plan or briefs runs on Opus.
The spec's outline wants two reviews on Fable: when `next` prints the **review of TADOS11 or TADOS14**, start that one agent on fable, high,
while the account's Fable usage of the week is under 70 %, else on opus, high, with a line in `autobuild/FABLE_OWED.md`:
`| TADO | TADOS11 | <the questions of its brief, in short> | git log --oneline --grep '^TADOS1[01]' |`. TADOS18 lists what changed after those two
reviews; is it not "nothing", a Fable agent reads that diff with the same questions and writes `autobuild/reports/TADOS18.fable.md`, or the line
goes to `FABLE_OWED.md` (`| TADO | TADOS18 | …`). TADOS19's gate asks for one of the two.

**Side by side.** Two pairs, in the order of the plan: TADOS03 with TADOS02a, then TADOS04 with TADOS02b. The first of a pair is built in the main
checkout, the second one in a worktree. `W=/home/user/tado-wt`, `N=<id of the second step>`.

```sh
node autobuild/ab.mjs next                               # issues the first step; start its builder
git worktree add --detach $W HEAD && (cd $W && pnpm install --frozen-lockfile)
```

Start the second step's builder with the prompt of a build, the root replaced by `$W` and the step by `$N`, on the model of the plan, and add: "Run only
your own test files; no save, no KPI, no full verify, nothing in docs/DECISIONS.md or FINDINGS.md; leave the work uncommitted." When **both** have ended:

```sh
mkdir -p .tmp; nohup node autobuild/steps/tado-checks.mjs save <first> > .tmp/save.log 2>&1 &   # alone in the container
node autobuild/ab.mjs gate --wait 540                    # then next: review, gate, commit of the first step
node autobuild/ab.mjs next                               # issues the second step: start NO agent for it
git -C $W add -A -N . && git -C $W diff --binary HEAD -- . ':!autobuild' > .tmp/$N.patch && git apply .tmp/$N.patch
cp $W/autobuild/reports/$N.md autobuild/reports/$N.md
nohup node autobuild/steps/tado-checks.mjs save $N > .tmp/save.log 2>&1 &                       # it adds the line to the report
node autobuild/ab.mjs gate --wait 540                    # then next: review, gate
git worktree remove --force $W
```

Do not copy anything before `next` has issued the second step: it deletes an old report and arms the guard. A line under `Decisions:` of its report
goes to the end of `docs/DECISIONS.md` before `save`. When the patch does not apply or the run is red because of the join: a builder gets the step in the
main checkout with the failure. Every other step is built alone.

**Since 24 December 2026: three pauses instead of one.** TADOS05 starts when `needs tadh` passes, TADOS06 when `needs tadg tadb` passes
(whichever comes first goes first; swap the two in `plan.json` if needed), TADOS01 when all five are in `main`. Before the last gate of a
step whose follower has to wait, `ab.mjs pause` as below; after each pause the merge commands below, with that step's needs. What the
paragraph below says of one pause for all five is replaced by this.

**The pause.** TADOS02b is the last free step. When its **review** agent has ended, before the last gate:
`node autobuild/ab.mjs pause "waits for TADM, TADS, TADH, TADG, TADB"`, then `node autobuild/ab.mjs gate --wait 540`. (`gate` works while the run is
paused, `next` does not; so TADOS01 is not issued.) Go on when these commands pass, and not before:

```sh
git fetch origin main && git merge origin/main && pnpm install --frozen-lockfile && pnpm db:setup && pnpm db:migrate && pnpm db:migrate --target test
node autobuild/steps/tado-checks.mjs needs tadh tads tadm tadg tadb && node autobuild/ab.mjs resume && node autobuild/ab.mjs next
```

One pause for all five: two wires are done long before TADM. If TADB or TADG should be missing when TADM is there, take their names out of TADOS01's
check, note it in `docs/DECISIONS.md`, and pause again before TADOS06.

**After TADOS01** correct what its report lists: briefs, `T/cases/**`, `health.ts`, `4180`, and in `plan.json` the paths under `protect` and in the
checks. If TADS's test still ranks a tenant without exposure as smallest (N17), take that test out of TADOS10's `protect`. Then
`node autobuild/ab.mjs replan`, which commits it. **When it finds none of the three sources of Q41.1945 in `main`, set TADOS12 to sonnet,
medium** in the same replan.
