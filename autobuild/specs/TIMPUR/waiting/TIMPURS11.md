**The orchestrator starts this step only after the coordinator's ruling on a line in `tools/checks/egress-allow.json`, and after TIMPURS10 is built.** Builder: when `packages/server/src/adapters/document-machines.ts` does not exist, write `STATUS: BLOCKED` and `no binding` into your report, change nothing else, and stop.

# TIMPURS11 · The trial command: frame, clean-up, first points

## Outcome

`pnpm reader:trial` exists and is not run live: without its settings it says what is missing, makes nothing and exits 2. It deletes what it made, also after it was killed, and tries points 1, 2, 3, 5, 6 and 9; the others are "not tried" until TIMPURS11A. (Q40.712, first half)

## Read

- autobuild/SPEC.md: "What the live trial needs, and what it tries" whole (the 13 points and when each passes), Q40.712; docs/design/part-40.md 15.8
- packages/server/src/adapters/{document-machines,document-reader}.ts, packages/server/test/adapters/machines/{stand-in,vendor-server}.ts, autobuild/reports/TIMPURS10.md
- tools/ai-eval/run.mjs (a command that checks its settings before anything starts); tools/bundle/report.mjs line 136 (`createRequire` on a workspace package)

## Owns

- tools/reader-trial/** (new, tests in tools/reader-trial/test/), package.json (the one script `reader:trial`), .env.example (the settings only the trial has)
- docs/DECISIONS.md (your lines)

## Do not change

- Not yours, whatever you find there: `packages/intake/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`, the designs, and everything under `autobuild/` but your report. No migration, online step, procedure, job, screen or feature key. `intake.documents` stays off, and nothing in a running server calls the runner.
- **Nothing is ever added to `tools/checks/script-sandbox.mjs`** or to `tools/checks/egress-allow.json`, except what this brief names. A check that refuses your code is right: change the code.
- A test, check or limit is never weakened, skipped, retried or special-cased to get a pass. An older case may change only where this brief names it; list each under `Tests corrected:` with the reason.
- No key, account, paid machine, deployment or live call; no test calls a vendor.
- `document-reader.ts` and `document-machines.ts`. Nothing under any `src/` imports this folder (a test). No machine with an open network is made in this step.

## Interfaces

- `pnpm reader:trial [--only <n,...>] [--report <file>] [--seen <file>]`. Settings: the four of the binding, and for single points `READER_TRIAL_OTHER_PROJECT_ID` (point 1), `READER_TRIAL_LISTENER` (point 4: a public address of ours that takes TCP, UDP and DNS), `READER_TRIAL_REGION_CHANGED=yes` (point 6: somebody has set the project to another region and will set it back).
- **The vendor's package** belongs to packages/server and is no dependency of the root: take it by `createRequire` on packages/server/package.json, as tools/bundle/report.mjs does with `vite`. No second copy in package.json.
- **Exit codes**: 2 when one of the four is missing or wrong, with the names of what is missing and the line that nothing was made; 1 when any point failed or was not tried; 0 only when all 13 passed.
- **Each point is a file** `points/<n>.ts` with a title, what it needs, and `run(context)` that gives `pass`, `fail` or `not tried` with figures and one sentence. A point whose need is not there is `not tried`, never a pass. An error in a point is a fail of it, and the others go on.
- All 13 files stand from this step on; the points of TIMPURS11A answer `not tried` with "not built yet", so the command cannot exit 0 before that step.
- **Passes when**: word for word the table of the spec. The figures stand in one constant that a test compares with these: point 7 the limit and 10 s; point 10 1 s; point 11 20 pairs; point 12 50 runs, a page's p95 under 5 s, all within `maxMs` at p95; point 13 5 s.
- **Probes** are plain programs in `probes/`, sent into the machine as files and started with the machine's Node. Here: what is in the machine (variables, files, the metadata addresses) and which ports answer.
- **Made-up documents only**: those of `@erp/intake-docs/testing` and ones it makes. It takes no path to a document.
- **It deletes what it made**: every name is written to a file under `.tmp/` before the machine is asked for; at the end, and first thing at the next start, each is deleted and looked for. What is left is printed and makes the exit code 1.
- The report (default `.tmp/reader-trial/<date>.md`): date, image, versions, each point with result, figures and sentence, machines made and left, cost estimated from 15.7. No token, team, project id or address in it, nor in what is printed.


## Tests

`trial:` at least 14, against the vendor's local server or the stand-in, none to a vendor: no settings, and each one missing: exit 2 and 0 requests; the points of this step against a host that is right; for each of them a host that is wrong in it: `fail` and exit 1; a need that is missing: `not tried` and exit 1; a point not built yet: `not tried` and exit 1; `--only`; an error in the middle and a killed trial: the next start deletes; the report holds none of the settings' values. A point that cannot be tried here at all says so in its test's title; the test then covers its verdict from made figures.

- **Slow machines.** A test that starts processes gets a limit of its own (70 s, as `SPAWN_TIMEOUT` in packages/intake-docs/test/host.test.ts) and reads with `limits: PATIENT` (test/attacks.ts: 60 s for both clocks), unless the clock itself is what it tests. At most **4 real readers at once** in a file; whatever needs more uses made programs.
## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write each file as soon as it is thought through; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port: lint and check together, then typecheck, then the test files; files that start reading processes one after another, because each already uses the 4 CPUs.
- This step's checks (never edit autobuild/plan.json): `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPURS11').checks)console.log(c.cmd||c)"`
- **The full verify comes last and once**, after the narrow checks pass: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpurs11-verify.log 2>&1 &`, then repeat `timeout 540 sh -c 'until tail -n 1 .tmp/timpurs11-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Only when the log ends with `exit 0` the report gets the line `Verify: exit 0`. A failing test of this track: repair the code and run it whole again. One elsewhere: run it alone; when it passes, run the whole again and name it under `Verify notes:`; when it fails alone, report `STATUS: BLOCKED`.
- Under `autobuild/` write only `autobuild/reports/TIMPURS11.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPUR`, one line each, starting `- TIMPURS11:`.
- A test with a time limit that fails is run once more alone: if it passes, its figure goes under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- **Time budget:** the whole track may add 120 s to `pnpm verify`, this step 1 s: the wall time of its new test files run alone (of an older file that grew, the difference). Where the start of a process is not what is tested, one process serves many jobs (packages/intake-docs/test/kept-runner.ts). The figure goes under `Seconds added:`. Where a target of this brief does not fit into it the target wins, and the report says so.
- Stop every process you started, by its own id. Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks.
- `Existing code:` in the report (rule 14): for each general piece, what the repository, the installed packages and npm already have, and why it was taken or not.

## Done when

- `trial:` passes with the count above; `pnpm reader:trial` in this environment exits 2, having made nothing
- typecheck, lint and check pass; `Verify: exit 0` after a full verify
- the report has `Not run live:` (the command was never started with settings), `Points:`, `Settings:`, `For TIMPURS11A:` and `Existing code:`

## Out of scope

- Points 4, 7, 8, 10, 11, 12 and 13 and the open machine (TIMPURS11A); running it, getting any key, plan, project or address.
