# TADIS11c · The read job, and the upkeep of Pages and forms

- Mark: after TADS. Requirements: Q41.1612, Q41.1620, Q41.1625, Q41.1632. Print them whole: `node
  autobuild/steps/tadi-checks.mjs req Q41.1612 Q41.1620 Q41.1625 Q41.1632`

## Outcome

Leads are fetched when they are due, new forms are found, Pages stay subscribed, a lost bell is noticed, and staff hear when
reading falls behind.

## Read

- autobuild/SPEC.md: Q41.1612, Q41.1614, Q41.1620, Q41.1625, Q41.1632, Q41.1641
- `packages/server/src/advertising/leads/{read,due,forms,scopes,switch,alarms}.ts`
- `packages/server/src/advertising/jobs.ts` and a job of TADS that is due (`ads_due_begin`, `ads_due_done`); `core/clock.ts`

## Owns

- `packages/server/src/advertising/leads/read-job.ts`
- `packages/server/src/advertising/leads/upkeep.ts`
- `packages/server/src/advertising/leads/expected.ts`
- `packages/server/src/advertising/jobs.ts`
- `packages/server/test/advertising/leads/read-job.test.ts`
- `packages/server/test/advertising/leads/upkeep.test.ts`
- `packages/server/test/advertising/leads/expected.test.ts`
- `packages/server/test/isolation-jobs/advertising-leads.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- Job `advertising.read-leads` (`automation`, feature `advertising.leads`), a schedule of 60 seconds with `due` (kind `leads`)
  and `dueLimit: 600`. **Put wakes, begin takes, done moves later**: `ads_due_begin` is the first act of a run, `ads_due_done`
  with the smallest `next_at` the last. Before anything `leadsOff`, a sealed platform, the binding's `leads`. `next_at` is
  `nextReadAt`. A read that has a cursor goes first. With `signedFrom` null only reads of our own forms are due.
- **The upkeep is this job's**, in `upkeep.ts`, because nothing else has a clock for it: `discoverForms` at the first read of a
  scope, every 6 hours, and before a read a bell caused that found none of its ids; `subscribeLeads` once per Page and again
  after 30 days; `missedBell` after each read writes `missed_bell_at`, so that a Page whose bells are lost is polled every 5
  minutes again.
- **A bell at Meta names only the Page**: its forms are read in the order of their last lead, and the reading for a bell **stops
  when nothing is expected any more**; else one bell of an agency's Page would cost two requests for each of its forms. A read a
  bell caused begins with a proof with `after` = `belled_at`.
- `expected.ts`: ids are struck out when any form of the Page brings them or a receipt with them is there; what no read found
  after 24 hours is struck out with the alarm `lead_missing`, but without an alarm and without repeated reads while the Page has
  a form nobody confirmed or waits for its proof. At most 1,000.
- Alarms by `alarmOnce`: `leads_behind` (the last complete read began longer ago than twice the present interval, at least 30
  minutes, an active campaign, not while a Page waits for its proof), `scope_lost` after 7 days of `auth`, `permission` or
  `no_account`.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS11c: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Subscribing a Page (chain session, 25 December 2026; it wins over what stands above)

Never the bare `subscribeLeads`. Under `withPageFieldsLock` (`packages/server/src/page-fields-lock.ts`, TADIS21): read the Page's
fields with the Page's token, hand them to the binding's `leads.subscription`, `confirm()`, then send what it answers within 60
seconds of the read, or nothing, or raise the need `lead_subscription`. `busy`: try again at the next run. An unclear reading: nothing
is sent, polled every 5 minutes, read again after a day. Test: a Page with `messages` and `feed` keeps both. It waits for TADS's 07b and TADF2's S04h, both in `main`.

## Done when

- `read-job.test.ts`: two workers; a lost hint; 50 reads due at once; the unfinished one first; leads off for all; the job's
  entry in `isolation-jobs/advertising-leads.ts`
- `upkeep.test.ts`: a form made by hand is found within 6 hours, one a bell belongs to at once; a Page subscribed once and again
  on day 30; bells that stop: back to 5 minutes; **a Page with 50 forms: a bell costs no more requests than it takes to find its
  lead** (count them)
- `expected.test.ts`: found by another form, found before the bell, never found, an unconfirmed form
- these pass: `pnpm test packages/server/test/advertising/leads/read-job.test.ts
  packages/server/test/advertising/leads/upkeep.test.ts packages/server/test/advertising/leads/expected.test.ts`, `pnpm kpi:k1
  --gate`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs scope TADIS11c` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- **last and alone**, the full verify: first look that no other agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait
  until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' >
  .tmp/verify-TADIS11c.log 2>&1 &`. It takes 20 to 25 minutes, sometimes 32; wait in calls of under ten minutes and do not end
  your turn. The report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run
  it again. A red test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a
  step never closes on a red run
- the report (`autobuild/reports/TADIS11c.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS11c 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- The open route (TADIS13a). What becomes of a receipt (TADIS12b).

## Review

Search every function of `forms.ts`, `scopes.ts`, `page-proof.ts` and `due.ts` for one that no job or event calls. Which Page
would never be read, or read for ever?

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
