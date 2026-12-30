# TIMPURS07 · The runner: start, checks, both ways of answering

## Outcome

`outsideReader` is a `ReaderRunner` that makes a machine for each start, checks it before it hands over the file, passes the answer on as it grows and counts every byte. Its ends are simple here (one deletion); TIMPURS07A makes them hold under every fault. (Q40.703, Q40.708, the first half of Q40.704)

## Read

- autobuild/SPEC.md: "Decided here", Q40.703, Q40.704, Q40.706, Q40.708; docs/design/part-40.md 15.2 to 15.5
- packages/server/src/adapters/document-runner.ts, packages/server/test/adapters/machines/**, autobuild/reports/TIMPURS06.md
- packages/intake-docs/src/types.ts (`ReaderRunner`, `ReaderProcess`: every promise there is yours to keep), src/process/{parent,machine,lines,frames}.ts, autobuild/reports/TIMPURS04.md
- packages/db/src/regions.ts lines 1 to 50

## Owns

- packages/server/src/adapters/document-runner.ts (and files beside it named `document-runner-*.ts` if it grows over about 400 lines)
- packages/server/test/adapters/document-runner.test.ts, document-runner-same.test.ts (new); packages/server/test/adapters/machines/** (faults you find missing)
- .dependency-cruiser.cjs: **only the comment** above `T('intake-docs')` in the server's list ("Types only ..."), which this step makes untrue: the runner loads `@erp/intake-docs/machine` and the two functions of `@erp/intake-docs`, which have no canvas and no pdf.js behind them (S01R)
- vitest.config.ts: only new entries at the end of `ALONE_FILES`, only for document-runner.test.ts and document-runner-same.test.ts, and only when measured near its time limit even alone, or failing beside the whole suite (the rule above that list). The entry holds the figures, and docs/DECISIONS.md the reason. Such a file still runs in every full run, after the others.
- docs/DECISIONS.md (your lines)

## Do not change

- Not yours, whatever you find there: `packages/intake/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`, the designs, and everything under `autobuild/` but your report. No migration, online step, procedure, job, screen or feature key. `intake.documents` stays off, and nothing in a running server calls the runner.
- **Nothing is ever added to `tools/checks/script-sandbox.mjs`** or to `tools/checks/egress-allow.json`, except what this brief names. A check that refuses your code is right: change the code.
- A test, check or limit is never weakened, skipped, retried or special-cased to get a pass. An older case may change only where this brief names it; list each under `Tests corrected:` with the reason.
- No key, account, paid machine, deployment or live call; no test calls a vendor.
- **Repairs in the package:** a fault you find in what TIMPURS04 and TIMPURS05 made may be repaired here: packages/intake-docs/src/process/{entry,flags,lines,clock,reads,machine,machine-reads,place}.ts and tools/make-image.mjs, each under `Repairs:` with the case that found it (else `Repairs: none`). Cases may be added to test/{machine-entry,machine-doors,lines,image}.test.ts, none changed; then `pnpm test packages/intake-docs/` must pass. Anything else there is reported, not repaired.
- `packages/server/src/adapters/index.ts` does not export the runner: nothing in a running server loads it in this track.

## Interfaces

```ts
export class DocumentReaderError extends Error { readonly code: 'not available' | 'region' | 'refused' }
export function outsideReader(options: {
  machines: Machines | null;      // null: a setting is missing
  region: string;                 // the tenant's, as in platform.regions
  way?: Way;                      // 'files'
}): ReaderRunner;                 // S07A adds `pool` and the code 'busy'
export function readingWith(runner: ReaderRunner): {   // `readDocument` and `drawPage`, bound to `runner`
  read(input: Parameters<typeof readDocument>[0]): ReturnType<typeof readDocument>;
  drawPage(input: Parameters<typeof drawPage>[0]): ReturnType<typeof drawPage>;
};
```

- **`start` throws** (that error reaches the caller, who tries again later): `not available` without machines; `region` when the tenant's region is not `eu` (here only `eu` to `fra1`; a test holds it against `REGIONS.eu.hostingRegion`); `refused` for an `entry` that is not `ENTRY` of `@erp/intake-docs/machine` (compared by `href`), or a `maxMemory` under 512 MB, which the constant heap of 384 MB cannot promise. It never falls back to `host.ts` and never imports `@erp/intake-docs/process`. Otherwise it returns at once.
- **`readingWith`** is what other parts will register later. Track TAS12 (branch claude/final-build-tas12, not in `main`) makes adapters/document-reader.ts with the interface below; that file name is theirs, ours is document-runner.ts. Neither signature changes; nothing is registered here, nothing imported from there. Its comment says: `drawPage` tells nothing about hidden text, so whoever sends a page to a model takes `drawCuts` and holds back all but `none`; and the object belongs to **one region**, because the runner does.

  ```ts
  interface DocumentReading {
    read(input: { bytes: Uint8Array; hint?: 'html' | 'eml'; resume?: DocResume; limits?: Partial<DocLimits>; signal?: AbortSignal }): Promise<DocResult>;
    drawPage(input: { bytes: Uint8Array; page: number; width?: number; signal?: AbortSignal }): Promise<PageImage>;
  }
  ```
- **The request** is built in one place from constants: `name` from `newId()`, `fra1`, `failoverRegions: []`, `deny-all`, `persistent: false`, 1 CPU, 60,000 ms, `ports: []`. A guard before `make` compares it member by member with what it must be and throws when one is missing, different or added (test the guard directly).
- **Before anything else happens in the machine** its facts are compared: region, network policy, time limit (not over 60,000), 0 ports, `persistent` false, failover `[]`, `fromSnapshot` false, 0 drives; `null` is wrong too. Each member of `recorded` that is not `null` must equal the session's. A wrong one: the machine is deleted, and the start has ended before `ready`. Only then the command is started; only after the entry's own `ready` does the package send the job.
- **One `AbortController` for each machine**: its signal goes into every call but `make` and `remove`, and every end aborts it **before** the deletion. The vendor's package tries each failed request twice more by itself; only the signal stops that.
- **The job goes in** by `send`: with `files` all pieces of one frame as one `putFile` to `MACHINE.job` (the frame's prefix says when it is whole), with `stream` through `run.send`, in order. It settles when the host has taken it. A second job on a machine rejects and ends the machine.
- **The answer comes out**: `files`: `openFile` of `1`, `2`, ... in order, asked again after 100 ms while it is not there, each read as a stream; when the exit code is known, once more from the next number until one is missing. `stream`: `LineDecoder` on the text. Bytes go to the listener at once. **While paused** the runner goes on receiving into a buffer and counting, and gives it out after `resume`.
- **Its own size limit**: when the bytes received pass `MAX_ANSWER` (raw; as base64 a third more) it deletes the machine at once, paused or not, and the end is `memory`: the caller then gets the code it gets through `host.ts` for an answer over its size (`unpacked_too_large`; for a drawing `picture_too_large`). Nothing gathers a line, a file or a text whole: at most 200 MB more held than before.
- `onEnd` once, always, after the last `onData`, also when it is set late. When the entry ended by itself, everything it wrote is given out first.
- **Nothing of a tenant goes with it** (Q40.708): the runner knows only the region. The name, the command and the log hold nothing else; the frame holds what the package put into it. An error of the host is never passed on, logged or used as a `cause`: it can hold a request.

## Tests

Prefixes and least counts. Real programs where the answer matters, made ones and fake timers where only the time does. Each file ends with `left()` 0.
- `same:` 6 (document-runner-same.test.ts): **every** made-up document gives the same `ReadDocument` as through `nodeRunner`, by `files` and by `stream`; a drawing by `drawPage` and by `drawCuts` (with `hiddenText`); prints `KIMP60: <n> of <n>`.
- `bound:` 3: an object of `readingWith` fits TAS12's interface (a copy of it in the test, held by the type check), `read` and `drawPage` give what `readDocument` and `drawPage` give, and a runner that throws reaches the caller.
- `make:` 16: the request exactly; the guard, member by member; each wrong and each missing fact, and record and session that disagree on region, policy and time limit (three cases): deleted, 0 requests with the file, not ready; `na`, `ca` and an unknown region; without machines; another entry than `ENTRY`; `host.ts`, the canvas and pdf.js are not in the module graph.
- `answer:` 14: a PDF of 25 pages in both ways gives 25 fresh page clocks (made program, pages 4 s apart, fake timers or several calls); cut at page n keeps n; endless file, endless line, paused listener: ended at `MAX_ANSWER` with `memory` and at most 200 MB more held (measured in a process of its own), and the same `DocErrorCode` as through `host.ts`; a chunk twice; a second entry; characters that are not base64; numbers out of order.
- `quiet:` 5: with markers in the document, its file name, the tenant and the person: 0 of the last three in `given()`; 0 of all four in names, commands, log lines and errors, also with a host whose errors hold the request.

- **Slow machines.** A test that starts processes gets a limit of its own (70 s, as `SPAWN_TIMEOUT` in packages/intake-docs/test/host.test.ts) and reads with `limits: PATIENT` (test/attacks.ts: 60 s for both clocks), unless the clock itself is what it tests. At most **4 real readers at once** in a file; whatever needs more uses made programs.
## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write each file as soon as it is thought through; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port: lint and check together, then typecheck, then the test files; files that start reading processes one after another, because each already uses the 4 CPUs.
- This step's checks (never edit autobuild/plan.json): `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPURS07').checks)console.log(c.cmd||c)"`
- **The full verify comes last and once**, after the narrow checks pass: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpurs07-verify.log 2>&1 &`, then repeat `timeout 540 sh -c 'until tail -n 1 .tmp/timpurs07-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Only when the log ends with `exit 0` the report gets the line `Verify: exit 0`. A failing test of this track: repair the code and run it whole again. One elsewhere: run it alone; when it passes, run the whole again and name it under `Verify notes:`; when it fails alone, report `STATUS: BLOCKED`.
- Under `autobuild/` write only `autobuild/reports/TIMPURS07.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPUR`, one line each, starting `- TIMPURS07:`.
- A test with a time limit that fails is run once more alone: if it passes, its figure goes under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- **Time budget:** the whole track may add 120 s to `pnpm verify`, this step 24 s: the wall time of its new test files run alone (of an older file that grew, the difference). Where the start of a process is not what is tested, one process serves many jobs (packages/intake-docs/test/kept-runner.ts). The figure goes under `Seconds added:`. Where a target of this brief does not fit into it the target wins, and the report says so.
- Stop every process you started, by its own id. Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks.
- `Existing code:` in the report (rule 14): for each general piece, what the repository, the installed packages and npm already have, and why it was taken or not.

## Done when

- both files pass with the counts above; KIMP60 is 100 %, printed and in the report
- 0 requests with a file before the facts were compared
- .dependency-cruiser.cjs differs in that comment alone
- typecheck, lint and check pass; `Verify: exit 0` after a full verify
- the report has `Interface:`, `KIMP60:`, `For S07A:` (what is still simple about the ends), `Repairs:`, `Existing code:` and `For the chain session:` (`readingWith` for TAS12: its form, and that one registered object serves one region)

## Out of scope

- Ends under faults, the pool, retries of a deletion, the 200 jobs (S07A); the vendor (S10); registering a reader anywhere; two tenants at once (S08).
