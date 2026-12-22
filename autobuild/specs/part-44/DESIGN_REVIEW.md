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
