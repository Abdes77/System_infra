<!-- The one independent review of the design of part 44 on Fable (autobuild/COORDINATION.md section 13 point 4),
     of head 0c2c4bcef of claude/design-part-44, 22 December 2026. Started by chain E's chain session; the reviewer
     did not see how the design was made. Kept as the record of what the design was corrected against. -->

# Review of the design of part 44 (automations that improve themselves)

Reviewed: the worktree at `/tmp/claude-0/s/628264993050/scratchpad/wt-d44`, head `0c2c4bcef`, against `origin/claude/fervent-bell-si90zv`. No repository file was edited, no build, test or database was run. I wrote two small simulations of section 5.4 in `/tmp/claude-0/s/628264993050/scratchpad/review-d44/sim.mjs` and `/tmp/claude-0/s/628264993050/scratchpad/review-d44/sim2.mjs`.

## Findings, most serious first

**1. Blocker. `autobuild/specs/TSI0/SPEC.md` Q44.105 (against design 5.5): the old arm is counted while the new arm is not.**
- What is wrong: while `full`, frozen, on an old limits revision, or with the candidate not in state `trial`, arm `new` gets the old version "not counted", but arm `old` stays "counted". Only the silent watcher is treated the same on both sides. Design 5.5 says units that come while the most is reached are not counted.
- Failure: the harm of 5.4 is only unbiased when a counted unit could have gone either way. In my simulation (caps 50 and 500, busy traffic, equal versions) a drift of one point against the 28-day mean (20 % to 21 %) sent back 91 % of equal versions, and two points sent back 100 %. A version half as good (20 % to 10 %) on a day two points under the mean was found in only 20 % of runs, against 100 % with proper draws.
- Correction: one predicate "the draw is open" (stage 1 to 3, takes part, not frozen, not full, watcher alive, candidate `trial`, revision current). Both arms are counted only when it holds. Add it as an eighth rule of 5.7, and make KSI 2 simulate caps with busy traffic and a drifting mean.

**2. Blocker. TSI1 Q44.208 (`fact_not_on_page`), TSI5 Q44.605 (`price_not_listed`, `private_data`), design 5.2 and 5.4: `never` limits are mapped to checks on what the model wrote.**
- What is wrong: 5.4's own table calls "refused by the output check" a failure, judged by the split between new and old. The specs make the same checks `never` limits, where one touch returns a candidate and three in 24 hours return the version in use. `verifyFacts` (`packages/knowledge/src/extract.ts:200`) and `guardReply` (`packages/server/src/inbox/ai/guard/guard.ts:411-412`) drop model output at some rate for any prompt, the base included.
- Failure: every candidate of `knowledge.extract` and `inbox.reply` goes back on the first slip of the model. Every improved version in use cascades back to the base, and the base raises the critical alert `automation_base_failing`. Nothing ever wins. A stand-in model does not slip, so the tests of TSI3 pass and it shows only live.
- Correction: a `never` limit may only rest on a fact that code computes independently of the model's sampling. Output-check refusals are failures, compared by the split. No trial begins while the version in use touched that `never` code in the 28 days before.

**3. Blocker. Design 5.5, TSI0 Q44.110, TSI1 Q44.205: the share grows on a clock, not "as its figures hold" (REQUIREMENTS 18).**
- What is wrong: stage 1 ends after 24 hours "or the most is reached", stage 2 after 3 days. The figures finish after 72, 336, 720 and 1,440 hours, and reach the platform only through the daily job `automations.results`. For tenant units the comparisons at the end of stages 1 and 2 cannot happen (5 tenants, no finished figure), and stage 4 has none.
- Failure: a candidate reply version has 50 % of conversations from day 4, and its `converted` figure is first comparable after day 30. Candidate advertising rules run half of all taking-part tenants' budgets for about 60 days before anything is compared. "At most 5 minutes after the totals" hides a delay of up to a day.
- Correction: each automation declares at least one early figure. `nextStep` ends a stage only when `harm.enough` is true for it and it is not worse. A stage's least time is at least that figure's `after`. For tenant units stage 2 ends only after a comparison with 15 tenants on each side. The results job runs hourly for units of an open trial.

