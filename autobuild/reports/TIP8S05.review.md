# Review of TIP8S05: One door for the text of a layer

One problem found, a missing test; no fault in the code found.

1. **Minor, a missing test.** The brief says that a fault of composing is logged with the layer's template and version and never with a text of a company. `layersOf` does so (`packages/config/src/server/layers.ts`), but no test held it: a log line with a text in it, or one on every request, would have passed. Added to `packages/config/test/server/layers.test.ts`: `fault: a word that does not fit is logged once, with the version and never the text`. A pack with a word that is too long gives the neutral text and exactly one line, also when the layers are asked for a second time.

No product code was changed.

## Read and found right

- **Keys of the composed layers** against every input `composeLayers` reads: modules, the types that are there (with their own `when`), the active pack, all packs in order, a role's rules for foreign types, a pack's fields.
- **Loading**: one query for two callers at once, a failed or missing version is not kept, chunks of 40 as `layer_versions` allows, the published versions only, as `template_version` before it.
- **Tenant boundary**: the memory holds platform data only, per role and environment; what is shared is frozen. The builder's procedures pick `templateId`, `version` and `doc`, so the manifest and the pack that a layer now carries do not reach the browser.
- **The readers**: upgrade, `upgrades.plan`, rollout plan, restore's roles, intake profiles (read before the transaction; the offer is still checked under its lock), the schema for country packs, the tools. Roles and environments are handed on as before.
- **The check** and its four fixture roots; the allow list is the one of the brief. The three gaps named in its head comment are real ones and stay with a reviewer.
- No existing test was changed by the step. TIP8-F05-1 and TIP8-F05-2 of the builder's report are right: with one pin the first makes no difference, the second needs a line in a protected file.

Read, not run: `tools/perf/fleet-seed.ts --template <key>@<version>`; it has no test, as the builder says.

## Commands

- `pnpm typecheck`, `pnpm lint`, `pnpm check` (with its self-test: 281 fixtures of 49 checks), side by side: exit 0 each.
- The gate's list of tests with `packages/server/test/search/search.test.ts` added, in one vitest run: 110 files, 2517 tests passed.
- No whole `pnpm verify`, as the brief says. The builder's was before the new test, which is the only file changed since outside `autobuild/`.

Changed frozen contract files: none, neither by the step nor by this review. Changed files under `protect`: none by this review. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
