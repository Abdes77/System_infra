# TADF2: review of the plan

Round 1, 23 December 2026: three independent critics (money and completeness, step design, cost). Each finding was checked against the code in `main`, TADS's briefs at `c96fa22df`, TADH's code at `783d0a829` and the spec before it was worked in. "Departure" and "point" are those of `autobuild/PLAN_NOTES.md`. Before: 32 steps, 13 free. After: 30 steps, 11 free.

## Money and completeness

| Finding | What was done |
| --- | --- |
| M1 | Applied. `capRequest` in `P/cap.ts` (S04d), cases in `cap.json` (S01c) and `order.json` (S01a), S10. `cap_before:<n>` after 60 s by `isFresh`, which the names use too (S04c). Departures 1, 2; ask 2 |
| M2 | Applied: `judgeCap` answers `lookAgainMs`; the first limit with spending before it is looked at once more at 15 minutes. S01a, S01c, S04d, S10. Departure 3 |
| M3 | Applied. Confirmed: `wire/src/errors.ts` has 17/1885172 in class `quota`, Q41.1155 of TADS repeats it at the next hour, Q41.1519, 3 never asks `onError` for it. S01b, S10; S07 raises `cap_failed` when it cancels after 24 hours. Departure 6 |
| M4 | Applied in S07 with both cases, and a bound: at most two new limits a day from failed checks, else the 10 changes a day at Meta would be used up. Departure 5 |
| M5 | Applied: ask 3; else S10 owns `PT/run/cap-world.ts`; S05a, point 6 decides. Confirmed in TADSS08a |
| M6 | Applied: `faultyBinding` and the core's seam in S12, S13's three through it, the registering file in the Owns of both; ask 11 |
| M7 | Applied, then replaced by a decision of the chain session: see "After round 1" |
| M8 | Applied: 190 for `listLeads` too (S04a, S01b). Departure 7 |
| M9 | Applied: S09b, S05a point 5 |
| M10 | Applied: S07 with a case; ask 5. With M2 the looks last up to 15 minutes, so it matters more than before |
| M11 | Applied: a condition of S05a (BLOCKED), ask 1. Confirmed: TADSS16 still takes sums of campaigns |
| M12 | Applied: 1546.6 and 1550.5 in S09a, 1546.6 and 1550.4 in S12; the question on `outside.ts` in S05a, point 4; ask 6 |
| M13 | Applied: S06, with a case |

## Step design

| Finding | What was done |
| --- | --- |
| D1, D2, D11 | Applied in S01a (`facts`, `atMs`, `waiting`, `after: null`, repeated steps with `waitMs`, `raises` as the core counts it) |
| D3 | Applied: S02a |
| D4 | Applied: `fields=id`, settled in S01b; S02a reads `PT/fields.json` and depends on S01b |
| D5, D6 | Applied. No import rule covers tests: `fromPattern` in `.dependency-cruiser.cjs` leaves `test/` out |
| D7 | Applied: S01b |
| D8 | Applied: S02b. `readFigures` puts its `fields` together from parts, so a comparison of texts would have failed |
| D9 | Applied: S02a. The fixtures of `getAccount` show that Meta sends `id` as `act_<number>` |
| D10 | Applied: S05a, point 8; the chain session corrects the cases with the replan |
| D12 | Applied: `PT/fixtures.ts` is in the Owns as "repairs only" and out of `protect` |
| D13 | Applied: S03b, two rows |
| D14 | Applied: plan notes, PLAN_NOTES; no path in `protect` that may not exist yet; S13 depends on S12 |
| D15 | Applied: S08 (`tools/checks/env-example.mjs` wants every variable that code reads), S17 |

## Cost

| Finding | What was done |
| --- | --- |
| C1 | Applied: `fullrun`, from a copy, compared with the newest change of code until the review report exists |
| C2, C4, C9 | Applied: S21, S08, S04a on sonnet at medium, each with an opus review |
| C3 | Applied: `kpis`; KAD2 and KAD3 in S20 only when a file of the core changed (`--if-core`) |
| C5 | Not merged: S04d stays apart on opus, as the finding leaves open. M1, M2 and M7 made `P/cap.ts` larger, with time and three rules against the spec, and it is the piece on which money depends |
| C6 | Applied: S02a |
| C7 | Rejected by the chain session: every free step keeps its full `pnpm verify` |
| C8 | Applied: S03c dissolved, media into S03b, the extras into S04b; both are reckoned at 700 to 800 lines |
| C10 | Applied: S15 |
| C11 | Applied: S05a (opus, documents only, no full run), S05b (sonnet, after the replan) |
| C12, C13 | Applied: `fixtures`, `req Q41.1519.4`; briefs name points |
| C14 | Applied: S20's review on fable, limited to its diff and the two reports. The tool cannot choose by the diff; the rule for opus stands in the plan's notes and the brief. S18 and S19 read the added files |
| C15 | Applied: `.tmp/tadf2-verify-<step>.log`; `verified` also refuses a log older than the newest change of code. The `why` of S09a and S10 says why sonnet is not enough |

