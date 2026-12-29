# TIMPU1S01B · The reading process: its entry, the parent's side, and a runner for tests

## Outcome

Everything that touches a document's bytes runs in a process of its own, which the caller's side ends when it takes too long or too much
memory. A 102 kB PDF holds an event loop for 8.7 s and a 14 kB Word file takes 2.6 GB (review, A3); here such a file costs one process and never
the server. The package holds the code that runs inside (the entry) and the code that watches from outside (the parent's side), written against the small
interface `ReaderRunner`; it ships nothing that starts a process, because two checks of this repository refuse that and the owner has not decided (TIMPU1S14). The
one runner that exists is test code.

## Read

- docs/design/part-40-documents.md: 10.1 ("Its own process", "Going on", limits), D14; docs/design/part-40-documents-review.md: A3, A4; autobuild/SPEC.md: "Corrections", 1 and 3
- packages/script-sandbox/src/local.ts; packages/intake-docs/src/types.ts (`ReaderRunner`), limits.ts, assets.ts
- docs/HOWTO.md, "Write a test that runs beside the whole suite" (`grep -n` it)

## Owns

- packages/intake-docs/src/process/entry.ts, frames.ts, protocol.ts, parent.ts; test/node-runner.ts, read-many.ts, process-tasks.ts, parent.test.ts, process.test.ts; docs/DECISIONS.md

## Interfaces

- `entry.ts`, the one file a runner starts. First of all, before any parser is loaded, it replaces `fetch`, `WebSocket` and `EventSource` on `globalThis` with functions that throw (not to be set again) and silences `console`, since standard
  output carries the answer. Then it takes jobs from standard input, one after another, until it closes: `{ task: 'read' | 'draw', input }`. Its table of tasks is filled by TIMPU1S04 and S09.
- `frames.ts`: length-prefixed frames, a JSON head and raw bytes behind it (no `node:v8`: the parent decodes nothing but JSON of a process that read hostile bytes). The size of a frame and of a whole answer is refused from the prefix, before it is kept or decoded: a frame 1 MB, except
  one that carries a file's or picture's bytes; the answer a constant you choose above 64 MB.
- `protocol.ts`: the answer is `part`s (lines, tables, notices, in pieces of a bounded number of cells, for formats without pages too), `page` when a page is finished (with the state to go on from), then `done` or `failed` with a `DocErrorCode`. The parent checks the shape of what it takes.
  Measured: a harmless text table of 5,000,000 characters is 333,334 rows of 4 cells; sent at once it held the parent for 1,179 ms at 441 MB. So the parent lets its event loop run between frames, and a document has at most `MAX_CELLS` cells (a constant, 500,000 unless you find a better one; the rest is
  left out with `text_cut`): a `Design gaps:` line, since 10.1 has no such limit.
- `parent.ts`: `openReader(runner, limits)` with `run(job, signal)` and `close()`. The public functions open one, run one job and close it: one document's data never meets another's. It holds, without a process of its own to know:
  - the clocks: a page's starts when the entry has said it is ready and again at each `page`; opening a document counts as a page. `kill()` at `maxPageMs`, `maxMs`, `signal`, a frame or answer over its size. The clock is `setTimeout`, so that fake timers work;
  - PDF: a page ended for time or memory, or that crashed the process, is `empty` with `page_unread`, and a new process goes on after it. The count of such pages is a **field of the state and of `resume`**: at the default limits two of them use up a call's 12 s, so without it the rule "three, then `time`" would never fire and a PDF of 500 slow pages
    would cost 250 calls. `maxMs` reached: the pages read, with `resume`; none read: `time`. Ended while opening: `time`;
  - other formats: `time`, or `unpacked_too_large` for memory; a crash for no memory reason is `corrupt`. `signal`: `time`, whatever was read. A runner that throws in `start` is the caller's fault: its error goes through;
  - joining: parts of a table are joined by `number` and `continues` into one `FoundTable`, equal notices of a page into one with the sum of `count`.
- What a runner must do stands in the comment of `ReaderRunner`: reads only the package and its dependencies, no writing, no processes or workers, an empty environment, no code from strings, a heap limit under `maxMemory`, ended with reason `memory` at `maxMemory` of resident memory, no process left when the caller ends.
- `test/node-runner.ts`: `nodeRunner(options?: { flags?: string[]; entry?: URL })`, never exported from `src/testing` (other packages import that). Checked here, Node 22.24.0: `--permission --allow-addons --disallow-code-generation-from-strings --max-old-space-size=384 --no-warnings`, `env: {}`; ready after 80 to 100 ms;
  reads and draws a PDF in 400 ms; 25 MB through standard input and all eight packages load in 450 ms. `--allow-fs-read` for the package's folder and, for each package of the **transitive** closure of its dependencies (27 today, found by walking `package.json` files; direct ones alone fail with `ERR_ACCESS_DENIED`), the
  `node_modules` folder of the real path that holds it (`.pnpm/<name>/node_modules`): that loads all eight, the canvas's binary included, and refuses `.env.test`. The heap limit does not count typed arrays: read `/proc/<pid>/statm` every 25 ms; without `/proc` only the heap limit holds (a line in docs/DECISIONS.md).
- `test/read-many.ts`: `readMany(inputs, options?)` for later steps' tests: one process reads several documents one after another through `openReader` (a new one after a kill), so 30 cases cost one start.

## Done when

- `parent.test.ts`, with a made-up runner and fake timers, no process: every rule of `parent.ts` above, one case each; the count of ended pages over several calls at the **default** limits; frames cut at every byte, too long, not JSON, of a wrong shape, after the end; parts joined; 1,000,000 cells offered
- `process.test.ts`, with `node-runner.ts` and tasks written for it: an endless loop, typed arrays and heap past a small `maxMemory`, a crash; writing, reading `/etc/passwd` and `.env.test`, starting a process or worker, code from a string, `fetch`: each refused; the environment empty; no process left at the end (by pid)
- in it, inside the process: a one-page PDF opened with `pdfjs-dist` and drawn with the canvas, a Word file parsed with `officeparser`
- it prints `Speed start: <ms> ms`; `node tools/test/under-load.mjs --runs 20 --file <file> --name <its slowest test>` passes, its last line in the report as `under-load: ...`
- `Design gaps:` is in the report, at least with `MAX_CELLS` and with `node:net`, which Node's permission model does not refuse and the entry cannot
- the commands of the gate note pass and the report has its lines, the full `pnpm verify` included

## Out of scope

- Readers and `readDocument` (TIMPU1S04); a runner for production (TIMPU1S14, waiting for the owner); the hosted build (TIMPU).

## Do not change

Everything outside the paths of "Owns", above all `tools/checks/**`.

Exception, in every step: `packages/intake-docs/test/shapes.test.ts` lists exactly what the package's two entries export. A step whose brief
makes an entry export a new name adds that name to the list there (the list stays exact and complete; no other line of the file changes).

## Rules of this package

- **Nothing the package ships starts a process** (decision of the chain session, 21 December 2026): no file of `src` names
  `child_process`, a thread or a cluster, and nothing goes where a check does not look. Readers run inside the entry of TIMPU1S01B;
  tests start it with `test/node-runner.ts`. `tools/checks/**` stays as it is.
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
- Time: all test files of the package together at most 100 s, hooks counted; `parent.test.ts` at most 2 s, `process.test.ts` at most 8 s (several processes side by side). Never fewer cases to save time.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S01B: ...` at its end for each choice the brief left to you.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Existing code first

The pattern of the runner is packages/script-sandbox/src/local.ts (this repository's own code; no package may import it, so carry over what fits). Node's `child_process` and permission model do the rest; no pool or worker package. Rule 14 of the builder's rules applies to anything else that is not specific to this product; `THIRD_PARTY.md` is yours for a row. Report line `Rule 14:`.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S01B
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S01B
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S01B          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

The full `pnpm verify` is not in the gate (1,150 to 1,570 s here, 1,000 s allowed). You run it once, last, when all else passes; read only
the tail of its log:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S01B.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S01B.json    # only after "exit 0"

Start no other verify while it runs, and change nothing but `docs/` and your report after it began. A later attempt needs a run of its own.
Report line: `Verify: exit 0 in <s> s`, never for a run with a red test: a test of this package is repaired; one of another package that this step
does not touch is run alone and noted, then the whole runs again. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
