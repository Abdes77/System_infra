# TAB3S14a · Review of the way into use and back

## Outcome

Two agents that did not build it have followed a version from its winner to its return, through both homes, and tried to leave a bad version in use, to put one into use that nobody may, or to lose what was there before. What they found is repaired, and KTB 7 and KTB 8 hold on the repaired code. This is the first of two parts: what a unit is given, the caches, the staff procedures, the alerts and the merges are TAB3S14b.

You did not see steps TAB3S08a to S13 being built.

## Read

- autobuild/steps/TAB3-common.md; docs/design/part-43.md sections 5.6, 5.7 and 7.6 only
- **the code to attack** (about 60,000 tokens; open nothing beside it before it is read):
  - packages/server-admin/src/experiments/{apply,applies,verdict,watch,close,store,tick}.ts, steps/{returns,watch}.ts
  - packages/server/src/experiments/{apply-fns,tenant-apply,tenant-applies,tenant-verdict,watch-input,tenant-watch,tenant-store,tenant-tick,locks,by}.ts, steps/{returns,watch}.ts; of moves.ts everything from `stopMove` on, of kinds.ts `defineTestKind`
  - `git diff 1c4283cfb HEAD -- packages/experiment-rules/src/policy.ts` (`leftToStaff`, `applyRefusal`, `refusalsToJudge`) and packages/experiment-rules/src/move.ts
  - packages/db/migrations 4324 to 4329
  - the connection to TAB2: `verdictSource` and `verdictOfReport` (apply-fns.ts), `keptVerdictOf`, `keptTenantVerdictOf`, the look in `tickTenantTest` (packages/server/src/experiments/figures.ts); and of TAB2 only `reportOf` and `keepVerdict` (report.ts), `tenantReportOf` and `keepTenantVerdict` (tenant-report.ts), `figuresPlan` (stored-figures.ts); autobuild/reports/TAB3-merge-TAB2.md for what the merges decided there (TAB2's own reports and steps lie in autobuild/archive/TAB2/); `deleteTenant` in packages/server-admin/src/lifecycle/delete.ts, only the lines of the tests and of `storeRevenueBeforeDelete` (autobuild/reports/TAB3-merge-main.md says what the merge of `main` did there)
- tools/kpi/experiments/guard-judge.mjs and guard-faults.mjs, and of tools/kpi/experiments-guard-child.ts how figures are stored
- the lines `Settled details:`, `Deviations:`, `Repaired:`, `Found:` of autobuild/reports/TAB3S0{8a,8b,9a,9b}.md, TAB3S1{1,2}.md

## Owns

- packages/server-admin/test/experiments/into-use-and-back.test.ts (new; whole-path.test.ts there is TAB2's); repairs in the files listed above, each with its case (SQL: a new file, TAB3-common.md; a file of TAB2 with the line `TAB2 file: …`); docs/KPI_LOG.md and autobuild/kpi.json by the commands; one line each in autobuild/FINDINGS.md for what "To judge" leaves open

## Do not change

- packages/server-admin/test/experiments/{stories,guard}; existing cases; the numbers and limits of the KPIs

## Interfaces: the attacks (each a case `TAB3 attack <n>: …`; in both homes where both have it; add those you find under one of the numbers)

40. a winner that breaks a list saved between the verdict and the apply 41. an apply by a kind that watches itself in *staff first*, with an incomplete list, without a verdict of the server, with one that names or drops another version 42. two subjects, two tests and one thing in use: an undo of the older apply after a newer one; an undo of an old apply without a test that would put back something a newer list refuses 43. a tick killed after each single write of an apply, a return and an end; then two ticks at once 44. staff change the thing, the mode and the list, and decide, each while a tick is in the middle of a return; a change of the thing by hand that does not take `lockSubject`, before, in and after the kind's own write 45. a return wanted while the switch is off, the policy cannot be read, the kind is not registered any more, `undo` throws: what is in use, who is told, and that it ends 46. the 14 days with the switch off for 10 of them; a clock that jumps back an hour 47. silence: the job of one tenant does not run for a day, and comes back with totals that were stored a day ago and a list that is newer 48. **real figures that change under the move**: totals corrected, withdrawn or made worse between the look and the apply and between the apply and its commit; a unit measured late, of a stage before the winner came into use; a slice and handed-in totals (row `for share`) at once with an apply, a return and an end, in both orders; figures the rules refuse and figures that never answer beside a test that must go back 49. a test whose watch failed, whose return is still open, whose winner a limit stops at the apply, whose row somebody holds: never confirmed 50. a stop by staff, by a kind with `applied` and with `returned`, by closing and by the watch while a return is wanted; an outcome without its row: `applied` without an apply, `returned` with an apply that stands

**Read with care what TAB3S09c changed** (its report, "Settled details:"): `firstVerdictOf` in packages/server-admin/src/experiments/verdict.ts (the first look at a test works its verdict out and keeps it: can a version be put into use or dropped by figures nobody else would have reached?), `UNFLUSHED` in walk.ts (a confirmation that is not flushed: after a crash of the database, is any test confirmed that nobody looked at, or a move lost?), `endingAt` in pace.ts (the due units end early: whose results wait, and for how long, when a slice is slow?).

**To judge** (points the reports left for this step). For each: a repair here with a case when it is small and cannot weaken the brake, or one line in autobuild/FINDINGS.md (date, `track TAB3`, an id `TAB3-…`, what it can do at worst, whose it is); the reason either way under `Judged:` in the report.

- **Two ends in a tenant that no staff member hears of** (S10b; both stay safe). A tenant's test that ends as `changed_since` leaves nothing the alert rules can read: the tenant's watch calls `tell(...)` for a blocked return only; the small repair is the same call after that end in packages/server/src/experiments/tenant-watch.ts, with a case there and in packages/server-admin/test/fleet/experiment-alerts.test.ts. And one tenant's silent watch raises nothing, because `jobs_failing` begins at 20 open failures over all tenants: a repair, or a line in FINDINGS.md?
- **A change by hand without the lock** (S08b): who changes the thing without `lockSubject` and commits between the comparison and the kind's own write is overwritten, and an undo then puts back what he replaced. Is the comment at `ApplyFns` enough for the kinds of TAB5, TAB6 and part 44, or must the kind's `apply` compare again?
- **Undoing an old apply** (S10a) can put back something that a newer list refuses; the procedure then names the limits. Is a unit ever given it, and is anybody else than the one who pressed told?
- **Missing facts count as refusals of a `most` limit** (S09a): a kind that forgets a fact loses its challenger. Safe, but can it send back a winner that is right, and does the code tell staff which of the two it was?
- **A winner that a limit stops at the apply** (S09a, S09b) is reported in every tick and never confirmed, and nothing ends its test. Which alert fires, and when: on the platform `experiment_watch_silent` after 60 minutes; in a tenant the job fails, and `jobs_failing` opens only from 20 open failures on.
- **The watch and the account** (repair after the merge of `main` 6e466b920, a commit of the session; autobuild/reports/TAB3-merge-main.md, "Repaired beside the conflicts"): the hourly job runs for a tenant that does not pay too, and `tenantPolicyNow` answers `off` while the account is not open, with the code `account_not_open` in the note. Is anything applied, dropped or ended then, by the job or by `tickTenantTest`; is a test confirmed; do the 14 and the 30 days stand still and go on right, also when staff's own switch is off at the same time or the reading of the account fails or hangs; does a wanted return go first; what does a unit get after 3 hours, and is that right for somebody whom staff's own `decide` gave a winner in such a stage?
- **Confirmations** (S09b): one audit row and one outbox entry an hour for each tenant with an open test. Count what 5,000 tenants write in a year, and say whether the log staff and admins read stays usable.
- **The steps commit without `ctx.commit`** (S09b, TAB2S09): since the merge the whole job commits with `withOwnCommits` and the steps with `commitIn`. Is one of the two enough, does a run begun by an event tell a failure, and is every change right when it lands after the run was cut off, or is made again?

Walk the way once by hand with a real process each for app, staff and job, and write it down as `Path:` in the report: draft, amounts, confirmation, start, ask, touch, drop, totals, winner, wait, decide, watch, worse, return, and what each of the three processes saw. Then **plant three faults of your own**, not among the twelve, one of them in the connection of the figures, and see KTB 7 or a test find each; add what is missing.

## Done when

- `node autobuild/steps/tab3-checks.mjs attacks 40 50 packages/server-admin/test/experiments/into-use-and-back.test.ts` and `… tab2-files TAB3S14a` pass
- all stories pass: `told platform list,start,arm,touch,apply,watch …/platform-guard.test.ts`, `told tenant start,arm,touch,apply,watch …/tenant-guard.test.ts`
- `node tools/kpi/experiments.mjs --only KTB7,KTB8 --gate` exits 0 on the final code, `… --only KTB7 --fault all` finds 12 of 12
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments` and the three isolation files of the gate (experiments-guard, experiment-figures, jobs) pass
- the three phases and one full `pnpm verify` exit 0; no finding of this track is open at high
- the report has `Verify: exit 0 in <n> s`, `Found:` (as TAB3S11), `KTB7:`, `KTB8:`, `Attacks:`, `Judged:`, `Path:`, `Findings:`, `Planted:`, `Rule 14:`, `Settled details:`, `For TAB3S14b:` (what you changed or saw that belongs to its part, or "nothing"), `Plan changes needed:` (S14b, S15, S16, or "none")

## For the reviewer (the first part of the required review; read this whole section)

This is the independent review of the automatic return by point 3 of the list in `autobuild/COORDINATION.md` section 13. The review of the track as a whole is cut in two because one agent cannot hold it; TAB3S14b is the second part, and the merge needs both. Yours covers this step **and** TAB3S08a, S08b, S09a and S09b, the harness of S11, and the repairs of S11, S12 and S13 in the files under "the code to attack" above, with what the merge of TAB2 made of these files. `git log --oneline -E --grep='^TAB3S(08|09|1[1-4])[ab]?: '` gives the commits. **This step's own change is `git show 6d157e53be`**: `main` was merged twice after it, so the diff your prompt names holds hundreds of files of `main`, which are not yours to read (autobuild/reports/TAB3S14a.md, last section, says what was resolved by hand).

**Two passes, to keep your context small.** First design 5.6, 5.7 and 7.6 and the product code under "the code to attack", as it is now. Then the judge of KTB 7, what each step had to do in `autobuild/SPEC.md` Q43.308 to Q43.310 (for you this replaces the ban in TAB3-common.md), the points under "To judge" with the builder's answers, and a test only to answer a question you have. Leave out locales, the lockfile, fixtures, generated files, and what belongs to TAB3S14b (guard-run.ts, kept.ts, both arms, page.ts, the procedures, the alerts).

- Is every way out of `watching` one of: applied with `finish`, returned with an undo that stands, stopped with a reason staff hear? Is there a state in which nobody moves the test and a challenger stays in use?
- What is in use, what the row says and what the record says: can two of the three differ for longer than one transaction (platform) or one tick (a tenant's index row)?
- Rule 4 at every call of `applyVersion` and `applyTenantVersion`; the origin `watch` and `kind`; a mode read outside the transaction in a tenant.
- **The figures**: is the verdict that decides the one of the totals as they stand, read over the connection and with the clock of the move? The watch keeps what may move the test before it decides (`kept`), in a transaction of its own, and an apply works the verdict out once more: can the two differ, and what happens then? Does it see the split counts and drops of the tick it is asked in? Can a report that fails, hangs or refuses a figure hold up a return, or let an apply through? Is `drop` of a watched winner a return and never a drop?
- The one lock order of TAB3-common.md: is there a transaction that takes a lock out of turn, in SQL functions, in `commitChange` and in TAB2's slices, totals and verdicts too? One that holds a platform connection and asks for a second, one that opens a change inside a change? Who decides on what he read without passing its `rev`?
- Undo: what `before` holds, whose change is overwritten, a blocked undo that nobody sees.
- The confirmation `watched_until`: can it be written for a test that was not looked at?
- The judge: which broken engine passes KTB 7? Are the figures really stored, does each prepared set say what its name says, and how many histories had a given verdict?
- **Plant one fault of your own** and say what saw it: the line `Own fault: …`. Take it back.
- Repair what is wrong, with a case each. **If you changed a file outside `docs/` and `autobuild/`,** run KTB 7 and KTB 8 again and one full verify when all is final: write the line `Verify: runs` into your report and end; do not start it. The track session waits, writes `Verify: exit 0 in <n> s` into your report and runs the gate.

The report `autobuild/reports/TAB3S14a.review.md` has one section per step with the verdict, a last section `For TAB3S14b:`, and at the start of a line `Model: fable` or `Model: opus` and `Own fault: …`.

**Which model.** Fable at high; the plan says `opus` until it is due, and the track session switches it (plan.json, `notes.models`). When the week's Fable usage is 70 % or more, or cannot be read, it records that instead, the review runs on Opus at high and the reviewer adds this line at the end of `autobuild/FABLE_OWED.md`, which the gate asks for:
`| TAB3 | TAB3S14a (review) | independent review of applying, watching and returning (guards of part 43, first part of two; done on Opus at high) | git log --oneline --grep '^TAB3S' |`

## Out of scope

- What a unit is given, the caches, pages, staff procedures, alerts, KTB 9 and the merges of shared files (TAB3S14b); new behaviour; prices, plans, offers (TAB5); the arithmetic of a verdict (TAB7) and of the figures (TAB2, reviewed there).
