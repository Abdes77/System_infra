STATUS: DONE

Verify: github

## Done when

1. `node autobuild/steps/timpc-checks.mjs tests packages/server/test/intake/setup-ops.test.ts 22 'ready:>=2' 'nothing:' 'rights:>=7' 'draft:>=3' 'half applied:' 'not_ready:' 'keys:' 'changes nothing:'`:
   `22 tests passed`, `timpc-checks tests ok`, exit 0. The `ready:`, `half applied:` and `keys:` tests go through the real `builder.draftApply` and `builder.publish`.
2. `node autobuild/steps/timpc-checks.mjs cases 53 54 55 57 58`: `timpc-checks cases ok`, exit 0. `mounted propose save ops`: `mounted ok`.
3. The five files of the brief (isolation `intake` and `procedures-valid`, assistant `parity`, billing-stage `matrix`, the contract): exit 0, `Test Files 5 passed (5)`, `Tests 341 passed (341)`.
4. `node autobuild/steps/timpc-checks.mjs static`, once in this attempt, last: typecheck, lint and check exit 0, `timpc-checks static ok`.

## Attempt 2

The gate counted 20 tests, 6 of them `rights:`; it wants 22 and 7. Two behaviours of the brief had no test in this file, and got one each. The code of attempt 1 was read against the brief and is unchanged.
- `rights: a missing feature is named for an item with a problem too, and the problem is not told`: `builder` and `builder.theme`, alone and together with grants (D34).
- `rights: the draft is read only for a person who has them, and only when there are operations`: counts the readings of the draft for `not_allowed`, `not_ready`, `nothing` (0 each) and `ready` (1).

Checks taken out one at a time, a test of this file seen to fail each time, and put back (the file compared equal afterwards): the two features and all needs worked out from the items, the
draft read before the rights, the preview, the lacking features, the lacking grants, `updatedBy`, the first part, `already_settled`, the plan's version, the revision, the room, the room not below
0, the hidden target, the version of the draft, the second reading, the telling of problems.

## What was built

- `packages/server/src/intake/setup.ts`: `opsOf` with `needsOfItems`, `lacking`, `isFirstPart`, `blockedBy`, `currentSetup`. The handler in `procedures/intake/setup.ts`.
- `packages/api-contract/src/contract/intake/setup.ts`: `ops` with `draftOpSchema` of `schemas/config.ts`, and what the client does with the answer.
- The assistant's rule, the isolation input, the billing matrix (a read), `BUILT`, the row in `docs/ARCHITECTURE.md`, five lines in `docs/DECISIONS.md`.

Rule 14: nothing generic or standard is implemented, so no search was made. Used what is there: `setupOps`, `getDraft`, `materialize`, `configLimitsOf`, `readOnlyPreview`, `draftOpSchema`. No
dependency added, no file copied.

Deviations:
- A person who may not open the builder is told the problems of the view, not those of the whole configuration: a target hidden from them reads as a deleted one. Who may open it gets those of
  `setupOps`, as case 53 needs.
- A set-up with a problem that only maps or leaves out needs no right, so its problem is told without the builder too, as `intake.setup.get` does.
- `own` needs one first part of the operations for the whole draft, not one for each object: an operation left out in the middle makes it `own: false`.
- A workspace over its limit has room 0, not less.
- A read-only preview is `not_allowed` for every set-up, also one that needs nothing; both lists of `missing` can then be empty.

Skipped: none. The whole `pnpm verify` is GitHub's run, as the brief says.