## Not applied as asked

- **C5**, **C7**: above.

## Found while working the findings in

- With M2, a cap stays in flight for up to 15 minutes, for a second request up to 30. Pauses and lowering changes do not wait for it (S07).
- The rule of 60 seconds, new for the cap and in the spec for the names, makes `nextStep` depend on the time. After a lost answer the core may be given another step than the one in doubt: point 15, S05a point 3, ask 4.
- TADS replanned meanwhile: Q41.1519, the end day from the ad sets and the rounded budget in `outside.ts` are in its briefs now. The old points 11 and 15 were corrected.

## After round 1

- **Decision of the chain session, 23 December 2026, on M7 and departure 4.** Round 1 ended with "ask for exactly one whole unit". That could be up to 0.99 more than is left. Now: never more than spent plus the share left; with less than one whole unit left no limit is changed, our campaigns of the account get a safety pause, starts are held, and the next limit comes with one whole unit. No live point,
  no `belowUnitConfirmed`. Changed: S01c (which also corrects the cases of `order.json` S01a wrote for the older rule), S04d, S05a, S07, S08, S10, S16, S17, S19, S20, PLAN_NOTES.
- **Found while working it in.** With 0 left and a limit that leaves 0, `check_cap` would have allowed a start, because 0 is not above 0: a start now needs one whole unit of the share. The second request of a change (`cap_again`) can meet a used-up share too: it is refused, the first and too high limit stands, and the pause covers it.
- **From S01a's review**: Q41.1546, 5 with ad sets that have no end day: `end_day_unknown` (point 20).
- The brief of S01a still holds the older rule for small amounts. It is done and not edited; S01c's brief wins.

## Warnings of `validate`

- "milestone M1 has 15 steps but no integrate step": answered in `autobuild/PLAN_NOTES.md`.

## Replan of 25 December 2026

Drafted in a separate worktree while S04a was reviewed. No fresh critic has read it yet. S01a to S04a are done; their briefs are not edited.

- **New steps:** TADF2S04e (currencies; the links in capitals of TADK-F4; the fixture that shows a dropped page of `listConversions`; TADF2-9), TADF2S04f (spending by country). Both before TADF2S04b.
- **New rule:** managed rows in the United States only: `P/us-only.ts` and the frozen cases in S04c, called in S08, S09a and S09b, attacked in S12, S13 and S17, reviewed in S19. S04c writes the new cases of `order.json` and the code; the plan fixed the cases and their ends, so the builder chooses neither.
- **From the reports of S01b to S04a:** a dropped page of `listConversions`, `dayBegins` (S04b); `marker_not_compared` (S12); figures of B's campaign inside A's account, the answers the wire hands on (S13); Meta's own unit in the generated accounts (S04d); a name nobody can read (S04c); the owner of an id (S05b, S13). The points "For TADR" are gathered by S04b, as before.
- **S05a** has points 10 to 15: the location fee (BLOCKED when missing), the places in `facts`, the door, unknown currencies, the asks of TADS, TADK's points; and what the merge of `main` needs.

### Round 2: the money critic on 5ef62a2a0, 25 December 2026

Each finding was checked against the code first; all eight held.

| Finding | What was done |
| --- | --- |
| 1 `known` claims too much | S04f: `COUNTRY_IS_SERVED = false`, the list of ISO 3166-1 for later, TADF2-10; S08 (`country_served`, the test that ties both), S16 |
| 2 a pause or a cut abroad held up | S04c (`raisesSpending`, 14 cases more), S08 (through the registered binding), S09a, S12 (`places_asked_always`) |
| 3 PKR | S04d: one unit off, `leastShareMinor`, `cap.json` corrected; S07 and S10 use the same least share. The first limit has a larger rest (days rounded up one by one), which `judgeCap` closes with `again` |
| 4 the fee | S05a, point 10 in two parts; S19; ask 13 |
| 5 the key of a second change of a day | S07, S05a point 9, ask 16. Found with it: the same holds for a second start of one campaign |
| 6 cases without places | S04c, S09a |
| 7 80 km, the cities, Alaska | S04c |
| 8 | S19 |

