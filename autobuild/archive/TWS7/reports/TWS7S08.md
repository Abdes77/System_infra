STATUS: DONE

TWS7S08: `canonicalSite`, `diffSites`, `applySiteChanges`, `siteChangeSchema` and `SiteChangeError` in `packages/site` (`src/canonical.ts`, `src/changes.ts`, exported by name from `src/index.ts`).

Verify: exit 0 in 1056 s

## Done when

- `pnpm test packages/site/test/changes.test.ts packages/site/test/canonical.test.ts`: 2 files passed, 25 tests passed, 1.4 s in all (the 500 pairs and 500 lists are well under 10 s).
- Named cases (all in `changes.test.ts`, "diffSites"): a page removed while a section moves; a page added that takes a section; pages in another order; a language taken from a text and one added; another part under the same id (also on a page that goes); two sections changing places.
- Generated cases: 500 pairs and 500 lists in `changes.test.ts`; `ERP_SLOW_TESTS=1 pnpm test packages/site/test/changes.slow.test.ts` (5,000 and 5,000): 2 tests passed, 8.1 s. The 500 generated pairs are also proven to produce all eleven kinds of change.
- Input unchanged, frozen input, error in the last change: the generated cases run on frozen documents and lists; "takes a frozen input and keeps it also when the last change of a list fails".
- Each error code and hostile paths, indexes and ids: "has a code for each fault ...", "refuses what is no change", "leaves Object.prototype alone ...".
- `canonicalSite` order and fixed hash: `canonical.test.ts`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `pnpm --filter @erp/site typecheck` and `pnpm exec biome check --write packages/site`: clean (one info in `test/limits.test.ts`, not of this step).

## Deviations

- One file beyond "Owns": `packages/site/test/changes-cases.ts`, the generator shared by the fast and the slow test (importing one test file from the other would run its tests twice).
- The generated documents come from `hostileSite` with the product's parts and samples: a pool of 50 (fast) and 500 (slow), from which pairs and lists are drawn by seed.
- A `NaN` index is `bad_change`, not `index_out_of_range` (see `docs/DECISIONS.md`, with the other choices of this step).

## Existing code (rule 14)

`canonicalJson` is reused from `@erp/workflow/canonical`; no new package, nothing copied.

## Skipped

None.