**4. Should. TSI4 Q44.506, TSI2 Q44.309, TSI3 Q44.409, `docs/OPEN_QUESTIONS.md` C44.3: the monthly amount does not bound what the part spends.**
- What is wrong: C44.3 tells the owner "100 US dollars for all automations together … at the amount it stops". Only the improver stops. The gate has its own 2,000 calls a day, and grading (50 units a day per trial) and replays (40 tenants times 10 units, twice, per candidate) have no ceiling in money.
- Failure: spending several times the amount the owner was told. At 100 dollars, with at most 10 per attempt plus a gate of about 1,440 turns, about three attempts a month for six automations.
- Correction: one monthly ceiling for every call written to `automation_ai_use`, enforced where it is added, with what each caller does at the ceiling. Reword C44.3 with an estimate per purpose.
- Also: nothing stops a version from making a tenant's prompt much longer. Add a tokens-per-run figure, or a `most` limit against the base's length.

**5. Should. TSI0 Q44.104, design 5.2 and section 14: a staff limit with no value "does not refuse", and trials still run to 50 %.**
- Failure: before staff confirm `discount_percent` or `messages_per_person_day`, a candidate acts for half of real cases with no such limit. REQUIREMENTS 17 speaks of "small tests" in *show staff first*.
- Correction: while the list is not `complete`, a candidate stays at stage 1 or 2 with its cap, or a staff limit of kind `never` without a value refuses for candidates.

**6. Should. Design 5.4 failures row, TSI0 Q44.108 and Q44.109, TSI3 Q44.405 and its "Decided by default": the failure rule is under-specified, and its arithmetic exists twice.**
- Runs or units: a job that retries one failing unit three times at 5 % gives a chance of 0.000125, so one bad page returns a version for all tenants. Count distinct `unit_hash`.
- Which failures and which share: `automation_problems` has no stage or "counted" column, and failures of the old version from tenants not taking part would dilute the split. Count only counted units, per stage, with that stage's share.
- "The automation's usual number" is not defined.
- In stage 4 (share 0.9) about 66 failures in a row are needed, and the burst rule only applies "later". Apply the burst rule from the first day.
- The duplication: acceptable for the integer rules. A binomial tail in plpgsql will not agree with JavaScript at 0.001. Have the package produce a table of whole-number thresholds per stage, let SQL only compare integers, and compare the whole finite domain instead of 10,000 random cases.
- Say explicitly that the tick's `shouldReturn` over the totals (Q44.406) is the second line when SQL fails to return.

**7. Should. Design 9.2, decision D14, TSI6 Q44.707: the reading of A21 is new and unconfirmed.**
- What is wrong: `docs/design/part-41.md:585-597` says "Never between tenants, not as an average either, and never as training data". The written confirmation it asks of Meta or a lawyer (line 874) covers between platforms only. D14 extends "our own data" to choosing, from tenant A's leads of Meta campaigns, the rules that run tenant B's.
- Whether the reading holds: it is consistent with A21's own logic, but nobody has confirmed it. I did not read Meta's terms.
- Safe default: the three advertising automations are registered and gated on the invented market, but no real trial across tenants starts until a fourth point is added to that confirmation and staff set a switch, as `move_between_platforms` already works.

**8. Should. Design 5.6 and 5.8, TSI1 Q44.202 and Q44.203: the emergency exit and code deployments.**
- (a) `base` for all still needs `automation_state` on every run, and a failed read fails the run. A fault of this part stops inbox replies with no switch. On a failed read, run the process's own base, not counted. Say that under `base` no unit row or total is written.
- (b) The admin tick registers the base. A code version becomes in use only when its content is new. A deployment rolled back has an old hash, so the newer text stays in use. A tenant app deployed before the admin app runs the old text in the new frame. When the version in use has origin `code` and its hash differs from the process's base, the process should use its own base.

