STATUS: DONE

Second attempt. New in it: migrations 4332 and 4333, the same two checks in both drizzle schemas, the test cases for them, two lines in docs/DECISIONS.md, and full verifies that ran to their end.

Verify: exit 0 in 3499 s

It was the second full run on this code. The first ended with exit 1 after 3,771 s, with one red test; see "The red full run" below. Both runs saw the same code (tree `b9fde8aebb6587119f9e23403542f7b53e6dfd54`), and no code changed between or after them.

## Done when

- **`pnpm db:migrate`, then `--target test` and `--target split`; a second run changes nothing: holds.** The first run applied 4332 and 4333. Two later runs: exit 0, `migrate: ok, 0 file(s) applied` for each of the three targets.
- **The new test proves every check and unique rule, and two written at once: holds.** `packages/db/test/experiment-proposals-tables.test.ts`, green in the gate's test command and in the full verify. It reads the checks from the catalog, so a check without a case fails; each bad value breaks only its own check, and each rule also has values that are taken. Of two rows written at once the second is seen waiting for the first, then refused by `experiment_proposals_unanswered_idx`. Everything is rolled back but the winner of the pair; the platform's winner is removed by its id and never read.
- **The second try's changes: hold.** `experiment_proposals_version_check` refuses each of `written`, `too_few`, `waits`, `started` and `declined` without a hash, without versions and without either; `due`, `asking` and `refused` are taken without both. `experiment_proposals_codes_len` refuses a list of 4,097 octets and takes one of 4,096 and one of 42 codes. In the pairs of unanswered states each row has a hash of its own.
- **`TAB4 attack 3: …`: holds.** One case per platform table (eight statements each, all refused with 42501); no function of `platform` or `platform_api` names one of the three tables; a tenant's row is not seen, changed, moved or deleted by another tenant in either app role.
- **Deleting a tenant leaves none of its proposals, and `RESTORE_OUTSIDE` has none of the three: holds.** A case in `export-delete.test.ts` (exported, then gone; B's rows unchanged) and one in `restore/outside.test.ts`, by the columns.
- **`node autobuild/steps/tab4-checks.mjs tests --attacks '3' packages/db/test packages/server-admin/test/restore packages/server-admin/test/export-delete`: holds.** `4317 tests passed, with every story, attack and count asked for`. This was the second run; the first had one red case, see "Findings".
- **`pnpm check:migrations`, `pnpm check:frozen`: hold.** `migrations ok: 203 migration files`; `frozen ok: 54 frozen files match the manifest`.
- **docs/DECISIONS.md: holds.** Eight lines of this step under `## Final build, track TAB4`, with the table of a tenant's own and the 50 dollars; the `names` command passes.
- **The three phases: hold.** typecheck, lint and check each `verify: ok`, exit 0.
- **One full `pnpm verify`: holds.** `VERIFY-END exit 0 in 3499 s`: 2,403 test files, 96,954 tests passed, 63 skipped, 0 failed (`autobuild/reports/TAB4S02a.verify.json`).

## The red full run

Started 02:38 UTC, exit 1 in 3,771 s: 96,953 passed, 1 failed, 63 skipped. The red one was `packages/server/test/inbox/ai/kpi.test.ts:215`, KINB9: `KINB9 over its target: expected 8235.079163000002 to be less than or equal to 8000`.

It is a time measurement, not a comparison of ids or times. This step does not touch the test or the code it measures, and I changed nothing for it.

| Run of that file | p95 (at most 8,000 ms) | Result |
| --- | --- | --- |
| Full run of attempt 1 | 8,230 ms | red |
| First full run of attempt 2 | 8,235 ms | red |
| Alone, 4 times | 7,435 ms in the one run whose value I kept | green |
| Second full run of attempt 2 | 7,720 ms | green |

Order 453 says the same of it: its p95 line is not reliably green on a busy machine. It can turn the next full run red again.

## Other lines

Rule 14: not searched, because tenant tables and their rights are specific to this platform. Reused: the checks and guards of 4300/4301 as the pattern (`experiments_waived_len` for the bound of the codes), `tenant_fn.protect`, the helpers of `packages/db/test/contract/support.ts` and of the TAB1 table test.

Settled details:
- `asked_at` is null exactly in `due`.
- Requests and tokens may not be below 0 either, like the cost.
- `codes` is checked by its text form, which also refuses a missing, empty or nested element. The one word it refuses beyond the brief's pattern is the code `null`.
- `erp_admin` may delete any row of `platform.experiment_proposals`; "only `due`, never asked" is left to the code (`dropDue`, TAB4S02b), because later tests empty the table.
- `forecast`, `amounts` and `model` have no check of shape or length; the brief names none.

For later steps:
- A proposal needs its `sha256` and its `versions` in the same update that takes it to `written` or any later state but `refused`.
- `codes` holds at most 4,096 octets as PostgreSQL writes the list, about 50 codes of the greatest length; there is no limit on their number.
- Drizzle: `experimentProposals`, `experimentAiUse`, `experimentAiSettings` in `packages/db/src/schema/platform.ts`; `experimentProposals` in `schema/tenant.ts`. The bigint columns are read as numbers. In SQL the column `on` needs quotes.
- Unique rules by name, for `on conflict` or a caught 23505: `experiment_proposals_unanswered_idx` (partial), `experiment_proposals_sha256_key`, `experiment_proposals_test_idx` (partial).
- TAB4S05b: no app role may delete from `tenant.experiment_proposals`, so a tenant's `due` row cannot be dropped as the platform's can.
- A change of state has to clear `holder` and `lease_until` when it leaves `asking`, `waits_since` when it leaves `waits` and `enter_after` when it leaves `written`, in the same update.
- `packages/db/test/experiment-homes.ts` holds the shared helpers for table tests in both homes. The row factory is `tenantRows.experiment_proposals`.
- Merges of TAB2 and TAB3: each adds tables to the same exact lists. Add the numbers up in `tenant-tables.test.ts` (here 65 and 63 `keep`), in `EXPERIMENT_TABLE_RIGHTS` of `experiments-functions.test.ts` and in the case "TAB1 attack 8 … four tables" of `packages/server/test/isolation/experiments.test.ts`.

Findings:
- `packages/server-admin/test/restore/import-schedules.test.ts`, "A10 an active schedule whose job is gone is armed once…", failed once, in my first run of the gate's test command (about 02:27 to 02:31 UTC). It passed three times alone, in the second whole run of that command and in the full verify that ended with exit 0. Likely cause, not proven: its schedule fires daily at 02:30 UTC by the real clock, and that run crossed 02:30. The failure message was not kept. Not changed.
- `packages/server/test/inbox/ai/kpi.test.ts`, KINB9: see "The red full run".
- `packages/server-admin/test/export-delete/export-delete.test.ts`, "archives the record table of the tenant's layout only: records_v2 for a split tenant", has little room: 4,823 ms in the green full verify for a limit of 5,000 ms, and red at 5,010 ms in attempt 1. Not changed; order 598 names a repair of the keeper, 77dcf59d1.
- `packages/db/test/migrate/migrate.test.ts`, "builds an index concurrently while a second runner waits", failed once in attempt 1 and not since. I did not find the cause; `autobuild/reports/keeper-repairs-1b.review.md` names it as flaky too.

Frozen: none. No file under `packages/*/test/contract` or `docs/contracts` changed.

Existing tests changed:
- Exact lists that grew by the new tables, nothing loosened: `packages/db/test/tenant-tables.test.ts`, `packages/db/test/experiments-functions.test.ts`, `packages/db/test/client-role.extras.json`, `packages/server/test/isolation/experiments.test.ts` (its attack 8 case also got two more assertions).
- `packages/db/test/experiments-tables.test.ts`: helpers moved out, see "Deviations".

Deviations:
- The helpers of `packages/db/test/experiments-tables.test.ts` that the new test needs moved into `packages/db/test/experiment-homes.ts`, outside "Owns", instead of being copied. The cases of that file check what they did before.
- `packages/db/test/experiments-functions.test.ts` and `packages/server/test/isolation/experiments.test.ts` are not named in the brief; their exact lists of tables required the change.
- `restore/outside.ts` and `lifecycle/delete.ts` are unchanged: the platform tables name no tenant, and the purge finds the tenant table in the catalog.
- The last two commands of the gate, `verified` and `report`, read this report, so they were not run: writing it is the last action.

Skipped: none that needs an account or a key.
