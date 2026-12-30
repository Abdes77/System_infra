# TADMS24a · The look at closed accounts: the rules

- Part of the step TADMS06b, not a step of the plan: checks, `scope`, `save` and the report carry that id.
- Mark: second free half (contract section 6, point 29). It uses TADH, which is in `main`, and nothing of TADS or TADY: no name,
  table, function, port, job or simulator of theirs is used, copied, stubbed or guessed. A step that finds it needs one:
  `STATUS: BLOCKED` with the name.
- Requirements: Q41.1251, Q41.1253, Q41.1261. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1251 Q41.1253
  Q41.1261`.
- Beside: wave 2 (contract section 6, point 29)

## Outcome

Given what is known of a closed account, it follows without a database what to ask or stop next, what a whole reading is, and
what is written of it, and nothing that failed is ever called "no spending".

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.23 6.24
  6.25 6.26 6.29 7.watch-rules 8`
- `AdsWatch`, `AdsWatchSeen` in `packages/db/src/contract.ts`; `packages/db/migrations/platform/4126_ads_closed_accounts.sql`
  (what the note refuses, and how a look ends)
- `packages/server/src/advertising/managed/{rules,look-times}.ts`; `packages/server/src/advertising/transport/wire-types.ts`
  (`WireError`)
- the notes on TADMS24b, "From steps that were built before", in `autobuild/steps/TADMS24b.md`

## Owns

- `packages/server/src/advertising/managed/watch-rules.ts`
- `packages/server/test/advertising/managed/watch-rules.test.ts`

## Do not change

- `autobuild/` but for your report; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the
  report says so (`Also changed:`). In a lane your lines for `docs/DECISIONS.md` and `autobuild/FINDINGS.md` stand in the
  report.

## Interfaces and what is settled

- `nextStep(platform, slot, seen, now)` answers the next thing: read the account, the campaigns or the figures of days (at
  Microsoft submit, poll, download), remove or pause one campaign, set the cap, close, or note. `judge(platform, slot, seen,
  now)` answers exactly the `AdsWatchSeen` of the note. All of contract section 6, point 24, stands here.
- What was seen is a value of ours (`WatchSeen`), a plain JSON object, because it is kept in a cursor over several runs and
  forgotten after 24 hours: then the reading failed.
- **Whole** means account, campaigns to the end of the list, and the figures of every day from `watchFrom` (at most 35 back).
  Only then is a day without a row 0. `ok` false still passes on the days that were seen; `running` null when the list did not
  come whole; `newDays` null without figures.
- Remove when `closed`, else pause (30 days of grace). A cap only at Meta, with `moreMinor` 0; never where point 23 has none.
  `closeAccount`: LinkedIn on day 35, usable or not; TikTok on day 30 while usable; again when spending was seen after an accepted closing.
- An action without a certain answer is not repeated in the same look. An answer about another account ends the look as failed
  and names `wrong_account`.
- A slot without a zone counts days in UTC until the zone is known, then `watchFrom` again **before** figures are read. Without
  a currency no amount is read: not whole. A currency, zone, parent or cap in a form the note refuses is passed as null.

## Done when

- `watch-rules.test.ts`: each sentence of point 24 at its border, for each platform; day 29, 30, 34 and 35; 47 and 49 hours; the
  grace of a tenant that only billing closed
- `a failed reading is never "nothing spent"`: each of the readings missing, broken off, refused and late: `ok` false; 1,000
  seeded orders of answers and failures, where `ok` is true only when all three came whole
- Microsoft's report over four runs; a cursor older than 24 hours; a campaign switched on between list and figures
- attack cases: a slot of an open account cannot be made from the types; an id of another account in each answer; a list that
  never ends stops at a bound that is written down
- the requests of one quiet account are counted: Google and Meta 3; Microsoft 5, and one for each further poll; TikTok 4, from day 31 5;
  LinkedIn 3, from day 32 4
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh`, `node
  autobuild/steps/tadm-checks.mjs apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs
  tests packages/server/test/advertising/managed/watch-rules.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS24a` exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a lane (contract section 3) you do not run `save`**:
  the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS24a --report` when your work is joined. Only when you
  are told to work in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS24a` yourself, last, and copy
  its line `Verify: exit 0 in <s> s`

## Out of scope

- Sending, the cron entry, the cursor (TADMS24b); the texts of the task.

## Review

By an agent that did not see the work, on Opus at high effort. Let a closed account spend for a week while `judge` says `ok`.
Try each platform. A reviewer does not run the full `pnpm verify` (contract section 1).
