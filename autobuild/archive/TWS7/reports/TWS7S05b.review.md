No changes needed.

Read: the whole diff of `packages/site` (parts, kit, catalogs, examples, tests), the new lines of `docs/HOWTO.md` and `docs/DECISIONS.md`, and around it `fields.ts`, `limits.ts`, `render/clean.ts`, the footer of `render/frame.tsx`, `check/shape.ts` and `examples/samples.ts`.

What was checked:

- **Hours**: the refinement refuses backward, empty, overlapping and unordered periods, and `24:00` as a start. A throwaway probe (removed) put twelve malformed weeks into `profile.current` and the part's schema (null days, null periods, numbers as times, missing and unknown members, sparse arrays, 400,000 days): none made `currentProfile` throw or return anything but `{}`. Joined days go round the end of the week.
- **Newer values**: read with `safeParse`; a member that is null in the document stays hidden; an address without words does not replace one.
- **Legal and privacy**: values go in as elements in one pass, so a value is never read as a placeholder or as markup; empty details leave no line or sentence with a gap. The three catalogs say the same, name no period and promise nothing later. `supervisor` is only in the company details.
- **Tests**: the changed expectation of `test/check/examples.test.ts` is the planned one. The changed one of `test/examples.test.ts` still demands the legal pages in the footer, and now that the sections exist.
- **Scope and rules**: no frozen file changed, nothing copied, no new dependency. The changes outside "Owns" are in the step's report with reasons.
- **Pictures** at 390 px: `hours` `table` (ar) and `compact` (en), `legal` `imprint` and `privacy` (ar) and `full` (en). Nothing broken or cut off.

Known and left as it is (minor): beside a newer address, `contact` still links to the map of the old one. The brief replaces values only and the loader has no map; `docs/DECISIONS.md` gives it to the step that builds the loader (TWS1, TWS4).

Commands run:

- `pnpm test packages/site`: 27 files, 1,023 tests passed.
- `pnpm --filter @erp/site typecheck` and `pnpm exec biome check packages/site`: no error.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok each.
- `node tools/kpi/sites.mjs --only KWS2 --gate`: exit 0, 0 violations on 108 pages, 6 parts, 16 variants. Its row in `docs/KPI_LOG.md` and `autobuild/kpi.json` was taken out again, because it repeats the step's own.

Not run: the full `pnpm verify` (the brief leaves it out for a reviewer who changes nothing outside `packages/site`) and `quick.mjs` (the readings in the step's report were not repeated).