**9. Should. TSI4 Q44.504 against decision D8; `packages/ai-evals/src/grade/checks.ts:215`: the improver writes its own evaluation.**
- What is wrong: after 20 candidates half of the `held` cases move to `learn` and a model call of the same track writes the new ones. Scenario checks accept `{ source, flags }` and build a `RegExp` from them.
- Failure: the held-out set drifts toward what the model writes. A pattern written by a model can block the staff worker, which also runs the watcher.
- Correction: `held` cases come from code or staff only, with a fixed core that never rotates. Case data in `platform.automation_cases` may hold strings only, no patterns.

**10. Should. Design 5.1 and TSI5 Q44.601 against KSI 9 and Q44.602: the frame and "byte for byte" contradict each other.**
- What is wrong: "the fixed frame says before and after which rules win", but with the base the request must be identical. Today's `EXTRACTION_SYSTEM_PROMPT` (`packages/server/src/knowledge/model.ts:31`) has no such sentences.
- Correction: decide one. Either drop the sentence, or accept one recorded change of the base request, proven not worse by the evaluation.

**11. Should. Design 8.1, D2: the nine requests to part 43 exist only in this design.**
- Part 43 has no design, and nothing on the board carries P1 to P9 to chain A. TAB2's catalog name still says "statistics from packages/ads-signals", which is the fixed look P6 rules out.
- P2 ("computed, without a write") and P3 ("a unit keeps its version" while the share grows) cannot both hold without state. Say that the unit's own row in `tenant.automation_units` decides for a unit that has begun.
- P8 does not say "one automation, or all" (REQUIREMENTS 18, last line). TAB3's name says it checks limits before a version acts, and so does TSI0: name which one checks.
- Hand the list to chain A before the cut.

**12. Should. TSI5 Q44.605 and needs: `inbox.reply` declares one act, `send_message`.**
- What is wrong: tools the model calls with an effect (booking by TSCH2, handing over) are acts with no limit, while `offering_a_meeting` is an open part. TSCH2 is "perhaps" before TSI5.
- Correction: every tool with an effect is an act checked in the tool's dispatch. Add TSCH2 to the needs of TSI5.

**13. Should. Design section 12, "Reviews on Fable".**
- Section 5 says the Fable review judges it, and 5.3 is the gate. TSI2S06 (the gate) is reviewed on Opus only. Join it to the review of TSI2S04.
- The cut between open and fixed, where 5.1 is made true, has no Fable review in TSI1S08, TSI5S02 or TSI6S05. Join them to existing reviews.
- Otherwise the eleven named reviews match section 13.

**14. Should. TSI0 KSI 2, TSI2 Q44.305.**
- With four independent figures, my run sent back 6.1 to 6.5 % of equal versions at a 20 % rate. The target is at most 5 %, and the spec forbids settings. Name which constant moves (the 15, or `a`).
- "Mean grade not below the version in use" with a live model refuses about half of equal versions, and the hash rule then refuses them for ever. Use a tolerance (`maxOverallDrop` 0.25 exists) or a paired test, and measure KSI 8's "equal ones" with a noisy stand-in.

**15. Should. TSI3 Q44.403, TSI1 Q44.205: the cap rests on totals whose loss is only logged.**
- Failure: when `automation_totals_put` fails, `full` is never set and the watcher still confirms.
- Correction: count draws on the platform, or stop giving the candidate to a tenant whose put failed. The tick compares exposures with totals.

**16. Should. Design 8.2, TSI1 Q44.209: nobody owns "every automation".**
- Website building, lead finding and follow-ups are left to a recipe. No track owns them and no check enforces it.
- Correction: a check that every AI task or automation job is registered or on the list of D23.

