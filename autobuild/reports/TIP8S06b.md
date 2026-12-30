STATUS: DONE

# TIP8S06b: Several pins in the stores

Both stores take up to 40 pins in the order of design D1 and refuse every other list by name. Begun with `git apply autobuild/steps/TIP8S06b.work.patch`; every hunk was read against the brief and the code. Two things were changed after it: the line in `docs/DECISIONS.md` on the six files says what is done now, and `stores.test.ts` uses the shared `emptyBase` instead of a second helper that did the same.

Verify: exit 0
Verify time: 3799 s

That is the second whole run. The first ended with exit 1 (see "Whole verify").

## Built

- `PINS_MAX` 40 in `packages/config/src/contract.ts`; `pinIssues` in the new `packages/config/src/pins.ts`, exported from `@erp/config`.
- `layersToPin` in `tenant-store.ts`, called by `commitVersion` of both stores, refuses in the order of clause 7.16: the number, an unknown version, then `pinIssues` against the pins read under the lock. Only then are layers composed.
- `docs/contracts/configuration.md`: the sentence in 3.7, step 3 (TIP8-F04-1), and the corrected deviation on 7.10 and 10.7 (TIP8-F05-2), under one record line. As `compose.ts` does it, the whole text takes the neutral words, not the one word alone, and a text in `settings` has no limit; the sentence says both.

## Done when

1. **The new test files and the changed `lifecycle.test.ts` pass with the counts: yes.** The vitest command of the gate: exit 0, 2410 tests, none red. `pin issues:` 11 (7 wanted), `stored: storage 1` 8, `stored: storage 2` 8, `lifecycle.test.ts` 45 of 45. The slowest test of `stores.test.ts` took 163 ms.
2. **`pnpm verify` exits 0: yes, on the second run**, started detached as the brief says: `verify: ok in 3798.9 s`, `TIP8S06b verify exit 0`; 3769 test files and 172611 tests passed, 42 files and 92 tests skipped. No file outside `autobuild/` and `docs/` changed after it. `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side before it: 0, 0, 0.
3. **The six files that were red pass, with as many tests as on `HEAD`: yes.** Both numbers come from real runs; for `HEAD` its code and tests were put in place for one run, then this step's files put back (checksums compared). The titles are the same too.

   | File | `HEAD` | Now |
   | --- | --- | --- |
   | `packages/config/test/server/layers.test.ts` | 16 | 16 |
   | `packages/server/test/packs/layers.test.ts` | 1 | 1 |
   | `packages/server-admin/test/layers/readers.test.ts` | 5 | 5 |
   | `packages/server/test/procedures/builder-data-sources.test.ts` | 6 | 6 |
   | `packages/server/test/procedures/builder-access-rules.test.ts` | 51 | 51 |
   | `packages/server/test/procedures/builder-rollback-features.test.ts` | 27 | 27 |

4. **`node tools/checks/frozen.mjs`: yes**, `frozen ok: 60 frozen files match the manifest`. **All other tests of `packages/config` and `packages/server-admin/test/{upgrades,contract}`: yes**, in the run of point 1, unchanged.

## Each changed `expect`

| File | Before | Now | Reason |
| --- | --- | --- | --- |
| `packages/config/test/server/layers.test.ts`, `memory: two companies share one text` | `mine.layers[0]`, `theirs.layers[0]` (two `expect`) | `layers[1]` | the base is the first layer, the module the second |
| `packages/server-admin/test/layers/readers.test.ts` | `plan.pins` is `[target]` | `[pinOf(base), target]` | one pin more, the base |
| `packages/server/test/packs/layers.test.ts` | the options read through a transaction that faked the second pin | the same expected options, read after a real upgrade that adds the pack | a store takes several pins now, so the fake went |
| `packages/config/test/contract/lifecycle.test.ts` (frozen) | two pins: `out_of_range` | two bases: `two_bases`; 41 pins: `out_of_range` | clauses 3.1 and 7.16; record line written |

In the other files of the nine only the setup changed: a workspace starts on the test's own template instead of being moved to it.

**Both storages are still covered:** `memory: two companies share one text` has one company in each; `builder-access-rules` and `builder-rollback-features` run their cases in storage 1 and 2 as before; `lifecycle.test.ts` and `stores.test.ts` run every store case in both. The other three files used the default storage before and do so now.

## Whole verify

| Run | Result | Red |
| --- | --- | --- |
| 1 | exit 1, 3889 s | `packages/server/test/procedures/portal-users.test.ts`, `hold the portal user id and never an address`: over its limit of 5 s; the other 172610 tests passed |
| 2 | exit 0, 3799 s | none |

Between the runs that file was run alone: 17 of 17 passed. Nothing was changed between the two runs. The log of the first is `.tmp/tip8s06b-verify-run1.log`.

Rule 14: nothing generic, no search.

Deviations:
- `lifecycle.test.ts` changes in one more place than the brief says: the `beforeAll` of the store part also publishes the fixture `nested-nav-template`. The case of two bases needs a second published base; the old case was refused for its number before anything was looked up.
- `packages/config/src/index.ts` (the export of `pinIssues`) and `tools/contract-frozen.json` (the manifest that goes with the record lines) are not under "Owns".
- `docs/design/part-48.md` (Stores) has the refusal of a rollback together with this; by the brief it is TIP8S07.

Skipped: none.

For other tracks:
- **A rollback of a module is not guarded yet.** Until TIP8S07 a rollback can take a module or a pack away, or lower it, while the company has data in it. This branch does not go to `main` before the closing, so the gap never ships.
- A company's list of pins starts with a base, and an upgrade never takes out a template that is pinned. A test that needs a template of its own starts its workspace on it (`crmWorkspace(plan, extra, on)`, `grantWorkspace({ on })`); one that pins a module puts `emptyBase()` under it.

For the chain session:
- TIP8-F06-1 (the six red files of TIP8S06): done in this step.
- TIP8-F06-2 (for TIP8S07 and TIP8S11): `builder-rollback-features.test.ts` rolls back between versions of a base, which must go on as today.
- TIP8-F06-3 (for TIP8S08): the stores accept several pins now, so TIP8-F05-1 can really happen: `planUpgrade` shows the other layers as they were composed before the upgrade.
- TIP8-F06-4: `portal-users.test.ts`, `hold the portal user id and never an address`, can go over 5 s in a whole run. It looks for a topic prefix in the audit log and the outbox; that these have grown long by then is the likely cause, not a proven one. It is outside this step and was not touched; it can turn another whole run red.