### Small replan of 25 December 2026, after TADH and TADK landed

- Two attempts of S04f failed on the report and the log alone. Every remaining brief begins "Done when" with the log's path and the report's lines, and `tadf2-checks.mjs paper <step> <copy>` asks for the same as the gate, from `plan.json`.
- New step TADF2S04g; S05b loses the door. Text limits (order 577): S04c, S04g, S09a, S12, S05a point 16.
- From S04e's report and review: `invalid` `bad_currency` for a wrong pair, an empty list too (S05a point 13, S08). From S04f's report: the form of a row with `country` is invented (S16). S04f's review was not finished when this was written.
- TADR's plan (draft, 6a79b0478) takes all our points "For TADR", some in another form: `kit.ts`, `SpeakerLook`, `changed` in the place of `HEARD_AS` (S05a point 7, S05b).
- **Order 616** (the rule of the United States once, in TADR's shared ground): `P/us-only.ts` and `raisesSpending` are out of S04c before they were built; S04g, S05a, S05b, S08, S09a, S09b, S12, S13, S17 to S21 follow the shared rule. The cases of `order.json` stay as the proof. The tables above name the older form.

### Replan of 25 December 2026, evening: the bell for leads, the names of TADS and TADR

- New step TADF2S04h (found by TPO9). Meta's page on `subscribed_apps` was read again: DELETE has no parameter, dissociates the whole app and wants the app's own token, so it is never used; no page says whether POST replaces. The door of `main` (fccd63fb6) lets GET, POST and even DELETE through when the Page is owned; run in a scratch copy.
- The contract's `subscribeLeads` is not closed but asks for the reading at run time: so the 31 operations of the contract and their fixtures stay complete, and a caller who knows only the contract sends nothing.
- Names of TADS (6dc33890a) and TADR (fd3f60859) in S05a, S05b, S07 to S10; the wire's `splitByCountry` leaves in S05b. TADS plans most of S07: S05a, point 9 says what is left of it.
- Every report has `For the screens:`; needs a customer must act on have a name and a link (S06).
- S04b was being built and is not changed: S04h adds to its files.

### The core reckons the limit (TADS cd34e15db, 25 December 2026)

- **Gone from us:** the share in the request, `atMost`, the second `cap_before` after 60 seconds, the unit off in PKR and `leastShareMinor`, the pause `system_share_used` with `share-used.ts`, the cancelling after 24 hours, the daily comparison.
- **Ours:** the count also without a limit (`readAccountCounter`, S04h: `getAccount` drops it), the text Meta takes and its rounding, the looks over 15 minutes, the second request, the check before a start, the refusal below one whole unit.
- S04d stays free: it takes plain numbers and no type of TADS, and it judges what holds under any answer to asks 25 to 29. The cases of `cap.json` change there, those of `order.json` in the new TADF2S09c, after TADS is merged. S07 shrinks to the wait for the first limit.
- **Found while working it in:** our own second request asked for the new count plus the rest (102.00 with 2.00 counted anew); that is the mistake TADS names. `limitAgain` asks for what is left of the change.
- The lock for each Page is TADI's (notes, 24).

### TADS's verdicts on the five cases (25 December 2026, on paper)

- S04d can be built when the chain session writes "confirmed"; what another result would change stands in the notes under "The verdicts". It also takes the name of ours that is too long (review of S04c).
- **S07 builds nothing any more.** It is a proof with our binding, after S10; no file of the core is ours to change there or in S20 but the lines of S06.
- Asks 30 (a limit in doubt and a newer reading) and 31 (two sums that begin on different days) are new.
- From S04h's report and review: S05a (point 17), S05b, S08, S16. From order 764: no suite of ours in the acceptance run (S21).

### S04g was blocked, rightly (25 December 2026)

- New step TADF2S04i before S04g: the door reads the one long number Meta wants, by its exact text, at one place. The way (`JSON.rawJSON` and the comparison with the text) was tried in a scratch file over 27 bodies; no line of the door was changed. S04g takes its saved files up again.
- `tadf2-checks.mjs free` counts what stands in `origin/main` as there: without it S04d, a free step that now comes after S04i and S04g, could never pass.
- S05a, S09a, S14, S18, S20, S21 follow.
