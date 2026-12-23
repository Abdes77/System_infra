# TLFKS08 · The share

## Outcome

`shareOf` decides from facts how much of a month's budget is for lead finding. It is the table of design 4.2 with its numbers as data.

## Read

- docs/design/part-39.md section 4.2 (to "Then: never more than …") and 9.3; autobuild/SPEC.md Q39.108; packages/finder/src/types.ts (`ShareFacts`, `ShareRule`)

## Owns

- packages/finder/src/share.ts, test/share-run.ts, test/share.test.ts, test/share.node.test.ts

## Interfaces

- `SHARE_RULE: ShareRule` = 4000, 2000, 1000, 200, 40. `shareOf(facts: ShareFacts, rule: ShareRule): { shareBp: number; minor: number; rule: number | string }`.
- Order, first match wins: not `running` → 0, rule `'not_running'` (decided in the plan: the design's table has no number for it, and rule 1 would ask the tenant for a mailbox); no channel → 0, rule 1; `staffBp` not null (0 counts) → that, rule 2; `households` → 0, 3; `openCountries` 0 → 0, 4; `matching` under `minPlaces` → 0, 5; else base = `measuredBp ?? (businesses ? businessesBp : bothBp)`: confirmed by staff → base, rule 6 (businesses) or 7 (both); not confirmed → `min(base, aiBp)`, rule 8. Basis points outside 0 to 10,000 are cut to that range.
- Amount = `floor(monthBudgetMinor × bp ÷ 10,000)`, exact also when the product passes 2^53 (BigInt). Then, also for rule 2: above `monthCapacity × priceMinor` → that amount, rule `'capacity'`; then below `minApproaches × priceMinor`, or a price below 1 → 0, rule `'too_small'`.
- `shareBp` is the share the table gave, also with `'capacity'`; it is 0 whenever `minor` is 0. A budget or capacity that is not a safe integer of 0 or more counts as 0.

Numbers to hold: budget 1,001 at 40 %, price 10, capacity 660 → 400 (exactly 40 approaches). Budget 100,000, price 500, capacity 660: 40,000. Capacity 70: 35,000, `capacity`. Capacity 39: 0, `too_small`. Budget 50,000 at 40 % and price 500: exactly 40 approaches → 20,000; budget 49,999 → 0, `too_small`.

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

- `node packages/finder/test/gate.mjs purity surface internal internal.node share share.node` exits 0: every line of the table; both edges of 200 places, 40 approaches, the capacity; each neighbouring pair of the order with both conditions true; staff share 0 and 10,000; measured above and below 1,000 while only the AI says so; 20,000 generated facts (seeded): `minor` is never above budget, never above capacity, never between 0 and 40 approaches
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

## Out of scope

The pending share, paid days, when a change begins (TLFM). `shareStep` (TLFKS09).
