# TIMPURS06 · `Machines` and the stand-in

## Outcome

The server's side knows a machine only by a small interface, and a stand-in for tests implements it with the real program of the image folder and every fault a host can show. (Q40.710)

## Read

- autobuild/SPEC.md "Decided here" 1 and 6, Q40.704, Q40.706, Q40.710, and the row "Retries" of the vendor's table
- packages/intake-docs/src/process/machine.ts, tools/make-image.mjs, test/{image.test,machine-runner,node-runner}.ts
- packages/server/src/adapters/hosting.ts lines 1 to 80 (how an adapter is written here), packages/server/test/intake/documents/visible.test.ts lines 1 to 20 (a server test that uses a helper of the package's tests)

## Owns

- packages/server/src/adapters/document-reader.ts (new: the interface and the request only; the runner is S07)
- packages/server/test/adapters/machines/** (new: `stand-in.ts` and its helpers), packages/server/test/adapters/document-machines-stand-in.test.ts (new)
- packages/server/tsconfig.json (`include` only: `test/adapters/machines` and `test/adapters/document-*.test.ts` more, so that typecheck covers the stand-in and the runner's tests)
- vitest.config.ts: only new entries at the end of `ALONE_FILES`, only for document-machines-stand-in.test.ts, and only when measured near its time limit even alone, or failing beside the whole suite (the rule above that list). The entry holds the figures, and docs/DECISIONS.md the reason. Such a file still runs in every full run, after the others.
- docs/DECISIONS.md (your lines)

## Do not change

- Not yours, whatever you find there: `packages/intake/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`, the designs, and everything under `autobuild/` but your report. No migration, online step, procedure, job, screen or feature key. `intake.documents` stays off, and nothing in a running server calls the runner.
- **Nothing is ever added to `tools/checks/script-sandbox.mjs`** or to `tools/checks/egress-allow.json`, except what this brief names. A check that refuses your code is right: change the code.
- A test, check or limit is never weakened, skipped, retried or special-cased to get a pass. An older case may change only where this brief names it; list each under `Tests corrected:` with the reason.
- No key, account, paid machine, deployment or live call; no test calls a vendor.
- **Repairs in the package:** a fault you find in what TIMPURS04 and TIMPURS05 made may be repaired here: packages/intake-docs/src/process/{entry,flags,lines,clock,reads,machine,machine-reads,place}.ts and tools/make-image.mjs, each under `Repairs:` with the case that found it (else `Repairs: none`). Cases may be added to test/{machine-entry,machine-doors,lines,image}.test.ts, none changed; then `pnpm test packages/intake-docs/` must pass. Anything else there is reported, not repaired.

## Interfaces

In `document-reader.ts`, types only, no code that calls anything:

```ts
/** What every call to make a machine carries, and nothing besides. */
export interface MachineRequest {
  readonly name: string; readonly region: string; readonly failoverRegions: readonly string[];
  readonly networkPolicy: 'deny-all'; readonly persistent: boolean; readonly vcpus: number;
  readonly timeoutMs: number; readonly ports: readonly number[];
}
/** What the host says of the machine it made. `null`: it did not say; never a default in its place. */
export interface MachineFacts {
  readonly region: string | null; readonly networkPolicy: string | null; readonly timeoutMs: number | null;
  readonly ports: number | null; readonly persistent: boolean | null; readonly failoverRegions: readonly string[] | null;
  readonly fromSnapshot: boolean | null; readonly drives: number | null;
  /** The same three as the machine's record says them. `null`: it does not say; another value than above is a fault. */
  readonly recorded: { readonly region: string | null; readonly networkPolicy: string | null; readonly timeoutMs: number | null };
}
export interface Machines {
  /** Settles when the host has answered; it cannot be called off. */
  make(request: MachineRequest): Promise<Machine>;
  /** By its name; also one whose making was never answered. Rejects when it did not work. */
  remove(name: string): Promise<'deleted' | 'not found'>;
}
export interface Machine {
  readonly facts: MachineFacts;
  // Each `signal` calls the work off: the promise rejects, the output ends, and nothing is asked of the host again.
  start(command: { cmd: string; args: readonly string[]; input: boolean }, signal: AbortSignal): Promise<MachineRun>;
  putFile(path: string, bytes: Uint8Array, signal: AbortSignal): Promise<void>;
  /** Null when there is no such file. The bytes as they arrive. */
  openFile(path: string, signal: AbortSignal): Promise<AsyncIterable<Uint8Array> | null>;
}
export interface MachineRun {
  send(bytes: Uint8Array, signal: AbortSignal): Promise<void>;
  /** Standard output as text, as it arrives. */
  output(signal: AbortSignal): AsyncIterable<string>;
  /** The exit code; 128 and the signal's number for one ended by a signal. */
  ended(signal: AbortSignal): Promise<number>;
}
```

**Where each fact comes from** (write it at each member; the host answers a creation with the machine's record `sandbox`, the run `session` that is really there, and `routes`): region, network policy, time limit and source snapshot from the **session**; persistence, failover, the snapshot it is kept in and drives from the **record**; ports from `routes`; `recorded` from the record. `fromSnapshot` is true when either names a snapshot.

The image is the binding's own setting, so it is not in the request. Change the interface where building shows that it does not hold, and say why.

- **`standInMachines(options)`**: `Machines` on this computer. The image folder is made once for a test file (`makeImage`). Each machine is a folder of its own with `job` and `answers`; its paths take the place of `/job/in`, `/answers`, `/reader` and `/usr/local/bin/node` in the command it is given, and everything else of the command runs as given, `/bin/sh` included. A machine is a group of processes that `remove` ends whole; its folder goes with it. Its own time limit (`timeoutMs`) ends it as the host would.
- **It keeps every call**: name, arguments, bytes, time, machine, so that a test can ask what it was given, how many machines are left (`left()`), and whether anything was called after the end. `given()` gives everything in it as one text, bytes also decoded, for searches for markers.
- **Its faults**, each by a switch for the nth machine: late in making, in ready, in each file; silent (never answers a call; never says anything); double (starts the entry twice, gives a chunk twice); wrong or missing region, policy, time limit, ports, persistence, failover, snapshot, drives; record and session that disagree on region, policy or time limit; a failed call tried again (three times, after 400 and 800 ms, as the vendor's package does for every request) until its signal calls it off; out of memory by Node's own end (134) and by the system's (137); a crash (1); `remove` that fails once, twice, always, hangs, or says "not found" the first time; made only after the call for it was given up; `make` that rejects although the machine is there; `start` that rejects although it was done; an upload that takes n ms or stops half way with an error; `openFile` that never ends; output without a line end, never ending; another program in place of the entry (for S08).
- `close()` ends everything and says which machines were left; a test file that forgets it fails.
- It lives under `test/` only: no file under any `src/` imports it.

## Tests

`stand-in:` at least 18, on the stand-in itself: one document in each way by hand (make, start, read `ready`, send, read to the end, exit code 0); each fault does what its name says; `left()` after `remove`, after a failed `remove`, after the time limit; 10 machines at once with made programs share nothing (a marker of each is in no other); a signal in the middle of `putFile`, `send`, `openFile`, `output` and `ended`: rejected or ended, and no further request is counted; `given()` holds the bytes that went in; no process and no folder is left after `close`; a search of every `src/` of the repository finds no file that names the stand-in.

make-image.mjs is taken by `import` under `// @ts-expect-error plain Node script without declarations`.
- **Slow machines.** A test that starts processes gets a limit of its own (70 s, as `SPAWN_TIMEOUT` in packages/intake-docs/test/host.test.ts) and reads with `limits: PATIENT` (test/attacks.ts: 60 s for both clocks), unless the clock itself is what it tests. At most **4 real readers at once** in a file; whatever needs more uses made programs.
## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write each file as soon as it is thought through; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port: lint and check together, then typecheck, then the test files; files that start reading processes one after another, because each already uses the 4 CPUs.
- This step's checks (never edit autobuild/plan.json): `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPURS06').checks)console.log(c.cmd||c)"`
- **The full verify comes last and once**, after the narrow checks pass: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpurs06-verify.log 2>&1 &`, then repeat `timeout 540 sh -c 'until tail -n 1 .tmp/timpurs06-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Only when the log ends with `exit 0` the report gets the line `Verify: exit 0`. A failing test of this track: repair the code and run it whole again. One elsewhere: run it alone; when it passes, run the whole again and name it under `Verify notes:`; when it fails alone, report `STATUS: BLOCKED`.
- Under `autobuild/` write only `autobuild/reports/TIMPURS06.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPUR`, one line each, starting `- TIMPURS06:`.
- A test with a time limit that fails is run once more alone: if it passes, its figure goes under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- **Time budget:** the whole track may add 120 s to `pnpm verify`, this step 5 s: the wall time of its new test files run alone (of an older file that grew, the difference). Where the start of a process is not what is tested, one process serves many jobs (packages/intake-docs/test/kept-runner.ts). The figure goes under `Seconds added:`. Where a target of this brief does not fit into it the target wins, and the report says so.
- Stop every process you started, by its own id. Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks.

## Done when

- `stand-in:` passes with the count above
- after the file no process and no folder of it is left (a case)
- typecheck (which now covers the stand-in), lint and check pass; `Verify: exit 0` after a full verify
- the report has `Interface:` (the types as built), `Faults:` (each with its switch), `Repairs:` and `Existing code:`

## Out of scope

- The rules of the runner (S07, S07A), the vendor (TIMPURS10, which waits).
