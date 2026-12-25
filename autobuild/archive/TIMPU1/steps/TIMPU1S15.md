# TIMPU1S15 · The reading process ends by itself, its memory has a true bound, and what a taken-over one can reach

## Outcome

Two faults the chain session wants repaired and not left open (24 December 2026): a reading process in an endless loop stays when its caller is killed, and memory passes the 512 MB limit for a moment (591 MB measured). And one question answered by trying: what can code that
has taken over the reading process read and send out? The answer is written for the owner as it is, without softening. This is a security step.

## Read

- docs/design/part-40-documents.md: 10.1 ("Its own process"), D14; packages/intake-docs/src/process/host.ts, entry.ts, parent.ts, runner.ts, frames.ts; test/host.test.ts, process.test.ts, process-tasks.ts, imports.test.ts, node-runner.ts
- autobuild/reports/TIMPU1S14.md, TIMPU1S14.review.md, TIMPU1S12.md, TIMPU1S12.review.md; the entry of host.ts in tools/checks/egress-allow.json
- docs/OPEN_QUESTIONS.md: its head and one question of a list at its end as a model; 12.TIMP-9 and 12.TIMP-10 in docs/HUMAN_TODO.md; the end of autobuild/FINDINGS.md

## Owns

- packages/intake-docs/src/process/**, the comment of `ReaderRunner` in src/types.ts, test/** (cases); tools/checks/egress-allow.json (**only** the words of the reason of the host.ts entry); docs/DECISIONS.md, docs/OPEN_QUESTIONS.md, docs/HUMAN_TODO.md, docs/design/part-40-documents.md (10.1 and D14, only what is not true any more);
  autobuild/FINDINGS.md (one line)

## Interfaces

**1. The child ends when its caller ends, also in an endless loop.** Today the child ends itself when its input closes, but a loop never sees that, and only the caller counts the 5 s. Wanted: the child is gone soon after its caller is killed with SIGKILL, whatever its own JavaScript does, and the time limit is counted inside the child too, so that it ends even
if the caller stops looking. In JavaScript of the busy thread this cannot work; something beside that thread must watch. Ways to try, in this order, each with what it opens and costs in the report:
  a. the limit of `node:vm` (`timeout`), which Node counts in a thread of its own, around the reading of a page: does it reach what runs after an `await`, and native code?
  b. anything else Node 22 has for this without a thread, a second process or a new allowed file;
  c. a watching thread needs `--allow-worker` and names `node:worker_threads` in `src`. The guard of this step refuses it, and it would open something the runtime refuses today. Do **not** build it. If only this way works, measure it in a scratch file and put it into the report as a question under `For the chain session:`, with what it opens.
The host's side: fixed arguments, no shell string, no other program than `process.execPath`, no value of a document or tenant, as before. What cannot be made to hold is reported as it is, with the smallest case; it is not hidden and not called repaired.

**2. Memory.** Say what enforces the limit: `--max-old-space-size` bounds the JavaScript heap only, not native memory (buffers, the canvas); the look at `/proc/<pid>/status` every 25 ms ends a child after it passed. Then make the bound real as far as this machine allows, and measure it: for example the host ends the child at a lower mark than `maxMemory`, so that with what can be
taken between two looks it stays under; a shorter interval; a check inside the child before large allocations. Measure the peak (`VmHWM`) for at least: typed arrays filled in a loop, one large buffer, the largest picture the limits let through, a zip that unpacks to its limit. No document that is read today may end as `memory` by the change (the 60 documents, the attacks and the 1,000
damaged files keep their answers). If a true bound under `maxMemory` cannot be had, name the measured one in 10.1, D14, the comment of host.ts and the reason in egress-allow.json, and say that it is measured and not guaranteed. Never raise `maxMemory` or change `DOC_LIMITS`.

**3. What a taken-over child can reach.** Try each inside a child started by the shipped runner, with a test entry that plays the attacker, on made-up files and servers of the test only; print names and byte counts, **never the content of a real key or file of this machine**:
  - reading by path through the canvas (`Image.src`, `loadImage`, `registerFromPath`, `loadFontsFromDir`, a picture and a file that is none; does an error give back bytes or only "exists"?): a made-up `.env` file, a made-up picture and font outside the allowed folders, `/proc/<parent>/environ` of a parent that holds a made-up key, `/proc/<parent>/cmdline`,
    the socket file of the database (reach, not log in). Also writing by path over a file that exists
  - the same through every other native way found: `process.dlopen` of a file the canvas wrote, a symbolic link inside an allowed folder, open file descriptors taken over from the parent
  - sending out what was read: a made-up secret of 32 bytes by UDP and as a name in a DNS question, received by a UDP server of the test (for DNS a resolver set to 127.0.0.1). No packet leaves this machine
  Answer in the report, one line each: `Can it read a key of the server:`, `Can it read tenant data:`, `Can it send out what it read:`, each `yes`, `no` or `partly` with how, then what was tried and did not work. What is not known is called not known.
  What can be closed within "Owns" without a new allowed file is closed, with a test that failed before; the rest is stated as open by a test.

**4. The documents.**
  - docs/OPEN_QUESTIONS.md: one open question for the owner, `C40-1`, under a heading of its own at the end (`## Added 24 December 2026 (part 40, reading documents)`), in plain words (the chain session's ruling of 24 December 2026: this text corrects D12 and the closing report repeats it) a person without technical knowledge understands: he allowed the reader of documents on 22 December 2026 on a text that said the process has no rights, and that text said more than is true. What it can still do if a document takes it over
    (the answers of 3); what holds (no process or thread started, no environment and no keys handed to it, ended at 5 s and at the memory limit, as far as 1 and 2 hold); that no document tried did any of this, which proves nothing about others; what a real guarantee needs: the reader outside the server, on its own machine or user, with no keys and no network, and which of the points above that would remove, one by one (the chain session writes that design; do not write it here). The question: may `intake.documents` be switched on for customers with this? Default: it stays off.
    The counts in the head are corrected; row D12 does not come back and the `OWNER` line of docs/DECISIONS.md stays.
  - docs/HUMAN_TODO.md, after 12.TIMP-10: `12.TIMP-11 (**owner**)`, the same in two sentences: switching `intake.documents` on for any customer needs both 12.TIMP-10 passed and the owner's renewed yes to the true description; until then it stays off.
  - autobuild/FINDINGS.md: one line for track TIMPU: when the server may import `@erp/intake-docs`, the rule in `.dependency-cruiser.cjs` names the package's entries and not its folder, else `childRunner` of host.ts can be reached by a relative path (TIMPU1S14, review).
  - Nowhere stands that the process has "no network" or "no rights"; the guard refuses the first.

## Done when

- tests, through the shipped runner: a caller killed with SIGKILL whose child loops (gone by pid, or stated as the limit if 1 failed); the time limit counted inside the child with a caller that does not look; the memory peaks of 2 against the bound that is written down; every line of 3. A test that is to stand for a repair failed before it
- the test of TIMPU1S14 that asserts "the looping child stays" is turned into its opposite if 1 works; it is the only existing assertion this step may change
- it prints `Memory: limit <mb> MB, highest <mb> MB (<which case>)`
- the report has `Child ends with its caller:`, `Time limit inside the child:`, `Memory:`, the three answers of 3, `Checks changed:` (the diff of the reason, word for word), `For the chain session:`, `Design gaps:`, `Rule 14:`
- the commands of the gate note pass and the report has its lines, the full `pnpm verify` included

## Out of scope

- The hosted build, the server, any switch (TIMPU); `doors.ts` (not allowed); a second allow entry; another Node version; docs/ARCHITECTURE.md (S13).

## Do not change

Everything outside the paths of "Owns". No other check, test or limit is changed or loosened, for no reason; if the step cannot be done inside that, report it.

Exception, in every step: `packages/intake-docs/test/shapes.test.ts` lists exactly what the package's two entries export. A step whose brief
makes an entry export a new name adds that name to the list there (the list stays exact and complete; no other line of the file changes).

## Rules of this package

- `src/process/host.ts` is the only file of `src` that names `child_process`; none names a thread, a cluster or `getBuiltinModule`; no module name is
  put together, and nothing goes where a check does not look.
- `src` runs with plain `node` in the reading process: erasable TypeScript (no `enum`, `namespace`, parameter properties), `import type`,
  relative imports ending in `.ts`. It imports its own files and the packages of its `package.json`, never a workspace package;
  `packages/intake`, `packages/intake-files` and `packages/server/src/intake` belong to other tracks: never create, change or import them.
- Checks that bite: `egress-only` (no `fetch` call, `node:http(s)`, `node:net`, `node:module` in `src`); `no-crm-code` (deal, contact, company,
  companies are no identifier and no string in `src`); `no-eval` (the text of a call of eval stands in no file, tests and `.html`
  included: put such a fixture together from two strings).
- Bad input never throws out of a public function that returns a `DocResult`; `detail` and errors hold no text of the document.
- Every test file starts with `// @vitest-environment node` (`vitest.config.ts` stays as it is). No skip, only, todo or retry. A time limit
  of its own only for a test or hook that starts a reading process: `SPAWN_TIMEOUT` = 70_000, as docs/DECISIONS.md allows
  (`grep -n -A8 '^## Tests that start an entry' docs/DECISIONS.md`); it never hides a slow reader, whose limits of 10.1 stay. Never assert a wall-clock time in
  vitest: print it, the gate reads it. Fixtures of one test file go to one reading process (`readMany`), each read once.
- Time: all test files of the package together at most 100 s, hooks counted; what this step adds at most 8 s, everything side by side. Never fewer cases to save time. Measured by the gate with one worker (`--maxWorkers=1`), a step that needs more repairs the cause (small fixtures built once a file, no document read again unless the brief asks for it, no sleeping); the number does not move and no case is dropped or moved out of the package.
- Stop only processes you started, by process id, never by name (`pkill`, `killall`): other programs may run on this container.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S15: ...` at its end for each choice the brief left to you.

## Existing code first

The cases of test/host.test.ts and process-tasks.ts are the pattern; the measuring of `VmHWM` is in test/node-runner.ts or watch.ts. No package is needed. Rule 14 of the builder's rules applies to anything else. Report line `Rule 14:`.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S15
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S15
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S15          # last, after the report is written
    node tools/checks/selftest.mjs
    pnpm test tools/checks/test/script-sandbox tools/checks/test/egress-only
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

The full `pnpm verify` is not in the gate (1,150 to 1,570 s here, 1,000 s allowed). You run it once, last, when all else passes; read only
the tail of its log:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S15.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S15.json    # only after "exit 0"

Start no other verify while it runs, and change nothing but `docs/` and your report after it began. A later attempt needs a run of its own.
Report line: `Verify: exit 0 in <s> s`, never for a run with a red test: a test of this package is repaired; one of another package that this step
does not touch is run alone and noted, then the whole runs again. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
The reviewer has seen none of the work and first writes its own list of ways, before opening the builder's report. It answers by trying: does the child really end when its caller is killed, in a loop, in native code, while it waits; can the memory pass the bound that is written down; can a taken-over child
read or send more than the report says. It reads the diff of tools/checks line by line and holds every sentence of the owner's question against a test: nothing softer than what was seen, nothing claimed that was not tried. A finding is repaired with a test that failed before, or named.
The reviewer of this step **runs** the step's tests and tries to break them, tries attacks of its own that the builder did not list, follows each new or changed operation to all its callers, and lists in its report what it ran and what it read, with results. A review that ran nothing is no review.
