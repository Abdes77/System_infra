# TIMPURS09 · `host.ts` out of what ships, or the reason why not

## Outcome

When nothing in `main` calls `processRunner`, the file that starts a process on the server leaves the package's `src/` for its tests, and the two process checks allow one file less. Otherwise it stays, and the reason is written down. (Decision 3; docs/design/part-40.md 15.6)

## Read

- autobuild/SPEC.md decision 3; docs/design/part-40.md 15.6 and 15.9
- packages/intake-docs/src/process/{host,runner,reads,flags}.ts, package.json, test/{node-runner,host.test,imports.test,shapes.test}.ts
- tools/checks/script-sandbox.mjs, tools/checks/egress-allow.json (the entry of host.ts), tools/checks/test/script-sandbox/script-sandbox.test.ts, tools/checks/test/egress-only/intake-docs-host.test.ts, tools/checks/fixtures/{script-sandbox,egress-only}/intake-docs-neighbour

## Decide first

`git fetch origin main`, then search the newest `origin/main` **and** this branch for callers outside `packages/intake-docs`: `processRunner`, `intake-docs/process`, `childRunner`, `process/host`, in `packages`, `apps`, `tools` (tests too). Tracks TIMPU3 and TIMPU are being built and may have brought one.
- **None in product code:** move it (below). A caller in a test of another package is pointed at the moved file.
- **One in product code:** change nothing but docs/DECISIONS.md. Write the caller with its file, why `host.ts` stays, and what has to happen first. The report says `Moved: no: <caller>`; the lines of "Done when" marked (moved) then fall away.

## Owns

- packages/intake-docs/src/process/{host,runner}.ts (host.ts moves to packages/intake-docs/test/host.ts; runner.ts goes), packages/intake-docs/package.json (the export `./process` goes), packages/intake-docs/src/** (comments that name host.ts, nothing else), packages/intake-docs/test/** (what imports host.ts or runner.ts)
- tools/checks/egress-allow.json: **only the entry of `packages/intake-docs/src/process/host.ts` is removed**; tools/checks/script-sandbox.mjs: only that file's line of `CHILD_PROCESS_HOMES` is removed, and comments that name it
- tools/checks/test/script-sandbox/script-sandbox.test.ts, tools/checks/test/egress-only/intake-docs-host.test.ts, the `expect.txt` of the two fixtures; packages/server/test/** only where an import path moves
- docs/DECISIONS.md (your lines)

## Do not change

- Not yours, whatever you find there: `packages/intake/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`, the designs, and everything under `autobuild/` but your report. No migration, online step, procedure, job, screen or feature key. `intake.documents` stays off, and nothing in a running server calls the runner.
- **Nothing is ever added to `tools/checks/script-sandbox.mjs`** or to `tools/checks/egress-allow.json`, except what this brief names. A check that refuses your code is right: change the code.
- A test, check or limit is never weakened, skipped, retried or special-cased to get a pass. An older case may change only where this brief names it; list each under `Tests corrected:` with the reason.
- No key, account, paid machine, deployment or live call; no test calls a vendor.
- The behaviour of `host.ts` for the tests: same flags, same folder, same watch over the memory. Its header says where it stands now and why.
- No entry is added to either check, and no other entry is changed, not even its wording.

## What becomes stricter

- imports.test.ts: no file under `src/` may import `node:child_process`; the exception for `HOST` and `RUNNER` goes. The cases that prove what `host.ts` may not name go on against the moved file, so none is lost.
- host.test.ts: the exact list of exports of package.json without `./process`; the cases of `processRunner` go on against `childRunner()` without options, which it was; none is dropped.
- script-sandbox.test.ts: one home; every path refused today is refused, and `packages/intake-docs/src/process/host.ts` itself is now among the refused. The message names one file.
- intake-docs-host.test.ts: the real list has **no** entry for `packages/intake-docs/`, and the moved file's text put at the old place fails the check.
- Nothing that ships starts a process for a document: a case searches `packages/*/src` and `apps/*/src` for `intake-docs/process`.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write each file as soon as it is thought through; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port: lint and check together, then typecheck, then the test files; files that start reading processes one after another, because each already uses the 4 CPUs.
- This step's checks (never edit autobuild/plan.json): `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPURS09').checks)console.log(c.cmd||c)"`
- **The full verify comes last and once**, after the narrow checks pass: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpurs09-verify.log 2>&1 &`, then repeat `timeout 540 sh -c 'until tail -n 1 .tmp/timpurs09-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Only when the log ends with `exit 0` the report gets the line `Verify: exit 0`. A failing test of this track: repair the code and run it whole again. One elsewhere: run it alone; when it passes, run the whole again and name it under `Verify notes:`; when it fails alone, report `STATUS: BLOCKED`.
- Under `autobuild/` write only `autobuild/reports/TIMPURS09.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPUR`, one line each, starting `- TIMPURS09:`.
- A test with a time limit that fails is run once more alone: if it passes, its figure goes under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- **Time budget:** the whole track may add 120 s to `pnpm verify`, this step 0 s: the wall time of its new test files run alone (of an older file that grew, the difference). Where the start of a process is not what is tested, one process serves many jobs (packages/intake-docs/test/kept-runner.ts). The figure goes under `Seconds added:`. Where a target of this brief does not fit into it the target wins, and the report says so.
- Stop every process you started, by its own id. Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks.

## Done when

- (moved) no `child_process` in packages/intake-docs/src; both checks have one entry less and no other change; the old path fails the checks as it must
- (moved) all tests of the package and of `tools/checks/test` pass, and the number of cases is not smaller than before
- typecheck, lint, check and `pnpm check:selftest` pass; `Verify: exit 0` after a full verify
- docs/DECISIONS.md has `- TIMPURS09:` with what was decided and the search that decided it
- the report has `Moved:` (`yes` or `no: <caller>`), `Search:` (commands, the commit of origin/main, what they found), `Cases before and after:` and `Moved titles:`: every test that was renamed or moved, in the form `node tools/test/count.mjs --moves` takes, `{ "files": { "<old file>": ["<new file>"] }, "tests": [{ "file": "<file>", "from": "<old full title>", "to": "<new full title>" }] }`, or `none`

## Out of scope

- docs/ARCHITECTURE.md and the designs (S13). Merging `main`: the orchestrator does that.
