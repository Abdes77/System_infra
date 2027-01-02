# TWS3S15 · Measuring consent (KWS11, part `consent`)

## Outcome

One command makes 5,000 visits of every kind, attacks the moments where consent is given and taken back, and gives a number that must be 0.

## Read

- autobuild/SPEC.md, "KPIs of this track", Q45.302 to Q45.318
- tools/kpi/sites.mjs (what a file exports), tools/kpi/sites/lib.mjs, kws9.mjs with kws9-door.ts and kws9-double.ts (a child process that runs the real app; planted faults), tools/kpi/test/sites.test.ts
- packages/server/test/sites/ serve-support.ts, consent/*.test.ts, visits/*.test.ts (what to reuse, by its path)

## Owns

- tools/kpi/sites/kws11.mjs, kws11-*.ts (new); tools/kpi/test/sites-consent.test.ts (new, the small run); docs/KPI_LOG.md and autobuild/kpi.json (written by the command), docs/DECISIONS.md (end)
- repairs of what it finds, in the files of S01 to S13, each with a case

## Interfaces

From the steps before: from S14: add visits whose signal only scripts see (the field `signal` of `POST /_s/c`), and a planted fault in which that field turns a refusal into a yes. Import `giveAnswer` and `readMessage` by their files.

1. Option `--part consent`, the default and the only part now; S21 adds `origins`. The reading and the target say which parts ran.
2. The visits run against the real app of the websites and the real script (its built file in a page of a DOM), with and without script, from the lists of laws.ts, unknown and malformed countries, own domains and customers' proxies, a wrong clock, answers of each kind, changed answers, forged headers, cookies and tickets, two sites and two companies with the very same site id. The random numbers have a seed that is printed.
3. **Orders**: two pages with one jar of cookies, answers that overtake each other, repeat, get lost or arrive an hour late; refuse, Back, accept and accept, reply lost, Back, refuse with one form; a no while messages wait; a visitor who was not asked and moves to a country that asks: no message before `where` answered. a yes from before the signal and one given by hand after it. The end is always the person's last answer.
4. **Races** with real transactions held at each statement of the withdrawal: against an outcome, a lead being set, a signup and a payment, a beacon, a fold, the hourly pass, a second withdrawal. The retry is off and a deadlock counts as a miss.
5. **Counted** exactly as the target says: the visitor's id in **every** uuid, text and jsonb column of every table of schema `tenant` (from the catalog, `command_log` with it), the audit and the events as `erp_admin`, the cookies the browser holds, the list of requests, a ticket asked for before anybody touched the question. Not one count comes from the code under test.
6. **Planted faults**, at least fifteen, each in a copy or by a switch of the test alone, each found: consent read from the readable cookie, a country list turned round, an own domain not asked, a fold without the lock, a beacon written from the reader's copy, a landing left behind, a visitor id in the audit row and in `command_log`, a token changed by a second answer, a command claimed without its words, a yes from before the signal that goes on, a second cookie, locks taken in another order among them.

## Done when

- `KWS_STEP=TWS3S15 node tools/kpi/sites.mjs --only KWS11 --gate` exits 0 in under 20 minutes; `pnpm test tools/kpi/test/sites-consent.test.ts` runs 100 visits and three planted faults in under 60 s.
- `node tools/checks/kpi-log.mjs KWS11` exits 0; the report has the numbers, the seed and the list of planted faults.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass. No server and no child process is left.
- **A repair in a package**: the report names the packages, and the line under "After the review" that says so is run too.

## For the reviewer

You did not see the work. Would the measurement notice? Plant three faults of your own that are not in its list, one of them in the order of locks. Read where each zero comes from. A measurement that asks the code whether the code is right is sent back.

## Out of scope

The origins (S21), speed (S16).

## Do not change

packages/server/src/images/**, packages/server/src/knowledge/**, packages/server/src/auth/**, packages/server/src/middleware/stage.ts, packages/server/src/sites/door/** (but what "Owns" names), tools/kpi/sites.mjs, tools/build/site-script.mjs, docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. TWS1 (steps S11 to S13) and TWS8 (forms) are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of autobuild/reports/TWS3S01.md names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S15: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.

## After the review

Run once by the orchestrator after the review ended, on the final code (autobuild/SPEC.md, "Gates"): **From 2 January 2027, order 1574:** a whole green run of GitHub on the commit that closes TWS3S12 stands for `pnpm verify` and the package tests; the gate of TWS3S13 asks GitHub for it (autobuild/handoff/TWS3/github-green.sh) and does not close before. Here runs only `KPIS=1 bash autobuild/handoff/TWS3/after-review.sh TWS3S14 TWS3S15 TWS3S12`, the KPI commands of these steps. Instead of: `bash autobuild/handoff/TWS3/after-review.sh TWS3S14 TWS3S15 TWS3S12`, one shared run of these steps when the last of them is reviewed (order 1214), always with the whole `pnpm verify` in place of the package tests below. **Neither builder nor reviewer runs these or writes their line `Package tests: …`**; of the tests of other packages they run what their change can reach.

  - `KWS_STEP=TWS3S15 node tools/kpi/sites.mjs --only KWS11 --gate`
  - `pnpm test tools`
  - `P="$(git log --format=%H --grep='^TWS3S14: review' -1)"; [ -n "$P" ] && git diff --quiet "$P" -- packages apps && [ -z "$(git ls-files -o --exclude-standard -- packages apps)" ] || pnpm test packages/site packages/server packages/server-admin apps/admin apps/client apps/portal apps/site apps/worker apps/workspace tools`
