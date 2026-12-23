# Review of TADSS05b: Platform tables: switches, exposure, breaker

No fault found in the migration or in the code. Two small things were changed: one test added, one comment made clearer. Migration 4117
is as the builder left it, so the lane's databases were not rebuilt. No frozen contract file changed. Nothing was copied from
elsewhere, so `THIRD_PARTY.md` needs no row.

## Found and changed

1. **Low: a settled behaviour without a test.** `docs/DECISIONS.md` says that the exposure of a closed tenant stays in the sum; no test
   showed it. Added "the exposure of a closed tenant still counts: its campaigns may go on spending": 300 of a closed tenant stay, 701
   of another do not fit under 1,000, 700 do.
2. **Low: a trap for the callers (TADSS15c, TADSS20a).** That `true` of an `exact` call is no leave to spend, and that `false` leaves a
   number that is too low and needs an alarm, stood in `docs/DECISIONS.md` only. Both now stand in the comment of the typed method.

Changed files (the full run comes after this review):
- `packages/db/src/contract.ts` (comment only)
- `packages/db/test/ads-platform-state.test.ts` (one test more, 44 now)
- `autobuild/FABLE_OWED.md` (the line the brief gives)
- `autobuild/reports/TADSS05b.review.md` (this report)

## What was judged

- **The entry in `ALONE_FILES`: justified, nothing weakened.** Measured here: with this file running alone the server had at most 59 client
  connections. The builder saw 46 to 59 for the rest of `packages/db` (not measured again), and our roles get 97, so the two do not fit
  side by side. The file still runs in every full run: `pnpm test` is `vitest run` over all projects, `node-alone` is one of them,
  and `tools/test/vitest-projects.test.ts` checks that each file named there exists and is in exactly that project. It ran in the
  `packages/db` run below. No limit, retry or assertion changed.
- **After a lowered ceiling: right.** A call without `exact` compares the sum as it would stand, with the higher old number. The brief's
  words can be read as counting the wish alone; Q41.1136 says "the sum of all tenants would pass it", and that is what the code
  does. A tenant whose old number no longer fits waits until its exact number is written; lowering always works.
- **An exact value above the ceiling: refused, the lower old number stays.** The brief settles this ("never raises past the ceiling").
  It is the one way a number ends too low with a correct caller, for example when an exchange rate moves. See "For later steps".
- **Closed tenants stay in the sum: right, and on the safe side**, because their campaigns may still run. The price is room the
  others cannot use until the tenant is deleted, which staff do by hand. See "For later steps".
- **Deadlocks: none found.** Reading: the functions take a row of `ads_platforms`, then the tenant's own row, then the tenant by the
  foreign key; `tenants.delete` never takes a row of `ads_platforms`; old failures are cleared with `skip locked`. A throw-away test
  (removed again) ran 16 client connections with random calls of all four writing functions for 25 s beside deletions of tenants and
  staff writes on `ads_platforms`: about 134,000 calls, no deadlock and no error from any function; the sum, read all the time,
  reached the ceiling of 5,000 and never passed it.
- **One tenant stopping the others.** At most 7 of its failures count. `ads_breaker_open` lets one tenant open a breaker by design
  (Q41.1137); it is in `docs/THREAT_MODEL.md`. While a breaker of 60 minutes is open, one tenant can move its end only as long as the
  failures of the others are under 10 minutes old.
- **The hint** `budget_usd_cents` is read by no function.
- **Rights and definer rules**: `pg_temp` last, types with their schema, nothing for `public`, granted by name; `erp_client` is refused on
  the three tables. An unknown platform or a missing row `all` is refused, never "not stopped".
- **Tests**: they assert values and rows, not only answers; attack cases A8-1 to A8-4 are run as their texts say.

## For later steps (nothing to change here)

- **TADSS20a** (`dailyUpkeep`): its brief does not say what follows when the exact call answers `false`. It should raise the alarm
  `exposure`; else the too low number stays unseen.
- **TADSS19b** or **TADO**: `show` would help staff if it named the part of the exposure that closed tenants hold, because only a
  deletion, or a write by staff, frees it.
- A failure noted for a tenant in the very moment of its deletion makes `deleteTenant` fail with a foreign key error, and nothing of the
  platform rows is deleted; run again, it succeeds. In the test above 66 of 427 deletions, all of active tenants. `tenants.delete`
  takes closed tenants only, and those note nothing, so in practice it can only be a call already under way at the closing.

## Commands run (all in lane 2, through its wrapper)

- `pnpm db:migrate` and `pnpm db:migrate --target test`, each twice: `0 file(s) applied` four times.
- `node autobuild/steps/phases.mjs`: typecheck, lint and check exit 0 each. `--only check` once more after the line in
  `autobuild/FABLE_OWED.md`: ok.
- `tads-checks.mjs tests` with the four files of the brief: 660 passed.
- `pnpm test packages/db packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/export-delete
  packages/server-admin/test/restore/outside.test.ts`: 117 files, 3362 passed.
