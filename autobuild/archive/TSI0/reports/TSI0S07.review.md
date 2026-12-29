# TSI0S07 review (Review F)

Two holes in the generator of KSI 1 were closed; nothing else needed a change. The readings of KSI 2 and all 105 lines of `misses.json` stand: I measured the three kinds of reading again with code of my own, and they agree.

Changed in src: none

No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`). No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row; the samplers are written from published methods, as the builder's report says.

## 0. What the step changed in the guards

`git diff f6fa7b4ef -- packages/automations/src` (working tree included) is empty, and `packages/automations/test` only gained `histories.json`. The builder's `Changed in src: none` is true. There is no `test/kept.test.ts`, rightly: no history broke a rule of the package.

## Problems found and what I changed

1. **Medium: the generator never made an act without a known list of staff limits.** Every `mayAct` got a list. A package that treats "no list" as "no staff limits" (it opens every staff limit) passed all 100,000 histories. Changed in `tools/kpi/automations-kernel/histories.mjs`: 8 % of the acts now come without a list (not handed in, `null`, or without values). The harness's own second evaluation (`brokenLimits(null, act)`) says that such an act keeps no limit of the staff. A fault of that kind now breaks rule 2 in 516 of 3,000 histories.
2. **Medium: the generator never made a watcher's mark that is no time** (plan P11: that is silence). A package that reads such a mark as "heard" passed. Changed in the same file: 30 % of the events `silent` make the mark unreadable while the watcher is silent; the harness's truth is silence at once, in every stage. A fault of that kind now breaks rules 5 and 8 in 278 of 3,000 histories.

Both are drawn from a stream of their own (`seedOf(seed, 4, index)`), so the events of before are unchanged: still 3,997,475 events, and each of the eight kept histories still comes from its seed and index (checked). Both are in `MUST_HAPPEN`, so the gate fails if they stop happening: 37,655 acts without a list and 105,572 states with an unreadable mark in the full run. Tests added in `tools/kpi/test/automations-kernel.test.ts` (39 tests, were 37): each new event against the package (nothing breaks) and against a fault of its kind (its rule breaks). One line added at the end of `docs/DECISIONS.md`.

Readings after the change: KSI 1 still 0 of 100,000; KSI 2 untouched (105 of 484 cells missed, the same numbers); planted faults 8 of 8, four counts moved: rule 1 100 (was 101), rule 4 2,118 (2,123), rule 2 3,958 (3,917), rule 5 1,527 (1,318) of 5,000. The builder's report still shows the older four.

## 1. The target of KSI 2, and `misses.json`

**Are the readings right?** Checked with simulations of my own (scratch, own generator, the package asked directly, no code of the harness):

| What | Tool | My own run |
| --- | --- | --- |
| One count at 5 % of units, quiet | 1.95 to 3.42 % per cell, about 2.65 % | 2.57 % ± 0.09 of 120,000 |
| One count at 5 %, busy | 4.2 to 5.7 % | 5.3 % ± 0.8 of 3,000 |
| Failures at 2 %, busy | 2.9 to 4.2 %, mean 3.6 % | 3.2 % ± 0.3 of 15,000 |
| Three shares, 20 %, quiet, a look an hour | four figures 1.29 % ± 0.38 | 1.23 % ± 0.28 of 6,000 |
| Breakdown, mean 1, working hours, 1 and 2 tenants | 7 and 30.5 min | 7 and 32 min |
| Breakdown, mean 1, peak, 1 and 2 tenants | 54 and 96 min | 48 and 117.5 min (quartiles 16 to 312, 40 to endless) |
| Breakdown, mean 5, peak, 1 and 2 tenants | 10 and 40.5 min | 10 and 31 min |
| Sent back by a burst by chance | 0 of 300 | 0 of 300 in all eight cells I ran |

The halved result at 5 %, two points lower, quiet (84.4 %) matches what planning measured (about 85 %, P25); I did not measure it again.

**`misses.json`, by group (every line has its own reading; all 105 are judged cells with enough trials):**

- 75 lines, one count above 3.5 % in busy traffic. Readings right. Reason holds, with one correction of wording: the split does not "err 1 in 1,000 at each event"; it is asked again at every event at a fixed 1 in 1,000, and nothing corrects for asking so often, so the chance grows with the number of events (it would keep growing with more traffic). A fault of the **rule**, not of the code. For failures at 2 % the true value is about 3.5 %, the target itself: which 12 of the 21 busy cells are listed is chance, and another seed would list others. The gate is still safe, because the seed is fixed.
- 21 lines, all causes above 15 %: every busy cell. They follow from the counts; no cause adds anything. Rule, as above.
- 1 line, halved result at 5 % −2 quiet, 84.4 %: too few units (3 % halved is 1.5 points; 8,000 units). Neither code nor rule: the **traffic** of the design's simulation is too small for that cell. Busy finds it in 100 %.
- 8 lines, breakdown: seven with the peak hour, one with 2 tenants in working hours. Readings right. Reasons hold: one threshold for the whole day from the worst 10 minutes (peak), and the larger of two tenants left out so that 6 or 7 failing units are left against a least of 10. A fault of the **rule**; design 5.4 itself says both ("that hour sets the threshold", "with only 2 to 4 tenants it still can"). Here the **target** of 15 minutes contradicts the design's own 8 to 41 minutes.

**The target (D64: 5 %, 3.5 %, 15 %).** Sound for the traffic the design simulated: quiet gives at most 2.1 %, 3.4 % and 11.5 %. It cannot hold for any traffic, because of the uncorrected split above; 60,000 units a stage is already beyond it. Going back to 5 % for all causes would miss everywhere (quiet: 9.2 to 11.5 %). Two things the owner should know when judging it:

- D64's reason "an equal version would not win anyway" does not cover stage 4. There the version has won. In my runs a count at 5 % sends back about 0.4 % of them in stage 4 in quiet traffic and about 1.6 % in busy, so all four counts together about 1.5 % and about 6 % of winners.
- The four figures meet 5 % with a wide margin only because a look is an hour and stages 1 and 2 fill within their first hour. With a look after every unit my runs give 0.9 to 1.2 % for one share (the design's 0.9 %), 2.7 to 3.5 % for three, so about 4.6 % if all four figures were shares at 20 %, two points lower. Still met, but narrowly. The builder's report says the hourly look explains the low figures "partly" (0.4 to 0.8 against 0.5 to 0.9); I measured about half (0.41 against 0.93 to 1.06 at 20 %). The 30 stays.

Number wrong: design 5.4, "3 to 12 minutes (median) for a breakdown in office-hour traffic" with 2, 5, 20 and 200 tenants at a mean of 1: with 2 tenants it is 30.5 minutes (my run 32); 18 with sizes of 67 and 33 %.
Number wrong: design 5.4, "8 to 41 minutes (median)" where one hour has four times the mean: 54 to 96 minutes at a mean of 1, 10 to 40.5 at a mean of 5.
Number wrong: design 5.4, "about one equal version in ten goes back wrongly": 9.2 to 11.5 % with the design's traffic, 16.4 to 19.7 % with 60,000 units each in stages 3 and 4.
Number wrong: design 5.4, one tenant with 60 failing units "in up to 14 % with 2": at most 0.7 % here; not reproduced, and on the safe side.

## 2. My own histories, written before I opened `tools/kpi/automations-kernel/`

36 histories in a scratch folder from design 5.4 to 5.8, run against the package: a silent watcher in each of the four stages, freeze in each stage, two bursts (the 96 hours, a third burst, a touch during them), new code and a rollback of code, a format that changes, contents that fail the check in seven ways, a tenant that leaves (no place, counted as −1), the cap, a state that cannot be read, a whole life from written to returned in stage 4 and put back by staff, the split table of the design, stages and ticks. 35 passed. The 36th was my error, not the package's: a unit drawn for the new version, in a process that cannot read the old one, gets the candidate, not counted (P29); I had expected the base.

What mine made and the generator never did:

- an act without a known list of limits, and a mark of the watcher that is no time: **added**, see above;
- a candidate in a state other than `trial`, `checking`, `refused` or `returned` while the trial stands (`ready`, `kept`, `no_better`, …); the package refuses all of them in my history. Not added: the harness ends the trial when it sets such a state;
- a process whose own revision of the limits lags behind; contents broken in other ways than a wide number, a long text or another format; a stored least of 0 for the burst; leavers among whole tenants as −1. Not added: none belongs to one of the eight rules, and S03 to S06 have cases for each;
- more than two processes or three tenants (the builder says so too).

Three things for the caller's steps (TSI3), none a fault against a rule of 5.7:

- In stage 4 a unit of the old arm gets the stored old text also when that text is code of another build than its process, and is counted. Q44.105 rule 5 says so by the letter ("the version in use"); design 5.8 ("during a trial this holds for the old version too") can be read the other way.
- An act that has no staff limit passes on the limits of the code when no list is known. Design 5.6 says "without any known list the act is refused" of every act; the caller has to refuse there.
- The case above (the candidate given, not counted, when the old version cannot be read): its failures do not reach the split, only its touches do.

## 3. The harness

- **Its own truth:** yes. Which versions are out, what was checked against which limits, when the watcher was heard, who is frozen, who was drawn while the draw was open: all kept in `World` and compared with the package's answers; a disagreement the other way (closed without a reason) stops the run. One place takes the package's word: a `stay: 'elsewhere'` starts the 96 hours again without the harness asking whether a burst put the version in use. It cannot hide a broken rule.
- **Faults found for the right reason:** yes, each by the rule or target the brief names, in 56 to 3,958 of 5,000 histories; the two of KSI 2 at 100 %. The weakest is `burst-swings` (56).
- **A target met by the choice of the traffic:** no verdict depends on it, but the four-figures reading does (see 1). The peak pattern spreads over 24 hours and the tenants' sizes are steep; both are the harder choice for the breakdown and are in `docs/DECISIONS.md`.
- 3,334 trials per cell, the least the brief allows, with 30 to 39 s used of 60. More would fit on this machine; I left it, because the gate is strict on 60 s and the misses are far from their targets except failures in busy traffic.

## Commands (alone on the machine, after my change; all exit 0)

| Command | Run 1 | Run 2 |
| --- | --- | --- |
| `node tools/kpi/automations-kernel.mjs --only KSI1 --gate` | 27.8 s | 23.8 s |
| `… --only KSI2 --gate-known` | 32.9 s | 30.6 s |
| `… --plant all --gate` | 14.8 s | 14.3 s |

With the seconds taken out, the two runs of each print the same.

- `pnpm exec vitest run packages/automations tools/kpi/test/automations-kernel.test.ts`: 24 files, 982 tests passed; the slowest `it` 1.1 s (it starts workers).
- `node autobuild/steps/tsi0-checks.mjs src-changes`: `tsi0 src-changes ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `git status`: no change of `autobuild/kpi.json` and `docs/KPI_LOG.md`.
- The full `pnpm verify` was not run: the brief forbids it for this review.

Files I changed: `tools/kpi/automations-kernel/histories.mjs`, `tools/kpi/test/automations-kernel.test.ts`, `docs/DECISIONS.md` (one line at its end).
