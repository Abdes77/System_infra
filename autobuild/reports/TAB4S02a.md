STATUS: BLOCKED

Reason: the full verify was ended by the 2,700 s limit of tab4-checks.mjs (exit 124); all else is done. No full `pnpm verify` has passed on this code. The next one has to see the final code: one test file changed after the cut run (`packages/server/test/isolation/experiments.test.ts`).

## Done when

- **`pnpm db:migrate`, then `--target test` and `--target split`; a second run changes nothing: holds.** The first run applied 4330 and 4331. The later runs: exit 0, `migrate: ok, 0 file(s) applied` for each of the three targets.
- **The new test proves every check and unique rule, and two written at once: holds.** `packages/db/test/experiment-proposals-tables.test.ts`, green in the gate's test command below. It reads the checks from the catalog, so a check without a case fails; each bad value breaks only its own check, and each rule also has values that are taken. Of two rows written at once the second is seen waiting for the first, then refused by `experiment_proposals_unanswered_idx`. Everything is rolled back but the winner of the pair; the platform's winner is removed by its id and never read.
- **`TAB4 attack 3: …`: holds.** Five cases: one per platform table (eight statements each, all refused with 42501), no function of `platform` or `platform_api` names one of the three tables, and a tenant's row is not seen, changed, moved or deleted by another tenant in either app role.
- **Deleting a tenant leaves none of its proposals, and `RESTORE_OUTSIDE` has none of the three: holds.** A new case in `export-delete.test.ts` (exported, then gone; B's rows unchanged) and one in `restore/outside.test.ts`, by the columns.
- **`node autobuild/steps/tab4-checks.mjs tests --attacks '3' packages/db/test packages/server-admin/test/restore packages/server-admin/test/export-delete`: holds.** Exit 0, `4317 tests passed, with every story, attack and count asked for`.
- **`pnpm check:migrations`, `pnpm check:frozen`: hold.** `migrations ok: 201 migration files`; `frozen ok: 54 frozen files match the manifest`.
- **docs/DECISIONS.md: holds.** Six lines under `## Final build, track TAB4`, with the table of a tenant's own and the 50 dollars; the `names` command passes.
- **The three phases: hold**, on the final code: typecheck, lint and check each `verify: ok`, exit 0.
- **One full `pnpm verify`: DOES NOT HOLD.** `VERIFY-END exit 124 in 2700 s` (`autobuild/reports/TAB4S02a.verify.json`). Not started again, as the track session asked.

## The cut run

The kill at 2,700 s did not reach vitest, which pnpm had started in a process group of its own. It ran on to its end, about 65 minutes in all: 97,017 tests in 2,403 files, 96,951 passed, 3 failed, the rest skipped or todo. Nothing of it is running any more. In the same run typecheck, lint and check were green.

| Red in the cut run | Cause | Alone |
| --- | --- | --- |
| `packages/server/test/isolation/experiments.test.ts`, "TAB1 attack 8: with A's tenant set neither app role reads, changes or adds a row of B in the three tables" | Mine: the case expects exactly three tables `tenant.experiment*`, and 4331 adds a fourth. No isolation fault. | 28 of 28 green after the change below |
| `packages/server/test/inbox/ai/kpi.test.ts`, KINB9 | A time measurement: p95 8,230 ms for a target of 8,000 | green, unchanged |
| `packages/server-admin/test/export-delete/export-delete.test.ts`, "archives the record table of the tenant's layout only: records_v2 for a split tenant" | Over the 5 s limit of a case (5,010 ms). An existing case in a file I added a case to; I did not change this one. | 19 of 19 green, unchanged; this case takes 3,164 ms |

Changed for attack 8: the exact list grows from three to four tables, both tenants get a proposal so that the copy of a row to B is really tried on the new table, and two assertions are added (A's session changes none of B's proposals, and does change its own). Nothing was loosened. The title now says "four tables".

I read the last two as effects of load, because both pass alone; that is not proven.

## Other lines

Verify: exit 124 after 2700 s, cut by the limit.

Rule 14: not searched, because tenant tables and their rights are specific to this platform. Reused: the checks and guards of 4300/4301 as the pattern, `tenant_fn.protect`, the helpers of `packages/db/test/contract/support.ts` and of the TAB1 table test.

Settled details:
- `asked_at` is null exactly in `due`.
- Requests and tokens may not be below 0 either, like the cost.
- `codes` is checked by its text form, which also refuses a missing, empty or nested element. The one word it refuses beyond the brief's pattern is the code `null`.
- `erp_admin` may delete any row of `platform.experiment_proposals`; "only `due`, never asked" is left to the code (`dropDue`, TAB4S02b), because later tests empty the table.
- `forecast`, `amounts` and `model` have no check of shape or length; the brief names none.

For later steps:
- Drizzle: `experimentProposals`, `experimentAiUse`, `experimentAiSettings` in `packages/db/src/schema/platform.ts`; `experimentProposals` in `schema/tenant.ts`. The bigint columns are read as numbers. In SQL the column `on` needs quotes.
- Unique rules by name, for `on conflict` or a caught 23505: `experiment_proposals_unanswered_idx` (partial), `experiment_proposals_sha256_key`, `experiment_proposals_test_idx` (partial).
- TAB4S05b: no app role may delete from `tenant.experiment_proposals`, so a tenant's `due` row cannot be dropped as the platform's can.
- A change of state has to clear `holder` and `lease_until` when it leaves `asking`, `waits_since` when it leaves `waits` and `enter_after` when it leaves `written`, in the same update.
- `packages/db/test/experiment-homes.ts` holds the shared helpers for table tests in both homes. The row factory is `tenantRows.experiment_proposals`.
- Merges of TAB2 and TAB3: each adds tables to the same exact lists. Add the numbers up in `tenant-tables.test.ts` (here 65 and 63 `keep`), in `EXPERIMENT_TABLE_RIGHTS` of `experiments-functions.test.ts` and in the attack 8 case above.

Findings:
- `autobuild/steps/tab4-checks.mjs`, `verify-run`: the limit of 2,700 s is too low for these containers, and `kill(-pid)` does not end vitest, which runs in another process group.
- `packages/db/test/migrate/migrate.test.ts`, "builds an index concurrently while a second runner waits", failed once in my first run of the gate's test command and passed in the two whole runs of it after that and in the cut run. I did not find the cause; `autobuild/reports/keeper-repairs-1b.review.md` names it as flaky too.
- The split-tenant case of `export-delete.test.ts` has little room: 3.2 s alone for a limit of 5 s.

Frozen: none. No file under `packages/*/test/contract` or `docs/contracts` changed.

Existing tests changed (exact lists grew by the new tables, nothing was loosened): `packages/db/test/tenant-tables.test.ts`, `packages/db/test/experiments-functions.test.ts`, `packages/db/test/client-role.extras.json`, `packages/server/test/isolation/experiments.test.ts`.

Deviations:
- The helpers of `packages/db/test/experiments-tables.test.ts` that the new test needs moved into `packages/db/test/experiment-homes.ts`, outside "Owns", instead of being copied. The cases of that file check what they did before.
- `packages/db/test/experiments-functions.test.ts` and `packages/server/test/isolation/experiments.test.ts` are not named in the brief; their exact lists of tables required the change.
- `restore/outside.ts` and `lifecycle/delete.ts` are unchanged: the platform tables name no tenant, and the purge finds the tenant table in the catalog.

Skipped: none that needs an account or a key.
