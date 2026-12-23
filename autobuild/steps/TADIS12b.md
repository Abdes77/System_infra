# TADIS12b · The lead job

- Mark: after TADS. Requirements: Q41.1626, Q41.1627, Q41.1628. Print them whole: `node autobuild/steps/tadi-checks.mjs req
  Q41.1626 Q41.1627 Q41.1628`

## Outcome

Every stored receipt becomes a record of the right type in its tenant within the next run, written with the lead role and
nothing more, with its origin and the ad it came from; what cannot be written waits and is said.

## Read

- autobuild/SPEC.md: Q41.1605 rule 5, Q41.1626 (the country, the name), Q41.1627, Q41.1628
- `packages/server/src/advertising/leads/{write,bind-leads,binding,map-fields}.ts`,
  `packages/server/src/origins/{count,record}.ts`
- `packages/server/src/advertising/{jobs,text}.ts`, `locales/en.json`, `core/alarm.ts`; `tenant.legal_entities` in
  `packages/server/src/money/entities.ts`; `billing_stage` in `packages/server/src/jobs/records-import.ts` lines 262 to 295
- `packages/server/test/advertising/leads/attacks/{role,foreign-ids,leaks}.json`

## Owns

- `packages/server/src/advertising/leads/lead-job.ts`
- `packages/server/src/advertising/leads/context.ts`
- `packages/server/src/advertising/leads/write.ts`
- `packages/server/src/advertising/jobs.ts`
- `packages/server/src/advertising/locales/en.json`
- `packages/server/test/advertising/leads/lead-job.test.ts`
- `packages/server/test/advertising/leads/write.test.ts`
- `packages/server/test/advertising/leads/write-stops.test.ts`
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

- Job `advertising.lead { receiptId }` (`automation`, feature `advertising.leads`): the id is looked up in the job's own
  tenant; another tenant's id does nothing. It loads the context, calls `writeReceipt`, raises alarms after the commit. Its
  time limit is shorter than 10 minutes, and a receipt that keeps failing is not repeated for ever at intervals under 10
  minutes: each claim begins the 10 minutes anew for which another lead of the same person waits.
- `context.ts`: `readLeadTarget` **at every run**, `bindLeads` first while nothing is bound; the country is that of the tenant's
  oldest row of `tenant.legal_entities` with one, else the first place of the running plan, else none; the zone of the account;
  `advertisingText('leads.unnamed')`. A billing stage `restricted` or `shut`: the receipt waits (`billing`), the platform's
  leads are still received.
- In `write.ts` the finish calls **`recordOrigin`** in place of `writeOrigin`, with `ad: { platform, accountId, … }` and
  consent `unknown`; it finds our ids and counts the lead itself. The click id goes into `ad.clickIds` under
  `leadRule(platform).clickIdName`. An account that is gone meanwhile must not lose the lead: then as before, without our ids.
- Waiting reasons `unbound`, `role`, `billing`, `required`: alarm `leads_unbound` or `leads_waiting` with ids and codes; nothing
  is dropped before 60 days.
- **This job never asks `leadsOff`, the stop switch of advertising or `sealed_at`** (Q41.1641): receipts already here are still
  written; only reading stops.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS12b: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `lead-job.test.ts`: from a stored receipt to the record on the CRM template, for each platform; every waiting reason and its
  end; a receipt id of another tenant; the role changed between storing and running; leads off for all and the platform sealed:
  a stored receipt still becomes a record; no value of a person in any log line, audit row, event, alarm or job payload
- `write.test.ts` and `write-stops.test.ts` of TADIS12a pass with `recordOrigin` in place; the attack cases of this step
- these pass: `pnpm test packages/server/test/advertising/leads/lead-job.test.ts
  packages/server/test/advertising/leads/write.test.ts packages/server/test/advertising/leads/write-stops.test.ts`, `pnpm kpi:k1
  --gate`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs attacks TADIS12b`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS12b` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the full verify, **by the place you work in** (`git rev-parse --show-toplevel`). Below `/home/user/wt/` another step is built
  beside yours: do **not** run `pnpm verify`; leave your work uncommitted, write the line `Verify: joined run follows`, and the
  track session runs it once for the batch and puts its line in. In the main checkout: last and alone; first look that no other
  agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date
  +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' > .tmp/verify-TADIS12b.log 2>&1 &`. It takes 20 to 25 minutes,
  sometimes 32; wait in calls of under ten minutes and do not end your turn. The report gets the line `Verify: exit 0 (<seconds>
  s)` only when the log says so. A change of code after it: run it again. A red test outside this track: run it alone, write it
  into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a step never closes on a red run
- the report (`autobuild/reports/TADIS12b.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS12b 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- Queueing receipts again and the report's figures (TADIS14a).

## Review

**Written as which role, into which record.** You get this brief, the diff and the attack cases, not the builder's report. Read
the files under "Files of this review" too: also the six tables with their rights and `protect`, which no other review of this
list reads, and of `tenant-tables.ts` this track's lines.
Can a lead be written with more rights than the lead role has, into another type, into a record the role may not read, or into
the record of another person? Can a deleted person come back? Try the role widened, given a condition, deleted, and the type
swapped, between any two of the five steps. Compare with Q41.1610, Q41.1609, Q41.1627 and Q41.1628, and name faults of the text
too.

**Files of this review** (`since-review` compares them with what this review saw):

- `packages/server/src/advertising/leads/write.ts`
- `packages/server/src/advertising/leads/lead-job.ts`
- `packages/server/src/advertising/leads/context.ts`
- `packages/server/src/advertising/leads/binding.ts`
- `packages/server/src/advertising/leads/bind-leads.ts`
- `packages/server/src/origins/store.ts`
- `packages/server/src/origins/count.ts`
- `packages/server/src/origins/record.ts`
- `packages/server/src/origins/clean.ts`
- `packages/server/src/origins/jobs.ts`
- `packages/db/migrations/tenant/4150_ads_leads.sql`
- `packages/db/migrations/tenant/4151_record_origins.sql`
- `packages/db/migrations/tenant/4153_ads_settings_writer.sql`
- `packages/db/src/tenant-tables.ts`

This step is on the Fable list of autobuild/PLAN_NOTES.md. The review report has the line `Reviewed on: <fable or opus>`, the
model you really run on. Not Fable: you also add one line at the end of autobuild/FABLE_OWED.md, `| TADI | TADIS12b | second
look at the lead job (independent review done on Opus at high) | git log --oneline --grep '^TADIS12b'; the files named in its
brief |`.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