**17. Should. Design 5.4 and section 6: amounts.**
- A 99th percentile over all tenants cannot come from sums. `automation_totals` has no currency. "The tenant's change" in advertising is not said to be relative.
- Correction: cut inside the tenant, keep currency in the key or use only unit-free values, and define the change as a ratio with a rule for zero.

**18. Should. Design 9.1, TSI1 Q44.208, TSI5 Q44.607: winners named by the absence of a correction.**
- `kept` and `uncorrected` are near 100 % for any version, and a version that records fewer facts scores the same. Add a volume or grade figure.

**19. Notes.**
- Each `automation_problem` locks one row per automation, on a platform pool of 4 connections per process (`packages/db/src/platform-api.ts:87`) that pages share. KSI 6 measures no failure storm.
- The new tick part comes after `health` in a shared budget of 12 seconds. Starved, trials switch off and on. Give it a place and a budget.
- "No single result leaves a tenant" is not true for a tenant with one unit that day.
- `choose` compares the process's clock with the database's `watched_until`.
- `platform.template_versions` drafts are updated (`template-store.ts:243`), so "rows that never change" is not exact.
- TSI1's reading list lacks 5.2 and 7.1. The daily job `automations.results` needs a feature key and none is named.
- Estimates for TSI3 (14 steps) and TSI5 (10 steps) look low: TSI3S03 and TSI5S02 each hold three or four requirements.
- Both keys and the improver start off, so nothing runs until staff act. Write the launch lines for `docs/HUMAN_TODO.md`.
- Q44.703 changes what part 41's `policies.setDefault` does.

## Checked and found right

- **Section 5.4's simulation.** My independent run gave 0.1 to 1.8 % of equal versions sent back and 97.3 to 100 % of worse ones found. Without the condition of 15 it gave 11 % at a 5 % rate and 32 % at 2 %. A wrong prior mean with proper draws gave 1.0 to 1.8 %. The formula was checked by behaviour only, not against the paper.
- **The return itself.** One transaction under a row lock, every move compare-and-set on `rev`, repeatable, independent of part 43. No version field can reach limits, tools, model, cases, stages or money rules. Advertising's money rules stay behind `guardChanges`, with KSI 12.
- **No code from data.** Parts are strings, numbers, choices and switches, and the `when` and `then` of rules stay fixed. The improver sees no tenant text.
- **Facts opened and confirmed.**
  - `fleet/tick.ts`: `FleetPartName` is a closed list; budgets 12 s and 20 s.
  - `fleet/cursors.ts`: `claimSlot`, `takeLease`, `releaseLease`.
  - `fleet/alerts.ts`: `defineAlertRule`; subject kinds are a closed list that includes `platform` (`1110_fleet_health.sql`).
  - `canonicalJson`, `AUTO_AUDIT`, `RUN_LIMIT_MS` 20 s.
  - `@erp/ai-evals`: the exports named, thresholds 0.25 and 0.4, the 120 s ceiling, and no server package may import it.
  - `compareRates`; `AI_TASKS` holds only three tasks; `costOf` can return null; `countDailyKey`.
  - The knowledge and inbox names in the specs of TSI1 and TSI5; `1900_scripts.sql` and `1901_script_api.sql`.
  - `packages/config` `publish` and `rollback` take a tenant database.
  - The staff queue rule, `RESTORE_OUTSIDE`, the four HOWTO sections.
  - TADS spec Q41.1137; design 41 lines 325 to 331 and 2146.
- **Migrations.** The highest number on 181 remote branches is 4106, and 4400 to 4499 is free.
- **Tracks.** The fields match the other parts, and the needs exist in the catalog.

## Not checked

- Meta's terms themselves.
- Anything of TADP, TADA, TADI, TADC beyond design 41.
- Part 43, which has no design.

cut into tracks: after the blockers

---

<!-- The same reviewer's second look, at head c7ca3003c, 22 December 2026. -->

