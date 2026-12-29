# TIMPURS07A · The runner: every end, the pool, 200 jobs

## Outcome

Whatever goes wrong, the machine is deleted or counted as left behind, the end is told truly and in time, and at most 10 machines work at once. (Q40.704 to Q40.706)

## Read

- autobuild/SPEC.md: decisions 5 and 6, Q40.704 to Q40.706, Q40.714; docs/design/part-40.md 15.2, 15.3
- packages/server/src/adapters/document-reader*.ts, packages/server/test/adapters/{machines/**,document-reader.test.ts}, autobuild/reports/TIMPURS06.md and TIMPURS07.md
- packages/intake-docs/src/types.ts (`ReaderProcess`), src/process/parent.ts (`#read`, `#judge`, `close`)
- packages/server/src/intake/ai-map.ts near line 255 (how a line is logged); .env.example near `OFFLINE_MODEL_SEED`

## Owns

- packages/server/src/adapters/document-reader.ts, document-reader-*.ts; packages/server/test/adapters/document-reader-ends.test.ts (new), document-reader.test.ts (cases more), machines/** (faults you find missing)
- .env.example: one line `READER_TEST_SEED=` with its comment, in the form of `OFFLINE_MODEL_SEED` ("none: tests only")
- vitest.config.ts: only new entries at the end of `ALONE_FILES`, only for document-reader-ends.test.ts, and only when measured near its time limit even alone, or failing beside the whole suite (the rule above that list). The entry holds the figures, and docs/DECISIONS.md the reason. Such a file still runs in every full run, after the others.
- docs/DECISIONS.md (your lines)

## Do not change

- Not yours, whatever you find there: `packages/intake/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`, the designs, and everything under `autobuild/` but your report. No migration, online step, procedure, job, screen or feature key. `intake.documents` stays off, and nothing in a running server calls the runner.
- **Nothing is ever added to `tools/checks/script-sandbox.mjs`** or to `tools/checks/egress-allow.json`, except what this brief names. A check that refuses your code is right: change the code.
- A test, check or limit is never weakened, skipped, retried or special-cased to get a pass. An older case may change only where this brief names it; list each under `Tests corrected:` with the reason.
- No key, account, paid machine, deployment or live call; no test calls a vendor.
- **Repairs in the package:** a fault you find in what TIMPURS04 and TIMPURS05 made may be repaired here: packages/intake-docs/src/process/{entry,flags,lines,clock,reads,machine,machine-reads,place}.ts and tools/make-image.mjs, each under `Repairs:` with the case that found it (else `Repairs: none`). Cases may be added to test/{machine-entry,machine-doors,lines,image}.test.ts, none changed; then `pnpm test packages/intake-docs/` must pass. Anything else there is reported, not repaired.
- What S07 checks and when: nothing is asked of a machine before its facts were compared.

## Interfaces

- `machinePool(max = 10): MachinePool` with `inUse` and `leftBehind` (counted), and `outsideReader({ ..., pool? })`; without it the one of this process. With 10 at work `start` throws `busy`. When that happens for the second process of a call whose first pages are there, the package gives those pages with `resume` (S03).
- **The end is decided** by the first of: `kill`; an error of the host; a wrong fact; the size limit; the exit code. In that moment the signal of the machine is aborted (after an exit: when the rest of the answer is in), then the deletion begins, and **`onEnd` comes when the deleting has worked or 2 s after the end was decided, whichever is first**, also while the making has not settled. The deleting goes on behind it, and the machine counts among the 10 until it is over.
  - After an exit those 2 s hold the fetching of what is still in the machine too. When not all of it came, the reason is `lost`, never `ended`. What was received is given out before `onEnd`, after `resume` when the listener is paused; after `kill` nothing more is given out.
- **The reasons**: `memory` for exit code 134 or 137 and for the runner's own size limit (S07). `lost` for every error of the host that is no exit code: `make`, a wrong fact, `start`, the upload (`putFile` or `send` rejects), `openFile` (rejects, or its stream breaks), `output`, `ended`. `ended` for every other exit code, 142 (the entry's own clock) included, for a protocol fault of ours, and after `kill`.
- **Every end deletes the machine.**
  - `kill` while the machine is being made: the deletion waits for the making to settle, then goes by name. After a making that failed or was given up: by name, and once more 1 s after "not found". A making that never settles: 60 s after the call delete by name as above, then the place is free.
  - A delete that fails or hangs is tried twice more, all within 10 s of the first. Then `leftBehind` goes up by one and one line is logged: `console.error(JSON.stringify({ msg: 'documents.reader.machine_left', machine: name }))`, with no error text. Its place in the pool is free when its 60 s are over.
  - After an end nothing is asked of the host but `remove`: no further file, command or look, and no second try of one that was under way.
- No timer keeps the process alive longer than its machine; when the server is stopped the machine's own limit ends it.

## Tests

`end:` at least 26 and `pool:` at least 5 (document-reader-ends.test.ts). **Made programs and fake timers throughout**, a real reader only where a case needs one. The file ends with `left()` 0, but for machines whose deleting was made to fail.
- each way to end leaves 0 machines and calls nothing after it but `remove`; `kill` **in the middle of an upload**, in both ways, with a host that tries failed calls again: 0 further requests but the deletion;
- `remove` fails once, twice, always, hangs, "not found" first; made after it was given up; `make` and `start` that reject although done; **a making that never settles**: `onEnd` 2 s after `kill`, the place free after 60 s;
- one case for each host error, with 0 pages kept (the call rejects) and with 2 (pages and `resume`): `make`, `start`, upload, `openFile`, `output`, `ended`; 134, 137, 142 and 1 told apart; an exit whose rest does not come in 2 s;
- **the hand-over confirmed 2 s late**: the entry's own clock may then end it before the caller's: `ended`, never `memory`; a PDF loses that page only;
- `onEnd` once in all of them, at 2 s at the latest;
- 200 jobs with faults between them by a seed that is printed (`READER_TEST_SEED`, or a fixed one when it is empty): 0 left, prints `KIMP62:`;
- the slowest stand-in on fake timers: the call answers after **at most 14,000 ms** (`maxMs` 12,000 and 2,000), prints `KIMP65:`;
- `pool:` 10 at work, the 11th `busy`; a place is free after each kind of end and not before; a full pool after a page ended for time: the pages with `resume`; a tenant's failures leave no place taken.

- **Slow machines.** A test that starts processes gets a limit of its own (70 s, as `SPAWN_TIMEOUT` in packages/intake-docs/test/host.test.ts) and reads with `limits: PATIENT` (test/attacks.ts: 60 s for both clocks), unless the clock itself is what it tests. At most **4 real readers at once** in a file; whatever needs more uses made programs.
## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write each file as soon as it is thought through; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port: lint and check together, then typecheck, then the test files; files that start reading processes one after another, because each already uses the 4 CPUs.
- This step's checks (never edit autobuild/plan.json): `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPURS07A').checks)console.log(c.cmd||c)"`
- **The full verify comes last and once**, after the narrow checks pass: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpurs07a-verify.log 2>&1 &`, then repeat `timeout 540 sh -c 'until tail -n 1 .tmp/timpurs07a-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Only when the log ends with `exit 0` the report gets the line `Verify: exit 0`. A failing test of this track: repair the code and run it whole again. One elsewhere: run it alone; when it passes, run the whole again and name it under `Verify notes:`; when it fails alone, report `STATUS: BLOCKED`.
- Under `autobuild/` write only `autobuild/reports/TIMPURS07A.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPUR`, one line each, starting `- TIMPURS07A:`.
- A test with a time limit that fails is run once more alone: if it passes, its figure goes under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- **Time budget:** the whole track may add 120 s to `pnpm verify`, this step 4 s: the wall time of its new test files run alone (of an older file that grew, the difference). Where the start of a process is not what is tested, one process serves many jobs (packages/intake-docs/test/kept-runner.ts). The figure goes under `Seconds added:`. Where a target of this brief does not fit into it the target wins, and the report says so.
- Stop every process you started, by its own id. Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks.

## Done when

- `end:` and `pool:` pass with the counts above, and all of S07's cases still pass
- KIMP62 is 0 and KIMP65 at most 14,000 ms, printed and in the report
- every promise of `ReaderProcess` and `ReaderRunner` in types.ts holds, or is named in the report as one a machine keeps in another way
- typecheck, lint and check pass; `Verify: exit 0` after a full verify
- the report has `Interface:`, `KIMP62:`, `KIMP65:`, `Promises:` and `Repairs:`

## Out of scope

- The vendor (TIMPURS10, which waits), the job that calls the reader (TIMPU), two tenants at once (S08).
