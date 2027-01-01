# Review of 052273f09e (merge of main c504fa1d67) and a2d2f570da (TINB4S11 documents)

Blind, read only: no file of the tree changed, no test, check or database command run.

## Verdict
- A, the merge: PASS. No MUST. Two SHOULD.
- B, the documents: CHANGES NEEDED. Two MUST (one false reuse claim in three documents; the S10 readings still missing). Six SHOULD.

## A. The merge
Remade with `git merge-tree --write-tree f72cff33a6 c504fa1d67` (tree 17b2c70fd4). Six files conflicted: FINDINGS, kpi.json, DECISIONS, contract.test.ts, tenant-tables.test.ts, billing-stage/matrix.test.ts.
- Files changed on one side only: every one is that side's blob. Files changed on both (34): the only lines of either side not in the result are the replaced counts and titles in two tests and the kpi readings replaced by the other side's.
- plan.json, state.json, SPEC.md, PLAN_REVIEW.md: right now. The four of `autobuild/` are the track's blobs, the four of `autobuild/archive/TUI08/` are main's.
- Counts by reading: 77 `keep` (75 common, the track's one, main's `portal_links`), 67 `restore`. Not run.
- kpi.json: 101 keys, the union of both sides. Where both differ K1 and K2 are the track's, the rest main's.
- suites.json: honest. Only `kpi:k1` and `kpi:k2` differ from main, and both equal the entries of c8338695f4 (track T20D). Main lost them in bundle 12 (7355139d9e), while its own BUILD_REPORT rows still quote these two readings by time.
- test:e2e row: honest. It now says what both sides' suites.json says (30 December, 2,105.7 s, 237 passed) and keeps the older reading behind "Before it".
- Main's bundles against the track: public links, their end at a restore, the rate buckets and webhook limits share no code path with the leads. `portal_links` and the lead tables both stand in the restore and export lists. TUI18's pages use the AI settings, whose schema the track only exported parts of. No silent conflict found by reading.

### SHOULD
A1. docs/DECISIONS.md, last merge line (c504fa1d67): the restored suite entries are not told.
  old: `K1 and K2 are this track's, all others that differ are main's.`
  new: `K1 and K2 are this track's, all others that differ are main's. In docs/acceptance/suites.json the entries kpi:k1 and kpi:k2 are again those of track T20D (c8338695f4, 30 December 2026), which main's bundle 12 had replaced by older ones and which main's BUILD_REPORT still quotes; the test:e2e row of docs/BUILD_REPORT.md follows main's entry. None of them was measured on this merged tree.`
A2. autobuild/kpi.json K2: 24,811 cases were read on a tree without main's new portal cases (main: 26,275). It is the later reading but the narrower one. No edit by hand; TINB4S10 must read K1 and K2 again on the merged tree.

## B. The documents
### MUST
B1. False "reuse" claim: `moveCallerHolds` was never main's. `git grep moveCallerHolds` finds nothing in b7b7de539b or c504fa1d67; the track added it in f5f1912d75. It is no duplicate, so the code stays.
  docs/DECISIONS.md:18525, replace the line with:
  `- TINB4 (30 December 2026), merge of main: main has no function that gives the bookings of one caller to another, so moveCallerHolds of schedule/holds.ts is this track's own, on main's table tenant.schedule_holds and under main's booking lock: step 2 of a merge moves the bookings of the merged lead with it.`
  docs/ARCHITECTURE.md, "What main had that was reused":
  old: "the proof of an email's sender, the schedule's `moveCallerHolds`, the\nstorage limit and `notifyAll`."
  new: "the proof of an email's sender, the\nstorage limit and `notifyAll`."
  docs/BUILD_REPORT.md, reuse list:
  old: "- The merges with main: `notifyAll`; `moveCallerHolds` of the schedule."
  new: "- The merges with main: `notifyAll`."
  The count of reuse lines falls from 24 to 23 (at least 18 asked).
B2. docs/BUILD_REPORT.md, table "Readings of TINB4S10": all 16 rows hold the placeholder `TINB4S10-READING`, and autobuild/reports/TINB4S10.md does not exist. The commit says so ("owed"). The step is not done until they are filled.

