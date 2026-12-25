# TLFKS10 · Score and order

## Outcome

`scoreOf` turns quoted answers into a number and a yes or no; `orderOf` puts equal scores in an order that is the same in every run.

## Read

- docs/design/part-39.md section 9.3 (last paragraph) and 4.4, "Fit"; autobuild/SPEC.md Q39.110; packages/finder/src/types.ts (`FinderPlan`, `Answers`); src/internal/hash.ts

## Owns

- packages/finder/src/score.ts, test/score-run.ts, test/score.test.ts, test/score.node.test.ts

## Interfaces

- `scoreOf(plan: FinderPlan, answers: Answers): { score: number; fit: boolean; because: string[] }`. An answer is right when it equals `wants`; `unknown` or missing is not right. Score = `floor(1000 × weights of right answers ÷ all weights)`, in whole numbers; no questions: 1000. `fit`: score at least `plan.line`, and every question with `must` is right. Only own members of `answers` count (a question with the key `constructor`).
- `because` (decided in the plan): first one entry per question in the plan's order, `right:<key>`, `wrong:<key>` or `unknown:<key>`; then `must:<key>` for each `must` that is not right; then `below_line` when the score is under the line.
- `orderOf(planId: string, key: string): number` = `hash53` of `planId`, the sign U+001F, `key`: a safe integer. Smaller comes first; higher score before it.

## Rules of this track

- The gate of this step is the list under "Done when". This holds for the builder and the reviewer: neither runs `pnpm verify` or `pnpm test:e2e` (TLFKS14 does); the commands under "Done when" take their place. Nobody can be asked: take the default and add a line `- <step id>: …` at the end of the section `## Final build, track TLFK` of docs/DECISIONS.md. Put the same lines into the report under `Decisions:`, since the calling session copies them from there.
- `src` is pure: it imports only relative files, `tldts` and `libphonenumber-js`; no clock (`Date.now`, `new Date()` without an argument), no randomness, no network, no `process`; `Intl` only in `src/days.ts`. `test/purity.test.ts` checks it. Plain Node runs the files: imports end in `.ts`, JSON with `with { type: 'json' }`, no `enum`, namespace or parameter property.
- `pnpm check` refuses the words `company`, `companies`, `contact`, `deal` as names and in strings of `src/**/*.ts`. Say `legal_person`, `business`, `approach`. `.json` is not read: every word list and every text for people stands in `src/data/*.json`. A list of phrases may be one text separated by `|`, which keeps the file short.
- Everything a module file exports is public, and `test/surface.test.ts` refuses a name that is not on its list. What modules share stands in `src/internal/`.
- Tests that run in both environments: `test/<name>-run.ts` exports `register…Tests(windowType)`, called by `test/<name>.test.ts` (happy-dom) and `test/<name>.node.test.ts` (node), as `packages/ads-signals/test/fatigue-run.ts` and its two callers do.
- At most about 770 lines of code, data and tests together. No real mailbox, website, model or account.
- Other steps may be built at the same time: a red check in a file you do not own is not yours to repair; name it in the report. Nothing under `packages/server`, no migration, no feature key, no screen.
- Frozen: `packages/finder/src/types.ts`, `src/index.ts`, `test/gate.mjs` (TLFKS01a) and the files of TLFKS01b (`src/internal/{hash,canonical,words,domain,languages,dates}.ts`, `src/data/shared-hosts.json`, `test/random.ts`). A fault there: do not edit it, describe it in the report; the calling session repairs it in the main tree between two steps and runs `gate.mjs internal internal.node same same.node`.

## Done when

- `node packages/finder/test/gate.mjs purity surface internal internal.node score score.node` exits 0: no questions; all right, all wrong, all missing; weights 1, 2, 3 with one right each (166, 333, 500); score exactly on the line and one below; `must` wrong with a score above the line; a key that is an inherited member; three fixed values of `orderOf` worked out in the test with its own BigInt loop; 10,000 pairs without two equal values; the order does not depend on the order of the input
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

## Out of scope

Choosing prospects (TLFS). Reading answers (TLFW).
