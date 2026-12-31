# TAB3S14b · Review of what is given out and what staff reach

## Outcome

Two agents that did not build it have tried to get a version given that is out, wanted back, unchecked, switched off or past a limit, and to write a hard limit or decide a test without the right to; and they have read what the merges made of the guard. What they found is repaired, and KTB 7, 8 and 9 hold on the repaired code. Nothing changes after this step but documents.

You did not see steps TAB3S08a to S14a being built.

## Read

- autobuild/steps/TAB3-common.md; docs/design/part-43.md sections 5.1, 5.7 and 7.3 only
- **the code to attack** (about 60,000 tokens; open nothing beside it before it is read):
  - `chooseVersion` in packages/experiment-rules/src/guard.ts and `pageArm` in packages/experiments/src/page.ts, which TAB3S09b changed
  - packages/server/src/experiments/{arm,tenant-arm,guard-run,kept,open,policy,touch}.ts and steps/recheck.ts; packages/server-admin/src/experiments/{policy,alerts}.ts and steps/{recheck,upkeep}.ts
  - the procedures of TAB3S10a in packages/server-admin/src/procedures/experiments.ts, `limits.save` and `kinds.setMode` first (who may write a hard limit), then the way into a tenant (`opened`, which is `staffTenantDb`, and `lookInto`); their entries in packages/api-contract-admin/src/contract.ts and lines in packages/server-admin/src/audit.ts
  - packages/db/migrations 4320, 4321, 4323, and 4380 on when they are there
  - **the merges**: `git log --merges --oneline e5b29f59a^..HEAD` names them, autobuild/reports/TAB3-merge-TAB2.md and autobuild/reports/TAB3-merge-main.md list what was resolved by hand and why (TAB2's closing e4b56738c and `main` 6e466b920, both of 29 December, have a section of their own, the first in the one, the second in the other; `main` 79c123d8e of 30 December has the last section of the second; b7b7de539 and 5656e4d24a, also of 30 December, stand in the last section of autobuild/reports/TAB3S14a.md, and 37dc321c4 of the same day in that of autobuild/reports/TAB3-merge-main.md); of each file named there and of the lists TAB3-after-tab1.md names, only the resolved places (`git show <merge> -- <file>` shows what differs from both sides; never the whole of a merge, it is 300 KB, that of `main` several MB). First of all the rule of TAB1S12b in kept.ts, the order of the steps in both ticks, and the text of both stores; of the merges of 29 December the order and the number of the alert rules (`FLEET_RULES`: 24, with those of the data lifecycle 35, `ads_wrong_account` last), the time limit `limitMs` of `apiOver` in packages/db/src/platform-api.ts, the export columns of this track (packages/server-admin/src/lifecycle/export-columns.ts) and the watch of a tenant whose account is not open
- tools/kpi/experiments-times-child.ts and the part of tools/kpi/experiments.mjs for KTB 8 and KTB 9
- the lines `Settled details:`, `Deviations:`, `Findings:`, `Repaired:`, `Found:` of autobuild/reports/TAB3S09b.md, TAB3S1{0a,0b,2,3}.md; `For TAB3S14b:` of TAB3S14a.md and TAB3S14a.review.md; "Open findings" of TAB3S07.review.md

## Owns

- packages/server-admin/test/experiments/given-out.test.ts (new); repairs in the files listed above and in those of TAB3S14a, each with its case (SQL: a new file, TAB3-common.md; a file of TAB2 with the line `TAB2 file: …`); docs/KPI_LOG.md and autobuild/kpi.json by the commands; one line each in autobuild/FINDINGS.md for what "To judge" leaves open

## Do not change

- packages/server-admin/test/experiments/{stories,guard}; existing cases; the numbers and limits of the KPIs

## Interfaces: the attacks (each a case `TAB3 attack <n>: …`; add those you find under one of the numbers)

51. **the rule of TAB3S09b**: a list of a tenants' kind that stops the old version and not the winner, before and after the recheck, on the server and on a page; a winner that is out, wanted back, unchecked, switched off or refused for that very act may never stand in, and the two homes and the page say the same 52. `finish` closes the old version while a unit is asking for `a`; an apply, a return and an end commit between the read and the answer of an ask 53. a return wanted while the switch is off, the policy cannot be read, the kind is not registered any more: what is given out, by the server and by a page drawn before 54. a tenant without the feature, before the tick closes its test: `tenantArmFor` and `tenantArmsFor`, with a watched winner and with a return wanted 55. callers of `fresh` at once with a touch, an apply and a save of the list: nobody gets a read that began before he asked; a read that fails or hangs 56. what the merges put side by side: a slice, handed-in totals and a kept verdict (row `for share` or `for update`) at once with a touch, a drop and a recheck, in both orders and 50 times over without a deadlock or a hang; one tick of each home in which due results, a verdict, a drop, a return and the confirmation all fall due, with a kind whose `measure` uses up its 10 seconds (the platform leaves 3 seconds for the watch; in the job `figures`, `recheck`, `watch` and the index rows may ask for 26 of the 20 seconds): what is starved, for how long, and is a test still confirmed 57. staff: the amounts of a confirmation changed between the two calls, `decide` at once with the watch that applies by stored figures, `limits.save` at once with an apply; every refusal's detail searched for a subject, a ref and content; a tenant's test without the log row of the request or the record of the look 58. the seven alerts along one whole way of a test in each home, with real rows written by the real steps: each rises at its moment, once, and is gone when its reason is; `experiment_figures_missing` beside them

**To judge.** First the three open points of the review of TAB3S14a (TAB3-V1 to V3): what they are stands in `.tmp/tab3/open-points.md`, which is not committed because the repository is public; write of them in the report and in FINDINGS.md by id, area and severity only while they stay open. Then the points under "For TAB3S14b" in TAB3S14a.md and in its review, and those below. For each: a repair here with a case when it is small and cannot weaken the brake, or one line in autobuild/FINDINGS.md (date, `track TAB3`, an id `TAB3-…`, what it can do at worst, whose it is); the reason either way under `Judged:` in the report.

- **10 seconds twice** (TAB3S07). A reading is kept for 10 seconds (`KEPT_MS`) and is stale after 10 (`MAX_READ_AGE_MS`), so an ask that begins just before that ends `paused` and a unit of a challenger gets `a` for one act. Reading anew a moment earlier would end it; `TAB3 attack 16` pins today's answer and KTB 9 the 10 seconds. No limit is passed either way.
- **A late note** (TAB3S07). Without `fresh`, a draw that runs past its time ends the ask at `a`, uncounted, while the unit's row may still be written with a challenger; from the next ask on it has that version.
- **The feature is off** (S08b, S06b): until the tick closes the test, `tenantArmFor` gives the winner that is in use, a page gives `a`. Both are "the version in use" to somebody; is one of them wrong, for how long, and does a wanted return change it?
- **The stand-in rule itself** (finding 5 of TAB3S07, taken by default in S09b; it changes design 5.1): is the reason in docs/DECISIONS.md right, and does the one text of `experiment_none_allowed` tell staff both cases?

Then **plant two faults of your own**, one in a merged place, and see a test or KTB 7 to 9 find each; add what is missing.

## Done when

- `node autobuild/steps/tab3-checks.mjs attacks 51 58 packages/server-admin/test/experiments/given-out.test.ts` and `… tab2-files TAB3S14b` pass
- all stories pass: `told platform list,start,arm,touch,apply,watch …/platform-guard.test.ts`, `told tenant start,arm,touch,apply,watch …/tenant-guard.test.ts`
- `node tools/kpi/experiments.mjs --only KTB7,KTB8,KTB9 --gate` exits 0 on the final code, `… --only KTB7 --fault all` finds 12 of 12
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments packages/server-admin/test/fleet packages/api-contract-admin packages/experiments` and the three isolation files of the gate (experiments-guard, experiment-figures, jobs) pass
- the three phases and one full `pnpm verify` exit 0; no finding of this track is open at high
- the report has `Verify: exit 0 in <n> s`, `Found:` (as TAB3S11), `KTB7:`, `KTB8:`, `KTB9:`, `Attacks:`, `Judged:`, `Merges:` (each resolved file: right, or what you repaired), `Findings:`, `Planted:`, `Rule 14:`, `Settled details:`, `Plan changes needed:` (S15, S16, or "none")

## For the reviewer (the second part of the required review; read this whole section)

This is the second part of the independent review by point 3 of the list in `autobuild/COORDINATION.md` section 13; the first, TAB3S14a, read applying, watching and returning. Yours covers this step **and** the guard as TAB3S09b changed it, TAB3S10a, S10b and S12, the repairs of S11 to S13 in the files under "the code to attack" above, and what the merges of TAB1's steps S09 to S12b, of TAB2 and of whatever came after them (TAB2S11b, `main` dcf8366bc, 72a6fb265 and b069e2035, TAB2's closing e4b56738c, `main` 6e466b920, 79c123d8e, b7b7de539, 5656e4d24a and 37dc321c4) changed in the files that TAB3S07 and TAB3S14a reviewed: `git diff <commit of TAB3S07's review> HEAD -- <files>` shows it.

**This step's own change is `git diff a26a0b0a7d 32a6ae97f9`**: `main` 44b7b2e62 was merged after it, so the diff your prompt names holds hundreds of files of `main`, which are not yours to read (autobuild/reports/TAB3S14b.md, last section).

**Added on 31 December 2026 (chain F).** `main` ac70546eec was merged on top as well, before this review was issued (commit 39dd12371b): by hand only FINDINGS.md, KPI_LOG.md and kpi.json, and `git diff 44b7b2e62c ac70546eec -- <the files under "the code to attack">` is empty, so nothing of it is yours to read. `.tmp/tab3/open-points.md` is not on this machine. The text of TAB3-V1 and TAB3-V2 is not available here, so look at this step afresh, without expecting anything, at their two areas too (who may end a watch; a change by hand while a winner is watched), and **report every low point as well**, none left out as too small. A point that is a way to attack code that is in `main` today goes into the report by id, area and severity only, and in full into `.tmp/tab3/review-open-points.md` (never committed). You run no full verify.

**Two passes, to keep your context small.** First design 5.1, 5.7 and 7.3 and the product code under "the code to attack", as it is now. Then the merges and the harness of KTB 8 and 9, what each step had to do in `autobuild/SPEC.md` Q43.303, Q43.305 to Q43.307 and Q43.311 (for you this replaces the ban in TAB3-common.md), the points under "To judge" with the builder's answers, and a test only to answer a question you have. Leave out locales, the lockfile, fixtures and generated files.

- **What the first part left behind.** `git diff <commit of TAB3S14a's review> HEAD -- <the files under "the code to attack" of TAB3S14a.md>`: read every line of it as that review would have, for nobody else does. Write `Since TAB3S14a: <what changed there, and whether it is right>` at the start of a line (`nothing changed in its files` when the diff is empty); without it the gate refuses the report, and both reviews count only together (`tab3-checks.mjs reviewed whole`).
- What is in use, what the row says and what `armFor` gives: can two of the three differ for longer than 10 seconds, or at all with `fresh`?
- The rule of TAB3S09b in `chooseVersion` and `pageArm`: can the winner stand in for the old version in a moment in which lines 2 to 4 of design 5.1 take it away, or without its own check for that act?
- kept.ts after TAB1S12b: does a caller of `fresh` ever get a read that began before it asked, does a failed or hanging read reach all who wait and nobody else, and does an older answer ever replace a newer one?
- The staff's list and modes: is there any way to write one without `experiments.limits` or `.manage`, through `start`, `decide`, a tenant's id, a test's content or a merge line? Does a tenant's test reach staff before its record, and does the order hold for `staffTenantDb` (its row, the record, then the tenant's data)?
- The seven alerts: what makes one true for ever, which case is heard by nobody?
- The two frozen files both sides changed, `docs/contracts/tenancy.md` and `packages/db/test/contract/platform-api.test.ts`, are reviewed in autobuild/reports/TAB3CONTRACT.review.md, which the change records in docs/DECISIONS.md name. Read its findings; look at the files again only where a repair of this step or of TAB3S14a touched what they say.
- The merges: is a line of one side lost, a check less strict, a step in the wrong place of a tick, a lock out of turn?
- Do the times of KTB 8 and 9 measure what callers get? Were the figures of KTB 8 stored, and did the tests go back because of them?
- **Plant one fault of your own** and say what saw it: the line `Own fault: …`. Take it back.
- Repair what is wrong, with a case each, in the files of TAB3S14a too. **If you changed a file outside `docs/` and `autobuild/`,** run the three KPIs again and one full verify when all is final: write the line `Verify: runs` into your report and end; do not start it. The track session waits, writes `Verify: exit 0 in <n> s` into your report and runs the gate.

The report `autobuild/reports/TAB3S14b.review.md` has one section per step with the verdict, a last section with the verdict on the track as a whole, and at the start of a line `Model: fable` or `Model: opus`, `Own fault: …` and `Since TAB3S14a: …`.

**Which model.** Fable at high; the plan says `opus` until it is due, and the track session switches it (plan.json, `notes.models`). When the week's Fable usage is 70 % or more, or cannot be read, it records that instead, the review runs on Opus at high and the reviewer adds this line at the end of `autobuild/FABLE_OWED.md`, which the gate asks for:
`| TAB3 | TAB3S14b (review) | independent review of what is given out, the staff's limits and the merges, and of the track as a whole (guards of part 43, second part of two; done on Opus at high) | git log --oneline --grep '^TAB3S' |`

## Out of scope

- New behaviour; prices, plans, offers (TAB5); the arithmetic of a verdict (TAB7) and of the figures, revenue (TAB2, reviewed there).
