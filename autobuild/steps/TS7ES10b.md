# TS7ES10b · One browser test: working while the EU is away

## Outcome
A browser shows what a customer in North America sees: signed in, the platform database cut, they open a list, save a record and find it again (Q31.70).

## Read
- autobuild/SPEC.md "Corrections" C18; autobuild/CHAIN.md "Browser suite at its limit"
- playwright.config.ts, playwright.second-factor.config.ts (main's newest configuration of its own: the pattern); tools/checks/e2e-gate.mjs (`IGNORE`, and what it demands of each configuration) with tools/checks/test/e2e-gate/e2e-gate.test.ts; tools/dev/regions-stack.mjs; tools/rehearse/proxy.mjs (`createSwitchProxy`: serves a build and passes `/api` on); tools/regions/tcp-gate.mjs; e2e/{helpers,ui}.ts, e2e/crm.spec.ts
- tools/dev/test/regions-signup.slow.test.ts (how a workspace is made through the router)

## Owns
- playwright.regions.config.ts (new; one project `regions`), e2e/regions/control-plane-down.spec.ts, package.json (`test:e2e:regions`); playwright.config.ts (`regions/**` in `testIgnore`, nothing else); tools/checks/e2e-gate.mjs with its test, docs/DECISIONS.md (one line); docs/HOWTO.md (the one line that quotes the list of `testIgnore`); tools/dev/regions-stack.mjs (an option for a built web app)

## Do not change
- packages/**, apps/**; the other browser tests; tools/accept/**

## Interfaces
- There is no Playwright project `regions` in the code (TS7B proved its signup over HTTP). It gets a configuration of its own, as `pwa`, `perf` and `second-factor` have, so `pnpm test:e2e`, which used 2,236 of its 2,400 s with 275 tests on 31 December, grows by nothing.
- The gate for browser tests grows, it is not loosened: `IGNORE` becomes exactly `['pwa/**', 'perf/**', 'second-factor/**', 'regions/**']`, and the gate demands that playwright.regions.config.ts exists, runs the folder `e2e/regions`, has `retries: 0` and no filter, so a folder left out of the main suite is always run by a configuration of its own. The line in docs/DECISIONS.md says so, and that this is the one exception to "New tracks add no browser tests" (autobuild/CHAIN.md, "Browser suite at its limit"), whose suite stays as it is.
- `pnpm test:e2e:regions`: at most 5 minutes including the build of the web app; one worker, no retry.
- One test: a member signs in at the workspace address, the gate is cut, they reload the company list, make a company, reload and see it; the members page says `members.loadFailed` ("The members could not be loaded. Try again.") with the toast `serviceUnavailable`; the gate opens and the members page works. The web app also starts from a copy on the device and a service worker, so a picture alone proves nothing: each step waits for its `200` from `/api/rpc`, the reload with the gate cut runs in a new browser context with the same cookies, and the company is read once from the database `erp_reg_na`.

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES10b: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- A missing, empty or unfit variable never stops a hosted app from starting. Each new variable goes into .env.example with one sentence. No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch (orders 1214, 1263; ORCHESTRATOR_NOTES.md, "Proofs"). While you work, run your own test files. When all below holds and no file but your report will change any more: `node autobuild/steps/ts7e-batch.mjs run TS7ES10b`, nothing heavy beside it, then `node autobuild/steps/ts7e-batch.mjs wait TS7ES10b` until it has ended. It runs `pnpm test:e2e:regions` alone, then typecheck, lint and check in one lane and beside them all tests of tools, the only folder of code this step changes, and of any package that reads one of the files it changed. It must end with exit 0, with no test skipped that was not skipped before (autobuild/steps/ts7e-tests.json) and no file left out; copy its line `Packages: exit 0 …` into the report. The gate takes this run while no file but the report and the review changed, and makes it again otherwise. A command named below that this run contains needs no second run. The whole run is owed by batch H and proven by TS7ESVH, with the other steps of the batch: do not run `pnpm verify` (this stands in place of builder rule 7), and call the step built, not finished. The report has the line `Full verify: owed by batch H` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then make the run once more; when it is red again, stop and report BLOCKED
- `pnpm test:e2e:regions` exits 0 twice in a row, and leaves no process
- `npx playwright test --list` counts the same tests as before this step
- `node tools/checks/e2e-gate.mjs` and `pnpm test tools/checks/test/e2e-gate` exit 0; a case each: the new configuration missing, its folder another one, a fifth entry in `testIgnore`; every earlier case stands unchanged but for the fourth entry and the new configuration in the files `suite()` makes
- the report names a screenshot of the list and of the members page with the gate cut (.tmp/), and what a person sees is said in one sentence each

## Out of scope
New screens or texts: when the members page shows a raw error, that is a finding for TS7ES11, not a new design here.

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not `ts7e-batch.mjs run`, a `kpi:` command or the full `pnpm verify`; and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The gate after you takes the builder's run when you changed no file but your report; a correction of yours, also in docs/, makes it run the tests again. The batch's last step runs the whole.
- Is `regions/**` the only entry added to the gate, and does the gate fail when the new configuration is taken away? Would the test fail if the request path read the platform? Prove it with `REGION_READS=platform`. Look at the screenshots.