# Second look at part 44, head `c7ca3003c`

The three blockers of the first review are closed as written, but the correction of the second one opened two holes of the same kind, so the cut still waits. Nothing was edited, built or run in the repository. My simulations are `/tmp/claude-0/s/628264993050/scratchpad/review-d44/sim3.mjs` and `/tmp/claude-0/s/628264993050/scratchpad/review-d44/sim4.mjs`.

## A. The three blockers

| First-review blocker | Closed? | New hole |
| --- | --- | --- |
| 1. Counting of both arms | Yes | None |
| 2. `never` limits on model output | Yes, for output checks | Two: findings 1 and 2 |
| 3. Growth as figures hold | Yes | One, about getting stuck: finding 3 |

**Blocker 1, re-run against the rule as now written.** The draw closes for both arms at the cap, with 30 of the rarer outcome.

| Case | Sent back, one figure | Sent back, four figures |
| --- | --- | --- |
| Equal versions, rates 10 to 90 % | 0.1 to 0.9 % | 0.5 to 4.0 % |
| Equal versions at 20 %, day mean 2 points higher / lower | 0.9 % / 0.7 % | 4.1 % / 3.7 % |
| Worse versions (20→10, 20→15, 80→70, 18→10 with `m` 20) | 98.6 to 100 % | not run |

These agree with the design's own table. Stopping at the cap depends on the arms only, so it adds no bias. Diluting a unit that later runs the other version is on the safe side.

## Findings

**1. Blocker. Design 5.4 ("the usual number", `burst_least`), TSI3 Q44.405, TSI0 Q44.109: the burst rule now fires on an ordinary working day.**
- What is wrong: `output` refusals are failures now, which is right, so failures are common. The KPIs themselves assume 2 % of units. The burst threshold is still an absolute count, `max(10, 5 · usual)`, where "usual" is the mean per 10 minutes over 7 whole days, nights and weekends included.
- Failure: this covers about 7,000 to 50,000 units a day, a usual of 1 to 7 failing units per 10 minutes. Chance alone passes the threshold on some days:

  | Usual | All traffic in 10 working hours | Peak hour of four times the mean |
  | --- | --- | --- |
  | 1 | 1 % of days | 5 % of days |
  | 2 | 78 % | 86 % |
  | 4 | 12 % | 71 % |
  | 7 | 0.4 % | 51 % |

  The version in use goes back within the 14 days of stage 4 in 16 to 100 % of cases. The previous one then goes the same way, and the base raises the critical alert. No customer is harmed, but nothing stays won.
- KSI 2 and KSI 3 would not see it: their traffic has no hours.
- Correction: compare a rate, or compare with the same hour of the week, or take `burst_least` from the highest 10-minute count of the last 7 days times a factor (still a whole number for SQL). Add working-hours traffic to KSI 2 and KSI 3.

**2. Blocker. Design 5.2 (the `never` row, the 28-day rule), TSI5 Q44.605 `after_stop_word`, TSI0 Q44.104 (`why`): a `never` limit that a sound version touches.**
- What is wrong: "computed by code, independently of what the model wrote" is not enough. The fact can change while the run is under way. The inbox already codes for this race: `packages/server/src/inbox/ai/reply/job.ts:185` ("the customer opted out") and `send/job.ts:417-426` (`opted_out`). The spec puts `mayAct` before those checks and again in `withhold`.
- Failure: a customer who writes "stop" while a reply is being made causes a touch, for any version. One touch returns a candidate. One touch by the version in use blocks every trial of `inbox.reply` for 28 days. At 5,000 tenants that is permanent, and anybody can cause it on purpose.
- Correction: a `never` fact must also not depend on anything that can change after the run began. State that can change (stop word, a person took over) is checked by the automation's own code first and ends the run quietly, or is a kind that is counted and compared.
- Also: `status_won_or_lost` needs its `why`. If the model's answer sets the status, it is `output`.

