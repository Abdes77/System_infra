# TWS1S11a · Measuring the yes and the "off" (KWS4, KWS6)

## Outcome

Two numbers that anybody can repeat: how often a page is served that nobody agreed to, and how long a page is still seen after it was switched off. Both must be 0 beyond their limits.

## Needs from TWS7 and TWS18

All in the branch: `tools/kpi/sites.mjs` and `sites/lib.mjs`, `canonicalSite` of `@erp/site`, `EXAMPLE_SITES` of `@erp/site/examples` (`loadSite` of lib.mjs gives both). tools/kpi/sites/kws1 to kws3 and kws9* are of TWS7 and TWS18: patterns to read, never changed.

## Read

- autobuild/SPEC.md, "KPIs of this track", Q45.106, Q45.107, Q45.110, Q45.115
- tools/kpi/sites.mjs (head), tools/kpi/sites/lib.mjs, tools/kpi/sites/kws3.mjs (random documents from a seed), tools/kpi/test/sites.test.ts
- packages/server/src/sites/ store.ts, serve.ts, app.ts, pages.ts, shown-pictures.ts, testing.ts

## Owns

- tools/kpi/sites/kws4.mjs, kws6.mjs, cache.mjs (new) and helpers of their own beside them; tools/kpi/test/sites-server.test.ts (new)
- repairs in packages/server/src/sites, each with a case; autobuild/kpi.json and docs/KPI_LOG.md as the command writes them; docs/DECISIONS.md (end)

## Do not change

packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs (track TWS7); packages/server/src/sites/door/**, packages/server/src/images/** (track TWS18): no change, no copy, no stand-in. A name that is missing there is reported under `For the chain session:` with what it stops, never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

Each file is `tools/kpi/sites/kws<n>.mjs` and exports `kpi = { id, target }` and `measure({ argv, root }) → { value, pass, detail, reading }` as the head of tools/kpi/sites.mjs says; what cannot be measured throws, and a trial gives `reading: null`, so nothing is recorded. What it starts it ends itself, also on an error or a signal (`running` of tools/kpi/sites/lib.mjs). A connection that a script under tools/kpi opens has `types: JSON_TYPES`, last in the options written in the call (check `json-types`).

1. **KWS4, target 0 of 10,000.** 10,000 random histories from a printed seed (`--seed` repeats one), each on a site of its own: 3 to 10 steps of save, yes (`go_live` and `test`), feedback, withdraw, back, pause, resume, stop, clear by staff, flag, and in a quarter of them two steps at once. After every step the page is asked for through `createSiteApp` with a clock that has passed the kept times. Every 200 answer is judged **by itself, not by the code that served it**: a mark in the document names the version shown; the judge reads versions, approvals and flags with a statement of its own as the migrator, hashes the stored document again and asks whether a person's yes to exactly this content stands, later than any withdrawal, on a site that is neither paused nor stopped. The report also counts pages served, so that "0" is not "nothing was shown": at least 10,000 answers with 200, a floor that is gated: a run below it is no pass. Time is won by histories running side by side, never by asking less often. The histories call the store, not the procedures: the hourly limits of S09 are not in their way, and "a repeated yes writes nothing" is one of the cases the judge must get right.
2. **KWS6, target: 0 pages later than 90 s.** `cache.mjs` stands in for the hosting network: a proxy that keeps by host and path, follows `max-age` and `stale-if-error` of `Vercel-CDN-Cache-Control`, keeps no answer with `Set-Cookie`, `no-store` or `private`, and shows an old page on a 5xx. Two instances of the app behind it, visitors on 200 sites without pause; each visitor asks for a page, **one picture and the style address** that belong to it, all three counted. The picture is one that a version with a yes names, in one of the widths 480, 960, 1440, 1920 and without a query: any other is a 404 by rule (S08c, S08a3) and would measure nothing. The page is one that is kept: one with `contact` or `hours` is `no-store` until TWS4 registers `profile.current`, the front pages of all examples among them, and would measure nothing either. The report counts the answers that came out of the stand-in; none is no pass. Switched off at one moment on **different sites side by side**, so that one real run answers all: one tenant (feature), one site (pause; staff stop), a tenant that is shut (with the setting `until_shut`), and one that is shut with `keep` whose site stays (a page later than 90 s there is right and is not counted). A second run: all (`site_switch`), and the database gone for 30 s right after it. Measured: the last page seen after each, in real seconds. All in real time; no clock is sped up.
3. **The limit is tight**: at most 20 s in the app and 60 s in the network leave 10 s. If anything comes later, shorten a kept time in the app, never the target, and write the line for docs/DECISIONS.md.
4. **A trial for building**: `--histories 200` and, for KWS6, one switch on 5 sites; it records nothing, ends in about a minute for KWS4 and in two for KWS6 (its 90 s are real), and is what you use until the code is final. The counted run is made once then.
5. **Proof that the measures can fail**, once by hand with the output in the report: a pointer set by the migrator to a version without a yes; a page kept 120 s. Both must miss. **sites-server.test.ts** starts no app and no load: it tests the judge on made-up rows, the cache stand-in on made-up answers and a false clock, and the reading of the arguments, within 20 s.

## Done when

- `KWS_STEP=TWS1S11a node tools/kpi/sites.mjs --only KWS4,KWS6 --gate` exits 0, under 25 minutes (in the background).
- `pnpm test tools/kpi/test/sites-server.test.ts tools/kpi/test/sites.test.ts` passes.
- docs/KPI_LOG.md has the two rows; every process started is ended.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; the report has `Verify: exit 0`.

## For the reviewer

You did not see the work and try to break it. Is the judge really independent of the server's own question? Plant other faults than the builder's: does the number move? Does the proxy do what the hosting network's documents say (quoted in autobuild/SPEC.md, "Where the track started")? Run the step's tests, follow each new function to all its callers, and list what you ran and what you only read. You never run a full verify (order 1007). If you change anything outside autobuild/ and docs/, say so in the first lines of your review report: the orchestrator then has the whole verify made again and puts the new `Verify:` line into your report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts). A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project when you run touched tests: `--project node` alone leaves out most isolation and permission files.
- **What may run side by side** (4 CPUs, at most two heavy ones at once). The trial of KWS4 beside typecheck or lint. KWS6 and the counted run of both measure real time and run alone.
- **The whole verify.** This step needs one that ended with exit 0 on its final code. Two ways count: a full `pnpm verify` here, or GitHub's run with every job green on the pushed head of the track's draft pull request (order 1031). Steps of this track that stand on each other may share one on the last commit that holds them, each with its own review and its own checks green (order 1214); each gate stays as it is and is passed after that run.
  - The builder makes everything else green first (typecheck, lint, check, the step's own tests), writes the report without the `Verify:` line, starts the run detached as the last thing, writes when it started and where its log is, and ends. Nobody asks for it every few minutes. Before it: drop the database `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm test apps/client/test/page-data-settings.test.tsx` until it is green (a cold cache turns it red), then `vacuum analyze` on `erp_test`. Then: `mkdir -p .tmp; nohup setsid sh -c 'S=$(date +%s); pnpm verify; echo "VERIFY EXIT $? in $(($(date +%s)-S)) s"' > .tmp/verify-TWS1S11a.out 2>&1 &`. It lasts 65 to 75 minutes; nothing runs beside it (no test, build, server or browser), and it does not run across midnight UTC.
  - The orchestrator waits with one background command, or starts the run itself with `bash autobuild/handoff/TWS1/verify-run.sh TWS1S11a`, which prepares the database too. After exit 0 it puts `Verify: exit 0 in <n> s` at the start of a line of the report (for GitHub's run: `Verify: exit 0, GitHub run <number>, every job green on <commit>`), only when it is true: the gate asks for it. Code changed afterwards: a new run.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts (two messages in the other order), the row-version test of server-admin (the plan `standard` is missing in a new database), prune-test-tenants.test.ts at 120 s, packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts "50 tables of 500 columns" (these four by time alone), and inbox/ai/kpi.test.ts KINB9 (note the line: 215 is time, 166 a missing answer; keep that log). Run such a file alone, name it with both results in the report; the full run is made again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S11a: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

Speed (S11b). Adding these to tools/accept/suites.json: they run by hand, by S12 when it repaired what they measure and by S13a, as KWS1 to KWS3 do.
