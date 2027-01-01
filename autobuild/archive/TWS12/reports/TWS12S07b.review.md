STATUS: PASS

Joined: reviewed on the second machine, claude/final-build-tws12-b 0be565838bfc16157583fe6b0b86c9d92798ff51, session https://claude.ai/code/session_01LiNex2KWn21AjFsBhrmuy6; taken in on e72672b8e84e5ce805cb575faf1a22c478dd06fb

# TWS12S07b · independent review

Reviewed `git diff cdcee900..HEAD` (head 9ac08457) without having seen the work. Two weaknesses of the
counter of the site app were repaired, each with a case that was red on the builder's code. Nothing of
the reports, the alarms, the cleaning, the migration or the seam had to change. What stays open is at the
end.

## Findings

1. **Medium, repaired. One wrong row from a caller of `addSiteMeasures` lost the numbers of every
   website of the process.** `platform_api.site_measures_add` refuses a whole list for one wrong row
   (`INVALID_BATCH`), and `add` looked at the count alone. A count with an unknown kind, or an id that is
   no lower-case uuid, went into the list of up to 500 rows; that write failed, was tried once more and
   was dropped with all the others in it, and the next list was pushed into the second try. While such a
   caller goes on (track TWS8 will call this function), the alarms about all websites would read too
   little, with `sites.measures.lost` in the log as the only sign.
   Repair, `packages/server/src/sites/measures.ts`: `add` keeps no count whose kind is none of the five,
   and no website whose tenant or site id the function would refuse (looked at once for a website, not
   for every request).
   Case: `packages/server/test/sites/measures.test.ts`, "keep no row the function would refuse, so the
   others are written". On the builder's code: six wrong rows were sent with the right one.
2. **Low, repaired. A visitor could raise the share of slow answers by sending bodies slowly.** The
   wrapper measures until the app answers, and for a sending that includes the time its body takes to
   arrive (the door waits for a body for seconds). So 50 sendings with a trickled body among 500 requests
   reached the 10 % of `sites_failing`, and stood as "slow" on the page of the website, though nothing of
   ours was slow. It needs a deployment where nothing in front of the app collects the body first.
   Repair, same file: `slow` is counted for GET and HEAD alone. This narrows the brief's "over 1 s" to the
   "slow pages" of Q45.1206; a slow database still shows in the pages, and entries that fail have their
   own kind. Recorded in `docs/DECISIONS.md`.
   Case: same test file, "of a sending is never slow, however long its body took; that of a page is". On
   the builder's code: `POST: expected { requests: 1, slow: 1 } to deeply equal { requests: 1 }`.

Both cases were run against the builder's `measures.ts` (2 failed, 13 passed) and against the repaired
one (15 passed).

## What I tried: the reports

- **Opening the alarm cheaply.** Read the rule and the cases: only open reports with `new_sender` count,
  three within any 24 hours, per website. Eight reports of two senders do not open it. Three addresses
  are enough by the specification; it stops nothing by itself. See "open" for the day's edge.
- **Hiding by a flood.** A flood from few addresses has `new_sender` false and changes neither the alarm
  nor the count of it. To use up the 200 an hour of a website (S07a) more than three addresses are
  needed, which opens the alarm, so the flood is not quiet. The list is cut by state, tenant and website.
  Measured in `erp_test`, in a transaction that was rolled back: the rule's query over 200,000 open
  reports of 2,000 websites took 99 ms. See "open" for working a flood off.
- **Acting in the staff's browser or mail.** Followed `text`, `email` and `note` to every place they go:
  the list and the answer of `close` only. The alert's params are typed as ids and a count; the catalogue
  text of `sites_reported` holds ids and a number; `note` and `wish` are redacted in
  `platform.staff_audit`; `reports.list` is a read and writes no audit row. The case with a marked text
  and address looks into alerts, mails and four console channels.