**3. Should. Design 5.4 ("Grades are taken in pairs"), 5.5 (stage 1: 75 units for a grade), TSI3 Q44.409: stage 1 may never get its figure.**
- What is wrong: a pair needs a new and an old unit of the same tenant, day and stage, and `enough` needs 50 graded on each side. So 50 of at most 75 new units must have such a partner among about 1,500 drawn units.
- Failure: with units spread over many small tenants (0.3 drawn units per tenant), about a quarter have a partner. The early figure never comes, the trial sits in stage 1 for 90 days and ends `undecided`. This is my estimate, not a measurement; skewed traffic does better.
- Correction: for a grade, close the draw on pairs available (with the 360 ceiling), or raise the cap to 360. Pick the graded units by hash, not by the job's order.

**4. Should. Design 5.4 ("The mean `m` exists before the trial"), TSI3 Q44.402 and Q44.413, decision D44: the mean is demanded of the version in use.**
- What is wrong: 30 finished units of the winner's figure of that exact version, and a trial restarts with new means whenever the version in use changes.
- Failure: for `inbox.reply` (720 hours) the base text must stand still for about 65 days (31 for the mean, 34 for stages 1 to 3), and for advertising about 157. While developers still change those prompts, the automation is never tried.
- Correction: take `m` from the automation's units of the 28 days before, whichever version in use ran them. The bound does not need the exact mean (the design's own rows "2 points higher / lower", and my run).

**5. Should. Design 5.5 ("Tenants as units"), decision D42, `docs/OPEN_QUESTIONS.md`: moving tenants from old to new.**
- Allowed by the wording: yes. Both lines are marked "(default)". For a unit that is a company, 18's "a share … which grows" cannot hold beside 17's "keeps the version it first saw" unless only new companies join. The design keeps the stronger half: nobody goes from new to old except by a return, which 18 demands.
- Safe: yes. The first k of one random order fixed beforehand is a random subset, `before` lies before the trial, and tenant number one is left out.
- Caution: a tenant that leaves or stops advertising on the new side drops out of the comparison, which hides harm. Count such a tenant as a result.
- Open question: yes, add C44.6 with the default taken. REQUIREMENTS wins over a design, and D42 itself calls this an exception. It delays nothing, because advertising trials wait for the release anyway.

**6. Should. Design 5.6 and 5.7 rule 1, TSI1 Q44.203, decision D29: the last resort can be a version that was returned.**
- What is wrong: when the state cannot be read within a second, the process runs its own base. If that base was itself returned, the process does not know it, because `returnedBases` is in the state it could not read. Rule 1 got a parenthesis that allows this.
- Failure: a slow platform makes all tenants run a returned text, uncounted.
- Correction: keep the last state read in memory and use it for some minutes. With no memory, use the own base.

**7. Should, one line on finding 8 of the first review.** TSI1 Q44.202 still acts on new content only. After a rolled-back deployment the process runs its own base (now right), but the platform's version in use is not moved to the stored version with that hash. Units run under number 0, `drawOpen` is false, and no trial begins until the next forward deployment.

**8. Note. Decision D46, TSI4 Q44.503.** No untried version acts by itself: only `apply` by staff with a reason does that. Nothing is stranded for ever by D46 alone. But the improver writes a new version every 120 days for an automation whose obstacle still holds (too few tenants, not released). It should check the obstacle before picking.

**9. Note. TSI3 Q44.403 and Q44.405.** `automation_draw` locks the trial's row for every new unit, in stages 3 and 4 too. Fix one lock order (automation, then trial) between it, `automation_problem` and the tick.

## B. The three additions

- **Grades in pairs (D43): confirmed.** With the draw's share and graded units half and half, equal versions on days graded 0.3 lower went back in 100 % of my 3,000 runs (the design says 85 %). In pairs, 0.3 to 0.4 % went back, for days lower, higher or differing. A version 0.3 worse was found in all runs after a median of 138 pairs (the design says 122). The catch is finding 3.
- **Tenants moving (D42):** finding 5.
- **Mean before the trial, and the 30 and 90 days (D44, D46):** findings 4 and 8.

