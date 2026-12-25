# TLFKS03 · The plan, its check and its hash

## Outcome

`checkFinderPlan` turns anything into a valid plan or a list of problems and never throws, so that neither a model nor a person can start a search that the design forbids.

## Read

- docs/design/part-39.md section 9.1; autobuild/SPEC.md Q39.102; packages/finder/src/types.ts (plan part)
- packages/finder/src/internal/{canonical,hash,words,domain,languages}.ts

## Owns

- packages/finder/src/plan.ts, src/data/plan-words.json, test/plan-run.ts, test/plan.test.ts, test/plan.node.test.ts

## Interfaces

- `checkFinderPlan(value: unknown, ctx: FinderPlanContext): { plan: FinderPlan | null; problems: FinderPlanProblem[] }`. `plan` is null exactly when a problem is an `error`. A valid plan is a fresh object with the members of the type only. Problems in the order of the plan, each code once per path.
- `finderPlanHash(plan: FinderPlan): string` = `fnv1a128Hex(canonicalJson(plan))`.

Rules, decided in the plan of the track:

- `shape`: not an object, a cycle, a getter that throws, over 64 KiB as UTF-8 JSON (then path `''` and nothing else is read), a missing, wrong or unknown member, a count outside: searches 1 to 20; categories 1 to 50 and places 1 to 50 a search; each `exclude` list 0 to 200; questions 0 to 5; facts 1 to 10; keys `/^[a-z][a-z0-9_]{0,39}$/`, unique among searches and among questions; country two capitals; radius 1 to 100, whole, only with a city; `line` 0 to 1000, whole; weight 1 to 5; `language` one that `toFinderLanguage` knows.
- `text_length`: blank or too long: `what`, `whyThem` 300; `ask` 200; names 200; region, city, category, fact id 100; postal prefix 12; a domain 253; `url` 500.
- `category_unknown` (searches and exclusions), `place_unknown` (`knownPlaces` says false), `country_closed`, `fact_unknown`, `url_domain` (not `https:`, or with a user name, or `sameOwnDomain` of `src/internal/domain.ts` holds with none of `ctx.domains`; a case with two shops on one shop host).
- `question_personal` over `ask`, and `trade_refused` over `offer.what` alone (what the customers do is no reason): phrases in all five languages, whichever language the plan has. Persons (age, family, sex, private life), health, belief, origin, money troubles; gambling, adult, weapons, tobacco, loans to consumers. Whole words through `findPhrases`; choose phrases that do not hit ordinary questions ("Do you have your own staff?", "Is there a health and safety page?" pass).
- `too_few_places`: `matching` known and under 200: a `warning`, path `searches`, because the share is 0 then anyway (design 4.2, rule 5). Everything else is an `error`.

Use no schema package: Q39.101 allows none.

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

- `node packages/finder/test/gate.mjs purity surface internal internal.node plan plan.node` exits 0: a case per problem code and per limit (both edges); for each personal topic and refused trade one phrase in each language and ten harmless texts; 5,000 broken variants of a valid plan (seeded, members removed, exchanged, nested) without an exception; the hash does not depend on the order of members and moves with every member
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

## Out of scope

The list of categories (TLFC). Counting places (TLFP). Whether the letter's language is one of the country: `fixedLanguageOf` of TLFKS13.
