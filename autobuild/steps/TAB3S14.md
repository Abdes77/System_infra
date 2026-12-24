# TAB3S14 · Review of the whole: from the version to its return

## Outcome

Two agents that did not build it have followed a version from its draft to its return, through both homes, and tried to leave a bad version in use, to put one into use that nobody may, or to lose what was there before. What they found is repaired, and KTB 7, 8 and 9 hold on the repaired code. Nothing changes after this step but documents.

You did not see steps TAB3S08a to S13 being built.

## Read

- autobuild/steps/TAB3-common.md; docs/design/part-43.md sections 5.6, 5.7 and 7.6 only
- the code to attack: packages/server-admin/src/experiments/{apply,verdict,policy,watch,close,alerts,store}.ts and `steps/`; packages/server/src/experiments/{apply-fns,tenant-apply,tenant-verdict,watch-input,tenant-watch,moves,locks,by,policy,touch,arm,tenant-arm,guard-run,kept,open,kinds}.ts and `steps/`; `chooseVersion` in packages/experiment-rules/src/guard.ts and `pageArm` in packages/experiments/src/page.ts, which TAB3S09b changed; every procedure of TAB3S10a in packages/server-admin/src/procedures/experiments.ts, `limits.save` and `kinds.setMode` first (who may write a hard limit), with their entries in packages/api-contract-admin/src/contract.ts; packages/db/migrations 4320 to 4329
- tools/kpi/experiments/guard-judge.mjs and guard-faults.mjs, tools/kpi/experiments-guard-child.ts, experiments-times-child.ts
- the lines `Settled details:`, `Deviations:`, `Findings:`, `Repaired:`, `Found:` of autobuild/reports/TAB3S0{8a,8b,9a,9b}.md, TAB3S1{0a,0b,1,2,3}.md

## Owns

- packages/server-admin/test/experiments/whole-path.test.ts (new); repairs in the files listed above, each with its case (SQL: a new migration from 4325 on); docs/KPI_LOG.md and autobuild/kpi.json by the commands; one line each in autobuild/FINDINGS.md for what "To judge" leaves open

## Do not change

- packages/server-admin/test/experiments/{stories,guard}; existing cases; the numbers and limits of the KPIs

## Interfaces: the attacks (each a case `TAB3 attack <n>: …`, from 40 on; add those you find)

40. a winner that breaks a list saved between verdict and apply 41. an apply by a kind that watches itself in *staff first*, with an incomplete list, without a verdict of the server, with one that names or drops another version 42. two subjects, two tests and one thing in use: an undo of the older apply after a newer one 43. a tick killed after each single write of an apply, a return and an end, in both homes; then two ticks at once 44. staff change the thing, the mode and the list, and decide, each while a tick is in the middle of a return 45. a return wanted while the switch is off, the policy cannot be read, the kind is not registered any more, `undo` throws: what is given out, what is in use, who is told, and that it ends 46. the 14 days with the switch off for 10 of them; a clock that jumps back an hour 47. silence: the job of one tenant does not run for a day and comes back with a stored verdict that is a day old 48. `finish` closes the old version while a unit is asking for `a` 49. the confirmation given for a test whose watch failed, or whose return is still open 50. a stop by staff, by a kind with `applied` and with `returned`, by closing and by the watch while a return is wanted; an outcome without its row: `applied` without an apply, `returned` with an apply that stands. Attack 40 also with a list of a tenants' kind that stops the old version and not the winner, before and after the recheck, on the server and on a page: the rule of TAB3S09b, where a version that is out, wanted back, unchecked or switched off may never stand in

**To judge** (two low findings of the required review of TAB3S07, about kept.ts and guard-run.ts; read them in autobuild/reports/TAB3S07.review.md, "Open findings"). For each: a repair here with a case, or one line in autobuild/FINDINGS.md (date, `track TAB3`, an id `TAB3-…`, what it can do at worst, whose it is), with the reason in the report:

- **10 seconds twice.** A reading is kept for 10 seconds (`KEPT_MS`) and is stale after 10 (`MAX_READ_AGE_MS`), so an ask that begins just before that ends `paused` and a unit of a challenger gets `a` for one act. Reading anew a moment earlier would end it; `TAB3 attack 16` pins today's answer and KTB 9 the 10 seconds. No limit is passed either way.
- **A late note.** Without `fresh`, a draw that runs past its time ends the ask at `a`, uncounted, while the unit's row may still be written with a challenger; from the next ask on it has that version.

Walk the way once by hand with a real process each for app, staff and job, and write it down as `Path:` in the report: draft, amounts, confirmation, start, ask, touch, drop, winner, wait, decide, watch, worse, return, and what each of the three processes saw. Then **plant three faults of your own**, not among the twelve, and see KTB 7 or a test find each; add what is missing.

## Done when

