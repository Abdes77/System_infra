STATUS: DONE

# TIP8S08b: One plan for all changes of pins

Verify: exit 0
Verify time: 4043.9 s

One whole verify, one run: 3815 test files passed and 42 skipped, 174193 tests passed and 92 skipped, no red file. Nothing outside `docs/` and `autobuild/` changed after it.

## Built

The work patch of TIP8S08 was applied, and each hunk was read against this brief and section 10 of the contract. Its code and tests stand as they came. New in this step:

- The eight texts under `wave.issue` in `packages/i18n/locales/en.json`; `ar-XB.json` written by `pnpm i18n:test-language`.
- The two `CONTRACT` lines of the patch had landed in the middle of `docs/DECISIONS.md`, before an older record of `pins.test.ts`, so `frozen.mjs` failed. They stand at the end of the file now, as `docs/HOWTO.md` asks.
- One comment line in `packages/config/src/index.ts` was wrapped, and one line on the words went into `docs/DECISIONS.md`.

From the patch: `pinsAfter` (`packages/config/src/pins.ts`); `planLayers`, with `added`, `requires` and `widened`, and `planUpgrade` as the case of one layer (`packages/config/src/diff.ts`); `packages/config/src/widened-roles.ts`.

## Done when

1. **Both frozen suites pass unchanged, `upgrade.test.ts` and `apply-upgrade.test.ts` with no line changed: yes.** The gate's vitest command: `2413 tests passed, every label counted`, exit 0. `upgrade.test.ts` 33 of 33, `apply-upgrade.test.ts` 8 of 8. `git diff HEAD` is empty for both and for `pins-cases.ts` and `plan-cases.ts`.
2. **The rows of 10.2 stand in the code once: yes**, in `compareStacks` (`packages/config/src/diff.ts`, line 281). `planUpgrade` (line 421) and `planLayers` (line 513) each call it once. The lines that went from `planUpgrade`: the comparison by the one template (`before` and `after` from `pinned.doc` and `target.doc`), the helper `live`, and `target.templateId` as the layer of an adopted entry.
3. **`packages/config`, `packages/i18n` and `apps/admin/test/wave.test.tsx` pass as a whole: yes**, in the run of point 1 (`wave.test.tsx` 20 of 20, with `has words for every kind of issue of a configuration`) and in the whole verify.
4. **`pnpm verify` exits 0: yes.** The last lines of `.tmp/tip8s08b-verify.log`: `verify: ok in 4043.9 s`, `TIP8S08b verify exit 0`.

Also run: `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side: 0, 0, 0. `node tools/checks/frozen.mjs`: `frozen ok: 61 frozen files match the manifest`.

The slowest test of `test/layers/plan.test.ts` took 988 ms, beside the other files of that run.

Beyond the tests: a temporary probe, removed before the verify, called `planLayers` 20 times with circular, unreadable and dangling formulas under a role that hides by tag. It never threw. I did not look at what each plan said. The comparison of the former `planUpgrade` with the new one over 7410 upgrades, told in `autobuild/reports/TIP8S08.md`, was not repeated here; `diff.ts` is as that step left it.

Frozen files changed, by full path: `packages/config/test/contract/layers/pins.test.ts` (hands over `pinsAfter` too) and `packages/config/test/contract/layers/plan.test.ts` (new). Their record lines name `autobuild/reports/TIP8S08b.review.md`, which the reviewer has yet to write.

Rule 14: nothing generic, no search.

Deviations:
- **Words of the texts.** Five of the eight texts have other words than the table, by the brief's own rule to use the group's word: "template" for "layer", since `not_pinned` there reads "The workspace does not use this template." and no text of the catalog says "layer"; "workspace" for "customer" where it is about what is pinned. They read:
  - `invalid_order`: The templates are not in the right order.
  - `already_pinned`: The workspace already uses this template.
  - `pin_removed`: A template the workspace uses would be taken away.
  - `older_version`: A template would go back to an older version.
  - `layer_has_data`: A template that would go still holds data.
  - `two_bases`, `not_a_pack` and `requires` are as in the table.
- The case for TIP8-F05-1 uses a pack's field and a role's rule for the type a module's new version brings, not "a page of a pack with `when`": by clause 3.7 a pack has no manifest, so no `when`, and `when` names modules, never types.
- `planLayers` gives the `message` of an issue; `planUpgrade` gives path and code alone, as before. So `one layer:` compares issues by path and code, and leaves out `requires`, which only a plan of layers has.
- `planUpgrade` compares what is live in the whole stack, as 10.2 says. That differs from before only when one id stands in two layers, which 3.4 forbids.
- A condition that got narrower in a way `covers` cannot show counts as widened: "when it cannot be decided, it is widened".
- Against `docs/design/part-48.md`: `planLayers` takes `targets` as its third argument, as the brief and the contract say; the design's line 327 has none.
- The verify was waited for with the one background command and, beside it, short looks at the last line of the log every 15 s, because a wait in the background ends with the session.

Skipped: none.

For the chain session:
- TIP8-F08-1 of the former report (the eight missing texts) is done with this step.
- TIP8-F08-2: `docs/contracts/configuration.md` 10.1 does not say what `planLayers` does with an empty list of targets, or with a first target whose layer is not in `next`. It throws `targets`/`invalid_shape` and `targets[0]`/`not_pinned`.
