STATUS: DONE

# TIMPS1S01 · What exists, the feature key, the limits and the AI setting

Attempt 2. The code of attempt 1 was complete and is unchanged; the report was missing, which is what the gate refused.

## Done when

1. `pnpm test packages/config packages/api-contract packages/i18n packages/server/test/settings-module packages/server/test/intake`
   gave `Test Files 58 passed (58)`, `Tests 1440 passed (1440)`.
   - `packages/config/test/intake-limits.test.ts`: each limit's default, a raised value, zero, negative, a fraction (also NaN,
     infinity, a string, null, inherited keys), a file limit above the default.
   - `packages/server/test/intake/settings.test.ts`: `mayLeave` for all 16 pairs; the setting's default, a tenant's value and a
     refused unknown value through `moduleSettingsFor`; a stored unknown value falls back to the default.
2. `intake.core` is in `FEATURES` and in no plan or seed: a grep for `intake.core` over `packages apps templates tools` finds only
   `packages/config/src/features.ts` and the pinned list in `packages/api-contract/test/contract.test.ts`. The test plans
   (`server/src/testing.ts`, `server/test/billing/support.ts`) leave `intake.*` out.
3. `pnpm settings:docs` left docs/SETTINGS.md unchanged (same sha256 before and after). `node tools/verify.mjs --only typecheck`,
   `--only lint` and `--only check` each exited 0.
4. `Reused:`, `No further npm package:` and `Verify:` are below. `node autobuild/steps/timps1-gate.mjs fences` is ok.

Verify: exit 0 in 1504 s

`pnpm verify`, whole, after the last code change: `Test Files 1404 passed | 26 skipped`, `Tests 50759 passed | 46 skipped`. The
copy is `.tmp/timps1-verify-TIMPS1S01.json`.

Added to verify: 0.2 s

`node autobuild/steps/timps1-gate.mjs verify TIMPS1S01` and both `report` checks of this step printed ok.

Reused:
Each file of the brief's table was checked for the names the table gives. The later steps use these and write nothing of their own beside them.

| Need | What was found |
| --- | --- |
| Upload to the store, size and hash compared | `procedures/files.ts` (`UPLOAD_LINK_SECONDS` 10 minutes, `files`); `adapters/object-store.ts` (`ObjectStore.signUpload`, `stat`, `readRange`, `read`, `write`, `remove`); `files/detect.ts` (`cleanFileName`, `MAX_ATTACHMENT_BYTES` 25 MiB, the same number as `intake.file_bytes`, `detectType`) |
| Malware scan and its waits | `adapters/scan.ts` `scanFile`; `jobs/file-jobs.ts` `scanDelaySeconds`, `SCAN_GIVE_UP_SECONDS` |
| Stored files | `tenant.file_objects` (0305): `kind` has no check constraint; HOWTO "Store a file of a new kind" |
| Quota | `limits/quota.ts` `checkQuota`; `QUOTA_SITES` in `packages/api-contract/src/quota.ts` (S05 adds its line under `storage.bytes`) |
| Work in slices | `limits/bulk.ts` `SLICE_MS` 4000, `BULK_BATCH_ROWS` 1000; `jobs/records-import.ts` `runImport` as the example |
| Jobs, schedules, events | `@erp/jobs` `defineJob`, `defineSchedule`, `onEvent`, `jobEvent`, `jobByName`; `runJobsUntilIdle` of `@erp/jobs/testing` |
| A person's rights inside a job | `notifications/recipient.ts` `recipientAccess` |
| Refusing previews | `procedures/preview-guard.ts` `readOnlyPreview` |
| Store errors to answers | `mapped` of `procedures/records.ts` |
| Which write made a version | `commandIdOf`, exported by `@erp/records` |
| CSV cells and rights to import | `procedures/csv-import.ts` exports `restore`, `neutralise`, `mayImport`, `policyOf`, `visibleFields`, `isComputed`, `lockedFields` |
| Settings | `packages/server/src/settings-module/`, `@erp/settings-registry` (used by this step) |
| The model and its stand-in | `adapters/model.ts` (`askModel`, `runModelSteps`, `setMockFixtures`) |
| Restore | `packages/server-admin/src/restore/replay.ts` `registerRestoreReplay`, `REPLAY_REQUIRED` |
| Finding columns, plans, reading files | `@erp/intake` (TIMPK) and `@erp/intake-files` (TIMPR): not in this tree yet, being built by their tracks (docs/design/part-40.md section 14) |

No further npm package: the track needs none. The table above covers its needs; finding columns, plans and reading files come from
the two intake packages of other tracks. Nothing was searched on npm or GitHub, because this step holds no generic piece.

## Built

- `intake.core` in `packages/config/src/features.ts`.
- `packages/config/src/intake-limits.ts`: `INTAKE_LIMITS`, `IntakeLimits`, `intakeLimitsOf`, exported from `@erp/config`.
- `packages/server/src/intake/settings.ts`: `AI_SENDS`, `AiSends`, `intakeSettings`, `mayLeave`; listed in `MODULE_SETTINGS`;
  catalog namespace `intake` (en, ar-XB); docs/SETTINGS.md regenerated.
- The pinned lists the brief names, and three lines in docs/DECISIONS.md under `## Final build, track TIMPS1`.

## For autobuild/UI_DEFERRED.md

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TIMPS1 | TIMPS1S01 | Settings for an administrator (grant `customize`): choose what an import may send to the AI provider (Nothing, Names, Examples, Whole rows), with the help text | `settings.module.get`, `settings.module.set` (module `intake`, key `ai.sends`) |
| TIMPS1 | TIMPS1S01 | Staff plan tab: list the four intake limits with their defaults so staff can raise them | `overrides.setLimit` (`intake.rows`, `intake.projects`, `intake.file_bytes`, `intake.staged_bytes`) |

## Deviations

- Added `intake` to `NAMESPACES` in `packages/i18n/src/init.ts`, which is not under "Owns": without it the app does not load the
  setting's labels (docs/DECISIONS.md).

## Skipped

- None.
