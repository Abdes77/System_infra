# TIMPURS12 · Harden: independent review with attacks

## Outcome

An agent that did not build the track attacks the whole of it, repairs what it finds, and leaves each attack as a test. (All requirements; docs/REQUIREMENTS.md section 12: a change to isolation)

## Read

- autobuild/SPEC.md whole; docs/design/part-40.md section 15 whole
- the reports autobuild/reports/TIMPURS*.md, then the code itself, before you believe a report: packages/intake-docs/src/{process,pictures}/**, src/{details,names}.ts, src/pdf/visible.ts, tools/make-image.mjs; packages/server/src/adapters/document-*.ts; tools/reader-trial/**. The binding (`document-machines.ts`, S10) and the trial command (S11) come before you; when one of them stopped at a condition of the ruling its files are not there: say so under `Built or not:`, and attack what is there

## Owns

- every file this track changed (`git diff --name-only origin/main...HEAD -- packages tools/reader-trial`), for repairs
- packages/intake-docs/test/outside-attacks.test.ts, packages/server/test/adapters/document-runner-attacks.test.ts (new)
- vitest.config.ts: only a new entry at the end of `ALONE_FILES`, only for document-runner-attacks.test.ts, and only when it was measured near its time limit even alone or failing beside the whole suite; figures in the entry, the reason in docs/DECISIONS.md. The file in packages/intake-docs cannot stand there (that list is for the server's side): keep it small
- docs/DECISIONS.md (your lines)

## Do not change

- Not yours, whatever you find there: `packages/intake/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`, the designs, and everything under `autobuild/` but your report. No migration, online step, procedure, job, screen or feature key. `intake.documents` stays off, and nothing in a running server calls the runner.
- **Nothing is ever added to `tools/checks/script-sandbox.mjs`** or to `tools/checks/egress-allow.json`, except what this brief names. A check that refuses your code is right: change the code.
- A test, check or limit is never weakened, skipped, retried or special-cased to get a pass. An older case may change only where this brief names it; list each under `Tests corrected:` with the reason.
- No key, account, paid machine, deployment or live call; no test calls a vendor.
- tools/checks/**: a hole there is a finding, not a repair. An attack that works and cannot be repaired is written down as open, never hidden behind a softer test.

## What to attack

1. **The caller's process**: can anything a reader sends make it decode, evaluate, log, or hold more than 200 MB? Frames at every border, `__proto__` in JSON, deep nesting, numbers as strings, `drawn` twice, a picture of the right size with foreign segments, 5,000,000 small frames, one byte at a time.
2. **The reader's words**: every string field that reaches a result, each `Error` and `cause`, and every field added since S02.
3. **`hiddenText`**: a page with a trace of hidden text that gets `none` (text in a pattern, a form, an annotation, a Type 3 font, a soft mask, a clip; a trace of one pixel or one step of colour; a page turned or drawn narrow); a value invented, sent twice, sent before the pictures; a page that fails or loses its pictures because of the look.
4. **The entry in both ways**: what in the answer folder lets a document write what the server then believes (`begun`, `.part`, a number in advance, a link, a folder in a file's place, a file that grows while it is read)? What of the job file? Does a second entry win? Is standard error silent, also for a full heap and an error in native code?
5. **Time**: every order of ready, hand-over, page, `done`, `kill`, delete, with the timers one step apart; a `send` that never settles; a machine made after 60 s; 14 s at most. **The reasons**: can a document make the end read as `lost`, and so be tried again for ever, or as `memory` when it is not?
6. **Machines left**: a way out of `document-runner.ts` without `remove`: exceptions in listeners, `onEnd` that throws, `kill` twice, `start` that throws after the place was taken, the pool's count after each; a request after an end that no signal calls off. Run the 200 jobs of S07A with three new seeds (`READER_TEST_SEED=<n> pnpm test packages/server/test/adapters/document-runner-ends.test.ts`).
7. **Tenants**: the 200 jobs of S08 with three new seeds (the same variable), and any state at module level (the pool, caches) that one tenant can feel from another, beside "try again later".
8. **What leaves**: `given()` for names, ids, addresses; the image folder for keys and files of ours; the search patterns themselves, with a file hidden from them.
9. **The checks**: `egress-allow.json` and `script-sandbox.mjs` against `origin/main`: no entry added but the ruling's one, for one file and one host; no import of the stand-in, the trial or `intake-docs/process` in what ships; loading `@erp/intake-docs` and `@erp/intake-docs/machine` loads no canvas.
10. **The words of the code and of the reports**: nothing says that a document is safe because it was read or because `hiddenText` is `none`, or that something was proven on the host that was not.
11. **The binding** (`document-machines.ts`), against the ruling (`grep -n '^- TIMPUR ruling:' docs/DECISIONS.md`), condition by condition: a way to another host (a setting, a region, a name, an environment variable, a redirect, a `fetch` of the package's own); a variable or key of ours in the machine; a second file; a fact taken from the wrong object of the answer, record and session that disagree, `resume`, credentials from the environment, a token of three parts, an error that holds the token.
12. **The trial command** (`tools/reader-trial/`): a machine with an open network, a 21st machine, a run in another team or in `vanyre-erp-client` or `vanyre-erp-admin`, a point that passes without having been tried, a value of a setting in the report.
13. **`readingWith`**: an object made for one region used for a tenant of another; a page with hidden text that goes out by `drawPage` without a word (its comment must say so).

## Tests

`attack:` at least 26 over the two files, each named after what the attacker does and wants. Every finding, repaired or not, is one line in the report: number, `MUST` or `SHOULD`, where, what, repaired by, or open because. A finding that turns out to be none is listed too, with the reason. A run with a new seed leaves a committed case only when it found something: then that seed or that order of events, not another 200 jobs. The seeds are in the report.

**Long commands** (the seeds, the whole package, the selftest): start each detached with its own log (`nohup sh -c '<command>; echo "exit $?"' > .tmp/<name>.log 2>&1 &`) and wait with one background command (`until tail -n 1 .tmp/<name>.log | grep -q '^exit '; do sleep 10; done`), reading meanwhile. What only reads can run beside them; two files that start reading processes cannot.

- **Slow machines.** A test that starts processes gets a limit of its own (70 s, as `SPAWN_TIMEOUT` in packages/intake-docs/test/host.test.ts) and reads with `limits: PATIENT` (test/attacks.ts: 60 s for both clocks), unless the clock itself is what it tests. At most **4 real readers at once** in a file; whatever needs more uses made programs.
## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write each file as soon as it is thought through; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port: lint and check together, then typecheck, then the test files; files that start reading processes one after another, because each already uses the 4 CPUs.
- This step's checks (never edit autobuild/plan.json): `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPURS12').checks)console.log(c.cmd||c)"`
- **The full verify comes last and once**, after the narrow checks pass: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpurs12-verify.log 2>&1 &`, then repeat `timeout 540 sh -c 'until tail -n 1 .tmp/timpurs12-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Only when the log ends with `exit 0` the report gets the line `Verify: exit 0`. A failing test of this track: repair the code and run it whole again. One elsewhere: run it alone; when it passes, run the whole again and name it under `Verify notes:`; when it fails alone, report `STATUS: BLOCKED`.
- Under `autobuild/` write only `autobuild/reports/TIMPURS12.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPUR`, one line each, starting `- TIMPURS12:`.
- A test with a time limit that fails is run once more alone: if it passes, its figure goes under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- **Time budget:** the whole track may add 120 s to `pnpm verify`, this step 4 s: the wall time of its new test files run alone (of an older file that grew, the difference). Where the start of a process is not what is tested, one process serves many jobs (packages/intake-docs/test/kept-runner.ts). The figure goes under `Seconds added:`. Where a target of this brief does not fit into it the target wins, and the report says so.
- Stop every process you started, by its own id. Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks.

## Done when

- `attack:` passes with the count above; no `MUST` is open, or the report's first line is `STATUS: BLOCKED`
- all tests of the track pass; KIMP60, KIMP62, KIMP63, KIMP65 measured again after the repairs
- typecheck, lint, check and `pnpm check:selftest` pass; `Verify: exit 0` after a full verify
- the report has `Findings:`, `Open:`, `Built or not:` (the binding, the trial command), `Seeds:`, `Not provable here:` and `For FABLE_OWED:` with the finished line for autobuild/FABLE_OWED.md: the track, that this review of a change to isolation ran on opus at high, the commits, the files, and that the review on Fable which the ruling (order 1022) wants once **before the merge** is still owed and is started by the chain session. **The orchestrator** puts that line into the file; you write only your report

## Out of scope

- New features, the documents (S13), the live trial.
