# TWS1S11a · Measuring the yes and the "off" (KWS4, KWS6)

## Outcome

Two numbers that anybody can repeat: how often a page is served that nobody agreed to, and how long a page is still seen after it was switched off. Both must be 0 beyond their limits.

**Corrected on 25 December 2026, after the merge of main 9d38f8b310 and TWS18 ef5a4e4d43; this wins over what stands below:** A connection that a script under `tools/kpi` opens needs `types: JSON_TYPES`, last in the options written in the call (check `json-types`).

**Corrected on 30 December 2026, after the merge of main 4117a99956 (autobuild/reports/TWS1-merge-4.md); this wins over everything else here:** Pictures obey S08c (a picture no version with a yes names is a 404; an address of a file with a query is a 404), so the world of the measurement names its pictures in versions with a yes. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). A reviewer never runs a full verify (order 1007).

## Needs from TWS7 and TWS18

All in the branch: `tools/kpi/sites.mjs` and `sites/lib.mjs`, `canonicalSite` of `@erp/site`, `EXAMPLE_SITES` of `@erp/site/examples` (`loadSite` of lib.mjs gives both). tools/kpi/sites/kws1 to kws3 and kws9* are of TWS7 and TWS18: patterns to read, never changed.

## Read

- autobuild/SPEC.md, "KPIs of this track", Q45.106, Q45.107
- tools/kpi/sites.mjs (head), tools/kpi/sites/lib.mjs, tools/kpi/sites/kws3.mjs (random documents from a seed), tools/kpi/test/sites.test.ts
- packages/server/src/sites/ store.ts, serve.ts, app.ts, pages.ts, testing.ts

## Owns

- tools/kpi/sites/kws4.mjs, kws6.mjs, cache.mjs (new) and helpers of their own beside them; tools/kpi/test/sites-server.test.ts (new)
- repairs in packages/server/src/sites, each with a case; autobuild/kpi.json and docs/KPI_LOG.md as the command writes them; docs/DECISIONS.md (end)

## Do not change

packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs (track TWS7); packages/server/src/sites/door/**, packages/server/src/images/** (track TWS18): no change, no copy, no stand-in. A name that is missing there is reported under `For the chain session:` with what it stops, never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

Each file is `tools/kpi/sites/kws<n>.mjs` and exports `kpi = { id, target }` and `measure({ argv, root }) → { value, pass, detail, reading }` as the head of tools/kpi/sites.mjs says; what cannot be measured throws. What it starts it ends itself, also on an error or a signal (`running` of tools/kpi/sites/lib.mjs).

1. **KWS4, target 0 of 10,000.** 10,000 random histories from a printed seed (`--seed` repeats one), each on a site of its own: 3 to 10 steps of save, yes (`go_live` and `test`), feedback, withdraw, back, pause, resume, stop, clear by staff, flag, and in a quarter of them two steps at once. After every step the page is asked for through `createSiteApp` with a clock that has passed the kept times. Every 200 answer is judged **by itself, not by the code that served it**: a mark in the document names the version shown; the judge reads versions, approvals and flags with a statement of its own as the migrator, hashes the stored document again and asks whether a person's yes to exactly this content stands, later than any withdrawal, on a site that is neither paused nor stopped. The report also counts pages served, so that "0" is not "nothing was shown": at least 10,000 answers with 200, a floor that is gated: a run below it is no pass. Time is won by histories running side by side, never by asking less often.
2. **KWS6, target: 0 pages later than 90 s.** `cache.mjs` stands in for the hosting network: a proxy that keeps by host and path, follows `max-age` and `stale-if-error` of `Vercel-CDN-Cache-Control`, keeps no answer with `Set-Cookie`, `no-store` or `private`, and shows an old page on a 5xx. Two instances of the app behind it, visitors on 200 sites without pause; each visitor asks for a page, **one picture and the style address** that belong to it, all three counted. The page is one that is kept: one with `contact` or `hours` is `no-store` until TWS4 registers `profile.current`, the front pages of all examples among them, and would measure nothing. The report counts the answers that came out of the stand-in; none is no pass. Switched off at one moment on **different sites side by side**, so that one real run answers all: one tenant (feature), one site (pause; staff stop), a tenant that is shut. A second run: all (`site_switch`), and the database gone for 30 s right after it. Measured: the last page seen after each, in real seconds. All in real time; no clock is sped up.
3. **The limit is tight**: at most 20 s in the app and 60 s in the network leave 10 s. If anything comes later, shorten a kept time in the app, never the target, and write the line for docs/DECISIONS.md.
4. **Proof that the measures can fail**, once by hand with the output in the report: a pointer set by the migrator to a version without a yes; a page kept 120 s. Both must miss. **sites-server.test.ts** starts no app and no load: it tests the judge on made-up rows, the cache stand-in on made-up answers and a false clock, and the reading of the arguments, within 20 s.

## Done when

- `KWS_STEP=TWS1S11a node tools/kpi/sites.mjs --only KWS4,KWS6 --gate` exits 0, under 25 minutes (in the background).
- `pnpm test tools/kpi/test/sites-server.test.ts tools/kpi/test/sites.test.ts` passes.
- docs/KPI_LOG.md has the two rows; every process started is ended.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; the report has `Verify: exit 0`.

## For the reviewer

You did not see the work and try to break it. Is the judge really independent of the server's own question? Plant other faults than the builder's: does the number move? Does the proxy do what the hosting network's documents say (quoted in autobuild/SPEC.md, "Where the track starts")? When you change nothing outside autobuild/ and docs/, run no full verify; when you do, run it as below and put the new `Verify:` line in your review report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts).
- One full `pnpm verify` to its end when all code is final. It lasts about 65 minutes and nothing runs beside it (no test, build, server or browser). Before it: drop the database `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, and `pnpm test apps/client/test/page-data-settings.test.tsx` until it is green (a cold cache turns it red). Then in the background: `mkdir -p .tmp; nohup setsid sh -c 'pnpm verify; echo "VERIFY EXIT $?"' > .tmp/verify-TWS1S11a.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S11a.out; do sleep 10; done'; tail -n 40 .tmp/verify-TWS1S11a.out`. The report carries the line `Verify: exit 0 in <n> s`, at the start of a line and only when it is true; the gate asks for it. Code changed afterwards: run it again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, billing/ended-debt.test.ts "goes the whole way", request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', inbox/ai/kpi.test.ts KINB9, schedule.test.ts 'TSCH attack 10'. Run such a file alone, name it in the report, run the full verify again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S11a: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

Speed (S11b). Adding these to tools/accept/suites.json: they run by hand, by S12 when it repaired what they measure and by S13a, as KWS1 to KWS3 do.
