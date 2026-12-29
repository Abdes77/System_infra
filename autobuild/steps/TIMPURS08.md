# TIMPURS08 · Two tenants and a reader that lies

## Outcome

Proof that a document of tenant A, or a reader that A's document has taken over, changes nothing of tenant B: 0 markers cross in 200 jobs. (Q40.707)

## Read

- autobuild/SPEC.md Q40.705, Q40.707; docs/design/part-40.md 15.3 to 15.5
- packages/server/src/adapters/document-reader.ts, packages/server/test/adapters/machines/**, autobuild/reports/TIMPURS06.md, TIMPURS07.md and TIMPURS07A.md
- packages/intake-docs/src/process/{protocol,frames}.ts

## Owns

- packages/server/test/adapters/document-reader-tenants.test.ts, packages/server/test/adapters/machines/liar.ts (new), machines/** (a fault that is missing)
- packages/server/src/adapters/document-reader*.ts and packages/intake-docs/src/process/{parent,protocol}.ts: only to repair what a case here finds, each repair named
- vitest.config.ts: only new entries at the end of `ALONE_FILES`, only for document-reader-tenants.test.ts, and only when measured near its time limit even alone, or failing beside the whole suite (the rule above that list). The entry holds the figures, and docs/DECISIONS.md the reason. Such a file still runs in every full run, after the others.
- docs/DECISIONS.md (your lines)

## Do not change

- Not yours, whatever you find there: `packages/intake/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`, the designs, and everything under `autobuild/` but your report. No migration, online step, procedure, job, screen or feature key. `intake.documents` stays off, and nothing in a running server calls the runner.
- **Nothing is ever added to `tools/checks/script-sandbox.mjs`** or to `tools/checks/egress-allow.json`, except what this brief names. A check that refuses your code is right: change the code.
- A test, check or limit is never weakened, skipped, retried or special-cased to get a pass. An older case may change only where this brief names it; list each under `Tests corrected:` with the reason.
- No key, account, paid machine, deployment or live call; no test calls a vendor.
- **Repairs in the package:** a fault you find in what TIMPURS04 and TIMPURS05 made may be repaired here: packages/intake-docs/src/process/{entry,flags,lines,clock,reads,machine,machine-reads,place}.ts and tools/make-image.mjs, each under `Repairs:` with the case that found it (else `Repairs: none`). Cases may be added to test/{machine-entry,machine-doors,lines,image}.test.ts, none changed; then `pnpm test packages/intake-docs/` must pass. Besides these only `parent.ts` and `protocol.ts` (under Owns); anything else there is reported, not repaired.

## What is tried

- **200 jobs with the real entry**, one half for A, one for B, 4 at the same time, order and faults by a seed that the test prints (`READER_TEST_SEED`, or a fixed one when it is empty): text, HTML, Word, e-mail with an attachment, PDF of several pages, a drawing by `drawCuts`; both ways of answering. Each document is made in the test, small, and carries the markers of its tenant and of its job in its text, a cell, an attachment's name and bytes, and (a PDF) its title. In between: a crash, a page ended for time that goes on in a new machine, memory (134), a delete that fails once, a call ended by its signal, a machine made late, a host error (`lost`, tried again). The pool of 10 and the refused 11th job of the other tenant are cases of their own with made programs.
- **The reader that lies** (`liar.ts`, started in place of the entry; it knows the frames): it names another job, tenant, page or machine in extra members of its messages; answers twice; answers before it got the job; answers late, after `done` and after the end; sends too much; sends the bytes of another job's answer it was given by the test; writes numbered files out of order or twice; puts markers of the other tenant into every text field; gives the pictures of another page; gives a `resume` of another document; prints on standard error; ends with exit codes 0 to 3, 134 and 137.
- **What is compared.** For every job: the result, its rows, attachments, notices and `resume`; the error with message, stack and cause; every line of the console during the run. A marker of B (or of another job) in anything of A counts, and the reverse. What a liar for A puts into **A's own** answer is not a crossing (part 15.4: wrong text cannot be prevented) but must stay in that one job. Honest jobs beside a liar give exactly the result they give alone.
- **What a machine was given**: each got one job, of one tenant (`given()` by machine); no machine got a second file; the pages after a restart are of the same job.
- `resume`: that of A's document given with B's document gives no text of A.

## Tests

`tenants:` at least 15. The 200 jobs run in four parts of 50 (each with a time limit of 120 s of its own; `PATIENT` clocks but where a page is meant to end for time), and the cases look at what was kept; the liar's cases are one each. It prints `KIMP63: <crossed> crossed in <jobs> jobs, <liars> with a lying reader, seed <n>`. One case proves that the search finds a crossing: two answers swapped on purpose are found.

- **Slow machines.** A test that starts processes gets a limit of its own (70 s, as `SPAWN_TIMEOUT` in packages/intake-docs/test/host.test.ts) and reads with `limits: PATIENT` (test/attacks.ts: 60 s for both clocks), unless the clock itself is what it tests. At most **4 real readers at once** in a file; whatever needs more uses made programs.
## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write each file as soon as it is thought through; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port: lint and check together, then typecheck, then the test files; files that start reading processes one after another, because each already uses the 4 CPUs.
- This step's checks (never edit autobuild/plan.json): `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPURS08').checks)console.log(c.cmd||c)"`
- **The full verify comes last and once**, after the narrow checks pass: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpurs08-verify.log 2>&1 &`, then repeat `timeout 540 sh -c 'until tail -n 1 .tmp/timpurs08-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Only when the log ends with `exit 0` the report gets the line `Verify: exit 0`. A failing test of this track: repair the code and run it whole again. One elsewhere: run it alone; when it passes, run the whole again and name it under `Verify notes:`; when it fails alone, report `STATUS: BLOCKED`.
- Under `autobuild/` write only `autobuild/reports/TIMPURS08.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPUR`, one line each, starting `- TIMPURS08:`.
- A test with a time limit that fails is run once more alone: if it passes, its figure goes under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- **Time budget:** the whole track may add 120 s to `pnpm verify`, this step 22 s: the wall time of its new test files run alone (of an older file that grew, the difference). Where the start of a process is not what is tested, one process serves many jobs (packages/intake-docs/test/kept-runner.ts). The figure goes under `Seconds added:`. Where a target of this brief does not fit into it the target wins, and the report says so.
- Stop every process you started, by its own id. Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks.

## Done when

- `tenants:` passes with the count above, 0 crossed in at least 200 jobs, of which at least 60 with a fault and 40 with a liar
- 0 machines left at the end, but those whose deleting was made to fail
- each repair of product code is under `Repairs:` with the case that found it (or `Repairs: none`)
- typecheck, lint and check pass; `Verify: exit 0` after a full verify
- the report has `KIMP63:`, `Repairs:` and `Not provable here:` (the host's own separation of machines, tried only by the live trial, point 11)

## Out of scope

- The database, rows of an import (TIMPU), the real host.
