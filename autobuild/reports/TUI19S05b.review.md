# TUI19S05b · Review

Verify: exit 0

The full run after my changes took 1409 s: 1807 test files passed, 27 skipped; 72863 tests passed, 50 skipped. `erp_test` was dropped and rebuilt (`pnpm db:setup`, `pnpm db:migrate`) under `flock /tmp/erp-test.lock` directly before it, and nothing ran beside it. Log: `.tmp/TUI19S05b-review-verify.log`. The build's own line is the `exit 0` form.

## Found and fixed

1. **Two codes the server really writes had no words (minor, behaviour).** When a customer cannot be planned, `refusalCode` in `packages/server-admin/src/fleet/rollouts/plan.ts` stores a conflict's reason, so `stale_base`, or what `fleetErrorCode` gives, whose fallback is `error`. The report showed those bare codes to staff, although SPEC QU19.4 wants the reason in words. `stale_base` can also come back from taking back (S06). Added to `admin.wave.code`, `ar-XB.json` generated with `pnpm i18n:test-language`, both codes added to the test of the codes, one line in `docs/DECISIONS.md`.
2. **The test "an unknown code as it is" could not fail (test, a "Done when" item).** Without the `defaultValue` in `targetReason` the page shows `wave.code.brand_new_code`, which also contains `brand_new_code`, so `toContain` passed. It now holds the exact text and goes red without the guard.
3. **Behaviour without any test (test).** Three tests added, each red when its line is taken out:
   - "Load more" that fails: said at the button, the customers shown stay, no "stale" line, the next click works.
   - An address with a state or wave the server refuses asks for neither; a wave the upgrade does not have stays chosen and can be left.
   - `planning` with nobody looked at yet.

No defect was found in the page's code itself (`page.tsx`, `wave-view.tsx`, `targets-view.tsx`, `words.ts`, `queries.ts`, `control/index.tsx`, the route); I changed none of these files.

## Guards taken out, one at a time, and put back

Each ran against `apps/admin/test/wave.test.tsx`.

- Red with the build's tests: the 5 s reading of the upgrade and of its customers; no reading in a hidden window (both queries); reading the customers again when the state changes; each customer once; no `rollouts` call without `upgrades.run`; no `templates.list` without `templates.read`; `VALIDATION` as not found; both "stale" lines (point 5 of the S02a review); words for an unknown issue; the name of wave 0; an empty `wave=`; the largest wave; an `empty` upgrade with blocked customers.
- Stayed green with the build's tests, red now: the default for an unknown code; the failed "Load more"; the second check of the address; a wave the upgrade lacks; the words for an empty list while planning.
- Still green when taken out, left without a test:
  - `key={rolloutId}`: the queries carry the id themselves.
  - The `more.busy` guard of "Load more": without it the library starts the same page again.
  - The line of left-out customers in `whomTexts`: the same words are used by the list of S05a.

Point 4 of the S02a review (two fast clicks on a `ConfirmDialog`): this page has no dialog.

## What was run

- `pnpm test --project browser apps/admin/test/wave.test.tsx apps/admin/test/waves.test.tsx apps/admin/src/views/shell.test.tsx apps/admin/test/page-data.test.tsx packages/i18n`: 76 passed before my changes, 79 after.
- `node autobuild/steps/tui19-checks.mjs lazy wave`: outside the first load; first load 34 files, 457.8 kB gzip (the same before and after my changes).
- `node autobuild/steps/tui19-checks.mjs views apps/admin/src/routes/waves`: 3 views get everything by props.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok.
- The `fc.assert` grep of the gate note: none in the listed folders.
- Not run: a browser test. The step has none (S10a), so the page has not been seen in a real browser, neither at phone width nor by a scan.

## What was read

- All files of the step, and the brief with SPEC QU19.4, 19.5, 19.13 to 19.20.
- Callers: `waveQuery`, `waveTargetsQuery`, `waveTargetsKey`, `targetReason`, `waveName`, `whomTexts`, `WaveControl`, `Read`, `Stale` and `Cell` are used only in this step's files; `validateWaveSearch` and `TARGET_STATES` by the route and `page.tsx`. The links to the page come from `routes/waves/page.tsx` and `routes/alerts/page.tsx`.
- Server: `procedures/rollouts.ts`, `fleet/rollouts/plan.ts`, parts of `waves.ts`, `control.ts`, `fleet/tick.ts` and `config/upgrade.ts` (which codes and messages are written), `rollouts.*` in `packages/api-contract-admin/src/contract.ts`, `CONFIG_ISSUE_CODES` in `packages/config/src/contract.ts`.
- Pattern: `views/page-parts.tsx`, `routes/alerts/**`, `routes/waves/{page,waves-view}.tsx`, `apps/admin/test/care-support.tsx`.
- The diff also holds commit `3d37e54f1` (dialog, window of a page and switch, right to left), which is not of this step. I read its three class changes and found nothing wrong; I did not run its browser test `e2e/dialog-place.spec.ts`.

No file was copied from elsewhere, and no frozen contract file changed.

## For the chain session

- The console's first load is 457.8 kB gzip by the `lazy` check; `docs/DECISIONS.md` says it may be 457.37 kB. No check holds the number. The step puts only its route and the check of its address there. The line needs a new number or a decision.
- "Try again" of a "stale" line, "Load more" on the last page and "Show every customer" go away after the click and leave the focus on nothing. S02b and S05a do the same, so I did not repair it on this page alone. It belongs in one place, for example before the scans of S10a (QU19.14).
- `erp_isoprobe_t11a_*`: eight leftover databases are on the local cluster; not touched.
- `autobuild/state.json` shows as modified by the orchestrator, not by this review.
