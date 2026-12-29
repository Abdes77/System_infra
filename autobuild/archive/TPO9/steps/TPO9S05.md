# TPO9S05: Kinds

## Gate

`node autobuild/steps/tpo9-checks.mjs step TPO9S05` (your test files with their least number of tests, the exact exports, answers the plan fixed, a line in `docs/DECISIONS.md`), then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Run them before you report. The tests of the whole package stay under 20 s; the report says `Package tests: <n> s`. Never a raised timeout, a skip or a retry.
No full `pnpm verify` in this step: TPO9S02 and TPO9S10 run it for the track.

## Outcome

Eight neutral kinds of post are built in, and a kind from an industry pack is checked before anybody uses it.

## Read

- `docs/design/part-58.md` lines 254 to 268 (`PostKind`) and 358 to 364 (7.7, steps 1 to 3)
- `packages/posts/src/rules.ts` (`PostKind`), `packages/knowledge/src/categories.ts` (the categories a kind may name)

## Owns

`packages/posts/**`; `docs/DECISIONS.md`.

## Do not change

- `autobuild/` but your own report; `packages/posts/test/walk/`, `packages/posts/test/x-weights.json` (three wire tracks build on what they hold); every other package; `docs/design/`, `docs/REQUIREMENTS.md`, `docs/plan/`, `CLAUDE.md`, `tools/verify.mjs`, `vitest.config.ts`, `biome.json`, `tsconfig.base.json`. An edit there is undone and the attempt fails.

## Rules here

- `src` is pure: relative imports with `.ts`, no Node built-in, no `@erp/` package, no clock, chance, network or changing module state; `Date` only in `src/time.ts`. `test/pure.test.ts` and the rule `posts-core` hold it. Erasable TypeScript only (plain `node` runs it). Every test file begins with `// @vitest-environment node`.
- The words `company`, `contact`, `deal` stand in no identifier and no string of `src` (`no-crm-code`); comments may have them.
- A type may only grow by an optional member or a new value, with a line in `docs/DECISIONS.md`; three tracks build on them.
- Your exports go into `src/index.ts` and `test/surface.test.ts`: exactly those named here. New lines of `docs/DECISIONS.md` go at its end, each beginning `- TPO9S05: `.
- `zod` (a dependency since TPO9S02) checks the form; add its file to the list of `test/pure.test.ts`.

## The eight

| Key | about | Asks (type, required) | Facts | AI pictures | endsWith | automatic |
| --- | --- | --- | --- | --- | --- | --- |
| `arrival` | unit | `unit` (unit, yes) | differentiators, warranties | no | | yes |
| `offer` | business | `what` (text, yes), `price` (money, no), `off` (percent, no), `until` (date, yes) | services, pricing, financing | no | `until` | yes |
| `news` | business | `what` (text, no) | services, brands, differentiators | yes | | yes |
| `tip` | business | `topic` (text, no) | services, faq | yes | | yes |
| `review` | review | none | reviews | no | | yes |
| `event` | business | `what` (text, yes), `on` (date, yes), `where` (text, no) | services, service_area | yes | `on` | yes |
| `hours` | business | `what` (text, yes), `from` (date, yes), `until` (date, no) | hours | yes | | yes |
| `team` | business | `what` (text, no) | team | no | | **no** |

`from` of every ask is null: the bound unit names its fields later (TPO2). `automatic: true` with an amount, percentage or date means: only with a record or an entry of the plan behind it; `checkPost` judges that (TPO9S06b). `notOn` is empty. Names and guides in English (`en`), guides at most 1,500 characters: what a good post of this kind says, what it leaves out, what to do when a fact is missing. A guide is text for the writer and orders nothing about checks, marks, links or limits.

## Interfaces

- `src/kinds.ts`: `POST_KINDS: readonly PostKind[]`, deeply frozen, in the order above.
- `checkPostKind(input: unknown): KindIssue[]`: every fault at once, never an exception, for a kind of a pack. The built-in ones pass the same rules but for the form of the key.

| Code | Refused |
| --- | --- |
| `form` | not an object, a missing or unknown member, a wrong type, a prototype key |
| `key` | not `pack.<pack>.<key>`, parts `[a-z][a-z0-9_]{0,39}`; an ask's key not of that form, or twice |
| `language` | no `en`; a name of a language that is no BCP 47 tag; an empty text |
| `too_long` | a name over 60, a guide over 1,500, an ask's name over 80 characters; more than 12 asks, 14 facts; the whole over 32,768 bytes as JSON |
| `ai_pictures` | `aiPictures` with `about` unit or review, or with an ask of type unit, money or percent |
| `ends_with` | names no ask of type date |
| `automatic` | `automatic` for a kind whose key ends with `.team` |
| `about` | `about: unit` without a required ask of type unit |
| `network`, `facts` | a name that does not exist |

`docs/DECISIONS.md`: a kind of a pack about people is `team` by its key; `news`, `tip`, `event`, `hours` may have AI pictures; facts are checked against a list of names kept in `src` that a test compares with `packages/knowledge`.

## Done when

- `test/kinds.test.ts`: each of the eight without a fault and as the table says; a case for each part of each row of the codes, with path and code; hostile inputs (null, a list, a function, 1,000 levels deep, `__proto__`, `toString`, getters that throw, half a surrogate pair) without an exception; frozen at every depth.
- The gate's commands exit 0, `no-crm-code` with them: the guides hold none of its words.

## Out of scope

Switching kinds off (TPO2), choosing one (TPO5), writing (TPO3).
