# TLFKS09 · The money model

## Outcome

`shareStep` and `guardView` are the pure model of a tenant's share. TLFM's database code is compared with it, and the advertising guard relies on what `guardView` says, so a mistake here spends a tenant's money twice.

## Read

- autobuild/steps/money-rules.md (the rules, exactly); docs/design/part-39.md section 4.3; autobuild/SPEC.md Q39.109
- packages/finder/src/types.ts (the money part); test/money.cases.ts; test/random.ts

## Owns

- packages/finder/src/money.ts, test/money-run.ts, test/money.test.ts, test/money.node.test.ts, test/money-properties-run.ts, test/money-properties.test.ts, test/money-properties.node.test.ts

## Do not change

- packages/finder/test/money.cases.ts, test/money-cases.test.ts: written by TLFKS02b by hand, the specification of this step. A case that contradicts money-rules.md or the design: `STATUS: BLOCKED` with the arithmetic

## Interfaces

- `emptyShare`, `shareStep`, `guardView` with the signatures of money-rules.md. States are never changed in place; a refused event returns the same object; an event of the table that changes nothing may return it too.

## Traps

- The bounds speak of the whole amount. Not `granted + free`: granting twice would grant twice.
- `booked` belongs to bound 2: a booking has already lowered `received`.
- Every fall and lowering stops at `reserved + charged`. A fall never raises, a `grant` may lower.
- A row that is over but has an unbooked charge is `closing`, not `closed`.
- A paid month keeps its whole share open before anything is granted; an unpaid one keeps only what is used and not booked, and still claims its wish.
- The order of refusals; the phase is asked before the hold, so a repeated `hold` after a stop is refused.
- `min(budget, ceiling)` with no ceiling is the budget, not 0. Sums of amounts must stay safe integers: a sum that does not is `bad_amount`.

## Rules of this track

- The gate of this step is the list under "Done when", not the full `pnpm verify` (that is TLFKS14's). Nobody can be asked: take the default and add a line `- <step id>: …` at the end of the section `## Final build, track TLFK` of docs/DECISIONS.md.
- `src` is pure: it imports only relative files, `tldts` and `libphonenumber-js`; no clock (`Date.now`, `new Date()` without an argument), no randomness, no network, no `process`; `Intl` only in `src/days.ts`. `test/purity.test.ts` checks it. Plain Node runs the files: imports end in `.ts`, JSON with `with { type: 'json' }`, no `enum`, namespace or parameter property.
- `pnpm check` refuses the words `company`, `companies`, `contact`, `deal` as names and in strings of `src/**/*.ts`. Say `legal_person`, `business`, `approach`. `.json` is not read: every word list and every text for people stands in `src/data/*.json`. A list of phrases may be one text separated by `|`, which keeps the file short.
- Everything a module file exports is public, and `test/surface.test.ts` refuses a name that is not on its list. What modules share stands in `src/internal/`.
- Tests that run in both environments: `test/<name>-run.ts` exports `register…Tests(windowType)`, called by `test/<name>.test.ts` (happy-dom) and `test/<name>.node.test.ts` (node), as `packages/ads-signals/test/fatigue-run.ts` and its two callers do.
- At most about 770 lines of code, data and tests together. No real mailbox, website, model or account.
- Other steps may be built at the same time: a red check in a file you do not own is not yours to repair; name it in the report. Nothing under `packages/server`, no migration, no feature key, no screen.
- Do not change `packages/finder/src/types.ts`, `src/index.ts`, `test/gate.mjs` (frozen), nor `src/internal/**` that TLFKS01 wrote, except to repair a fault, which the report then names.

## Done when

- `node packages/finder/test/gate.mjs money money.node money-properties money-properties.node money-cases` exits 0:
  - every step and view of the cases
  - properties with `fast-check` (fixed seed, printed; 2,000 runs of up to 60 events over three months): the invariants of money-rules.md after each event; `grant` twice equals once; after an accepted `grant`, `G ≤ max(used, min(b1, b2))` and no larger amount up to W keeps the bounds; a booking moves `received − open` not at all; for a paid row that is `open`, `openMinor` of it is at least `P − B`; the sum of all charges equals the sum of all bookings when every row is `closed`; `isOn` false never counts more than `isOn` true
  - the properties are checked by code that computes bounds and sums itself from the events, not through helpers of `money.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

## Out of scope

`shareOf` (TLFKS08); the 100,000 histories of KLF1 (TLFKS14); the port with `view`, `settle` and its optional third member `look?` (TLFM); anything in a database.
