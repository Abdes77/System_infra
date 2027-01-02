**Changed outside autobuild/ and docs/:** packages/server/src/sites/entries/{tell,job,read}.ts; packages/server-admin/src/fleet/site-rules.ts (a comment); apps/admin/src/routes/alerts/alerts-view.tsx (one line); tests: packages/server/test/sites/entries/{tell.test,workspace-support}.ts, packages/server/test/procedures/site-entries.test.ts, apps/admin/test/alerts.test.tsx. No protected path, no frozen contract file and no check was changed.

# TWS8S04n: review

## Found and repaired

1. **An entry whose job failed for good was seen by nobody (serious).** `sites.entries.resume` does take it up again once a day, from ten minutes of age on. When that failed too, the entry still had neither mark nor code: no notice, no figure, no alarm, and `accept` did nothing. Now the job's own `failed` hook writes the code `job_failed` and queues `sites.entries.tell`. So it is counted and shown among those that wait, is in both staff figures, and can be accepted. The ids of its lead stay. If the hook itself cannot run, the daily walk tries the entry again and the hook with it. Tests: failed before the lead was looked for, and when the lead was there.
2. **`sites.entries.get` answered 422 for an entry of a type bound before (middle).** When the number is hidden from the reader at the type bound now, the search behind `samePhone` was refused by the store and the whole call failed with it, which also said that the field is hidden. Now what is closed at the bound type is asked first, and the member is absent. Test added; it fails without the repair.
3. **The responsible person was passed over (middle).** Where the first administrator does not see the field for the responsible person, the lead counted as one without, and the administrators were told instead. Now the next administrator is tried. Test added; it fails without the repair.
4. **The next run waited for the last of several people (small).** With two people told at different times and nothing in common, the first waited for the other's time too. Now the run comes when the first is free. Test added; it fails without the repair.
5. **`site_entries_stuck` read differently from the other alerts (small).** Its words are there and name all its params, so it has its line in `KNOWN_RULES`, and a row in the test of that list.
6. The test for "not there" and "not allowed" of `forRecord` now compares the whole body, not the status and the code alone. They are the same.

## Built: once an hour on a day over its limit

The ruling of the chain session of 1 January 2027, 21:34 UTC, in tell.ts.

- On a UTC day over `sites.entries_day`, a person gets `sites.entry_new` at most once an hour until the day ends, with the number of new ones. A normal day stays at once in 5 minutes.
- Whether the day is over comes from the database: more entries of forms of that day than the limit, or the notice `sites.entries_over` of that day. The count of the door can only be read by counting once more, so the day's rows are used. The notice keeps the day over when its entries are discarded. A limit of 0 is always over.
- The hour counts from the person's last notice, also one from before the limit. It ends with the day, but never less than 5 minutes after that notice.
- One run now tells of up to 6,000 entries (before: 500), so that the one notice of an hour has the whole number. 6,000 is what the door takes in an hour from three sites before everything is suspect.
- Tests, with a given clock: at the limit and one over it; 100 more, one notice an hour later with 100; a notice just before the limit; the end of the day and five minutes again; two minutes before midnight; entries discarded; bookings do not count; people who share an entry while one of them gets others all the time; two processes, and three runs at the same moment.
- One line in docs/DECISIONS.md. docs/RUNBOOK.md does not tell the five minutes, so nothing was added for them; its entry on `site_entries_stuck` names `job_failed`.

## Looked at, nothing to change

- **Who sees what:** the three reads, `samePhone`, `notifications.list` with `openDetail`, the marks of outside text for the assistant, by admin, member without the grant, member who may not read the lead or a field, support session, API key, portal user, other workspace. The tests cover these; `openDetail` has one caller, and neither `renderNotification` nor the digest or the push asks for it (read).
- **Words of strangers:** e-mail, digest, push, `tenant.notifications`, audit and outbox are covered by tests with marked values; log lines and staff figures were read.
- **Who is told instead:** reading the responsible person with an administrator's rights opens nothing. The person named is told only when their own store gives the lead; the notice has ids and a number, and the list leaves the ids out for who may not read the lead.
- **The phone rule,** for leads that are there and for entries just making one; **the locks** (person, visitor, lead, entry, outcome). Telling takes its own lock and then the entries in the order of their ids, and nobody who holds an entry waits for that lock.
- **Accept, discard, job and erasure at once:** the 200 rounds were run again with the new hook.

## Run

- `pnpm test packages/server/test/sites/entries` with the two files of procedures: 372 of 372.
- apps/admin alerts, server-admin fleet, notifications, billing-stage matrix, assistant rules: 611 of 611.
- packages/server/test/isolation, packages/jobs, packages/permissions contract, tools/checks: 7,657 passed, 3 skipped by themselves.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks in 5,643 cases. `pnpm kpi:k2 --gate`: exit 0, 28,214 of 28,214.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: each exit 0.
- Once red: resume.test.ts "1,000 that wait" counted 1,001 runs while the typecheck beside it was ended for lack of memory. Alone, and again in the whole folder, it passed. That typecheck was repeated alone.
- No whole verify was run, and the page Alerts was not opened in a browser. The red part 9 of 9 was not looked into, as told.
