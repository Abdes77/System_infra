STATUS: DONE

# TIMPL1S04: Staff permission and procedures

Verify: exit 0
Verify time: 1704.8 s
Verify notes: this is the second full run. The first (1799.4 s, exit 1, kept as `.tmp/timpl1/TIMPL1S04-run1.log`) had one failure of 64,557 tests, outside this step: `packages/server/test/isolation/cross-cutting.test.ts`, "the preview parameter in production mode does not move a request to B", line 122 (outside production, `branding.get` moved to B gave `logoUrl: null`, B's own answer gave its logo). The file alone then passed, 23 of 23, and the second full run passed with no code changed in between. The cause was not looked for. It is not on the list of known unstable files.
KIMP54 publish: 5,000 wrong bodies (seed 40, all 42 kinds) refused by `checkPublish`, the function `publish` calls, each for its format; 40 bodies, one of every kind the table can hold, refused by `staff.intakeProfiles.publish` itself. The other two kinds (`too_many_bytes`, `not_an_object`) are refused by the table, which the test shows.
Lock order: 1. `platform.intake_profiles_lock()`, the first statement of the transaction of `publish`, `reject`, `rename` and `retire`; 2. the offer `for update`; 3. the profile `for update`. Every state is read in a statement after the lock. It is the order of `intake_profile_withdraw` (S03). The shape of the input and the name are checked before the lock.
Attack cases changed: none

## Done when

- **`pnpm test packages/server-admin packages/api-contract-admin` passes, cases 20, 24, 37 and the races included; the pinned lists and the catalog tests pass.**
  113 files passed, 2 skipped by the suite's own settings; 1,327 tests passed, 7 skipped. `cases passed .../attack.test.ts 'case 20:#5' 'case 24:#3' 'case 37:#4' 'race:#4'`: 22 cases passed. `cases passed .../procedures.test.ts 'case 38:#3' 'unreadable:'`: 25 cases passed. `pnpm test` of `staff-roles`, `tools/seed/platform`, `packages/i18n` and `staff-catalog`: 4 files, 69 tests passed.
- **Both `KIMP54:` titles pass and the counts are in the report.**
  `cases passed .../publish-check.test.ts 'KIMP54:#2'`: 10 cases passed; counts above.
- **The dependency check passes unedited.**
  `timpl1-checks.mjs static`: typecheck, lint and check ok. `.dependency-cruiser.cjs` has no change.
- **The report has `Lock order:` and `Attack cases changed:`; the decisions are written; `Verify: exit 0`.**
  Above; 10 lines `- TIMPL1S04:` in `docs/DECISIONS.md`. The log ends with `exit 0`; its JSON has 1,607 files passed, 26 skipped, 64,509 tests passed, 48 skipped, none failed. `kept TIMPL1S02 ...`: ok. `verify TIMPL1S04` was run before this report existed and complained only of the missing report line.

## What was built

- Permission `intake.profiles` (`owner` by definition, `support` not), with its catalog text and the pinned lists.
- `packages/api-contract-admin/src/intake-profiles.ts`: the eight procedures; strict inputs for the four that change something.
- `packages/server-admin/src/intake/publish-check.ts`: the pure check; `packages/server-admin/src/procedures/intake-profiles.ts`: the handlers; the audit entries in `audit.ts`.
- Tests: `procedures.test.ts` and `publish-check.test.ts` in `packages/server-admin/test/intake-profiles/`.

The step was stopped in the middle of its first full verify and continued in a fresh container. Nothing had to be redone except that run; the unfinished work was in HEAD. The tree now holds the merge of TIMPK too, and all figures above are from after it.

Deviations:
- With `replace: true` the profile also gets the `name` of the call, checked like any other. The brief only says that the name is ignored without `replace`.
- A name is also refused for U+2028 and U+2029: they are line breaks, but not in `\p{C}`.
- `rename` works on a retired and a withdrawn profile too, because a workspace can still read the name beside its withdrawn offer.
- `offer` shows at most 20 `profiles`: it asks `platform_api.intake_profiles_by_signature`, what a workspace would be answered.
- The number `unfamiliar` of a row counts the joined list, hidden ones included. A remembered withdrawal is `NOT_FOUND` by its id.

Known: when an offer joins without `replace`, the ignored `name` is not checked, and the staff audit keeps it as the staff member typed it, like every input.

Skipped: none; the step needs no account.

Rule 14 (existing code): no search; platform permissions, audit and glue only. The format, `headerIssue` and `unfamiliarHeaders` of S01, and the signature function of S03, are reused.

Rule 16, for `autobuild/UI_DEFERRED.md`: TIMPL1, TIMPL1S04, a staff screen to review offers (columns, unfamiliar headers to confirm one by one, hidden count, matching profiles; publish, join, replace, reject) and to list, rename and retire profiles; it calls the eight `staff.intakeProfiles.*`.

Frozen files changed: none.
