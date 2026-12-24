# TPO9S01: Types and the package

## Gate

`node autobuild/steps/tpo9-checks.mjs step TPO9S01` (your test files with their least number of tests, the exact exports, answers the plan fixed, a line in `docs/DECISIONS.md`), `pnpm install --frozen-lockfile`, `pnpm test tools/checks`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Run them before you report. The tests of the whole package stay under 20 s; the report says `Package tests: <n> s`. Never a raised timeout, a skip or a retry.
No full `pnpm verify` in this step: TPO9S02 and TPO9S10 run it for the track.

## Outcome

`packages/posts` (`@erp/posts`) exists with every type of design 7.1 and 7.2, fenced off by machine. Tracks TPO10, TPO11 and TPO12 start from this step's commit and wait for it. The types and samples are written and tested; this step puts them in place. No function of a later step, and no stub of one.

## Read

- `autobuild/steps/TPO9-TYPES.md`; the files of `autobuild/steps/tpo9-src/src/` once
- `packages/automations/` (`package.json`, both `tsconfig`, `test/pure.test.ts`), `packages/ads-signals/test/surface.test.ts`
- `.dependency-cruiser.cjs` (folder list, `allowed`, the loop that adds `script-sdk`, the rule `workflow-browser-core`), `tools/checks/layout.mjs`

## Owns

`packages/posts/**`; in `.dependency-cruiser.cjs` and `tools/checks/layout.mjs` the lines named below; `pnpm-lock.yaml`; `docs/DECISIONS.md` (lines at the end).

## Do not change

- `autobuild/` but your own report; every other package; `docs/design/`, `CLAUDE.md`, `tools/verify.mjs`, `vitest.config.ts`, `biome.json`, `tsconfig.base.json`. An edit there is undone and the attempt fails.
- The types and samples, unless a check fails or something is plainly wrong; then change them in `packages/posts` and say in the report what and why.

## What to do

1. `mkdir -p packages/posts && cp -r autobuild/steps/tpo9-src/src autobuild/steps/tpo9-src/test packages/posts/`
2. `package.json`: private, `"type": "module"`, `"sideEffects": false`, `exports` with `"."` only, no `dependencies`, `devDependencies` and the script `typecheck` as in `packages/automations` (it covers `test` too), both `tsconfig`; `pnpm install`.
3. `src/index.ts`: named exports only, no star, one clause per file. All types, and exactly these values: `FIGURE_KEYS`, `NETWORKS`, `NO_ACCOUNT_FACTS`, `NOTHING_PREPARED`, `OUR_LIMITS`, `POST_ISSUE_CODES`, `POST_STATES`, `TARGET_MOVES`, `TARGET_STATES`. A comment names what is still to come, with its step: S02 `rulesOf`; S03a `countText`, `formOf`, `fitText`, `normalText`; S03b `shapesFor`, `partsOf`; S04 `nextTarget`, `postState`, `needsYesMark`, `NEEDS_YES_HOURS`; S05 `POST_KINDS`, `checkPostKind`; S06b `checkPost`; S07 `slotsBetween`, `slotRoom`; S08 the entries `./stand-in`, `./stand-in/contract`.
4. `.dependency-cruiser.cjs`: `'packages/posts'` in the folder list, `'packages/posts': []` in `allowed` with a comment, the line `if (f === 'packages/posts') continue;` in the loop of `script-sdk`, and a rule `posts-core` like `workflow-browser-core` (no Node built-in from `^packages/posts/src/`). `tools/checks/layout.mjs`: `'posts'`.
5. `test/pure.test.ts`: as in `packages/automations`, with a list of allowed packages by file (empty now; an import of a package elsewhere is refused), `Date.parse`, `Date.UTC` and `new Date(<one argument>)` only in `src/time.ts` (TPO9S04 makes it), and `Intl` refused.
6. `test/surface.test.ts`: the values and the types of `src/index.ts` named exactly, nothing but export clauses, the entries, no dependency on a workspace package.
7. `docs/DECISIONS.md`: T1 to T22 of the page, and one line: `@erp/posts` is left out of the loop of `script-sdk` like `packages/stock`.

## Done when

- `pnpm install --frozen-lockfile`, the gate's command for this step, `pnpm test tools/checks` and the three phases exit 0.
- The report shows, for one planted import each of `node:fs`, `@erp/db` and `zod` in `src`, which check refuses it (then taken out).
- `git diff --stat` shows added lines only in the shared lists.

## For the reviewer

Yours is the one independent walk: every row of the table at the end of `TPO9-TYPES.md`, against `docs/design/part-58.md` lines 87 to 136 and 196 to 309 and the requirements in `autobuild/specs/{TPO10,TPO11,TPO12}/SPEC.md`. Ask of each: could the wire be written without a later breaking change? Tick each row in the review report with the sample that uses it. Repair what does not hold, with a sample or test; this is the last cheap moment. Run the gate's commands afterwards.

## Out of scope

Values of the rules, every function, the stand-in, documents besides `docs/DECISIONS.md`.