- **A report the cleaning never reaches.** The delete names both states and no `private`; the table's
  check allows no third state; a row somebody holds is passed by and taken the next day; a deleted
  tenant's reports go with it (`lifecycle/delete.ts`). A day is noted as done only after the last batch.
- **Paging.** The cursor is a time to the microsecond and an id, checked before it reaches SQL; `state`
  is an enum of the contract before it is put into the statement; the two pages by state are joined and
  cut again, so nothing is skipped across states.
- **Permissions and races.** `reports.list` is `sites.read`, `close` and `build` are `sites.manage`; the
  gate and matrix tests ran. `close` is one conditional update, so of two at once one gets
  `already_done`; its audit row is in the same transaction.

## What I tried: the numbers

- **Changing, delaying or losing an answer.** The entry calls `app.fetch(request)` with one argument, so
  the wrapper drops nothing; it hands on the very object and rethrows the very error; counting is inside
  a `try` of its own and the write is never awaited. A send that never settles, and a `lost` that throws,
  leave the answers alone (cases read and run).
- **Memory, made-up hosts and sites.** A host is counted only when the gate's own cache holds its
  website (`keptSiteHost` asks nothing and keeps nothing); unknown names are never cached. At most 2,000
  websites, each at most 24 hours by 5 kinds; the second try holds at most 500 rows.
- **Hours and clocks.** The hour is that of the adding, not of the write; rows older than 23 hours are
  dropped before the function's 24. See "open" for a clock that runs ahead.
- **The two platform connections.** One statement in 30 s for a process, through `withinLimit` with 1.5 s
  for waiting and running together, cancelled after it and its connection given back only when the
  cancel is served. The door keeps one connection in the worst 1.5 s of a half minute.
- **Deadlocks.** The function takes tenants and rows in key order; the deletion of a tenant locks the
  tenant's row before anything else (`lockTenant`), which the function skips, so the two never wait in a
  circle; the hourly cleaning touches rows older than 72 hours and the function rows of the last day.
- **The estimate at the start of an hour.** The hour that runs counts whole and the one before by the
  part still inside 60 minutes, so at minute 0 the hour before counts whole: nothing falls to zero at the
  edge. A burst is diluted by its hour, which is what hourly numbers can say.
- **Query cost.** In `erp_test`, rolled back: `lastHour` over 160,000 rows of two hours (20,000 websites)
  took 734 ms by the index on `hour`; three rules ask it every 5 minutes.
- **Opening or hiding cheaply.** See finding 2 and "open".

## What I tried: the seam

- Who may ask: `sites.manage` only, and an unknown tenant is `NOT_FOUND` before anything else.
- What is logged: without a builder no tenant database is opened and no audit row written; with one, the
  audit row holds the `buildId` and the wish is redacted; a builder that fails leaves no audit row.
- Going online: the case with a builder that tries a yes as the system and as staff is refused twice by
  the store, and the website stays `new`. No staff procedure of this step calls `approveVersion`.

## Frozen files

- `docs/contracts/tenancy.md`: one added row in section 3, the function `site_measures_add`. Its words
  match migration 4568 and the tests: 1 to 500 counts, equal keys summed, `INVALID_BATCH` and nothing
  written for a wrong list or row, the hour a whole UTC hour of the last day with one minute let pass, a
  pair without a name and a tenant locked by its deletion left out, nothing given back to `erp_client`.
  No other clause moved. Its sha256 `48ad2a69fa93270e800fbd5a2c9ffb19a6ab91c96ee71a6b10ac378f26a23ea5` is
  the one in `tools/contract-frozen.json` and in the CONTRACT line of `docs/DECISIONS.md`. The review did
  not change the file, so nothing was recorded anew.

No file is copied from elsewhere; `THIRD_PARTY.md` needs no row.

## What stays open, and why

- **Working a flood off.** The alarm about a website ends only when its reports are worked off or the
  website is stopped, and `close` takes one report at a time. After a flood of thousands on an honest
  website the critical alarm stays until each is closed, and a later real report of that website opens
  nothing new. Closing many at once is a new procedure, outside this step; it should be decided with the
  screen (S10).