## C. The guards after the corrections

**Checked and found right:**
- A version still has no field for limits, tools, model, cases, stages or money rules. `held` and `must` cases now come from code or staff only, and case data has no patterns, so the improver cannot reach its evaluation.
- The return is still one transaction under the automation's row lock. Every move is compare-and-set on `rev`, repeating changes nothing, and it does not depend on part 43.
- The SQL side compares whole numbers only. I recomputed the split table: 3, 3, 4, 7; 4, 5, 7, 13; 10, 13, 22, 46; 66, 88, 154, 352. All sixteen values are right.
- Above 200 failing units of the old version the tick's second line decides.
- Failures are counted by different units of the present stage, counted units only.
- Stage ends: least time plus the early figure's time, a figure of this stage on both sides, nothing worse. Tenants: 7 days, then comparisons of 15 on each side. Results are read hourly.
- The 134 tenants (21 new in stage 2, 20 old in stage 4) and the limits staying incomplete below stage 3 are consistent.
- The one monthly amount gives grading the last room, which is the right order.

**Not checked:** part 43's side of the draw (no design yet), and the judge's real day-to-day drift.

cut into tracks: after the blockers

---

<!-- The same reviewer's last look, at head d44ffbd71, 22 December 2026. -->

# Last look at part 44, head `d44ffbd71`

Both blockers of the second look are closed, and the corrections opened nothing that has to hold the cut. Four smaller points are below. Nothing was edited, built or run in the repository. My simulations are `/tmp/claude-0/s/628264993050/scratchpad/review-d44/sim5.mjs` and `/tmp/claude-0/s/628264993050/scratchpad/review-d44/sim6.mjs`.

## 1. The burst rule: closed

My own run used all tenants counted, sliding 10 minutes, quiet weekends and days that differ by a third.

- **Ordinary days:** 0 of 300 histories sent back in 14 days, for every mean from 0.1 to 50 failing units per 10 minutes, with office hours and with a peak hour of four times the mean. With failures arriving in clumps of three: 0, except 0.3 % at a mean of 0.1.
- **A breakdown of 25 times, beginning at 10:00 on a working day:** caught the same day in 98 to 100 %. Median 2 to 6 minutes with office hours. With a peak hour at 11:00 it takes 8 to 41 minutes, because the threshold was set by the peak, so "3 to 12 minutes" holds for office-hour traffic only.
- **A version 5 or 10 times worse:** the burst catches 10 times in 74 to 97 % the same day and 5 times in 17 to 63 %, so it cannot be relied on. The split of 5.4 does catch it while a comparison exists:

  | New version fails | Stage 4 (90 %), median counted units | Stage 3 (50 %), median counted units |
  | --- | --- | --- |
  | 10 times as often (20 % against 2 %) | 459 | 119 |
  | 5 times (10 %) | 1,151 | 348 |
  | 3 times (6 %) | 2,847 | 903 |
  | twice (4 %) | 7,526 | 2,388 |

  All were sent back in 100 % of runs; equal versions in 1.0 to 1.3 %. After stage 4 nothing sends such a version back, only the warning to staff. The design says so.

### Findings

**1. Should. Design 5.4 ("One tenant is not everybody"), TSI3 Q44.405, decision D57: a breakdown in one tenant that is outside trials is seen by nothing.**
- What is wrong: a tenant without `automations.trials` still gets the winner. Its units are never drawn, so the split and the figures do not see it, and the burst leaves out the tenant with the most failing units.
- Failure: a new version that breaks down for one such tenant (its settings, its website) fails there for good. Acts are refused and handed to people, and nobody is told.
- Correction: when the left-out tenant alone would pass its own threshold (at least 10 units, 3 times its own worst 10 minutes), set that tenant's existing `base` switch by itself and warn staff. At the least, warn.

