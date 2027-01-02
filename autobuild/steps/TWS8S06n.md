# TWS8S06n · Measured, and once through a browser

## Outcome

KWS8 is a number: 1,000 histories with killed processes and repeated sending lose nothing, double nothing and change nothing. One browser fills in the form and the entry is there.

## Needs

S01a to S05, S02 among them.

## Read

- autobuild/SPEC.md, KWS8; tools/kpi/sites.mjs (head), tools/kpi/sites/lib.mjs, kws9.mjs, kws9-child.ts, kws9-crash.ts, kws9-double.ts, kws9-judge.mjs (a child that is killed, a judge apart from the measuring); tools/kpi/test/ (how a KPI's judge is tested)
- e2e/sites.spec.ts, e2e/db.ts (`removeSite`), e2e/README.md; autobuild/reports/TWS1S10.md (times and room)

## Existing code first

`fakeVisitors()`; the crash child of KWS9; `runJobsUntilIdle`; the driver of the form in packages/server/test/sites/door/drivers.ts; the document, tenant and stack of e2e/sites.spec.ts.

## Owns

- tools/kpi/sites/kws8.mjs, kws8-*.ts, tools/kpi/test/sites-forms.test.ts (new); autobuild/kpi.json and docs/KPI_LOG.md through the command
- e2e/sites.spec.ts and e2e/db.ts (`removeSite`, `site_entries` and `site_outcomes`), TWS1's files: the additions of point 3 only
- repairs in the track's own files, each with a case that failed before; docs/DECISIONS.md (end)

## Do not change

Files of the other tracks, beyond the lines named under "Owns": TWS1 (packages/server/src/sites/*.ts and its tests, apps/site/server/*.ts, packages/api-contract/src/contract/sites.ts, packages/server/src/procedures/sites.ts), TWS7 (packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs), TWS18 (packages/server/src/sites/door/**, packages/server/src/images/**). A fault there, or a name that is missing, goes into the report under `For the chain session:` with a way to repeat it; it is never copied and never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/middleware/stage.ts, tools/checks/**, autobuild/plan.json, the briefs and reports of TWS1, TUI02 and TUI09. Nobody changes a check of its own step.
tools/accept/suites.json stays: the test is a part of one that is there, no entry, no second and no number changes.

## Interfaces

1. **KWS8**, `node tools/kpi/sites.mjs --only KWS8 --gate`, target "1,000 histories: 0 entries lost after \"sent\", 0 leads doubled, 0 fields of an existing lead changed, 0 traces after a consent taken back". A history: a site with a kept page that several visitors share, 1 to 6 people (some known by e-mail, by phone, by both, by letters in another case; some twice at once), each sending 1 to 3 times with script, without, with the answer lost, with corrected words; the process of the site and of the jobs killed (`SIGKILL`) at a random moment, then started again; consent taken back before the job, between two of its parts, after it; now and then a lead deleted, an entry accepted or discarded, a booking or order held and released, or **closed with `closeEntry`**; a person erased. Known people have their number in the lead in one way of writing and type it in another. From a fixed seed, printed, so that one history can be made again (`--history <n>`).
2. **The judge** is a function of its own over what was sent, what was answered and what lies in the tables, and never asks the code it judges. "Sent" counts from the answer the sender got. A lead is doubled when two leads of the run have the same e-mail in small letters, **or the same phone**, compared by the judge's own few lines (digits, `00` for `+`), not by `phoneForms`. A trace is left when any entry or outcome of a person who took it back, **or any entry that ended without a lead**, says `granted`, or has a visitor or a landing address. A field is changed when any value or the version of a lead from before differs. Before anything is counted, each fault is planted once and the judge must see it: an entry lost, a lead doubled by e-mail, **one doubled by phone**, a field changed, a trace left, one left on a closed entry. It reports the kills by seam: each of the seams of `sites.entry` and of the route at least 20 times, else the reading is no reading.
   At most 10 minutes on this machine; if 1,000 do not fit, report the time and what takes it, lower nothing.
3. **The browser**: no second stack and no second site. The document of the test on `fjord` gets a section `form`, the tenant has `sites.forms` since S01b; every assertion that is there stays; after the page is online the browser fills in the form with script and sees the thanks; without script one sending over the confirm page is made with the request context, not a second browser; `sites.entries.list` as the admin says both are there; in the preview the form is disabled. `removeSite` deletes outcomes and entries in the order of the foreign keys, and the leads that came of them go through the API. The new assertions wait for answers, never for a time.
   **Cost:** three runs alone before and three after; the difference is written down and stays under 10 s. `test:e2e` is at its limit (2,378 of 2,400 s at TWS1's last count; orders 461, 1186, 1255, 1258): over 10 s, take the sending without script out again and say so. The whole suite is not run here for this; GitHub's three browser jobs count (order 1255).

## Done when

- `KWS_STEP=TWS8S06n node tools/kpi/sites.mjs --only KWS8 --gate` exits 0, twice with two seeds; the judge's tests pass.
- `pnpm test:e2e e2e/sites.spec.ts` passes three times in a row; `node tools/checks/e2e-gate.mjs` exits 0.
- KWS9 with the form's driver is read once (`node tools/kpi/sites.mjs --only KWS9`, no gate): the figure is reported with the known limit of `proofAfter: 30` for people without script, and changes nothing here.

## For the reviewer

You did not see the work and try to break it. Break the code on purpose and see whether KWS8 turns red: take the unique command away, take the person's lock away, write the phone as typed, answer "sent" before the commit, let the job write a field, drop `visitorNow`. Does the judge believe the code anywhere? Are the kills where the danger is? Would the browser test be red if the script did not load? Run the step's tests, follow each new function to ALL its callers, and list what you ran and what you only read. You never run a whole verify (order 1007). If you change anything outside autobuild/ and docs/, say so in the first lines of your review report.

## Proving it

- **A refused command.** When a permission check refuses a command, stop: do not make the same change with another tool, in smaller parts or by a script. Report what was refused in your report under 'Refused:' and end; the track session decides. Edit source files with the edit tool from the start.
- `pg_ctlcluster 16 main start` before any database command. Your own experiments use the database `erp_test`, never `erp_dev`. Fixtures are made-up people and companies under `.example.test`; nothing is sent to a real address, nothing goes online, nothing is bought, nobody is asked anything. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation and permission files.
- **Side by side** (4 CPUs, at most two heavy things at once): typecheck or lint beside a small group of server tests. A timed run, a browser run and the package tests run alone.
- **This step has a whole verify, and you do not run it** (about 65 to 85 minutes). Between build and gate the track session runs `autobuild/handoff/TWS8/verify-run.sh S06`, which builds erp_test anew, runs `pnpm verify` and writes `autobuild/handoff/TWS8/verify-S06.txt` with the hash of the code before and after. The gate asks `verify-check.sh S06`: exit 0 on exactly the code that lies there. So: everything above is green first, nothing in packages, apps, tools, templates, e2e or docs/contracts changes after you ended, and you write no result of a verify into the report. autobuild/ and the rest of docs/ may still change. A red run comes back to you with the test and its output. **For the reviewer:** a change of code makes the result void; say so in the first line of the review, the track session then runs it again.
- Red now and then and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts, the row-version test of server-admin, prune-test-tenants.test.ts at 120 s, packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts "50 tables of 500 columns", inbox/ai/kpi.test.ts KINB9 (name the line: 215 is time, 166 a missing answer). Run such a file alone on a pruned database and write both results. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS8S06n: `. The report (autobuild/reports/TWS8S06n.md) begins with `STATUS: DONE` or `STATUS: BLOCKED` and has `Used:` (which existing code or installed package each thing rests on), `Deviations:`, `Refused:` ("none" when nothing was), `Other tracks' files:` (each line you added in a file of TWS1, TWS7 or TWS18) and `For the chain session:`.
- **The repository is public.** A way past a limit that is still open never goes into a file, a test name or a commit message, the report included: write `One point for the track session, told in the final message` and tell it there.
- Do not commit or push; the gate does that. Stop every server you started. Take every mutation out again.
- **The tests in the gate**: `pnpm test packages/server/test/sites apps/site tools/`, about 6 minutes in one piece (nothing uses tools or e2e as a package), the browser file and KWS8. A repair in the track's own packages is covered by the whole verify this step ends with.

## Out of scope

Speed at 5,000 tenants (KWS5 is TWS1's), documents (S08).