- **The day's edge of `new_sender`.** It is "new that day" (S07a), so one address has two such reports
  within 24 hours across midnight, and two addresses can open the alarm instead of three. No address is
  stored, so this step cannot tell them apart.
- **A clock that runs ahead.** A site app whose clock is more than a minute ahead of the database has its
  lists refused in the first minutes of each hour, and loses them after the second try (the log says how
  many). The brief sets the minute.
- **Alarms by absolute numbers.** Anybody can have 1,000 sendings refused in an hour and so open
  `sites_refusing`, and many quick requests make a share of errors smaller. Both follow from the brief's
  thresholds; the alarms are warnings that tell staff to look.
- **`staff.sites.build` writes its audit row after the builder started.** If that row cannot be written,
  the automation runs without one. The `buildId` exists only after the start; TWS4 should keep its own
  record of who asked.
- The two points the builder named stay as they are: a refusal shown as a page has no `x-door` and counts
  as a request only, and a frozen hosted function can lose its last half minute.

## Files changed by the review

- `packages/server/src/sites/measures.ts`
- `packages/server/test/sites/measures.test.ts` (two new cases)
- `packages/api-contract-admin/src/sites.ts` (one comment)
- `docs/ARCHITECTURE.md` (one added line), `docs/DECISIONS.md` (two added lines at the end)

## Commands run

- `pnpm test packages/db/test/` `site-measures.test.ts` `site-reports.test.ts` `site-states.test.ts`
  `security` `contract`, before any change: 16 files, 1667 passed.
- `pnpm test packages/server/test/sites/measures.test.ts`: the new cases on the builder's code 2 failed,
  13 passed; on the repaired code 15 passed.
- `pnpm test packages/server/test/isolation/` `client-functions` `platform-api` `definer-temp-types`
  `jobs` `sites`, `packages/server/test/sites`, `procedures/sites.test.ts`, `email/union.test.ts`, with
  the repairs: 51 files, 2131 passed.
- `pnpm test packages/server-admin/test/` `sites` `fleet` `coverage.test.ts` `restore/outside.test.ts`
  `export-delete`, `packages/api-contract-admin/test`: 39 files, 614 passed.
- `pnpm test packages/server-admin/test/` `gate/gate.test.ts` `overrides/no-record-data.test.ts`
  `tenant-access` `staff-roles/matrix.test.ts` `lifecycle/alert-rules.test.ts` `revenue/daily.test.ts`
  `experiments/tick.test.ts` `automations/part.test.ts` `playbooks/work.test.ts`, with `measures.test.ts`:
  10 files, 829 passed.
- On the final code: `node tools/verify.mjs --only lint` ok (after `biome format` of the two files; the
  first run failed for the layout of my lines), `--only typecheck` ok, `--only check` ok, and
  `pnpm test packages/server/test/sites/measures.test.ts packages/api-contract-admin/test`: 5 files,
  190 passed.
- Two `explain analyze` in `erp_test` inside a transaction that was rolled back (numbers above).
- Not run: the whole `pnpm verify`, package tests, `side.sh`, browser suites.

## Only read

The migration 4568, `reports.ts`, `part.ts`, `build.ts`, `alert-rules.ts`, `detail.ts`,
`procedures/sites.ts`, `audit.ts`, `fleet/tick.ts`, `fleet/alert-rules.ts`, `fleet/locales/en.json`,
`host.ts`, `health.ts` (`siteEntry`), `door/table.ts`, `platform-api.ts` (`withinLimit`, `rows`),
`lifecycle/delete.ts` (the order of its locks), migration 4565, the tests `reports.test.ts`,
`build.test.ts`, `site-measures.test.ts`, the builder's report, the review of S07a, the added lines of
`docs/THREAT_MODEL.md`, `docs/ARCHITECTURE.md` and `docs/DECISIONS.md`.
