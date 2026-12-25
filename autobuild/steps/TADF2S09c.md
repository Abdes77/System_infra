# TADF2S09c · [after TADR] Cases: the account's limit, as the core reckons it

Brief to be corrected from TADF2S05a (points 2, 3 and 9): does the merged core hold TADS's answers to asks 25 to 30 (`autobuild/PLAN_NOTES.md`)?

## Outcome

The frozen cases of `set_account_cap` in `order.json` say what must happen under the merged rule: a limit is Meta's count at the last complete reading plus `moreMinor`. They are written before TADF2S10 builds the steps, by somebody who does not build them.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"; `node autobuild/steps/tadf2-checks.mjs req Q41.1548`
- `packages/server/src/advertising/{binding.ts,core/apply.ts,limits/cap.ts}`: `capCounter`, `facts.cap`, `limitMinor`, what becomes of a counter that is lower than at the reading
- `packages/server/test/advertising/platforms/meta/cases/{order.json,order.ts,order.test.ts,cap.json}`; the head comment and signatures of `packages/server/src/advertising/platforms/meta/cap.ts`

## Owns

- `PT/cases/order.json`, `PT/cases/order.ts`, `PT/cases/order.test.ts` (only `set_account_cap`, the fact `cap` and the step names of the limit)

## Settled

- New fact `cap`: "Meta's count at the reading the change was worked out from, in cents; null: none was read". The live reads `cap_before:1`, `cap_after`, `cap_check` are `readAccountCounter` with `{ counterMinor, limitMinor }`; `cap_before` is read **once** in a change.
- The 36 cases, in cents; what is not named keeps its answers with the new names:

| Cases | Now |
| --- | --- |
| `connected`, `prepaid`, `ten_changes_a_day` | as they are |
| `first_new_account`, `first_goes_on`, `first_visible_late`, `later`, `one_unit_left`, `whole_currency`, the three `visible_*`/`one_unit_lower`, `more_than_unit_lower`, `higher_than_asked` | `cap` is the count that stood there; the same limits leave |
| `share_fell` | `cap` 95000, 20000 more, live 110000: **1,150.00**, as before, now without knowing the share |
| `later_own_unknown` becomes `live_ahead` | `cap` 12000, 10000 more, live 15000: 220.00, not 250.00 |
| `first_starts_anew`, `later_starts_anew`, `share_fell_before_again`, `below_unit_before_again` | the second limit is `limitAgain`: 10000; 10000; 7000; refused |
| `first_starts_anew_late` | the last count before was 5000, 200 now: **10000**, not 10200 |
| `again_still_lower`, `again_lower_at_15_minutes`, `again_not_visible` | the second limit is 10000, else as before |
| `first_spent_unknown` | `cap` null: no step, `counter_unknown` |
| `month_reset` | read after the 1st: `cap` 0: 100.00. New `month_reset_unread`: `cap` 12000, live 0: `counter_fell`, no limit leaves, the change waits for the next reading |
| `below_unit_higher_there`, `below_unit_none_there`, `below_unit_there_already`, `below_unit_by_change` | `share_used_up` by `moreMinor` alone |
| `below_spent` | live 12401 with `cap` 12000 and 500 more: `share_used_up`, no request. New `below_spent_race`: live 12100, and Meta refuses with 100 |
| `before_old`, `before_exactly_60`, `share_fell_between`, `share_larger`, `share_unknown` | go: the age of a reading and the share are judged by the core before the change is claimed |

- `check_cap` before a start reads `readAccountCounter` too; the eight `start_*` cases of the limit keep their amounts and ends.
- `order.test.ts`, "the amounts add up": its own rule is written from this table, not from `P/cap.ts`.
- **The second limit leaves** (TADS: a limit lower than the one that stands always leaves, also as a second step of the same change). In every case with `cap_again` it is lower than that of `cap`; `order.test.ts` asks for it.
- New `reading_between_looks`: `cap` 95000, 20000 more, 1,150.00 set; before the look a new complete reading gives `cap` 0 and Meta shows 0 after 100000: the second limit is **150.00** (200.00 less the 50.00 seen spent since 95000), from the count the first one rests on, not from the new fact.
- New `start_no_limit`: the start check finds no limit: refused, the start waits.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S09c.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S09c <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `Cases corrected:`
- every id of the table is there, gone or new as it says; the report names each with its clause; no other case of `order.json` changed
- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/cases/order.test.ts` and `T` pass, but for what `OPEN` of `order.test.ts` names as TADF2S10's
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S09c` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- `P/steps.ts` and any code of the binding (TADF2S10).

## Review

By an agent that did not see the work: work out the amounts of six cases by hand from the merged rule.