### SHOULD
B3. docs/ARCHITECTURE.md, "Settings": a radius is accepted but no rule can measure it (leads/settings.ts:96), so the place stays unverified.
  old: `service area by postal codes or radius`
  new: `service area by postal codes, or by a radius, which no rule can measure, so the place stays unverified`
B4. docs/ARCHITECTURE.md, "The assessment": the model also gets the service names of the settings (leads/fields.ts:88-96).
  old: `The model gets the messages, who wrote each,\nwhen and on which platform; no field`
  new: `The model gets the messages, who wrote each,\nwhen and on which platform, and the names of the services from the settings; no field`
B5. docs/ARCHITECTURE.md, "The job": it is registered under `inbox.core` (leads/jobs.ts; the job table at line 7244 says so).
  old: "**The job `inbox.leads.assess`** (feature `inbox.ai.leads`)."
  new: "**The job `inbox.leads.assess`** (registered under `inbox.core`; its handler asks for `inbox.ai.leads` first)."
B6. Same part: a run on a customer who wrote no words (pictures only) also leaves an `assessed` row, without a model (leads/job.ts, `NO_WORDS`).
  old: `A run that asked the model, or that the AI limit stopped, leaves an`
  new: `A run that asked the model, that found no words to ask about, or that the AI limit stopped, leaves an`
B7. docs/BUILD_REPORT.md, "Reviews": no report says that the reviews of TINB4S08e and S08f ran on Fable. The plan assigned them to it, and FABLE_OWED does not list them; state.json names only the builder's model. Confirm it from the session, or write in BUILD_REPORT and in the plan line of DECISIONS:
  old (BUILD_REPORT): `the reviews of TINB4S08e and TINB4S08f ran on Fable.`
  new: `the plan gave the reviews of TINB4S08e and TINB4S08f to Fable, and they are not listed as owed; their reports name no model.`
B8. docs/BUILD_REPORT.md, "Screens still open": the row on the closing notice says "once that screen exists". Main has an inbox page at `/inbox` (TUI17). Keep the row as quoted and add after the table:
  `The inbox list of the TINB4S08b row is in main since TUI17 (/inbox); what is open is the notice's link and the filter.`
  I did not check whether that list can already filter to unanswered website chats.

### Checked and right
- All nine procedures: feature, grant, effect, input, output, page size 50; assessNow 10 per lead and UTC day.
- Jobs and times: `drops` and `records`; 60 s fold; sweep after 5 minutes; 30 s wait on an open write; the open-merge wait doubling to a day; eight steps in the documented order; dead lease 10 minutes; caps 5 and 30 and 30; 200 messages; 16,384 bytes; one hour without a new version.
- Migrations 3630 to 3639 and 3734; restore kinds in the runbook; the columns the runbook names in the two lead tables.
- How-to: map content, `VALIDATION` per key, waiting merges queued, stale binding, rebinding order.
- Screens: every `UI_DEFERRED` line of the reports (S06c, S08 three, S08b two, S08j) and the three SPEC rows are in the table; S02 and S05 say "None". TUI18 built none of them: apps/client/src, blocks and runtime call no lead assessment, suggestion, merge, settings or bindLeads procedure.
- THIRD_PARTY.md: all 15 lead files whose header names the source have a row.
- Second copies: only the known leads/same.ts (low). Checked by search for distance, byte size, storage and text-hiding helpers, not file by file.
- No open fault told beyond number, area and severity in the added documents.

## Not covered
- Nothing was run: verify, typecheck, the counts, the document checks, the licences.
- Read in part only: merge.ts (header, steps 5 and 6, dismissal), fields.ts, write.ts, sweep.ts. Not read: criteria.ts, the reply engine, the track's tests.
- Main's T20D and TUI18 were read as diffs of the shared files and by search, not as a whole.
- Each reuse line was checked against main only for `moveCallerHolds`, `hidesText` and `jsonbTextBytes`; the other lines were compared with the imports I met while reading.
- The reports TINB4mergemain6.md and TINB4S11.md and the handoff were not opened. FINDINGS.md: I read the conflict part of the merge diff early and searched its TINB4 lines before writing this down, against the order given.

**Settled by the session (30 December):** A1, B1 and B3 to B8 are corrected as proposed. A2 and B2 wait for TINB4S10.
