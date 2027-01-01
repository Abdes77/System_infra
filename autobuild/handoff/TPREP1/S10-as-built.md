# TPREP1S10 as built (1 January 2027): what is left, and what its report needs

The code is final and lies on the branch in the commit "TPREP1S10: work in progress". It is NOT verified as a whole: the full verify was stopped after prune, typecheck, lint, check and test-1 of run 1 (all exit 0), because of the pause. Count it as no verify at all and run it again.

## Left to do
1. The full verify: `node autobuild/steps/tprep1-checks.mjs verify TPREP1S10`, then `wait TPREP1S10` until it no longer exits 3.
2. The count baseline: `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/TPREP1S10-verify.json`, then `--write` with the same two files. It also takes in the four race tests of S09's review.
3. `autobuild/reports/TPREP1S10.md`, from what stands below. Then gate and review as always.

## Changed in the draft
- Its product code is unchanged.
- `packages/server/test/privacy/erasers.test.ts`: the case without a key runs twice, with no key and with a malformed `TENANT_SECRETS_KEYS`; each erases a full locked checklist and sees `not_kept` in the audit row.
- `packages/server-admin/test/restore/preparation-erasures.test.ts`: the draft expected a third `checklist.erased`, for the checklist erased before the capture. That event is written after the restore point, so the swap rightly sets it aside. Now exactly the two events of the hook.

## Proof so far
- Red run: first run of the new tests, 1 failed, 58 passed: `preparation-erasures.test.ts > a restore to before an erasure > delivers checklist.erased for what the hook erased` (the wrong expectation above, corrected).
- Wide run, 938 s, exit 0: 274 files, 9,677 passed, 1 skipped; typecheck, lint, check exit 0. Every path of the brief, all of `packages/server-admin/test/restore` and `packages/server/test/isolation`, `packages/server/test/{api-keys,jobs,assistant,health,personal}`, `packages/server-admin/test/{lifecycle,logs,totals-lifecycle.test.ts}`, `tools/tenant-restore/test`, `apps/admin/test`.
- Second run, exit 0: `packages/records/test`, `tools/rehearse`, `packages/db/test/restore`, `packages/server-admin/test/report`: 156 files and 4,557 tests passed (1 file, 4 tests skipped).
- 11 faults put in one at a time and taken out again, each turned a test red: no minute's margin, point ignored, time cut to milliseconds, kind ignored, no `at` in the detail, hook doing nothing, malformed key throwing, the secret box's own `info`, only the first key tried, `not_kept` reported as 0, an address in the audit row.

## Decisions
- `erasuresSince(tx, kind, point)` in `packages/server/src/checklists/restore.ts` reads the rows; S10b uses it for `address`.
- `at` is carried as text with microseconds: a `Date` would add a second row.
- Audit reason of the hook `restored`, nobody as actor, the run's id as request id; the eraser `checklists` gives `person_erased`.
- `eraseWithAll` writes one audit row `person.erase` (ids, a count per eraser, `addresses` as a number or `not_kept`), no event. Blank addresses are left out, one given twice in a call counts once.
- The hash: `info` `erased-address:<tenant id>`, the salt of `secret-box.ts`. A malformed key ring counts as missing; an empty tenant id or address is a `TypeError`, only when there is a key.
- `privacy/erasers.ts` is not exported from the server's `index.ts`; `at` stays out of `reportSwap`.

## Deviations
- Six existing tests that pin the list of hooks were extended by `preparation.erasures`, none renamed or weakened: `packages/server-admin/test/restore/{imports,swap,voice,knowledge-replay}.test.ts`, `packages/server-admin/test/totals-lifecycle.test.ts`, `tools/tenant-restore/test/cli.test.ts` (its title still names two hooks).
- `docs/ARCHITECTURE.md` lacks the new entry of `REPLAY_REQUIRED` (S16).
- Rule 14: no search made; `node:crypto` and `parseKeyRing`, no new dependency, no copied file. No screen, procedure, table or job.