**2. Should. Design 5.4 ("Two bursts in a row"), TSI3 Q44.405, decision D49, rule 7 of 5.7: the version the first burst sent back stays `returned`.**
- What is wrong: when the version put back bursts too, the design concludes "the cause lies elsewhere" and stops. The first version was then sent back for a cause that was not its own, and only a person can bring it back.
- Failure: one outside cause (a code deployment that breaks reading the answer, a provider answering nonsense, or a person provoking refusals in several tenants' chats) takes away the improved version of every automation it reaches, once each, for good.
- Correction: on `stay: 'elsewhere'`, the version the first burst returned becomes `ready` again and has to win a new trial. Word rule 7 for it.

**3. Note. Design 5.4 ("The worst 10 minutes"), decision D59: the measure can be driven up.**
- A day just under the threshold is not a burst and counts, so the threshold can rise by almost three times a day and stays for 7 days. One such odd day still leaves a 25-times breakdown caught; two in a row do not.
- On purpose it needs growing numbers of provoked failures in several tenants and gains little.
- After 4 burst days of 7 the threshold follows the breakdown and stays high for up to a week after it ends.
- Correction: let the stored value rise by at most half from one day to the next. The design's own run with traffic grown by half then still holds.

## 2. `never` limits: closed

- **The four that are left** (`other_page`, `other_conversation`, `other_lead`, `budget_change_without_rule`) compare what the run fixed at its start with what code writes. No version, no customer and no staff value can make them differ. A touch now means a fault in code, which is what the 28-day rule and "a corrected deployment ends it" assume.
- **`defineAutomation`** refuses a `never` with a staff value.
- **A reply after a stop** stays impossible, by code no version reaches. `packages/server/src/inbox/ai/reply/commit.ts:123-131` throws `TurnLost` for paused or opted out under the lock of the thread row, and `reply/job.ts:185` drops the turn. `withhold` in `send/job.ts:417-460` locks the thread row and sets the message `skipped` with `takeover` or `opted_out`. This is the same for a candidate and for the version in use. TSI5 puts these checks first and measures "nothing sent".
- **Advertising's money:** the constants of Q44.702 and the guard are unchanged and outside every version. `raise_percent` as `most` only counts and compares.

### Findings

**4. Should. Design 5.2 ("What can change under way is no limit"), TSI5 Q44.605 and Q44.606, decision D50: quiet endings are counted nowhere.**
- What is wrong: no touch and no failure is right. But stop words and take-overs are also the clearest sign of a reply version that annoys people. `handed_over` counts only refused checks and customers who ask for a person, and the four figures are taken.
- Failure: a candidate that makes twice as many customers say stop is seen only by the judge's grade, if at all, and by conversion after 30 days at a share of 50 %.
- Correction: count quiet endings per unit by reason and compare new with old by the split table, like `most`. A provoker cannot choose the arm, so this cannot be turned against a version.

**5. Note. TSI5 Q44.605 and Q44.607 (`why` of `other_conversation`, `other_lead`).** TINB4 matches and merges leads. The `why` should say that the ids compared are the ones the run holds, and that a record merged or deleted meanwhile ends the run quietly, so a merge is never a touch.

## In passing

- Finding 3 of the second look is corrected, but `too_few_figures` is not among the obstacles the improver checks (TSI4 Q44.503). For an automation with thin traffic it would write, pay for and lose a version each time.
- Findings 4 to 9 are corrected as written.

## Checked and found right

- The burst as a whole number from the package (`burstLeast`), null in the first 7 days, with the same leaving-out in the burst and in the measure.
- The second burst within 96 hours stops only the burst cause. Touches, the split and the figures still send back.
- The return is still one transaction, with one lock order (automation, then trial).
- KSI 2 and KSI 3 now run with working hours, a peak, customers who say stop and persons who take over.

cut into tracks: yes