- `node autobuild/steps/tab3-checks.mjs attacks 40 50 packages/server-admin/test/experiments/whole-path.test.ts` passes
- all stories pass: `told platform list,start,arm,touch,apply,watch …/platform-guard.test.ts`, `told tenant start,arm,touch,apply,watch …/tenant-guard.test.ts`
- `node tools/kpi/experiments.mjs --only KTB7,KTB8,KTB9 --gate` exits 0 on the final code, `… --only KTB7 --fault all` finds 12 of 12
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments packages/server/test/isolation/experiments-guard.test.ts` passes
- the three phases and one full `pnpm verify` exit 0; no finding of this track is open at high
- the report has `Verify: exit 0 in <n> s`, `Found:` (as TAB3S11), `KTB7:`, `KTB8:`, `KTB9:`, `Attacks:`, `Path:`, `Findings:`, `Planted:`, `Rule 14:`, `Settled details:`, `Plan changes needed:` (S15, S16, or "none")

## For the reviewer (the required review; read this whole section)

This is the independent review of the automatic return by point 3 of the list in `autobuild/COORDINATION.md` section 13, and of the track as a whole. It covers this step **and** TAB3S08a, S08b, S09a, S09b, S10a, S10b, S11 and S12 with the repairs they made, and the repairs of S13, also those in files that TAB3S07 reviewed before. It covers too what the merges of TAB1's steps S09 to S12b changed in the files under "the code to attack" of TAB3S07 and of this brief, first of all the rule of TAB1S12b in kept.ts (callers of `fresh` share a read): `git log --merges --oneline` names the merges, `git diff <commit of TAB3S07's review> HEAD -- <files>` shows it. `git log --oneline -E --grep='^TAB3S(08|09|1[0-4])[ab]?: '` gives the commits.

**Two passes, to keep your context small.** First design 5.6, 5.7 and 7.6 and the product code under "the code to attack", as it is now. Then the judge of KTB 7, what each step had to do in `autobuild/SPEC.md` Q43.308 to Q43.312 (for you this replaces the ban in TAB3-common.md), and a test only to answer a question you have. Leave out locales, the lockfile, fixtures and generated files.

- Is every way out of `watching` one of: applied with `finish`, returned with an undo that stands, stopped with a reason staff hear? Is there a state in which nobody moves the test and a challenger is still given?
- What is in use, what the row says and what `armFor` gives: can two of the three differ for longer than one transaction (platform) or one tick (a tenant's index row)?
- Rule 4 at every call of `applyVersion` and `applyTenantVersion`; the origin `watch` and `kind`; a mode read outside the transaction in a tenant.
- The one lock order of TAB3-common.md: is there a transaction that takes a lock out of turn, in SQL functions and in `commitChange` too? One that holds a platform connection and asks for a second, one that opens a change inside a change? Who decides on what he read without passing its `rev`?
- Undo: what `before` holds, whose change is overwritten, a blocked undo that nobody sees.
- The confirmation `watched_until`: can it be written for a test that was not looked at?
- The rule of TAB3S09b in `chooseVersion` and `pageArm`: can the winner stand in for the old version in a moment in which lines 2 to 4 of design 5.1 take it away, or without its own check for that act? Do the server and a page say the same? It is taken by default: is the reason in docs/DECISIONS.md right?
- kept.ts after TAB1S12b: does a caller of `fresh` ever get a read that began before it asked, does a failed or hanging read reach all who wait and nobody else, and does an older answer ever replace a newer one?
- The judge: which broken engine passes KTB 7? Do the times of KTB 8 and 9 measure what callers get? Are the figures `given` told as such?
- **Plant one fault of your own** and say what saw it: the line `Own fault: …`. Take it back.
- Repair what is wrong, with a case each. **If you changed a file outside `docs/` and `autobuild/`,** run the three KPIs again and one full verify when all is final: `bash autobuild/steps/tab3-verify.sh start TAB3S14.review`, then `… wait TAB3S14.review` until exit 0, and write `Verify: exit 0 in <n> s` into your report.

The report `autobuild/reports/TAB3S14.review.md` has one section per step with the verdict, and at the start of a line `Model: fable` or `Model: opus` and `Own fault: …`.

**Which model.** Fable at high; the plan says `opus` until it is due, and the track session switches it (plan.json, `notes.models`). When the week's Fable usage is 70 % or more, or cannot be read, it records that instead, the review runs on Opus at high and the reviewer adds this line at the end of `autobuild/FABLE_OWED.md`, which the gate asks for:
`| TAB3 | TAB3S14 (review) | independent review of applying, watching and returning, and of the track as a whole (guards of part 43; done on Opus at high) | git log --oneline --grep '^TAB3S' |`

## Out of scope

- New behaviour; prices, plans, offers (TAB5); the arithmetic of a verdict (TAB7).
