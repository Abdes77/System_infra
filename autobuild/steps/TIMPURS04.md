# TIMPURS04 · The entry for a machine, both ways of answering

## Outcome

The same program that `host.ts` starts can also do one job in a machine of its own: the job from standard input or from one growing file, the answer while it works, as lines of base64 or as numbered files; then it ends. All that is closed today stays closed. (Q40.702, the entry's half of Q40.703)

## Read

- autobuild/SPEC.md Q40.702, Q40.703, decision 7, and the table's rows on output, input and arguments
- packages/intake-docs/src/process/{entry,frames,protocol,clock,host}.ts whole
- packages/intake-docs/test/{doors,host,process,imports}.test.ts, test/{process-tasks,door-attacks,no-network,node-runner,watch}.ts

## Owns

- packages/intake-docs/src/process/entry.ts, src/process/host.ts (the list of flags moves out, nothing else), src/process/clock.ts (the signal it ends with, nothing else), src/process/{flags,lines}.ts (new; further new files beside them if entry.ts grows too long)
- packages/intake-docs/test/machine-entry.test.ts, test/machine-doors.test.ts, test/lines.test.ts, test/machine-runner.ts (new); test/imports.test.ts (one allowance, below)
- docs/DECISIONS.md (your lines)

## Do not change

- Not yours, whatever you find there: `packages/intake/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`, the designs, and everything under `autobuild/` but your report. No migration, online step, procedure, job, screen or feature key. `intake.documents` stays off, and nothing in a running server calls the runner.
- **Nothing is ever added to `tools/checks/script-sandbox.mjs`** or to `tools/checks/egress-allow.json`, except what this brief names. A check that refuses your code is right: change the code.
- A test, check or limit is never weakened, skipped, retried or special-cased to get a pass. An older case may change only where this brief names it; list each under `Tests corrected:` with the reason.
- No key, account, paid machine, deployment or live call; no test calls a vendor.
- How `host.ts` starts and talks to the entry: without an argument the entry serves many jobs until standard input closes, byte for byte as today. host.test.ts and doors.test.ts pass unchanged.

## Interfaces

- **One setting for both directions**, a constant first argument after the entry's path (tried here: the host may keep arguments, so nothing of a job is ever one):
  - `files <job file> <answer folder>`: the job comes from the file, the answer goes into the folder;
  - `stream`: the job comes from standard input, the answer goes to standard output as text.
  Anything else, or a wrong number of arguments: the entry ends with exit code 2 and does nothing.
- **`flags.ts`**: `type Way = 'files' | 'stream'` and `entryFlags({ reads, heapMb, files?: { job, answers } }): string[]`, the one list, in the order of today: `--permission`, `--allow-addons`, `--allow-fs-read=` for each of `reads`, for `files` also `--allow-fs-read=<job>`, `--allow-fs-read=<answers>`, `--allow-fs-write=<answers>`, then `--disallow-code-generation-from-strings`, `--max-old-space-size=`, `--no-warnings`, `--no-experimental-sqlite`, `--freeze-flags-after-init`. `host.ts` uses it. No other flag in either way.
- **The job from a file.** The file is not there at the start; it appears and grows. Look every 20 ms, always by its path (an upload that is tried again can put a new file in its place), and read it once it holds the whole frame its first 8 bytes announce (frames.ts); more bytes than that: exit code 2. Permission for a path that does not exist yet is granted (tried with Node 22.24).
- **The answer as files.** First `begun` is made with the flag `wx`; when it exists, another entry works in this machine, so this one ends with exit code 3 and writes nothing. When the folder holds anything else at the start: exit code 3. Then files `1`, `2`, `3`, ...: written as `<n>.part`, closed, then renamed to `<n>`, so a file with a whole name is whole. Together, in order, their bytes are exactly what standard output would have carried. A file is finished at `ready`, `format`, `drawn`, each `page`, each picture, `hidden`, `done` and `failed`, and besides as soon as 1 MiB is waiting. A finished page is in place before work on the next begins. Renaming, writing and making links outside the folder are refused by the permission model (tried); do not rely on more than that.
- **The answer as lines** (`lines.ts`): each line is base64, with padding, of at most 49,152 bytes, so at most 65,536 characters and `\n`; the bytes together are the frames. `toLines(bytes): string[]` for the entry, and for the server `class LineDecoder { push(text: string): Uint8Array[] }`, which decodes as text comes, keeps at most 3 characters between two calls, never gathers a line, and throws on any character that is not base64 or `\n`, on padding in the wrong place and on a line over 65,536 characters. Tests of S07 rely on it.
- **One job, then the end.** After `done` or `failed` has left the process: exit code 0. A second frame of a job is not read. The exit code is the only other thing said. In `stream`, when standard input closes before the job is whole: exit code 2; its closing after that means nothing.
- **The entry's own clock** (clock.ts) runs for the job as today, but in a machine it must not end the process with SIGKILL: 137 is what the runner reads as `memory`. So `startClock` takes the number of the signal: 9 without arguments, as today; in `files` and `stream` 14 (SIGALRM, for which Node has no handler and which leaves no core file), so exit code **142** (tried here with Node 22, also while JavaScript is busy). The number goes to `process._kill`, taken before the entry closes it.
- **Standard error** says nothing: `close()` already quiets the console; look for what Node itself prints (an uncaught error, a warning) and make the entry end by exit code instead of an uncaught error. What V8 prints when the heap is full cannot be held in here: the command sends it away (S05).
- **`refuseConnect` without a pipe.** With `files` standard input is no pipe, and with `stream` the host may give any kind. Then take the class from `node:tty`: the prototype chain of its `ReadStream` reaches the class of all of Node's sockets, whose own `connect` is the one that `net`, `http` and `tls` call (tried: after it all three throw). Use this one way for every start if doors.test.ts passes with it. `node:net` stays forbidden. When no class with an own `connect` is found the entry ends, as today.
- **imports.test.ts**: `node:tty` for `src/process/entry.ts` alone, by a constant like the one for clock.ts, and a case that another file with it is refused. What else the entry needs for files comes from `node:fs`, which is allowed. Take the functions of `fs` that the answer needs before any parser loads, as `defineProperty` is taken today.

## Tests

`test/machine-runner.ts`: a `ReaderRunner` for tests that starts the entry in either way with the exact flags, in a new folder under `tmpdir()`, and gives back the bytes. In `files` it polls the folder.

- `entry:` at least 17: **every** made-up document of the package (`madeUpDocuments`), in both ways, gives the same result as `nodeRunner` (`toEqual`), and one drawing each with `drawPage` and `drawCuts`; each finished page is there before the next is finished (a PDF of 25 pages: 25 separate files, 25 separate arrivals); the job file written in 100 pieces, renamed into place, and replaced half way; a second entry in the same folder; a folder that is not empty; wrong arguments; a job of 0 bytes; standard input closed half way; exit codes 0, 2, 3; after one job no second; ended by its own clock while waiting and in an endless loop: 142 in both ways, and 137 through `host.ts`.
- `doors:` at least 16 for each way: every probe of doors.test.ts and process-tasks.ts that is refused today is refused here too: writes beside the folder, reads beside the job, processes, workers, `eval`, native modules, `net`/`http`/`tls`/`http2`/`fetch`/`WebSocket`, `process.kill`, the canvas's functions by path; and new ones: rename out of the folder, a link in the folder to a file outside, writing the job file. Reuse the probes; do not copy them.
- `lines:` at least 8: every length 0 to 200 and 49,151 to 49,154; cut at every place; a line without end of 100 MB is refused after 65,537 characters with at most 1 MB held; wrong characters, `\r`, padding inside.

Read each document once through `nodeRunner` for the whole file and compare both ways with that answer.
- **Slow machines.** A test that starts processes gets a limit of its own (70 s, as `SPAWN_TIMEOUT` in packages/intake-docs/test/host.test.ts) and reads with `limits: PATIENT` (test/attacks.ts: 60 s for both clocks), unless the clock itself is what it tests. At most **4 real readers at once** in a file; whatever needs more uses made programs.
## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write each file as soon as it is thought through; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port: lint and check together, then typecheck, then the test files; files that start reading processes one after another, because each already uses the 4 CPUs.
- This step's checks (never edit autobuild/plan.json): `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPURS04').checks)console.log(c.cmd||c)"`
- **The full verify comes last and once**, after the narrow checks pass: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpurs04-verify.log 2>&1 &`, then repeat `timeout 540 sh -c 'until tail -n 1 .tmp/timpurs04-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Only when the log ends with `exit 0` the report gets the line `Verify: exit 0`. A failing test of this track: repair the code and run it whole again. One elsewhere: run it alone; when it passes, run the whole again and name it under `Verify notes:`; when it fails alone, report `STATUS: BLOCKED`.
- Under `autobuild/` write only `autobuild/reports/TIMPURS04.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPUR`, one line each, starting `- TIMPURS04:`.
- A test with a time limit that fails is run once more alone: if it passes, its figure goes under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- **Time budget:** the whole track may add 120 s to `pnpm verify`, this step 26 s: the wall time of its new test files run alone (of an older file that grew, the difference). Where the start of a process is not what is tested, one process serves many jobs (packages/intake-docs/test/kept-runner.ts). The figure goes under `Seconds added:`. Where a target of this brief does not fit into it the target wins, and the report says so.
- Stop every process you started, by its own id. Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks.
- `Existing code:` in the report (rule 14): for each general piece, what the repository, the installed packages and npm already have, and why it was taken or not.

## Done when

- the three files pass with the counts above, all older tests of the package pass, and only the one allowance in imports.test.ts was added
- every document gives the result through both ways that it gives through `host.ts`
- typecheck, lint and check pass; `Verify: exit 0` after a full verify
- the report has `Interface:` (arguments, file names, line format, exit codes with 142, `entryFlags`, `LineDecoder`), `Flags beyond host.ts:` (exactly the three of `files`) and `Start:` (ms from start to `ready` in each way)

## Out of scope

- The image and the command line (S05), the server's side (S06, S07), choosing between the ways (the live trial).
