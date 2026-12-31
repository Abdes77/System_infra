STATUS: BLOCKED

Blocked in part 1 (31 December 2026, UTC) by the step's check `suites`, not by any suite. No suite failed. `node autobuild/steps/ts6b-checks.mjs suites` cannot print ok on the merged tree whatever is measured, and the step may not change the check (order 1197). `.tmp/ts6bs15/list-final` is not written, so that no run of GitHub is started for a step that cannot pass. No strict run, K1, K2 or KPI run was made.

## The two faults of the check (autobuild/steps/ts6b-checks.mjs)

1. **Main's floors are refused.** `changedList` compares tools/accept/suites.json with the list at `baseOf('TS6BS15')`, the commit before the first "TS6BS15: " commit, which is older than the merge of main ac70546eec. It says:
   - `the suite test:e2e changed in more than its limit` (`minPassed` 260 then, 269 now)
   - `the suite test:a11y changed in more than its limit` (`minPassed` 61 then, 67 now)

   Both floors are main's (cc32f72457 has them). Lowering them would weaken the acceptance, and was not done.
2. **The "outside the core list" line of `migrate-all` is refused.** `leastLimit` reads slower runs from docs/acceptance/suites.json only. The merge put main's faster readings there in place of this track's. The check says:
   `it fits once the limits are lowered: 101 s (1.5 times 67.1 s) and 12495 s core are not over 12,600; still to give: blocks:chat 30 to 26, hosting 45 to 43, regions-messages 20 to 5, frozen:reviewed 15 to 5, api-keys:safety 50 to 41, portal:containment 25 to 18, billing-stage:matrix 60 to 56, sso:library-facts 30 to 26, webhooks 120 to 116`
   The brief's rule ("1.5 times the slowest run on record, whoever recorded it") forbids part of that: `billing-stage:matrix` ran 55.3 s here (needs 83, limit 60), `hosting` 33.6 s (needs 51, limit 45), `api-keys:safety` 29.5 s (needs 45), `portal:containment` 13.4 s (needs 21). By every run on record the limits free at most 44 s, core would be 12,510 s, and `migrate-all` (101 s) is over by 11 s. So the list is right as it is and the check refuses it.

What would unblock it (for whoever may change checks): `changedList` compares with the list as it stands after the merge of main (cc32f72457); and `SLOWEST` carries the slower runs on record (`billing-stage:matrix` 55.3, `hosting` 33.6, `api-keys:safety` 29.5, `portal:containment` 13.4, `blocks:chat` 16.8), by which the line holds. The list itself then needs no change and `.tmp/ts6bs15/list-final` is `12554 15809`.

## Lines

The `registry` line is that of the earlier raise, which is in the list (29.7 s on 30 December):

registry: limit raised | from 40 s to 45 s | measured 29.7 s

migrate-all: outside the core list | ERP_SLOW_TESTS=1 pnpm test packages/db/test/migrate/targets.slow.test.ts packages/db/test/migrate/all.slow.test.ts packages/db/test/migrate/versions.slow.test.ts packages/db/test/migrate/owner-lists.slow.test.ts packages/db/test/generated/registry.slow.test.ts | 67.1 s, 83 passed | slowest run on record (30 December), needs 101 s; today 65.5 s, 83 passed; the list is 12554 s core and 15809 s with the extras, and by every run on record the limits free at most 44 s

hosts: outside the core list | ERP_SLOW_TESTS=1 pnpm test packages/db/test/hosts tools/neon-mock tools/db/create.test.ts tools/db/create.slow.test.ts packages/db/test/registry/no-leak.test.ts packages/db/test/registry/no-leak-commands.slow.test.ts | 100.5 s, 378 passed | slowest run on record (30 December), needs 151 s; today 99.4 s, 378 passed; the list is 12554 s core and 15809 s with the extras

## Measured today (merged tree d8ca748b3b, one command at a time, nothing beside)

Sums of the list, computed first: 12,554 s core, 15,809 s with the extras (112 suites). Floors in the tree: 269 and 67.

| Suite | Limit | Result | Seconds | 1.5 times the slowest on record |
| --- | --- | --- | --- | --- |
| registry | 45 | pass, 197 passed | 11.8 | 45 (29.7) |
| regions-guard | 88 | pass, 410 passed | 47.5 | 88 (58.4) |
| migrate-all (own command) | none | 83 passed | 65.5 | 101 (67.1) |
| hosts (own command) | none | 378 passed | 99.4 | 151 (100.5) |
| frozen:reviewed | 15 | pass | 3.2 | 6 |
| billing-stage:matrix | 60 | pass | 25.2 | 83 (55.3) |
| regions-messages | 20 | pass | 3.0 | 6 |
| portal:containment | 25 | pass | 9.7 | 21 |
| blocks:chat | 30 | pass | 16.8 | 26 |
| hosting | 45 | pass | 23.6 | 51 (33.6) |
| api-keys:safety | 50 | pass | 14.8 | 45 |
| sso:library-facts | 30 | pass | 4.1 | 26 |
| webhooks | 120 | pass | 30.2 | 116 |

Neither `registry` nor `regions-guard` needs a raise today. No limit, floor or suite was changed.

## Done when

- `node autobuild/steps/ts6b-checks.mjs frozen`: "ts6b frozen: ok, every frozen contract file is reviewed".
- `... floor`: fails, "test:e2e: 266 passed, at least 269 required", "test:a11y: 64 passed, at least 67 required". These are main's recorded readings; the runs of part 2 were not made.
- `... suites`: fails, by the two faults above and by the readings of part 2 that do not exist yet. It was run against a draft of this report that held only the two "outside" lines, so its complaint about a missing `registry` line is answered above; faults 1 and 2 do not depend on the draft.
- Item 8 lines and tables of TS6BS15.md: not written, part 2 and 3 were not done.

## Not verified, and readings worse than earlier

Not verified: the strict run, `test:e2e`, `test:a11y`, K1 to K7, KDB3, KDB4, KDB10, the split runs, the join table, `sleep`, `worker-registry`, `backup-registry`, the live Neon check, and GitHub's run. Against this track's readings of 30 December: `regions-guard` 47.5 s (52.2 s then, faster), `migrate-all` 65.5 s (65.1 s, 0.4 s slower), `blocks:chat` 16.8 s (13.4 s, slower); the others above are not slower.

Deviations:
- Every suite of the `SLOWEST` table but `egress:attacks` and `kpi:billing` was measured although none is lowered: what they can free decides whether `migrate-all` enters the list, and main's entries had replaced this track's.
- docs/acceptance/suites.json holds the entries written by these `accept:run --only` runs; one line added to docs/DECISIONS.md. `pnpm install --frozen-lockfile --offline` was run once before the first suite.
- Logs: .tmp/ts6bs15/part1-*.log.

Skipped: `pnpm test:live neon` (no account here; `NEON_API_KEY` unset in every command).

Existing code: nothing to search for; this step writes no code.
