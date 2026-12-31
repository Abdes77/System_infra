STATUS: DONE

# TIMPL1S05: Leaving and restoring

Verify: exit 0
Verify time: 1686 s
Attack cases changed: none

## What was built

`packages/server-admin/test/intake-profiles/leaving.test.ts`, 6 cases (3 `deleting:`, 2 `restoring:`, 1 `case 25:`). No product code changed. Both lines of S03 were there. Offers are sent with `platform_api.intake_profile_offer` as `erp_client`, profiles are published through `staff.intakeProfiles.publish`, and the file removes its profiles by id. The restores are real runs and dry runs of the engine on the fake source. Before each real run a record is written and checked to be gone afterwards, so the run is known to have put the tenant back.

## Done when

- **`leaving.test.ts` passes with every title of the table, and fails without each line.**
  `node autobuild/steps/timpl1-checks.mjs cases passed packages/server-admin/test/intake-profiles/leaving.test.ts 'deleting:#3' 'restoring:#2' 'case 25:'`: `6 cases passed`, `timpl1 cases ok`.
  - Without the `delete from platform.intake_profile_offers` statement in `delete.ts`: 2 failed, 4 passed. Failed: `deleting: a workspace takes its offers with it and leaves those of another` and `deleting: after it, the other workspace can still take the profile back`, both with the foreign key `intake_profile_offers_tenant_id_fkey`. The third `deleting:` case (no offer) passes, as it should.
  - Without the `platform.intake_profile_offers` entry in `restore/outside.ts`: 3 failed, 3 passed. Failed: `restoring: to a point before the offers were made changes no offer and no profile`, `restoring: a dry run changes no offer and no profile`, `case 25: a restore to a point where the offer stood does not bring the withdrawn text back`.
  - Both lines were put back; `git status` shows no change to either file.
- **`pnpm test packages/server-admin/test/export-delete packages/server-admin/test/restore` passes.** `Test Files 15 passed (15)`, `Tests 144 passed (144)`.
- **`Attack cases changed:` is above; the decision is written; typecheck, lint, check pass; `Verify: exit 0`.**
  - `grep '^- TIMPL1S05: ' docs/DECISIONS.md`: two lines.
  - `node autobuild/steps/timpl1-checks.mjs static`: `pnpm typecheck ok`, `pnpm lint ok`, `pnpm check ok`, `timpl1 static ok`.
  - `timpl1-checks.mjs kept TIMPL1S02 ...`: `timpl1 kept ok`.
  - Full `pnpm verify`: `verify: ok in 1686.2 s`, `exit 0`; 1,608 test files passed (26 skipped by the suite's own settings), 64,515 tests passed, 0 failed. Log `.tmp/timpl1/TIMPL1S05.log`, JSON `.tmp/timpl1/TIMPL1S05-verify.json`.

Deviations:
- The `restoring:` and `case 25:` cases also assert that `RESTORE_OUTSIDE` declares `keep` for the offers. The restore engine does not read that list, so the byte comparison alone would still pass with the line taken out, and the brief wants a failure without it. Recorded in `docs/DECISIONS.md`.

Verify notes: none; neither of the two known unsteady tests failed. The first run of `pnpm check` failed in `imports` because the dependency-cruiser parser cannot read `for (const of of ...)`; the variable in the new file was renamed, before the full run.

Skipped: none; the step needs no account.

Rule 14 (existing code): no search; tests of the platform's own isolation, deletion and restore only. Rule 16: no screen. Frozen files changed: none. Nothing under `packages/intake` was touched.
