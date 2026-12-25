STATUS: DONE

# TLFKS01a: the package `@erp/finder`

`packages/finder` holds `package.json`, `tsconfig.json`, `src/types.ts`, `src/index.ts`, the 13 empty module files, `test/gate.mjs` and the tests `gate`, `purity`, `surface`. Entries added in `tools/checks/layout.mjs`, `.dependency-cruiser.cjs` (`folders` and `'packages/finder': []`), `pnpm-workspace.yaml`, `tools/checks/pins.mjs`, `docs/ARCHITECTURE.md` and `docs/DECISIONS.md`; `pnpm-lock.yaml` by `pnpm install`.

## Done when

- `cmp autobuild/steps/types.ts.txt packages/finder/src/types.ts`: silent, exit 0.
- `node packages/finder/test/gate.mjs purity surface gate`: `gate ok: purity surface gate`, exit 0.
- `node tools/verify.mjs --only typecheck`: exit 0 (`@erp/finder:typecheck` ran in the first run, all 42 tasks successful).
- `node tools/verify.mjs --only lint`: exit 0.
- `node tools/verify.mjs --only check`: exit 0 (`layout ok: 4 apps, 38 packages`, `pins ok`, `licences ok`, `imports ok`, `no-crm-code ok`).
- `pnpm install --frozen-lockfile`: exit 0, `pnpm-lock.yaml` unchanged (`cmp` with a copy taken before).

`pnpm verify` and `pnpm test:e2e` were not run, as the track's rule says.

## Existing code

No new search: `tldts` and `fast-check` are the packages the brief names (both MIT, from the npm registry; `libphonenumber-js` was already in the catalog). The token reader of `packages/ads-signals/test/source-tokens.ts` is imported for the purity test. No file was copied.

## Decisions

(Also in `docs/DECISIONS.md` under `## Final build, track TLFK`.)

- TLFKS01a: `packages/finder/test/purity.test.ts` reads tokens with `packages/ads-signals/test/source-tokens.ts` (imported, not copied): comments and texts are then no code, and no second reader is written.
- TLFKS01a: besides the names of the brief, the purity test refuses `Date()` and `new Date` without brackets (both read the clock) and a `/// <reference` directive.
- TLFKS01a: `test/gate.mjs` writes one report per process (`.tmp/finder/gate-<pid>.json`), so steps built side by side do not overwrite each other's report.

Deviations: the package is about 820 lines (of which `src/types.ts`, copied as given, is 375), a little above the "about 770" of the track's rule. `autobuild/state.json` shows as modified in the working tree; it was so before this step and was not touched.

Skipped: none.