- `pnpm test packages/server/test/advertising tools/test/vitest-projects.test.ts`: 13 files, 400 passed.
- `tads-checks.mjs` `scope`, `attacks --step TADSS05b`, `free`, `owed TADSS05b`: ok.
- Not run: the full `pnpm verify` and `tads-checks.mjs save` (they come after this review), and `pnpm kpi:k1 --gate`, which
  `docs/HOWTO.md` names for a new definer function and the brief does not; the builder's report does not name it either.

## Addition, 23 December 2026: the type `bigint` in the isolation suite

Read only, on the working tree of the main checkout as it stood at 22:12 UTC. No test was run for this section; what comes from a
run is named as the builder's or the red full run's.

**The repair of `definer-temp-types.test.ts` is right and only adds coverage. One line is missing in another file: `bigint` in the
`SQL_TYPE` of `packages/server/test/isolation/client-functions.test.ts`.**

### The repair

- **Nothing is loosened.** Four lines are added to the test (three entries and a comment) and one member to the union in
  `packages/server/test/isolation-inputs/types.ts`; no line is changed or removed. The lists of missing entries, the controls, the
  comparison with the baseline and the lower limits on the number of functions are as before. Without the entries the two functions
  were never called; with them they are.
- **The types are right.** `pg_catalog.int8` for the cast; `bigint` is what `format_type` answers for int8, so both entries fit the
  arguments of the catalog.
- **The hostile values are right for int8**: null, exactly the lowest and the highest value (-2^63 and 2^63 - 1), 0 and -1, the same
  pattern as `int`. By the code null, -1 and both ends are `INVALID_AMOUNT`; 0 goes through the body. The functions' own limit,
  2^53 - 1, is not among them; `packages/db/test/ads-platform-state.test.ts` tests it.
- **Both functions are called, as both roles.** Migration 4117 grants them to `erp_client` and `erp_admin`, and the test visits every
  role that may execute a function, once without and twice with the planted types. That is 13 calls of `ads_exposure_put` and 10 of
  `ads_budget_note` for each role and session, so 138, the number the builder reports. Every session is rolled back.
- **The valid call reaches the body.** It is an exact 0 for tenant A, which holds 12,345, and a hint of 0: by the code both write and
  succeed. The test itself asserts only the same outcome in all three sessions; that the calls succeed is the builder's
  observation in a temporary copy, and it agrees with the code.

### Still missing (must be repaired)

`client-functions.test.ts` has a type table of its own (`SQL_TYPE`, line 483), also without `bigint`. Its test "CF-1: every function
erp_client may execute answers a valid call as it does without them" therefore builds `$2::pg_catalog.undefined` for these two
functions. PostgreSQL refuses that before it calls anything, with the same code with and without the planted types, and the test
compares only the codes. **It is green without having called either function.** The repair is one line after `int: 'int4',`:

```
      bigint: 'int8',
```

No leak follows from the gap: `definer-temp-types.test.ts` covers the same attack for both functions, with more values, and "CF-8 admitted
(TADSS05b)" calls them with types written by hand. But the test says "every function" and leaves out two. The line belongs in
before the full run, since a change of code makes that run void.

### Other inputs of 4117

None is missing. The migration has five definer functions, and all five have an entry in `platform-api.ts`, a line in `SURFACE` and one
in `client-role.extras.json`. The sixth function, the trigger `ads_platforms_touch`, is not a definer function. The red full run named only
the two `bigint` functions as missing; the arguments of the other three use types the tables know.

### Was it right that the review did not run this file?

It kept to the commands it was given, but it was a miss. The file was in neither the brief's list nor the task's. Still, nothing forbade
running it, `docs/HOWTO.md` asks for `pnpm kpi:k1 --gate` after a new definer function, and that runs this file. My report noted that
the gate had not been run and left it there; I should have run it, or this one file. I also read the new entries and did not see
that `bigint` was not in the union of `types.ts`, nor the empty call in `client-functions.test.ts`, which I had run and counted as passed.
So "No fault found" above holds for the migration and the product code, not for the test inputs.

Typecheck could not show it: `packages/server/tsconfig.json` includes `src` only, so a missing key in a
`Record<PlatformArg['type'], …>` of a test is no error.

### For later

- Steps that add a definer function (by their briefs TADSS05c and TADSS05d) should have
  `packages/server/test/isolation/definer-temp-types.test.ts` among their "Done when" commands.
- The branch `claude/final-build-t06d` (commit `56e6513e1`) adds the same `bigint` lines. A merge may conflict on the comment line only;
  keep one copy. Its `client-functions.test.ts` lacks the line named above too.

**Answer: the repair is right and loosens nothing; add `bigint: 'int8'` to `SQL_TYPE` in `client-functions.test.ts` before the full verify.**

Orchestrator: the line `bigint: 'int8'` asked for above is in `client-functions.test.ts`; K1 (0 leaks, 0 failed) and the full verify ran after it. The section "not run" about K1 is settled by that.
