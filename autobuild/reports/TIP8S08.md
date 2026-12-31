STATUS: BLOCKED

# TIP8S08: One plan for all changes of pins

The step's own work is complete and its own tests pass. It is blocked by one "Done when" item: `pnpm verify` ends with exit 1, on a test that is red without this step and whose repair lies in a folder this step may not change.

## What blocks

`apps/admin/test/wave.test.tsx`, `has words for every kind of issue of a configuration`, fails in the whole run and alone, each time. It asks for a text under `wave.issue.<code>` in the staff catalog for every entry of `CONFIG_ISSUE_CODES`. Eight codes have none: `invalid_order`, `two_bases`, `already_pinned`, `not_a_pack`, `pin_removed`, `older_version`, `layer_has_data`, `requires`.

- The codes came with TIP8S01 (13d2edf7c5) and are not in `main`. The test came with `main` (TUI19, 341e416329). They met in the merge c84cb16999, so each side was green by itself.
- This step changed neither: `git diff HEAD -- apps packages/i18n packages/config/src/contract.ts` is empty. I did not run the test on a clean `HEAD`; that it is red there follows from these unchanged files, since it reads nothing else that this step touches.
- The repair is eight texts in `packages/i18n/locales/en.json`, beside `wave.issue.too_many_formulas` (line 4536), and the same in `ar-XB.json`. `packages/i18n` and `apps/admin` are both under `protect` of this step, so nothing was changed there. The test is right and was not touched.

A proposal for the texts:

| Code | Text |
| --- | --- |
| `invalid_order` | The layers are not in the right order. |
| `two_bases` | There is more than one base. |
| `already_pinned` | The customer already has this layer. |
| `not_a_pack` | Only a pack can be made the active one. |
| `pin_removed` | A layer the customer has would be taken away. |
| `older_version` | A layer would go back to an older version. |
| `layer_has_data` | A layer that would go still holds data. |
| `requires` | A module needs another module that is missing or too old. |

Once they are there, this step needs a new whole verify and no other work that I know of.

## Whole verify

| Run | Result | Red |
| --- | --- | --- |
| 1 | exit 1, 4463 s | `apps/admin/test/wave.test.tsx`, 1 test; 173859 passed, 92 skipped |

`pnpm lint` and `pnpm check` passed in it; it stopped at `pnpm test`, so whatever `verify` does after the tests did not run. `portal-users.test.ts` was not red. There was no second run: the file fails alone too, and the brief ends the step there. The log is kept as `.tmp/tip8s08-verify-run1.log`.

## Built

- `pinsAfter` in `packages/config/src/pins.ts`.
- `planLayers` in `packages/config/src/diff.ts`, with `added`, `requires` and `widened`; `planUpgrade` is the case of one layer.
- `packages/config/src/widened-roles.ts`: the roles that give more.
- `pinsAfter` and `planLayers` are exported from `@erp/config`.

## Done when

1. **Both frozen suites pass unchanged, and `upgrade.test.ts` and `apply-upgrade.test.ts` with no line changed: yes.** The vitest command of the gate: `2381 tests passed, every label counted`, exit 0 (`pins:` 16, `plan:` 17, `one layer:` 1, `whole plan:` 9, `patch on a module:` 3 are the minimums). `upgrade.test.ts` 33 of 33, `apply-upgrade.test.ts` 8 of 8; no diff in either, nor in `pins-cases.ts` and `plan-cases.ts`.
2. **The rows of 10.2 stand in the code once: yes**, in `compareStacks` (`packages/config/src/diff.ts`, line 281). The whole body of the former `planUpgrade` moved there; `planUpgrade` (line 421) and `planLayers` (line 513) each call it once. What went is the comparison by the one template (`before` and `after` of `pinned.doc` and `target.doc`, and the helper `live`), and `target.templateId` as the layer of an adopted entry.
3. **`packages/config` passes as a whole: yes**, in the run of point 1 and in the whole verify. After that run of point 1 one line of `test/layers/plan.test.ts` changed (the samples are composed once, not in every run); the file was run again, 15 of 15, and the whole verify came after it.
4. **`pnpm verify` exits 0: NO.** See "What blocks".

Also run: `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side: 0, 0, 0. `node tools/checks/frozen.mjs`: `frozen ok: 61 frozen files match the manifest`.

The slowest test is `one layer:`, 730 to 830 ms alone (1340 ms beside the others).

**Beyond the tests:** the former `planUpgrade` of `HEAD` and the new one were compared once with `toStrictEqual` over 7410 upgrades (every pair of versions and documents of `upgrade-cases.json`, with and without a second layer, drafts and choices, and generated patches of every kind): no difference. That script was removed. On the `crm` template (165 objects) `planUpgrade` took 8 ms and `planLayers` 17 ms.

Frozen files changed: `packages/config/test/contract/layers/pins.test.ts` (hands over `pinsAfter` too) and `packages/config/test/contract/layers/plan.test.ts` (new). Record lines are in `docs/DECISIONS.md`; the review they name, `autobuild/reports/TIP8S08.review.md`, does not exist yet.

Rule 14: nothing generic, no search.

Deviations:
- The case for TIP8-F05-1 uses a pack's field and a role's rule for the type that the new version of a module brings, not "a page of a pack with `when`". By clause 3.7 a pack has no manifest, so no `when`, and `when` names modules, never types.
- Outside "Owns": the new `packages/config/src/widened-roles.ts`; the word `export` before `changedConditions` in `packages/config/src/delegation-check.ts`; `tools/contract-frozen.json`, written by `pnpm contract:record`.
- `planLayers` gives the `message` of an issue; `planUpgrade` gives path and code alone, as it always did. The `one layer:` property therefore compares issues by path and code, and leaves out `requires`, which only a plan of layers has.
- `planUpgrade` now compares what is live in the whole stack, as 10.2 says. That differs from before only when one id stands in two layers, which 3.4 forbids.
- A condition that got narrower in a way `covers` cannot show (one more part in an `and`, one link fewer) counts as widened: "when it cannot be decided, it is widened".

Skipped: none.

For the chain session:
- TIP8-F08-1 (blocks this step): the eight missing texts above. `apps/admin/test/wave.test.tsx` is red in every whole run of this branch until they are there, whichever step runs it.
- TIP8-F08-2: `docs/contracts/configuration.md` 10.1 does not say what `planLayers` does with an empty list of targets, or with a first target whose layer is not in `next`. It throws `targets`/`invalid_shape` and `targets[0]`/`not_pinned`.
