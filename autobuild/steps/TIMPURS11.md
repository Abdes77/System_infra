# TIMPURS11 · The trial command

## Outcome

`pnpm reader:trial` is ready to try the reader on the real host and is not run: without its settings it says what is missing, makes nothing and exits 2. All 13 points are there, at most 20 machines are made in one run, and what it made it deletes, also after it was killed. (Q40.712)

When `packages/server/src/adapters/document-machines.ts` is not there (S10 stopped at a condition of the ruling): write `STATUS: BLOCKED` and `no binding`, change nothing else, and stop. No other step waits for this one.

## Read

- autobuild/SPEC.md: "What the live trial needs, and what it tries" whole (the 13 points, when each passes, the machines of each), Q40.712; docs/design/part-40.md 15.7 and 15.8; `grep -n '^- TIMPUR ruling:' docs/DECISIONS.md`; docs/ACCOUNTS.md, "Where the keys are"
- packages/server/src/adapters/{document-machines,document-runner}.ts, packages/server/test/adapters/machines/{stand-in,vendor-server}.ts, autobuild/reports/TIMPURS10.md
- tools/ai-eval/run.mjs (a command that checks its settings before anything starts); tools/bundle/report.mjs line 136 (`createRequire` on a workspace package)

## Owns

- tools/reader-trial/** (new, tests in tools/reader-trial/test/), package.json (the one script `reader:trial`), .env.example (the settings only the trial has)
- docs/DECISIONS.md (your lines)

## Do not change

- Not yours, whatever you find there: `packages/intake/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`, the designs, and everything under `autobuild/` but your report. No migration, online step, procedure, job, screen or feature key. `intake.documents` stays off, and nothing in a running server calls the runner.
- **Nothing is ever added to `tools/checks/script-sandbox.mjs`** or to `tools/checks/egress-allow.json`, except what this brief names. A check that refuses your code is right: change the code.
- A test, check or limit is never weakened, skipped, retried or special-cased to get a pass. An older case may change only where this brief names it; list each under `Tests corrected:` with the reason.
- No key, account, paid machine, deployment or live call; no test calls a vendor.
- `document-runner.ts` and `document-machines.ts`. Nothing under any `src/` imports this folder (a test).
- docs/HUMAN_TODO.md: the trial is **no work for the owner** and gets no line there.

## Interfaces

- `pnpm reader:trial [--only <n,...>] [--report <file>] [--seen <file>]`. Settings: the four of the binding, and for single points `READER_TRIAL_OTHER_PROJECT_ID` (point 1: a second empty project of the team), `READER_TRIAL_LISTENER` (point 4: a public address of ours that takes TCP, UDP and DNS), `READER_TRIAL_REGION_CHANGED=yes` (point 6: somebody has set the project to another region and will set it back).
- **Where it may run.** Before the first machine: the team is `vanyre-ai` (its id from docs/ACCOUNTS.md, a constant; `DOCUMENT_READER_TEAM_ID` must be it), and the project and the other project are looked up by one `GET` each at `api.vercel.com`: they belong to that team and are **not** named `vanyre-erp-client` or `vanyre-erp-admin`. Another team, one of these names, or an answer that does not say: exit 2, nothing made.
- **Machines.** One function of this folder makes them, by `make` of the binding, which can ask for nothing but a closed network: **no machine with an open network is ever made, here or anywhere.** It counts before it asks and throws at the 21st: **at most 20 in one run**, one that was refused or lost included; points left then are `not tried`. Each machine gets one file: a probe or a made-up document. The plan of the spec's table (19) stands in one constant that a test adds up.
- **The vendor's package** is only used to look (what machines, sessions, snapshots and logs are listed), by `createRequire` on packages/server/package.json, as tools/bundle/report.mjs does with `vite`; no second copy in package.json.
- **Exit codes**: 2 when a setting is missing or wrong, with the names of what is wrong and the line that nothing was made; 1 when any point failed or was not tried, or something is left; 0 only when all 13 passed.
- **Each point is a file** `points/<n>.ts` with a title, what it needs, its machines, and `run(context)` that gives `pass`, `fail` or `not tried` with figures and one sentence. A point whose need is not there is `not tried`, never a pass. An error in a point is a fail of it, and the others go on.
- **Passes when**: word for word the table of the spec, the figures in one constant that a test compares with it. Times are told as **lowest, middle and highest** of all that were measured, with their number; no share of a hundred is worked out from so few.
- **Probes** are plain programs in `probes/`, one file each, started with the machine's Node: one for points 3, 4 and 5 together (variables, files, metadata addresses, open ports; TCP, UDP, DNS and raw handles, by name and by address, IPv4 and IPv6), one that leaves a marker in memory and on disk and looks for those of the machines before it.
- **Point 4, the control** runs on the computer that starts the trial: the same probe there must arrive at the listener, way by way. A way that does not arrive from there proves nothing about the machine: `not tried`, with that said.
- **Point 7** starts a second process of its own that makes a machine and is killed (the trial's own child, by its id); its machine counts.
- **Point 8**: markers, plain and in base64, are looked for in everything the token can read. What only a person signed in to the dashboard can see is printed as numbered steps for Claude in the browser and stays `not tried` until its result is given with `--seen <file>`.
- **Points 2, 10, 12 and 13** also measure what the build could not: requests while looking every 100 ms, start to `ready`, whether an upload grows at its path, the exit codes 134 and 137, whether fonts of the image change a drawing.
- **Made-up documents only**: those of `@erp/intake-docs/testing` and ones it makes. It takes no path to a document.
- **It deletes what it made**: every name is written to a file under `.tmp/` before the machine is asked for; at the end, and first thing at the next start, each is deleted and looked for. What is left is printed.
- The report (default `.tmp/reader-trial/<date>.md`): date, image, versions, each point with result, figures and sentence; **the number of machines made, their seconds, and the cost calculated from both with the prices of 15.7, named as calculated**; what is left. No token, team, project id or address in it, nor in what is printed.

## Tests

`trial:` at least 34, against the vendor's local server or the stand-in, none to a vendor: no settings, and each one missing: exit 2 and 0 machines; another team, each of the two refused names as project and as other project, a project of another team, an answer without a name: exit 2 and 0 machines; all points against a host that is right: 19 machines; for **each** of the 13 points a host that is wrong in it: `fail` and exit 1; a need that is missing: `not tried` and exit 1; a 21st machine is not asked for; every creation the server saw has `deny-all`, and no text of the folder names another policy; a control that does not arrive: `not tried`; markers found by point 8 in each place, plain and in base64; `--only`; an error in the middle, and a trial killed in point 7: the next start deletes; the report holds the count and the cost and none of the settings' values. The probes run here in a process of their own and reach a listener on this computer. A point that cannot be tried here at all says so in its test's title; the test then covers its verdict from made figures.

- **Slow machines.** A test that starts processes gets a limit of its own (70 s, as `SPAWN_TIMEOUT` in packages/intake-docs/test/host.test.ts) and reads with `limits: PATIENT` (test/attacks.ts: 60 s for both clocks), unless the clock itself is what it tests. At most **4 real readers at once** in a file; whatever needs more uses made programs.
## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write each file as soon as it is thought through; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port: lint and check together, then typecheck, then the test files; files that start reading processes one after another, because each already uses the 4 CPUs.
- This step's checks (never edit autobuild/plan.json): `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPURS11').checks)console.log(c.cmd||c)"`
- **The full verify comes last and once**, after the narrow checks pass: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpurs11-verify.log 2>&1 &`, then repeat `timeout 540 sh -c 'until tail -n 1 .tmp/timpurs11-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Only when the log ends with `exit 0` the report gets the line `Verify: exit 0`. A failing test of this track: repair the code and run it whole again. One elsewhere: run it alone; when it passes, run the whole again and name it under `Verify notes:`; when it fails alone, report `STATUS: BLOCKED`.
- Under `autobuild/` write only `autobuild/reports/TIMPURS11.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPUR`, one line each, starting `- TIMPURS11:`.
- A test with a time limit that fails is run once more alone: if it passes, its figure goes under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- **Time budget:** the whole track may add 120 s to `pnpm verify`, this step 3 s: the wall time of its new test files run alone (of an older file that grew, the difference). Where the start of a process is not what is tested, one process serves many jobs (packages/intake-docs/test/kept-runner.ts). The figure goes under `Seconds added:`. Where a target of this brief does not fit into it the target wins, and the report says so.
- Stop every process you started, by its own id. Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks.
- `Existing code:` in the report (rule 14): for each general piece, what the repository, the installed packages and npm already have, and why it was taken or not.

## Done when

- `trial:` passes with the count above; `pnpm reader:trial` in this environment exits 2, having made nothing
- the conditions of the ruling for the trial hold: made-up documents only, team `vanyre-ai`, trial size, cost written down; no machine with an open network can be asked for
- typecheck, lint and check pass; `Verify: exit 0` after a full verify
- the report has `Not run live:` (the command was never started with settings), `Points:` (13 lines: what is tried, what has to be there first), `Machines:` (the plan, its sum), `Settings:`, `Existing code:` and `For the chain session:` (the command and what has to be there before it: an empty Vercel project of its own in the team, a token limited to it, the image pushed to its registry, for points 1, 4 and 6 what they need; none of it is made by this track, and none of it is asked of the owner)
- **Reviewer:** count by hand how many machines a run can make when calls fail and are tried again, and look for a way to `pass` without having tried

## Out of scope

- Running it, getting any key, plan, project or address; switching on `intake.documents`.
