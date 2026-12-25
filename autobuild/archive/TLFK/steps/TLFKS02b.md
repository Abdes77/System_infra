# TLFKS02b · Expected cases of the money model, by hand

## Outcome

At least 60 histories and views with every number worked out by hand, before the code. They limit a tenant's money: TLFKS09 must satisfy them and may not edit them, and TLFM later compares its database code with them.

## Read

- autobuild/steps/money-rules.md (the rules, exactly, with 16 worked examples; all of them become cases)
- docs/design/part-39.md section 4.3; packages/finder/src/types.ts (`ShareState`, `ShareEvent`, `GrantFacts`, `ShareRefusal`)

## Owns

- packages/finder/test/money.cases.ts, test/money-cases.test.ts

## Interfaces

- `row(month, [P, W, G, R, C, B], phase?)`: a `ShareState` whose reserved money is one hold `r` and whose charged money is one hold `c`; `facts(partial)`: `GrantFacts` over a base of 30 paid days, budget and received 1,000, no ceiling, accounts and committed 500, others 0.
- `STEP_CASES: { name: string; start: ShareState; steps: { event: ShareEvent; refused: ShareRefusal | null; after: [P, W, G, R, C, B]; phase: ShareState['phase'] }[] }[]`
- `VIEW_CASES: { name: string; states: ShareState[]; months: string[]; paidDays: Record<string, number>; isOn: boolean; claimedMinor: number; openMinor: number }[]`

## Traps, each with a case

- Granting: twice and thirty times in a row; received 1,000, advertising needs 500, wanted 400, granted 300 → 400 on the first day and on every day after; after a booking; the bound negative; both bounds in turn the smaller one; ceiling below and above the budget; accounts or committed not known; no account.
- An unpaid month: `grant` and `hold` refused, `open` only what is held or charged and not booked, `claimed` still the wish; then `paid` on a day in the middle, granted, open now the whole share. A paid month never keeps less open than its share less what is booked, also while `granted` is still 0.
- A paid month without a row; an unpaid one without a row (claimed the newest wish, open 0); no row at all; rows in the wrong order.
- The old month between 00:00 and 12:00 UTC on the first: open and paid, it still keeps its whole share less what is booked. `othersOpenMinor` worked out from `guardView` without this row's month: January open, February granted.
- The turn: next month's row with `planned` above `wanted`; approaches charged to it before 12:00; `month_turned` up and down; `close` with nothing open, with a charge not booked, with an open hold that is then charged, released, lost.
- A lowering below what is used; a stop with an open hold; a new start in the same month; a second stop. While stopped: `paid` → `not_running`, `plan` 0 changes nothing, `plan` above 0 opens. `plan` below what is used, release, hold → `share_used`.
- Holds: repeated, repeated at another price, exactly the last unit, one unit too much, price 0, after release, after charge, after loss; charge and release twice; a lost letter is never charged. Release and loss lower `granted` too: the room does not grow until the next `grant`.
- Money not there: a dispute under what is used; a fall with 0 paid days; a fall never raises; fall, release, hold → `share_used`; each of the three falls with a figure not known → `granted` = what is used, not refused.
- Booking: exactly, 0, one too much, in every phase; received less open is the same before and after.
- Amounts: 0.5, −1, NaN, 2^53. A refused event changes nothing.
- `isOn` false with rows in every phase and a paid month without a row.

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

- `node packages/finder/test/gate.mjs purity surface internal internal.node money-cases` exits 0: at least 60 cases together, unique names, every event type, every refusal and every phase occurs, and every `after` keeps `0 ≤ B ≤ C`, `R + C ≤ G ≤ W ≤ P`; a step with a refusal has the amounts of the step before. The test holds no second copy of the model
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

If a rule of money-rules.md contradicts design 4.3, follow the design, correct the case, and say it in the report; do not edit money-rules.md.

## Out of scope

`src/money.ts`; `shareOf` (TLFKS08); generated histories (TLFKS09, TLFKS14).
