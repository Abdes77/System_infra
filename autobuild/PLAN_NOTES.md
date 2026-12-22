# Plan notes, track TADP (planning agent, 22 December 2026)

33 steps: 12 free (first in the plan, none depends on a waiting one), 21 waiting. `node autobuild/ab.mjs validate`: no errors, no warnings.
`node_modules` is not installed in this checkout: `pnpm install` before the first step. Shared texts of the steps:
`autobuild/steps/TADP-contract.md` (gate, rules), `TADP-types.md` (types, settled points), `tadp-checks.mjs` (checks). All leave with the archive.

## Free or waiting

| Step | State | Why |
| --- | --- | --- |
| 02a types, cases of pace, rule sets, attacks; 02b account days | free | our own plain types and JSON worked out from the spec |
| 04a pace | free | all of `pace.ts` but `fullDaily`, the only function that calls `@erp/ads`; no platform name is needed, so none is guessed |
| 05a sums and verdict of the pace | free | the table of Q41.1304 and the list of Q41.1306 over plain values |
| 06a format, rule set 1 | free | `@erp/records/expr`, `@erp/workflow`, `@erp/ads-signals` are in `main`; holds the dependency lines |
| 07a series, 07b findings, 08a pauses, 09 budgets, 11a words and `refresh-port.ts`, 08b whole day, 13a free half together | free | `DayInput` is ours; smallest budgets, `fullDaily`, limits are numbers in it; `TenantDb` and `Actor` are in `main` |
| 01 check what was merged | after TADS | first waiting step, kind `integrate`: its report lists the corrections of the later briefs, the orchestrator applies them and runs `replan` |
| 03a, 03b tables | after TADS | 4130 changes TADS's tables, 4132 its lists. 4131 alone needs nothing of TADS, but a migration and the shared lists are no pure code of our folder |
| 04b | after TADS | `largestMovableDaily`, `AdsPlatform` (TADK) and the server's line for `@erp/ads` (TADS) |
| 05b, 05c, 05d; 06b; 07c; 10a, 10b; 11b; 12a, 12b; 13b, 13c; 14; 15; 16a, 16b | after TADS | record, structure, claim, launch; rows, journal, `due`, `readWire`, staff routers, simulated platform |
| 11c between platforms | after TADS and the list for Q41.1320 | the only step that reads the tenant's budget. Its gate refuses until the line `List:` of its brief says `received`. 14 to 16b need it: without the list the track stops there |

Side by side, if two builders are allowed (disjoint files): 04a and 06a; 02b and 05a; 07b, 08a, 09 and 11a. `ab.mjs` runs them one after another.

## Models, and how a review runs on Fable

`plan.models` is haiku, sonnet, opus. With `fable` in it, `ladder()` of `ab.mjs` starts a **build** on it: an opus step at attempt 3, any
step at attempt 4 or after `retry`. So every review stands as opus, high, and ten steps carry `"fable_review": true` (03a, 03b, 05a, 05b,
05c, 05d, 09, 11c, 12b, 15). **When `ab.mjs` prints the `review` action of one of these, the orchestrator starts it with `model: "fable"`,
effort `high`, all else as printed.** ORCHESTRATOR.md says not to change a model; this is the one exception, by the owner's rule of
22 December 2026, as CHAIN.md ("When Fable is at its usage limit") already swaps the other way. Never for a `build`. From 70 % of the
week's Fable usage, or at its limit: start it as printed; the reviewer adds the line to `FABLE_OWED.md`, and it is done again on Fable
after the reset. The gate (`reviewed`) reads `Reviewed on:` in the review report and asks for the line when it is not Fable.
Sonnet, medium: 04a, 04b, 06a, 07a, 07b, 08a, 11a, 16a, 16b. Differs from the spec's table: 01 on opus (20 briefs hang on it); 06a and 11a on
sonnet (one package, frozen cases).

## Decided by default

The fourteen points of `TADP-types.md` section 5; and: the gate asks for a recorded full `pnpm verify` (`save`, `verified`), as TADS does;
acceptance (16a) comes before the documents (16b), both of kind `accept`.

## Wrong or impossible in the spec, and the way out

1. Q41.1326 "the time of the run change nothing", but the pace needs `now`: `now` is a stored input; equal inputs give equal bytes.
2. Q41.1307 "filled as in Q41.1306": filling tenant rows is an online step here (HOWTO). Not needed: TADS keeps `first_active_at`, the first
   structure read writes the first sum; until 48 hours later the account is held to the half, the stricter side.
3. Q41.1307, Q41.1309: TADS's branch already has `first_active_at`, the kind `terms`, all due kinds and alarm codes: 4132 is then left out.
4. "TADPS05 changes the histories' budgets", but their generator is in `packages/ads`, "never edited": the KAD2 runner lowers what it gives.
   Whether KAD2's shares (80 %, 50 %) still hold is not known; if not, 05c stops and reports.
5. Q41.1316, 5 "at most `mostDaily`" for a paused campaign is always its own budget (Q41.1303, 3): one start, no second change.
6. Q41.1315 is silent on an unread day in the month; too little known spending would read `under` and raise: no finding then.
7. Q41.1318: words come in slices, yet "only the blocked ones are stored": sums by hash first, a second reading for the texts.
8. Q41.1324 "sets the next `due_at`": TADS now has begin and done; the job uses them.
9. Q41.1310 `DEFAULTS` has no member `split`; it is `splitBudget`.
10. KAD6a, 10,000 histories of 60 days, cannot all pass the database in a run: all through rules, pace, guard and simulator, 200 through the claim.
11. TADPS16 `accept:run --only verify` stops at 1,000 s: the recorded full run stands in.
