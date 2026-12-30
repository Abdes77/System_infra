STATUS: DONE

# TIP8S05: One door for the text of a layer

Built: `packages/config/src/server/layers.ts` (`layersOf`, `rawLayersOf`, `layerRefsOf`, `MissingLayerError`, the two memories), used by both stores, the loader, and every reader the brief names; the check `tools/checks/one-layer-door.mjs` with four fixture roots; the tests and the helper `packages/config/test/layers/publish.ts`.

Verify: exit 0
Verify time: 4129.4 s

Two whole runs were needed.
- Run 1 (3926.4 s) was red: `Test Files 1 failed | 3667 passed`. The red file was mine, `tools/checks/fixtures/one-layer-door/allowed-beside-refused/packages/server/test/reader.test.ts`: vitest took the fixture for a test and could not load `@erp/db` from it. I renamed it to `raw-reader.ts`; nothing else changed. Its log is `.tmp/tip8s05-verify-run1.log`.
- Run 2: `Test Files 3667 passed | 42 skipped (3709)`, `Tests 164505 passed | 92 skipped`, `verify: ok in 4129.4 s`, `TIP8S05 verify exit 0` (`.tmp/tip8s05-verify.log`). No file was changed after it but this report.

## Done when

1. **The step's tests pass with the counts.** In run 2: `memory:` 9, `one call:` 2, `untouched:` 3, `random pins:` 1 (`packages/config/test/server/layers.test.ts`), `reader:` 6 (5 in `packages/server-admin/test/layers/readers.test.ts`, 1 in `packages/server/test/packs/layers.test.ts`). The slowest is `random pins:`, 714 ms.
2. **`node tools/checks/one-layer-door.mjs`**: `one-layer-door ok: 3610 files read layers through layersOf alone`. `pnpm check:selftest` (part of `pnpm check`): all four of its fixtures `fails as expected`, `selftest ok: 281 fixtures of 49 checks`.
3. **`grep -rn "template_version(" packages apps tools`**: outside the check's own fixtures only `packages/db/src/{platform-api,contract}.ts` and tests of `packages/db`.
4. **The named existing tests pass unchanged**: before the verify the gate's list of tests, with `packages/server/test/search/search.test.ts` added, in one vitest run: 110 files, 2516 tests passed, 0 failed; and again in run 2. `git status` shows no existing test changed.
5. **`pnpm verify` exits 0**, as above. Before run 1, `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side: 0, 0, 0.

Rule 14: nothing generic to search for; the only general piece is a small memory with a limit, and the one in `loader.ts` was shared (moved to `layers.ts`, used by both).

Deviations:
- `packages/config/src/server/loader.ts` is not under "Owns"; it changed only to use the shared memory and `deepFreeze`.
- `PINS_MAX` is 1 until TIP8S06, so no store takes a module with a pack. The readers' tests in `server-admin` therefore pin one sample module and see the neutral words. The test of the country packs' schema puts the pack's pin into the answer of the database. No reader was tested on a company that really stores several pins; `layersOf` itself was, with lists.
- "One good root" as a fixture is not possible: the self-test wants every fixture root to fail. The good files stand beside a refused one in `allowed-beside-refused`, and its `expect.txt` holds the report from its first line, so a good file reported before the refused one would show.
- The check refuses the three names wherever they stand, comments included, not only calls.
- Against design 4.2: the key holds the record types that are there beside the modules (as this brief says), and rollout and `upgrades.plan` hand on the target's pin, no longer a layer; `layerOfPin` is gone, `source` (role, environment) stands in its place.
- `staff.intakeProfiles.publish` reads the templates before its transaction. `authDb` and `platformApi` share one pool of four connections, so asking inside, while others wait for the lock of the shelf, could have held all four. This was found by reading; no test provokes it.
- `backfillTenant` (`tools/search/backfill.ts`) keeps a second argument it no longer reads, because existing tests pass it.

Skipped: none.

Not run: `pnpm perf:fleet-seed` (`tools/perf/fleet-seed.ts`, the version check of `--template <key>@<version>`). It was type-checked by hand and has no test.

For the chain session:
- TIP8-F05-1 (for TIP8S08): `planUpgrade` takes one target and puts it among the current layers. `planTenantUpgrade` now composes the whole new list and uses it for the workflow and field checks, but the change list and the issues of `planUpgrade` itself still see the other layers as they were composed before the upgrade. With one pin there is no difference; with several there is, when a new version brings or drops a type.
- TIP8-F05-2: `docs/contracts/configuration.md`, the deviation "§7.10, §10.7: the template-layer cache is kept per package", is no longer true: there is one memory, in `@erp/config/server`, read through `layer_versions`. The file is protected in this step.
- TIP8-F05-3 (for TIP8S06): `rawLayersOf` and `layerRefsOf` are ready in `layers.ts`; only the second is exported from `@erp/config/server`. `commitVersion` of both stores asks `layersToPin`, which turns a missing version into `unknown_template_version`.
- TIP8-F05-4: `pnpm typecheck` does not read `tools/**`. The four changed `.ts` tools were checked with a temporary config; the only errors were missing type declarations of `.mjs` files that `fleet-seed.ts` already imported.
