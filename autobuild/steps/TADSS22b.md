# TADSS22b · Reading figures

- Mark: needs TADK and TADH. Exactly: `CAPABILITIES` (`settleHours`, `figureDelayMinutes`) of `@erp/ads`; `readWire` over the door.
  Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this
  brief.
- Requirements: Q41.1170, Q41.1172, Q41.1180. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1170 Q41.1172
  Q41.1180`

## Outcome

The spending of every account is read when it is due, by whichever way its platform offers, and lost days are caught up.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- contract section 8 of autobuild/steps/TADS-contract.md
- packages/server/src/advertising/sync/{figures-store,pages}.ts, core/send.ts, jobs.ts, accounts/rows.ts
- docs/design/part-41.md lines 778 to 805
- autobuild/specs/part-41/NOTES.md section 8, the TADT lines under "From the running tracks"

## Owns

- packages/server/src/advertising/sync/{figures,report,spans}.ts, jobs.ts
- packages/server/test/advertising/sync/{figures,report,spans}.test.ts
- packages/server/test/isolation-jobs/advertising-tads.ts: this job; packages/server/test/jobs/accounts.test.ts: its line in `SETTLES`

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `spans.ts`, pure: what to read next for an account from `figures_read_at`, `figures_through`, kind, zone, settle hours and
  `figureDays`; oldest first, at most 28 days a run. **A `watch` span starts at the first day that was not settled at the previous
  `figures_read_at`**, not at `now`. None yet: the account's first day, for a **connected** account the `from` of Q41.1135 point 2
  (first day of the week that holds the 1st of the month, in the account's zone), for a **managed** one the day it was opened
  (`opened_at`); it is the `mustStartBy` of `completeRead` (TADSS22a). A gap over 28 days is closed by several runs of one reading,
  and only its end moves `figures_read_at`.
- `levelsNeeded`: `campaign`, and `account` at a platform that hides campaigns (TikTok) **and for every managed account at Meta**,
  whose cap is compared with it (TADF2).
- `figures.ts` (pages) and `report.ts` (submit, poll with 20 s doubled to 5 minutes, at most 2 hours, download at once; `done`
  without a link: no rows). "Too much data" (`100/1487534`, `response_too_large`, `truncated`) asks for half the days, down to one.
- **At TikTok, and wherever the wire offers it, level `account` is read beside `campaign`**: campaigns that are in no list spend too
  (NOTES, TADT). The difference is kept, not explained away.
- Job `advertising.read-figures` (`bulk`), `ads_due_begin` for `figures` first and `ads_due_done` last (TADSS05a), one per tenant,
  up to 5 accounts at a time, slices of 4 seconds.
- A campaign id without a mirror row makes structure due.
- `readPages`: after a throw you have the last cursor but no new count of pages; keep the count with the cursor, as TADSS14.
- The end of a complete daily reading is one place where a later track can add one line (TADX, TADP); build no hook.
- **The first read of a new account is a `watch` reading over its whole span** (its first day until today), before the reads of
  other accounts. After every complete reading `wakeWaiting` for `stale`. `ads_reads.report_id` holds the id of a report under way,
  so that asking for it passes `sourcesOf`; it is cleared with it.
- **The job has the feature `core`** (contract section 8). With `advertising.core` it reads what this brief says. Without it, only
  what ends the money: for managed accounts, the levels `levelsNeeded` and the days that are not settled or not booked yet, and
  nothing for reports (no `ad`, `ad_group` or `keyword`, no 28-day correction beyond the last booking). **When the last day is
  settled and booked it reads nothing any more**: `ads_due_done` 30 days ahead, and a run that finds nothing to do makes no request.
  A connected account is not read at all then.
- After each complete reading of a managed account it calls `bookDays` (TADSS22c).

**From the finished steps (23 December 2026, chain C):**

- **Two runs of the same tenant and kind never overlap** (review of TADSS05a): `woken` is one mark per tenant and kind, so an overlap can lose a wake-up. Key the job by tenant and kind, end the run well inside its own limits, and test that a second run beside a first does nothing.
- `storePage(tx, read, figures, next)` takes the cursor of the next page as a fourth argument, null at the end of a level; its caller commits also when it answers `failed`, because that writes the failure. `stopRead` gives the lease back, `failRead` ends a reading with a code (TADSS22a).
- A complete reading of level `account` writes 0 for days the platform gave no row for; if a campaign spent on such a day the reading fails with `account_missing` (TADSS22a). This narrows the line of this brief on missing days.
- `figures_read_at` vouches only for the levels in `levelsNeeded` (review of TADSS22a): name `account` wherever a cap depends on `accountSpent`, and read `campaign` and `account` in one reading there, else `accountSpent` answers null for today.
- Every new "for update" goes into LISTED of test/advertising/locks.test.ts, a new table into its ORDER, and every new path that locks or writes two of the tables gets a case there, also when it locks by an update alone. (Review of TADSS00.)

**Replan of 25 December 2026** (it wins over the lines above):

- Settled days of managed accounts are handed on to one place, where TADSS22d reads the spending by country after everything that
  watches or books; build nothing for it here.
- A read that fails with class `invalid` (wrong currency digits) stores nothing and leaves `figures_read_at` as it is: never 0 spent.
- The first reading begins on the first day of the platform's week that holds the 1st (TADK, point 23), and Meta's last 28 days are read
  again (10).
- **The platform's counter** (contract section 12): a reading with the level `account` of a managed account whose binding has `capCounter` asks it **before its first page**, keeps it in the cursor and stores it with `completeRead` as `cap_reading`, made by `nextCapReading` (TADSS13b). Without an answer the reading is complete and `cap_reading` stays as it was, with its instant. **While the platform is not confirmed** counter, limit and base stay too, and only the two signs are noted (another id, a lower number). A reading is due at `restartsAt` of the binding, where it
  has one; `worksAfterMinutes` after a lowering cap was found applied; and, for an account with a sign, `figuresLagMinutes` after its pauses were read back.
- **A completed reading may set a cap free**, that of **any** account of the tenant: in its transaction `nextCaps(capFacts)` is asked for the tenant; when it would write or end something, `end_days` is made due now. No amount is kept from it.
- `defineJob` names `account: 'settles'` for `advertising.read-figures` (contract section 8; the check `job-account` refuses a job without it). Its line with the reason goes into `SETTLES` of `packages/server/test/jobs/accounts.test.ts`; why: contract section 8. In a closed workspace it reads and books the last days of managed accounts and nothing else, as without the feature.

**Replan of 29 December 2026: without the feature keys the door lets the figures out for a purpose of its own** (TADSS07e; contract section 8). Every request of this job names it, `readsFigures` in `ReadEnv`, with the keys too. Without the keys only the levels `account` and `campaign` leave, which is what `levelsNeeded` asks for. At Microsoft the poll and the download leave only while `ads_reads` has the
report of this account: `report_id` is stored in a transaction of its own before the first poll and cleared after the file was read. A platform that is stopped, and a door that refuses all the same: the days stay unsettled and are asked again, never guessed.

**From the review of TADSS07e (30 December 2026).** The door does not judge the days: with the keys or without, it does not compare the days asked for with the `held_since` of the account's route, and a poll or a download leaves while **any** report of the account is under way, whatever its level. So this step does both: `spans.ts` never asks for a day before the one of `held_since` (the account's zone), and
a report is polled only by the reading that asked for it; a report asked for a level that is no longer needed is let go, its `report_id` cleared.

**From the real code of TADY (30 December 2026)** (it wins over the lines above; contract section 17):

- **"The last day" of this brief is `lastDayToRead`** (contract section 17, 1): the day after the one on which the last pause of the account was read back, one more than before; this step builds that function in `sync/spans.ts`, 22c uses it. In `on` there is none: an account whose campaigns are paused is read and booked every day all the same. After it nothing is requested, also when the money's own last day is later: 22c books those days with 0.
- With 22c, which adds the line: a run that finds `lastDayToBook` later than `booked_through` calls `bookDays` without a reading; that is how the days after the money's stop are booked. The answer of the port's `stop` and the event `ended` make `figures` due for it (19d).

## Done when

- an account that another workspace held before: no request names a day before this hold's `held_since`, in the first reading, after 40 days lost and with Meta's 28 days, with the keys and without; a report asked for a level that is not needed any more: neither polled nor downloaded
- paused and read back on the 10th, heard by the money's port on the 13th: the 10th and the 11th are read and booked, no request leaves after that, and the days up to the money's last one are booked with 0 without one; a day whose reading fails is asked again, never 0
- a counter with another `counterId`, and a lower one with the same: what was spent stays spent, no figure of the account changes; figures 60 minutes behind the counter; a counter that begins anew at midnight on the 1st: read within minutes
- not confirmed for three readings, with a counter that begins anew in the second: paused from that reading on; confirmed again: one reading later the base is made and it goes on; and: the counter is asked before the first page also when the reading is resumed, and is never newer than the figures it stands with; after a reading of A only, a cap of B that is too high now is lowered in the same hour; money arrives with a reading 61 minutes old: figures are read, then the cap is proposed and sent, in the same hour; a reading after which nothing is to be done makes nothing due; and: wrong digits in the middle of a reading: no figure, no complete reading, `accountSpent` null; and: a report that says `done` without a
  link
- `spans.test.ts`: a month's end, clock changes, 40 days lost, a new account, the span after 5 dead days, LinkedIn in `UTC`
- both ways on the simulated platforms: complete, stopped at each point, halved, failed after 2 hours
- `figures_read_at` is the instant before the first page also through the job; without `advertising.core`: only unsettled days of
  managed accounts are asked for, and none after the last is booked (count the requests over 40 days); a second account connected
  while a raise waits: its first complete reading takes the raise up; an account connected on the 20th with 900 spent since the 1st and a limit of 1,000: after the first reading the guard refuses a
  raise that needs more than the 100 left
- a closed workspace: the open days of its managed accounts are read once the job is sent, nothing else is, and no request leaves after the last is booked
- the job dead for 5 days, then one `watch`: the guard's verdict counts every day in between
- TikTok: spending of an unlisted campaign is in the account's row; a managed account at Meta: level `account` missing for one day
  leaves the reading incomplete
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/sync/figures.test.ts
  packages/server/test/advertising/sync/report.test.ts packages/server/test/advertising/sync/spans.test.ts` passes, and so do the
  other commands of the plan for this step: `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS22b` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Booking (TADSS22c), the verdict (TADSS23).

## Review

By an agent that did not see the work, on Fable at high effort. Find a day that is never read. A reviewer does not run the full `pnpm
verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: reading figures (what the guard believes was spent). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS22b | second look at reading figures (what the guard believes was spent) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS22b'` |
```
