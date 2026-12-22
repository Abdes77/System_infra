# TADIS05b · Origins and receipts: deleting and keeping

- Mark: free. Requirements: Q41.1609, Q41.1642, Q41.1606. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1609
  Q41.1642 Q41.1606`

## Outcome

When a record is deleted its origins go and its receipts forget the person but stay as receipts. Once a day old data goes away
by the periods of the spec, also for a tenant without advertising.

## Read

- autobuild/SPEC.md: Q41.1606 (last point), Q41.1609, Q41.1627, Q41.1628, Q41.1642
- docs/HOWTO.md: "Add a job", "React to an event", "Add a schedule", "Do bulk work in slices"
- `packages/server/src/jobs/record-jobs.ts` lines 60 to 125 (the job on `record.deleted`),
  `packages/server/src/jobs/notifications-cleanup.ts` (a daily job in slices)
- `packages/server/test/isolation-jobs/README.md` and `notifications.ts` there

## Owns

- `packages/server/src/origins/clean.ts`
- `packages/server/src/origins/keep.ts`
- `packages/server/src/origins/jobs.ts`
- `packages/server/src/jobs/index.ts`
- `packages/server/test/origins/clean.test.ts`
- `packages/server/test/origins/keep.test.ts`
- `packages/server/test/isolation-jobs/origins.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- Job `origins.clean` on `record.deleted` (payload `{ typeId, id }`), queue `bulk`, feature `core`. In one change: the rows of
  `record_origins` of that record are deleted; in its receipts `left_box` and `person_keys` are emptied and `record_id` becomes
  null. **The receipt itself stays**: without it the next overlapping read would bring the deleted person back.
- **A receipt that is not at its end** (`new`, `waiting`, `writing`) **and names this record**: a kill after the record was made
  and then a reason to wait leave such a receipt in `waiting` or `new`, so the state alone decides nothing (the spec names
  `writing` only). With `matched` false (the record was made for this lead) it ends `done` and loses `fields_box`, else its
  repeat would make the person anew; with `matched` true (an old record was found) `record_id`, `matched` and `command_id` are
  cleared and it keeps its state, so that its repeat looks for a record again. The lock is the receipt's row, the same TADIS12a
  takes.
- `eraseOrigins(tx, typeId, recordId)` is the same work inside a caller's transaction, for the later erasure of a person.
- Job `origins.keep`, a schedule of 86,400 seconds, `bulk`, feature `core`: first one cheap look, and **no write, audit row or
  event when nothing is due**; then slices of 1,000 rows and 4 seconds (`BULK_BATCH_ROWS`, `SLICE_MS` of `limits/bulk.ts`),
  `again` until done. Rules, each a constant with a name: click ids, landing and referrer emptied 120 days after `at`; origins
  deleted after 25 months; receipts in `new`, `writing` or `waiting` **that name no record** become `expired` 60 days after
  `seen_at`, with `fields_box` and `person_keys` emptied (design section 7: a lead's fields are emptied once the record exists
  or after 60 days); **one that names a record never expires**: its record is there and the sweep finishes it. Receipts are
  deleted after 25 months **only while `left_box` is null**, because a person's message stays as long as its record; day counts
  after 25 months, forms not seen for 25 months. One DECISIONS line for each of the two rules in bold.
- Every function takes `now`; only the two handlers in `jobs.ts` read the clock (TADIS14a changes them to the clock of the
  server core). `keep.ts` has one marked place at its beginning where TADIS09c adds its look at routes; add no hook for it.
- One import and one line `registerOriginJobs()` in `jobs/index.ts`, alone at the end of the list: other tracks add lines there.

## Rules that bind this step

- **Free**: only what `main` has on 22 December 2026 (`7cdb2546`). Nothing of TADK, TADH or TADS is imported, queried, copied,
  stubbed or named, not even in a comment: no `@erp/ads`, no file of `advertising/` outside `leads/`, no table `ads_settings`,
  `ads_accounts`, `ads_objects`, `ads_routes`, `ads_due`, `ads_platforms`, no feature key `advertising.*`. A platform is a plain
  string. Write "our id of the account", "the copy of the platform".
- Every function that decides takes `now` as ISO text in UTC. No file below `advertising/` calls `Date.now()` or `new Date()`
  without an argument: after the merge the server core's clock test reads this folder.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS05b: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `clean.test.ts`: each state of a receipt, matched and not; **a record made, the job killed, the receipt parked for billing,
  the record deleted, the billing paid: nobody comes back**; the event twice; an event that names a record of another tenant;
  the same lead stored again after the deletion adds no receipt
- `keep.test.ts`: both sides of each period, an old receipt with a record and no end, one with a `left_box`, 2,500 rows in
  slices, a stop between two slices, a tenant with nothing due writes nothing (count audit and outbox rows)
- both jobs have an entry in `isolation-jobs/origins.ts` and pass `jobs.test.ts`
- these pass: `pnpm test packages/server/test/origins/clean.test.ts packages/server/test/origins/keep.test.ts
  packages/server/test/isolation/jobs.test.ts`, `pnpm kpi:k1 --gate`
- `node autobuild/steps/tadi-checks.mjs free`, `node autobuild/steps/tadi-checks.mjs attacks TADIS05b`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS05b` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the full verify, **by the place you work in** (`git rev-parse --show-toplevel`). Below `/home/user/wt/` another step is built
  beside yours: do **not** run `pnpm verify`; leave your work uncommitted, write the line `Verify: joined run follows`, and the
  track session runs it once for the batch and puts its line in. In the main checkout: last and alone; first look that no other
  agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date
  +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' > .tmp/verify-TADIS05b.log 2>&1 &`. It takes 20 to 25 minutes,
  sometimes 32; wait in calls of under ten minutes and do not end your turn. The report gets the line `Verify: exit 0 (<seconds>
  s)` only when the log says so. A change of code after it: run it again. A red test outside this track: run it alone, write it
  into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a step never closes on a red run
- the report (`autobuild/reports/TADIS05b.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS05b 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- Routes, alarms, waiting receipts that go on (TADIS09c, TADIS14a).

## Review

Personal data: after `origins.clean`, search every column of every table of 4150 and 4151 for a value of the person. Find an
order of `origins.clean` and a second read that brings the person back.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
