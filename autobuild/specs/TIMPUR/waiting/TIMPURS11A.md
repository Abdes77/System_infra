**The orchestrator starts this step only after the coordinator's ruling on a line in `tools/checks/egress-allow.json`, and after TIMPURS11 is built.** Builder: when `tools/reader-trial/` does not exist, write `STATUS: BLOCKED` and `no frame` into your report, change nothing else, and stop.

# TIMPURS11A · The trial command: the other points

## Outcome

All 13 points of the live trial are there: also the ways out, the machine's own end, the traces, the two ways of answering, the next machine, the times and the limits. It is still not run live. (Q40.712, second half)

## Read

- autobuild/SPEC.md: "What the live trial needs, and what it tries" whole, Q40.712; docs/design/part-40.md 15.7 and 15.8
- tools/reader-trial/**, autobuild/reports/TIMPURS11.md and TIMPURS10.md
- packages/server/src/adapters/{document-machines,document-reader}.ts, packages/server/test/adapters/machines/{stand-in,vendor-server}.ts

## Owns

- tools/reader-trial/**
- docs/DECISIONS.md (your lines)

## Do not change

- Not yours, whatever you find there: `packages/intake/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`, the designs, and everything under `autobuild/` but your report. No migration, online step, procedure, job, screen or feature key. `intake.documents` stays off, and nothing in a running server calls the runner.
- **Nothing is ever added to `tools/checks/script-sandbox.mjs`** or to `tools/checks/egress-allow.json`, except what this brief names. A check that refuses your code is right: change the code.
- A test, check or limit is never weakened, skipped, retried or special-cased to get a pass. An older case may change only where this brief names it; list each under `Tests corrected:` with the reason.
- No key, account, paid machine, deployment or live call; no test calls a vendor.
- `document-reader.ts` and `document-machines.ts` go on refusing an open network. **Only tools/reader-trial/ may ask for a machine with an open network**, by a call of its own to the vendor's package that `outsideReader` cannot reach.
- The frame of TIMPURS11: settings, exit codes, clean-up, the constant with the words of the spec.

## Interfaces

- **Points 4, 7, 8, 10, 11, 12 and 13**, in the form of the others; "not built yet" goes.
- **Probes** for the ways out (TCP, UDP, DNS, raw handles, by name and by address, IPv4 and IPv6) and for markers in memory and on disk. **A machine with an open network gets a probe and never a document**: the function that makes one has no parameter for a document, and a test holds that. The same probe runs open and closed; a closed one counts only when the open one arrived.
- **Point 7** starts a second process of its own that makes a machine and is killed (the trial's own child, by its id).
- **Point 8**: markers, plain and in base64, are looked for in everything the token can read. What only a person signed in to the dashboard can see is printed as numbered steps for Claude in the browser and stays `not tried` until its result is given with `--seen <file>`.
- **Points 2, 10, 12 and 13** also measure what the build could not: requests while looking every 100 ms, start to `ready`, 25 MB by standard input and by file, whether an upload grows at its path, the exit codes 134 and 137, whether fonts of the image change a drawing.

## Tests

`trial:` at least 28 in the folder, with those of TIMPURS11, none to a vendor: all points against a host that is right; for **each** of the 13 points a host that is wrong in it: `fail` and exit 1; the open machine never got a document; the closed probe without an open one that arrived: `not tried`; the probes run here in a process of their own and reach a listener on this computer; a trial killed in point 7: the next start deletes; markers found by point 8 in each place, plain and in base64. A point that cannot be tried here at all says so in its test's title; the test then covers its verdict from made figures.

- **Slow machines.** A test that starts processes gets a limit of its own (70 s, as `SPAWN_TIMEOUT` in packages/intake-docs/test/host.test.ts) and reads with `limits: PATIENT` (test/attacks.ts: 60 s for both clocks), unless the clock itself is what it tests. At most **4 real readers at once** in a file; whatever needs more uses made programs.
## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write each file as soon as it is thought through; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port: lint and check together, then typecheck, then the test files; files that start reading processes one after another, because each already uses the 4 CPUs.
- This step's checks (never edit autobuild/plan.json): `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPURS11A').checks)console.log(c.cmd||c)"`
- **The full verify comes last and once**, after the narrow checks pass: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpurs11a-verify.log 2>&1 &`, then repeat `timeout 540 sh -c 'until tail -n 1 .tmp/timpurs11a-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Only when the log ends with `exit 0` the report gets the line `Verify: exit 0`. A failing test of this track: repair the code and run it whole again. One elsewhere: run it alone; when it passes, run the whole again and name it under `Verify notes:`; when it fails alone, report `STATUS: BLOCKED`.
- Under `autobuild/` write only `autobuild/reports/TIMPURS11A.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPUR`, one line each, starting `- TIMPURS11A:`.
- A test with a time limit that fails is run once more alone: if it passes, its figure goes under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- **Time budget:** the whole track may add 120 s to `pnpm verify`, this step 2 s: the wall time of its new test files run alone (of an older file that grew, the difference). Where the start of a process is not what is tested, one process serves many jobs (packages/intake-docs/test/kept-runner.ts). The figure goes under `Seconds added:`. Where a target of this brief does not fit into it the target wins, and the report says so.
- Stop every process you started, by its own id. Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks.

## Done when

- `trial:` passes with the count above; `pnpm reader:trial` in this environment still exits 2, having made nothing
- all 13 points are there, with the spec's words for "passes when"
- typecheck, lint and check pass; `Verify: exit 0` after a full verify
- the report has `Not run live:`, `Points:` (13 lines: what is tried and what a person must do) and `Settings:`

## Out of scope

- Running it, getting any key, plan, project or address; switching on `intake.documents`.
