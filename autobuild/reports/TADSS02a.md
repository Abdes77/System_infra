STATUS: DONE

163 attack cases in nine files, a reader (`attackCase`) and its test. No product code. Attempt 2 changed only this report: in attempt 1 the lines `Provides:` and `Left out:` had their answers below them and not on the line, so the report check failed.

Done when:
- `cases.test.ts`: ids unique and well formed, each group present, every member filled, an unknown id throws. `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/attacks/cases.test.ts`: 68 passed, "tads-checks tests: ok". The test also holds a table of every item of Q41.1195 and of the brief's extra list with the cases that try it, so a dropped case is missed.
- `node autobuild/steps/tads-checks.mjs attacks --complete`: "attack cases: 163, ... run 0", "tads-checks attacks: ok" (none is run yet: that is the later steps' work).
- `free` and `scope`: ok, run again in attempt 2. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, run in attempt 1 before the last wording changes in the JSON; the full run below has the same three phases on the final files.

Verify: exit 0 in 1792 s (1556 test files, 59375 tests)

The run is of attempt 1 and was not repeated: no code changed since. 48 of its tests are skipped; none is in this step's file. A first full run was stopped by the builder after a minute to correct a case; it is not counted.

Cases per group: routes 19, foreign-ids 25, claim 27, door 20, people 16, lying-platform 15, clock 13, others-money 18, leaks 10.

Left out: what has no case of its own, per group, and why:
- routes: a tenant deleted while it claims (A1-7 takes a closed and an unknown tenant; the lock against deletion is TADSS05c's own test); routes of kind `form` and `hook` (same functions; claimed by TADSS16 and TADI).
- foreign-ids: ids of conversions and leads as separate cases (`owned` treats them like the objects tried; TADI and TADC bring the calls).
- claim: the lock order and all seven kill points (tests of TADSS15c, TADSS17 and TADSS29b; A3-16 takes the dangerous point); an endless row of refusals (TADSS20a: it costs nothing).
- door: hosts and redirects, and the seal's effect on the door (TADH's code and tests).
- people: each procedure at each billing stage (the K2 matrix of TADSS25c); A5-11 and A5-12 take the two that matter for money.
- lying-platform: an unknown currency inside a figure (`WireFigure` has no currency; A6-13 takes the account's); a report that says `done` without a link (TADSS22b); a person's copy that carries our marker while our create is still in doubt. Q41.1154 then removes the younger object, which may be the person's: for the reviewer and TADSS17 to judge.
- clock: the day of 23 hours (`spans.test.ts` of TADSS22b); a missing exchange rate (TADSS12a's own test).
- others-money: a tenant that wakes its own jobs without end (one row per tenant and kind, so nothing grows).
- leaks: a token echoed by a platform (the gate in `packages/egress` replaces it, with its own tests; the simulator stands before the gate and could not show it).

Rule 14: no search needed, the cases are specific to this product. Used: `zod` (installed) for the form of the files, JSON imports as in the other tests. No new package.

Deviations: six points, for the reviewer:
- Each case has `why` beside the members the brief lists, for the arithmetic; `expect` is a list, one thing to check per entry.
- The id is `A<number of the group>-<n>` (`A1-1` is the first of `routes`).
- The names (T1, a1, c1) and what holds unless a case says otherwise stand once, at the top of `attacks/cases.ts`. Later builders must read that comment with their cases.
- Four answers that spec and briefs leave open were settled on the safe side (A2-17, A6-13, A6-1, A6-4; line in docs/DECISIONS.md). The reviewer should look at them.
- To get the sums right I read more than the brief lists: the later briefs, design part 41 sections 4 and 11, and, read-only, TADK's spec and source on its branch. After the sums were worked out by hand I ran 10 of the money cases (A3-3 to A3-7, A7-1, A7-3, A8-14, A8-15, A8-17) through that guard in the scratch folder: same verdicts and amounts. Nothing of it was copied into the repository.
- Two cases follow rules that the TADK source I ran does not have yet. A7-4 (a month of 31 days after February): it refuses with `no_end_day` alone and counts 28,000. A7-5 (`total_cap` in two months): it allows the raise. NOTES section 8 says TADK plans the first and repaired the second in TADKS13A. TADSS13 and TADSS15c must check both against the merged kernel.

Size: 0 product code + 2,304 lines (2,087 of them JSON).

Provides: `attackCase(id: string): AttackCase` and the case files, in full:
- `packages/server/test/advertising/attacks/cases.ts`: `attackCase(id)` throws for an unknown id; `ATTACK_CASES: readonly AttackCase[]`; `ATTACK_GROUPS`; types `AttackGroup`, `AttackCase { id, title, given, attempt, expect: string[], why, step, group }`.
- Cases per step: 05a 2, 05b 4, 05c 8, 05d 1, 08a 1, 09a 2, 09b 4, 10a 6, 10b 10, 11a 6, 11b 9, 12a 4, 12b 3, 13 3, 14 4, 15a 3, 15b 8, 15c 14, 16 4, 17 6, 18a 1, 18b 4, 19b 2, 19c 4, 19d 5, 20a 2, 20b 1, 21 6, 22a 4, 22b 2, 22c 1, 23 2, 24a 3, 24b 2, 25b 3, 25c 7, 26a 5, 26b 3, 27 1, 28 3. None for 00, 03a, 03b, 04, 07b, 08b, 18c.

Skipped: none. No live check in this step, no screen for `autobuild/UI_DEFERRED.md`.
