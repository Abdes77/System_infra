# TADIS11b · Reading one form or account

- Mark: after TADS. Requirements: Q41.1620, Q41.1621, Q41.1624, Q41.1625. Print them whole: `node
  autobuild/steps/tadi-checks.mjs req Q41.1620 Q41.1621 Q41.1624 Q41.1625`

## Outcome

One read of a form or an account runs from its beginning to its end over any number of runs, across kills, outages and
unreadable leads, and never past half of the platform's pace.

## Read

- autobuild/SPEC.md: Q41.1601, Q41.1615 ("Held back means" and what a refused Page starts), Q41.1621, Q41.1624, Q41.1625, "Half
  of the pace" in Q41.1620
- `packages/server/src/advertising/leads/{accept,reads,read-rules,narrow,page-proof,alarms}.ts`
- `packages/server/src/advertising/core/{clock,alarm}.ts`; `ads_pace_take` in `packages/db/src/platform-api.ts`, and the paces
  in `packages/server/src/advertising/transport/pacing.ts`
- `packages/server/test/advertising/sim/leads.ts`

## Owns

- `packages/server/src/advertising/leads/read.ts`
- `packages/server/test/advertising/leads/read.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- `readOnce(env, read, now)` → `{ outcome: 'complete' | 'again' | 'ended'; afterMs; stored: number }`. The loop: `takeRead`
  (with `from`, `to`, `deep` of `read-rules.ts` and `holdSince`), `askLeads`, **which stores through `acceptLeads`**, until
  the cursor is null, then `endRead`. This file never imports `storePage`: a test of TADIS10c reads the imports. An empty page
  with a cursor is not the end; the same cursor back waits 5 seconds or more; every page of a range has the same `from` and
  the same `now`.
- **The `now` given to the wire** is, where `fromIs` is `submission` (LinkedIn), the end of the asked range: its `to`, or
  `asked_at` when that is null, the same for each page of that range. The judgment of a lead's time keeps the real time.
- **`cursor` is null also before the first page**, after `restartRead`, after `saveNarrow` and after a kill before the end:
  store a page before ending a read. Look the readable forms up after `takeRead`, never before.
- A main read that is cut at skipped places is **one read with `to` null**, never a chain of reads with an end: `endRead` does
  not move `last_complete_at` for a read with an end that began after it. It keeps in `narrow` which range it is in (its
  beginning), and works the ranges out again with `cutAtSkipped` from `from`, `asked_at` and `skipped`; the list of ranges
  does not fit there (4,096 bytes, up to 100 places).
- A request begins only with 17 seconds left in the run, else `again`. Before each a slot of a bucket of our own,
  `ads_pace_take(platform, 'leads', …)` with half of the platform's pace as its maximum and no share of a tenant; no slot:
  `again` after the time it names. The door is not changed.
- What an answer does says `answerOf` of `read-rules.ts`, nothing is decided here; no slot in our own bucket is `{ kind:
  'not_sent', reason: 'paced' }`. **TikTok begins again with `cursor: null` after any error.** A read older than 24 hours
  begins again, alarm `leads_behind`.
- **`auth` or `permission` at the Page of a connected account calls `lookForPage`** before anything else; while `missing_since`
  is set the next look is due after 60 minutes, not after the 6 hours of Q41.1625: without this the two rounds of lists never
  happen and a lost Page is never given up. `lost`: the read ends. Everywhere else: every 6 hours, alarm `leads_no_access`, and
  the need.
- After rule 6 held something back: a proof with `after` = the instant the last answer arrived, and the read is due at once,
  then after 1 minute. After 3 failures of class `unknown` on one page `startNarrow`, then `narrow`, its state kept with
  `saveNarrow`; from then on one `unknown` is `failed`. `failures` of the row does not say this alone: it counts every class
  and goes back to 0 only in `endRead`. `retrySkipped` wants `triedAt`: give it the `deepAt` the row had before the daily
  read. Google first reads form by form. Alarms `lead_unreadable`, and `leads_maybe_lost` with the two days, through
  `alarmOnce`.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS11b: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `read.test.ts` on all four simulated platforms: each row of the table of Q41.1621; a kill between any two pages; an outage of
  3 days; an unreadable lead at each place, over several runs; a new lead at each moment of a read is stored once; half of the
  pace is never passed
- a connected Page that is refused: two rounds of lists 60 minutes apart, then given up; with a second sign-in that lists it: it
  stays
- these pass: `pnpm test packages/server/test/advertising/leads/read.test.ts`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs scope TADIS11b` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- **last and alone**, the full verify: first look that no other agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait
  until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' >
  .tmp/verify-TADIS11b.log 2>&1 &`. It takes 20 to 25 minutes, sometimes 32; wait in calls of under ten minutes and do not end
  your turn. The report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run
  it again. A red test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a
  step never closes on a red run
- the report (`autobuild/reports/TADIS11b.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS11b 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- Which read is due, bells, discovery, the job (TADIS11c). What becomes of a receipt (TADIS12b).

## Review

Find a lead that is never read: at each border of a run, a read, a lease and a skipped place, and with the clocks of platform
and server 5 seconds apart.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
