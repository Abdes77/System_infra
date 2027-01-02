# TWS3S19 · The documents

## Outcome

Those who build on this track, run it or decide about it find what they need, true of the code. The track could go into `main` as it is, with the feature off and what waits for TADI named.

## Read

- autobuild/SPEC.md, above all "Closing without TADI" and "Out of scope, and who does it"; the reports of S01 to S18: "For the chain session", "Skipped", readings
- docs/ARCHITECTURE.md, "Websites (track TWS1)" if it is there, and section 10; docs/HOWTO.md, "Add a public endpoint to sites", "Add a schedule"; docs/RUNBOOK.md, docs/BUILD_REPORT.md, docs/HUMAN_TODO.md, "Part 45"

## Owns

- docs/ARCHITECTURE.md (new section "Consent and visits (track TWS3)"), docs/HOWTO.md ("Keep a visitor's trace on a website", "Add a kind of event", "Free a country from the question", "Record a step after the site"; one paragraph on `among` in "Add a schedule"), docs/RUNBOOK.md (marking a company's own domains as direct; the switch off), docs/BUILD_REPORT.md, docs/HUMAN_TODO.md (12.TWS3-1, 12.TWS3-2), docs/DECISIONS.md (end)

## Interfaces

From the steps before: from the closing of S17, the merge and S13 (2 January 2027): S13 IS built, so point (2) of the chain session falls away: instead say in docs/RUNBOOK.md how a person is forgotten with the screen *Website visitors*, and that it works for the records the visitor left a trace on. FINDINGS, one row each, low: clause 5.1 of docs/contracts/tenancy.md says that `markEventDone`, `settleEvents` and `failEvent` touch only `outbox` and `jobs_done`, but with `hold` or `pointBefore` `markEventDone` also writes a pointer into `jobs.due` (older than this track; review of S17); a company's own plain proxy before the FREE address, which adds none of the proxy headers, makes all its visitors look as if they came from the country of the proxy (review of S04: with a proxy in the United States, visitors from the EU would not be asked: judge its severity by the code, and name it in docs/RUNBOOK.md beside the setting for own domains). docs/HUMAN_TODO.md 12.TWS3-2 has to name the real key `visits.own_domains_direct`. Facebook adds `fbclid` to unpaid links too, so unpaid visits from there count as advertising: one sentence where the figures are explained. "For the chain session:" gathers what still holds of that part in ALL reports TWS3S01 to S18 and TWS3-merge-1 to 3, each once, by track: TWS15 (the signup job a few minutes after the signup; the visitor's id from `visitorOf(request, site)`, never from a field of the request; until it is built signup, first use, payment, renewal and cancelling are NOT tracked), TWS13, TWS8, TWS17, TWS2, TWS10, T12I (`eraseSitePerson` before the record is deleted), TBLK12.

From the chain session (2 January 2027): (1) docs/RUNBOOK.md gets a paragraph, always, and named in "For the chain session:": how a company, or staff for it, has a person forgotten on request while no screen offers it: `siteVisitors.forget`, who may call it and how, step by step, tried once on the local stack and not only read; if nobody can reach it without a screen, say exactly that, it is then the first thing TWS3B owes. (2) If S13 was not built: autobuild/FINDINGS.md (TWS3-F2), docs/BUILD_REPORT.md and the report say "not in yet: the screen Website visitors", and its brief is put where TWS3B finds it (autobuild/specs/TWS3B/, with S20, S21 and a SPEC.md that says what stands and what is missing).

From the steps before: docs/ARCHITECTURE.md still says of the staff detail of one website `visits: null`; S12 fills it.

From the steps before: docs/THREAT_MODEL.md, WS-8, does not count our three addresses `/_s/where`, `/_s/c`, `/_s/v` yet (review of the second merge).

From the steps before: one line in e2e/README.md on e2e/site-visits.spec.ts: workspace `gallery`, the proxy that writes down what leaves the browser, the header `x-test-country` (S14).

From the steps before: docs/RUNBOOK.md gets a section (review of the merge of main): a restore of a WHOLE database, unlike that of one company, brings back visitors who withdrew since that moment and loses later refusals; say how to find them (`site_consents` of the newer state, exported before the restore) and what to run after it.

From the steps before: docs/HOWTO.md, "Add a schedule", does not know `among` yet; its rule stands at `defineSchedule` (S09).

From the steps before: for docs/HUMAN_TODO.md 12.TWS3-1, in plain words: the Arabic texts of the question and the privacy page were written here and read by nobody who speaks the language; the legal ground the privacy text names for countries where nobody is asked is a wording for the owner to decide (S03 and its review).

1. "Keep a visitor's trace" gives the one order of locks first, with the three lines a job needs; it is what TWS8, TWS2, TWS10 and TWS17 will read. Each command in the recipes was run.
2. The privacy text's cookies, times and kinds of events, clause 5.1 and the documents say the same numbers as the code; the report says how that was seen.
3. **docs/BUILD_REPORT.md**: each KPI with target, reading and verdict (a missed p95 of KWS12 as NOT MET; KWS12 as missing if S16 was given up); what waits for TADI, by name, as in the spec.
4. **Under "For the chain session:"**: what TWS15 and TWS13 must add, word for word from the spec; the order of locks for TWS8, TWS2, TWS10, TWS17; that TWS6 finds `onConsent`, `onVisitsFolded`, `stage`, `skipped`; that TBLK12 converts *Website visitors*; that the owner's own website on its own domain asks everybody until 12.TWS3-2 is done; the `Deploy:` line (migrations 4520 to 4525, and 4526 if S16 made one, `CLIENT_COUNTRY_HEADER` only off Vercel, `pnpm seed:platform` for the feature key).

## Done when

- `node tools/checks/owner-docs.mjs`, `node tools/checks/report.mjs --extras`, `node tools/checks/runbook.mjs`, `node tools/checks/frozen.mjs --reviewed` exit 0; `node tools/verify.mjs --only check` passes.
- The report has `Deploy:`, `Deleted files:` and `For the chain session:` at the start of lines.

## For the reviewer

You did not see the work. Read the new sections against the code, not against the spec: every name, path, number and command. Follow one recipe from its first word. Would the owner understand 12.TWS3-1 and know what to decide? Nobody reads the documents after you.

## Out of scope

Any change of code: a fault found here goes back to the orchestrator, who opens a step for it.

## Do not change

packages/**, apps/**, e2e/**, tools/** (but what a command writes), docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. TWS1 (steps S11 to S13) and TWS8 (forms) are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of autobuild/reports/TWS3S01.md names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S19: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.
