# Review of TLFKS01a

Three problems found, all fixed.

1. **Medium: a merge with track TADK would have broken `pnpm install` without a conflict.** `"fast-check": 5.0.1` stood in another place of `pnpm-workspace.yaml` than on `origin/claude/final-build-tadk`, so git merged both lines cleanly. The key was then in the catalog twice, which pnpm refuses. The line now stands where TADK has it (end of the catalog, after `@vercel/routing-utils`), and the entry in `tools/checks/pins.mjs` stands before `simple-statistics`, as on TADK. Tried with `git merge-file`: `fast-check` now occurs once in the merged workspace file. Whoever merges the two branches gets a small conflict there (TADK's next line, `get-east-asian-width`, is to be kept) and one in `pins.mjs` (that one existed before; keep `fast-check` once).
2. **Medium: `test/purity.test.ts` contradicted the update procedure of TLFKS04a.** It accepted an import of `tldts-v1`, but its manifest test required exactly the two dependencies, so an old version under an alias could never be installed. The manifest test now accepts the two packages (both required) and their `-v<number>` aliases, and nothing else. This corrects a wrong test; every other name is still refused.
3. **Low: gaps in the purity rules.** Not refused before: `Date?.['now']()`, `const { now } = Date`, `const { random } = Math`, `text.trim()['toLocaleUpperCase']()`, `text?.['toLocaleUpperCase']()`. Refused wrongly: a plain list such as `return ['process', 'fetch']`. Corrected, each with a case; the old rules fail all six.

## Checked without a finding

- `src/types.ts` is byte for byte the plan's file; `index.ts`, the 13 module files, `package.json`, `tsconfig.json` and the public list match the brief.
- `test/gate.mjs`, beyond its own tests, with temporary test files (removed again): a skipped test, a todo, an import that fails, a failing `afterAll`, an error thrown after the test, and a good file next to a skipped one all give exit 1 and one line; no name gives exit 2. Not changed.
- The entries in `layout.mjs`, `.dependency-cruiser.cjs`, `docs/ARCHITECTURE.md` and `docs/DECISIONS.md`. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No frozen contract file changed.

## Commands, after the fixes

- `cmp autobuild/steps/types.ts.txt packages/finder/src/types.ts`: silent, exit 0.
- `node packages/finder/test/gate.mjs purity surface gate`: `gate ok: purity surface gate`, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm install --frozen-lockfile`: exit 0, `pnpm-lock.yaml` unchanged.

`pnpm verify` and `pnpm test:e2e` were not run, as the track's rule says. `autobuild/state.json` was already modified before this review and was not touched.
