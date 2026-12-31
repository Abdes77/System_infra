# TINB4S11 · Documents: architecture, how-to, runbook, report, open screens, third-party rows, reuse lines

**If you review this step: do not open `autobuild/reports/TINB4S11.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

## Outcome

The documents describe what TINB4 built, as added sections and lines only (what other tracks
wrote is not rewritten; `autobuild/CHAIN.md` rule 4, "Shared documents"):

- `docs/ARCHITECTURE.md`: a section "## Lead matching and qualification in the inbox (track
  TINB4)": the qualification fields and the lead map (`templates/crm/inbox/lead-map.json`, bound
  by `inbox.settings.bindLeads` into `tenant.inbox_settings.lead_binding`, `LEAD_ASSESSMENT_KEYS`);
  the settings (`tenant.inbox_settings.leads`, one zod schema, version shared); matching (channel
  keys and `source = 'conversation'` keys, `resolveLead` using channel keys only, a typed key against a
  proven one as TINB2's part "Who a lead joins, and what reaches across it" says, suggestions once
  per pair and reason; the scope of the AI and how a member's merge widens it,
  `tenant.inbox_identity_confirmations`; whose words an assessment reads, and what an email's sender proves); merging (`startMerge`, `mergeLeads`, its steps and cursor, the job
  `inbox.leads.merge`, automatic only on channel-proven keys and never for won or lost, the sweeper, and the bookings of the merged lead, which
  move under the booking lock, so that a kept lead may hold two, books no third, and the AI cancels neither of them);
  the assessment (pure rules of `inbox/leads/assess/*`, the extraction through `inboxModelTurn` with
  the forced tool `record_lead_facts` over the last 200 messages, quotes verified, no lead field
  sent to the model, the `update_lead_fields` hook); the job `inbox.leads.assess` (the 60 s fold,
  ids first, member edits from record history against `written_values`, won/lost/merged untouched,
  the `inbox_ai_turns` row); migrations `3630` to `3638` and `3734`; what each of the two jobs does for a workspace whose account is not open (`account` of `defineJob`); the notices to staff (`inbox.unanswered`, the three caps, a marked message, a stranger's emergency); to whom `unconfirmed` is told (TINB4S08j); files from outside and the storage limit (TINB4S08g); the nine procedures in one table (feature,
  grant, effect, input → output; the section 10 rows exist since TINB4S08, so this section adds
  prose); and what main had that was reused instead of ported (the `docs/DECISIONS.md` lines that
  start `- TINB4 (`).
- `docs/HOWTO.md`: "## Bind the assessment map" (publish a CRM version with the qualification
  fields, `inbox.settings.bind`, then `inbox.settings.bindLeads` with the content of
  `templates/crm/inbox/lead-map.json`; the feature `inbox.ai.leads` for the assessment; the
  settings through `inbox.leads.settings.set`; what a stale lead binding means and how to bind again).
- `docs/RUNBOOK.md`: "## Inbox leads: an interrupted merge" (a `merging` suggestion and its
  `merge_cursor`; the sweeper resumes it after 5 minutes; how to read where it stopped; a merge
  cannot be undone yet) and "## Inbox leads: an assessment that does not appear" (the feature, the
  lead binding, the daily AI limit and the turn rows of `tenant.inbox_ai_turns` with task
  `inbox.leads`, `writing_seq` and the sweeper); one added line under "## Inbox: personal data and
  deleting a tenant": `tenant.inbox_lead_assessments.written_values` and the conversation keys of
  `tenant.inbox_identity_keys` hold personal data, so an erasure of one person (T12I) clears them
  too, with the rows of `tenant.inbox_identity_confirmations`; and one under "## Restore one tenant to a past moment": a restore to a time before a merge brings
  both leads back unmerged with their suggestion (both tables are `restore`), and the next run of
  `inbox.leads.merge` or a member merges them again. The people (`inbox_identities`, `keep`) stay with the kept lead and the bookings (`schedule_holds`, `restore`) go back
  to the merged one, so until that second merge the AI neither names nor cancels those meetings; a member does, in the schedule.
- `docs/BUILD_REPORT.md`: "## Final build, track TINB4" (as the last such section): what was built; what main already had and
  was reused instead of ported (each DECISIONS line); the KPI readings of TINB4S10a; what is not
  verified (no live model call: no Anthropic key in the build); which reviews ran on Fable (TINB4S08e, S08f, S08j, S09, as their reports say) and which on Opus with Fable
  owed (`autobuild/FABLE_OWED.TINB4.md`). The row for the suite `kpi:ai` in the report's suite table came with TINB2: add no second one.
- `docs/BUILD_REPORT.md`, in the same part: a subsection "### Screens still open". No new row goes into `autobuild/UI_DEFERRED.md` (builder rule 16 of
  `autobuild/RULES.md` since 23 December 2026); main's tracks list the screens they left out in their own part of this report. Say first that the three
  screens of this track are built in a second run of TINB4, on the shared shell (TUI01) and the inbox (TUI17), which are in main now, after builder rule 17 ("Blocks first"; the settings in the settings registry): the assessment panel with 'Assess now',
  possible duplicates with the merge dialog, and the lead qualification settings. Then a table with the columns Step, What the screen must do, API procedures: the
  rows of "Screens for later" of `autobuild/SPEC.md` as they stand there, and every `UI_DEFERRED:` line of the step reports (TINB4S08, S08b, and any of S08c, S08d, S08e, S08f, S08g, S08h, S08i, S08j,
  S09, S10 and the merge reports `TINB4mergeTINB2.md`, `TINB4mergeMain.md` and `TINB4mergemain2.md`), none left out or shortened.
- `THIRD_PARTY.md`: complete; one row per ported file (`inbox/leads/contract.ts`, `assess/*.ts`,
  `fields.ts`, `settings.ts`, `write.ts`, `job.ts` and the ported tests and labelled
  conversations), no empty cell; every file under `packages/server/src/inbox/leads/` and
  `packages/server/test/inbox/leads/` whose header names the source has its row (a check).
- `docs/DECISIONS.md`: every "reuse existing <thing> instead of port" line the step briefs named is
  there (TINB4S01 two, S02 three, S03 one, S04 one, S05 two, S06 five, S07a two, S07b two, S08 two,
  S09 one); add at the end, in the same format, any that a step left out, a line for each part of
  the spec that was dropped or shrunk because main had it, and the line `- TINB4 (18 December
  2026), plan: the plan builds on sonnet and opus only, so no retry of a build is sent to
  fable; Fable did the reviews of S08e, S08f, S08j and S09 and is owed those of autobuild/FABLE_OWED.TINB4.md (as the archived TSCH plan).`
  Name only the steps whose review did run on Fable (their review reports and that file say it).

## Read

- `autobuild/steps/TINB4-common.md` (all of it: the gate, the full verify, ids)
- `autobuild/SPEC.md` "Screens for later", QINB.71; `docs/DECISIONS.md` lines starting `- TINB4`
- `autobuild/reports/TINB4S*.md` (their `Deviations:`, `Skipped:`, `UI_DEFERRED:` lines), `autobuild/reports/TINB4S10a.md` (readings)
- `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/BUILD_REPORT.md`: their headings (`grep -n '^## '`) and the TINB3 sections as the model (`## AI replies and takeover in the inbox (track TINB3)`, `## Final build, track TINB3`)
- `docs/BUILD_REPORT.md`, "### Screens left out" of the part of track T12E (how main lists open screens); `autobuild/RULES.md`, builder rules 16 and 17

## Owns

- Added lines in `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`, `THIRD_PARTY.md`

## Do not change

- Code, tests, tools (`packages/**`, `apps/**`, `tools/**`, `templates/**`, `e2e/**`); every frozen
  file; `autobuild/UI_DEFERRED.md`; `docs/HUMAN_TODO.md` (nothing to add: no live check in this track).

## Interfaces

- Reuse before port (rule 15): the documents say what was reused from main; they describe no
  second copy of anything. Builder rule 14 does not apply (documents only).

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line)
- `grep -q '^## Bind the assessment map' docs/HOWTO.md && grep -q '^## Final build, track TINB4' docs/BUILD_REPORT.md && grep -q '^## Inbox leads: an interrupted merge' docs/RUNBOOK.md` succeeds
- `grep -q 'inbox.leads.assess' docs/ARCHITECTURE.md` succeeds, and the subsection "### Screens still open" of the part "## Final build, track TINB4" of `docs/BUILD_REPORT.md` names `inbox.leads.suggestions.list` and `inbox.settings.bindLeads` (the step's check reads only that subsection)
- every file under `packages/server/{src,test}/inbox/leads/` whose header names the source has its `THIRD_PARTY.md` row, and there are at least 10 (the step's check loops over them)
- `test $(grep -c '^- TINB4.*reuse existing .* instead of port' docs/DECISIONS.md) -ge 18` succeeds
- `node tools/checks/report.mjs --extras`, `node tools/checks/owner-docs.mjs`, `node tools/checks/findings.mjs --report` and `pnpm check:licences` exit 0
- `git diff --numstat HEAD -- docs/ARCHITECTURE.md docs/HOWTO.md docs/RUNBOOK.md docs/BUILD_REPORT.md docs/DECISIONS.md` shows 0 deleted lines

## Out of scope

- Any code; the track's pull request (the closing of the track session).

## For the reviewer

Check the documents against the code and the readings of TINB4S10a, and each "reuse existing …
instead of port" line against the code. TINB4S10a has no reviewer, so this is the track's last
duplicate check: a second copy in the code of something main already had is a MUST; fix a wrong
line, and put a duplicate in the code into your report under `For the chain session:`. Fix
documents only.
