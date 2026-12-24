# TS6D: hand-over at the pause of 24 December 2026, 08:15 UTC

Branch `claude/final-build-ts6d`. Paused with `ab.mjs pause` until Tuesday 29 December, 16:00 UTC, or until the
board gives the track to another chain. Whoever goes on: `node autobuild/ab.mjs takeover` (another session) or
`resume` (this one), then `start`. The rules: `autobuild/CHAIN.md`, "A track session, step by step".

## State

- 17 of 35 steps are done, reviewed and pushed, the last one TS6DS07c. **Nothing is unreviewed, nothing is half
  built**, no patch is waiting. The last full `pnpm verify` exited 0 (review of TS6DS07c, 2,090 s).
- Next: **TS6DS07d** (abort and cleaning; opus, high), not started. Its brief holds the points of the steps before.
- Then: 07e, 09, 08b, 10b, 10c, 10d, 11a, 11b, 11c, 11d, 12, 13a, 13b, 13c, 14, 15, 16 (order: `plan.json`).

## To do between steps

- **Merge main.** It was cc4631227 at the pause and is not merged here (last merge: b97228fc, and T11F b230194b2).
  T11F is closed as pull request 180, head aefcedae7, and was not in main at 08:15 UTC. Merge main once T11F is in
  it, best before TS6DS11b (both change `lifecycle/delete.ts`), at the latest before the review gate of TS6DS14:
  `frozen.mjs --reviewed` needs `autobuild/archive/T11F/reports/T11FS01.review.md`. After it one full verify and an
  independent look at the merge. Keep our own `plan.json`, `state.json`, `SPEC.md`, `steps/`, `reports/`.
- In that merge: `movedAway` in `packages/db/src/generated/apply.ts` and its cases stay (TS6B touches the file);
  in `packages/server-admin/src/lifecycle/branch.ts` both sides stay.
- **Fable reviews** still to come: TS6DS10b, 10c, 11a, 14. Read the usage before the last gate of the step before
  each (08b, 10b, 10d, 13c): at 70 % or more the review goes to opus and a line into `autobuild/FABLE_OWED.md`.

## Traps

- Edit a brief or the plan only while paused with no step issued: `pause` before the review gate of the step
  before, then gate, edit, `validate`, `replan`, `resume`, `start`. After `next` it counts against the builder.
- Tests only as `pnpm test <path>` from the root; in a package folder they leave files that break lint.
- A verify that runs across midnight UTC can fail in `packages/db/test/registry/sealed-path.test.ts` 5b.
- Failed once in a full run, green alone, not repaired: `restore/swap.test.ts:676`, `plans/billing-policies.test.ts`
  (lines for both are in the brief of TS6DS16), `records/test/index-plan.test.ts` (seeding over 30 s).
- Red only on `tools/kpi/test/kpi.test.ts`: cherry-pick 43b7ef9c69dd107545e998d27e6c803ab162d694 from
  `claude/final-build-tvsp2-b-a`.
- The acceptance suites stand at 12,585 of 12,600 s and 16,195 of 16,200 s: TS6DS13c must free room.
- After the integrate steps (08b, 11d) read "Plan changes needed" before `next`.

## For the closing

- Four findings for T11F (branch export of a registry-only database, a tenant log row for `exportLink` and
  `archiveLink`, the OPENER and DIRECT guard, a silent `finishArchiveRuns`): TS6DS14 checks whether they arrived;
  what is missing goes into the closing report. The second is repaired on `claude/final-build-ts6b`: not again.
- For TS10B: no type copy while the tenant has an open move. Also the OAuth token that may be lost when a window
  starts, and whatever was not verified (no hosted database was touched).
- "Ready" goes to the chain session with the `Deploy:` line; the pull request lands after T11F.
