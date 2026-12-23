STATUS: DONE

Below `packages/server/test/advertising/platforms/meta/cases/`: `countries.json` (250 places), `names.json` (42 cases), `cap.json` (23 `ask`, 34 `request`, 47 `judge`, 26 `start`), `raising.json` (36 operations), the readers `judgments.ts`, the test `judgments.test.ts`, and the corrections of `order.json`.

## Done when

- **`judgments.test.ts`** (229 tests). 250 codes, each once, sorted. `europe` equals the 34 of Q41.1547 and those in the wire's note of `createAdGroup`; `near` holds all of `NEAR_EUROPE` and is true exactly up to 80 km, but for one named exception, `IM`. `raising.json` has exactly the 27 operations of the wire, the four of the manager and the five extras.
- **The numbers of cases** are above the minimum, and the test checks the edges on both sides: 512 and 513 characters; 99 and 100 cents left, from the change and from the share (JPY, TWD, BHD and PKR have their own pair for the share); one unit lower and a cent more than that; 14:59.999 and 15:00 minutes; just under 5 % and exactly 5 %. For each row of `ask` the wire's `setAccountCap.build` is called and its body compared with `writes`. The rules stand in the test a second time, so a slip in a number shows.
- **`order.json`** is corrected (below). `node autobuild/steps/tadf2-checks.mjs tests` with `judgments.test.ts` and `order.test.ts` (full paths): `ok`, 1,154 passed.
- One fault planted in each of the five JSON files was found by the tests. The faults were then taken out: the files were made again from their generator, and a diff showed that only the planted lines differed.
- `free`, `untouched`, `types`, `scope TADF2S01c`: `ok` each; `fullrun TADF2S01c`: `ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, run before the full verify on the same files.
- The full `pnpm verify` ran once, to its end: `verify: ok in 1426.2 s`, `TADF2-EXIT 0`. No code changed after it.

Verify: exit 0

Rule 14: the brief names the packages for the map: `world-atlas` 2.0.2 (ISC, data of Natural Earth, public domain) and `topojson-client` 3.1.0 (ISC). Both were used in the scratchpad only; nothing of them is in the repository, only the numbers. No other search was made. The readers use `zod`, which `packages/server` already has.

Map: `countries-10m.json`; each edge cut into pieces of at most 2 km, put on the WGS 84 ellipsoid, and the least distance from points to edges taken in both directions.

- Cut by place: France into FR, GF, GP, MQ, RE, YT; the Netherlands into NL, BQ; Norway into NO, SJ, BV; New Zealand into NZ, TK. Ceuta, Melilla, the Chafarinas and the other islets off Morocco are on the map as Spain. The four parts of the map on Cyprus count as CY.
- The map gives Morocco the part of Western Sahara it holds. EH was cut off at 27 40 N, 8 40 W: 98 km instead of 292. Neither is near.
- One small island was added by hand: Chicken Rock, south of the Isle of Man, from `en.wikipedia.org/wiki/Chicken_Rock` (54.03785 N, 4.83858 W). Other islets the map lacks were not searched for one by one; they could move a distance by a few kilometres.
- **Difference from the spec, the only one:** `IM` is 83 km from Ireland (86 from the main island). It stays in, with its distance.
- **No country had to be added.** The next ones after 80 km are EH (98), SY (103), VC (117) and VG (134).
- For the review: DM 27, LC 33, DZ 21, TN 70, LY 258, IM 83, AG 60, LB 160, SR 0.

Cases corrected:

- Changed, now only `cap_before:1`, then `failed`, `share_used_up`: `set_account_cap.below_unit_higher_there`, `set_account_cap.below_unit_none_there`, `set_account_cap.below_unit_there_already`. Their requirement is now Q41.1548.4 instead of .3.
- New: `set_account_cap.one_unit_left`, `set_account_cap.below_unit_by_change`, `set_account_cap.below_unit_before_again`, `set_status.start_share_below_unit`, `set_status.start_share_zero`, `set_status.start_one_unit`, `create_ad_group.end_day_none_there`, `create_ad_group.end_day_one_missing`.
- A comparison by id with the file before shows that the other 132 cases are the same.
- Every other case of `set_account_cap` and `set_status` was read for the older rule: none holds it. All ask for one whole unit or more, and all starts have a share of 100.00 or none that is known.
- `order.test.ts`, "the amounts add up", no longer knows the smallest amount of one unit. It is stricter now: it also takes the cases that end after `cap_before`, and wants the right refusal there. A new block works out every case with `check_cap`.

Not clear in the spec:

1. **Several names wrong at once.** I chose: a missing name before a too long one, our own missing name before the customer's, and in a connected account `dsa_unclear` before a missing legal name.
2. **Spaces and blanks.** A blank name counts as missing, names are set without the spaces around them, and the 512 characters are counted after that. Capital letters count: another spelling is `other`.
3. **`state` when a wanted name is not known.** When both names stand there it is `other`, because nothing can be `same`.
4. **`atMost`.** A second request that would pass it is cut down to it, not refused. What is left is never under one whole unit, since the second count is lower than the first.
5. **`lookAgainMs` in the last minute.** The brief says 60,000 up to 15 minutes, and `cap.json` has it so at 14:59.999. "The amounts add up" in `order.test.ts` still reckons with what is left of the 15 minutes when that is less. No case of `order.json` lies in that minute, so nothing contradicts today; I left that line, because it is not among the corrections named.
6. **`km` of the 34 places** is 0, with `near` false: a place is no distance from itself.

Provides: from `cases/judgments.ts`: `countries(): Countries`, `namesCases(): NamesCase[]`, `capCases(): CapCases`, `raising(): Record<string, Raising>`; `readCountries(json: unknown): Countries`, `readNamesCases(json: unknown): NamesCase[]`, `readCapCases(json: unknown): CapCases`, `readRaising(json: unknown): Record<string, Raising>`; the types `Country`, `Countries`, `NamesCase`, `Cap`, `AskCase`, `RequestCase`, `JudgeCase`, `StartCase`, `CapCases`, `Raising`.

Not confirmed: no page of Meta was read, and no request or answer was written that a fixture does not show.

Deviations: three long names in `countries.json` are shortened (GS, IO, TF) so that each country stays on one line. `order.ts` needed no change. `docs/DECISIONS.md` has five new lines under `## Final build, track TADF2`.

Skipped: none.
