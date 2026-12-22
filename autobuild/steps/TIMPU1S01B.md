# TIMPU1S01B · The reader's own process

## Outcome

Every document is read and drawn in a child process of Node that the parent kills when it takes too long or too much memory, that
cannot write, start anything or see the environment. A 102 kB PDF holds an event loop for 8.7 s and a 14 kB Word file takes 2.6 GB (review, A3):
with this step in place before the first reader, such a file costs one child and never the server.

## Before you start

`tools/checks/script-sandbox.mjs` lets one file only, `packages/script-sandbox/src/local.ts`, import `child_process` in production code, and
`tools/checks/egress-only.mjs` refuses it outside `tools/checks/egress-allow.json`. The chain session decides whether `packages/intake-docs/src/process/host.ts`
is added to both, and makes that change itself, with its line in docs/DECISIONS.md. Look first: if either file does not name
`packages/intake-docs/src/process/host.ts`, change nothing, look for no way round (no other module that starts processes, no built-up module name, no
file outside `src`), and report `STATUS: BLOCKED` with this paragraph.

## Read

- docs/design/part-40-documents.md: 10.1 ("Its own process", limits), D14; docs/design/part-40-documents-review.md: A3; autobuild/SPEC.md: "Corrections", 1
- packages/script-sandbox/src/local.ts; packages/intake-docs/src/types.ts, limits.ts, assets.ts

## Owns

- packages/intake-docs/src/process/host.ts, child.ts, protocol.ts; test/process.test.ts, test/process-tasks.ts; docs/DECISIONS.md

## Interfaces

Checked in this container (Node 22.24.0): a child started with `--permission --allow-fs-read=<repository> --allow-addons --disallow-code-generation-from-strings
--max-old-space-size=384 --no-warnings child.ts`, `env: {}`, `stdio` with `ipc` and `serialization: 'advanced'` is ready after 80 to 100 ms, gets the bytes as a `Uint8Array`, reads and draws a PDF
in 400 ms, loads `officeparser` in 150 ms, about 175 MB resident; writing, reading outside, starting a process and a worker are refused with `ERR_ACCESS_DENIED`. Without `--allow-addons` the canvas does not load.
The heap limit does not count typed arrays: a child filling them was at 558 MB when the parent, reading `/proc/<pid>/statm` every 25 ms, killed it.

- `protocol.ts`: a job is `{ task: 'read' | 'draw'; input }`; the child sends `ready`, then `page` for each finished page (its part of the result and the state to go on from), then `done` or `failed` with a `DocErrorCode`.
  Never a text of the document in an error.
- `host.ts`: `runInChild(job, limits, signal, options?)`. It adds up the pages as they come, so that a killed child loses only the page it was at. The clock of a page starts at `ready` and
  again at each `page`; opening a PDF counts as a page's time. Killed with `SIGKILL` at `maxPageMs`, `maxMs`, `maxMemory` or `signal`, and at an answer over a fixed size.
- PDF: a page killed for time or memory, or that made the child crash, becomes `empty` with `page_unread`, and a new child goes on after it from the last state; the third such page ends the document with `time`. `maxMs`
  reached: the pages read, with `resume`; none read: `time`. Killed while opening: `time`. Other formats: `time`, or `unpacked_too_large` for memory; a crash without memory as its cause is `corrupt`. `signal`: `time`, whatever was read.
- Folders the child may read: the package and what `import.meta.resolve` finds for its dependencies (real paths, `pnpm` links them), nothing else; `--permission`, or `--experimental-permission` for an older Node, as `local.ts` does it.
  Where `/proc` is missing only the heap limit holds: a line in docs/DECISIONS.md. The child's entry is a file of its own with a URL from `import.meta.url`, so that TIMPU can name a built one (`options.entry`); in tests it names `process-tasks.ts`, and
  `options.nodeFlags` adds flags, as in `local.ts`. Neither is exported from `src/index.ts`.
- The parent copies the bytes at most once, never parses anything of the document, and leaves no child, timer or listener behind, also when the caller's process ends (the child ends when its channel closes).

## Done when

- `process.test.ts`, with tasks written for it: an endless loop is gone within 500 ms after the page limit; typed arrays and heap past `maxMemory` (small limits); pages, then a loop, then pages again; three such pages; `maxMs` in the middle; an aborted signal before and during; a crash; a huge
  answer; a child that writes, reads `/etc/passwd`, starts a process, a worker or code from a string: each refused; the child's environment is empty; five side by side
- during each of these a 20 ms timer of the parent is never late by more than 1 s, and no child is left after the file (looked up by pid)
- a one-page PDF is opened with `pdfjs-dist`, drawn with `@napi-rs/canvas` and a Word file parsed with `officeparser` inside the child
- the start time of a child is printed as `Speed process: <ms> ms`
- the full `pnpm verify` was run and its line is in the report (gate note); `Rule 14:` is in the report

## Out of scope

- Readers and `readDocument` (TIMPU1S04); a pool of children kept between documents (one document's data must not meet another's); the hosted build (TIMPU).

## Do not change

Everything outside the paths of "Owns", above all `tools/checks/**`: the two checks that refuse new processes are not this step's to change.

## Rules of this package

- Node only; the child process of TIMPU1S01B loads the source with plain `node`, so erasable TypeScript: no `enum`, `namespace` or
  parameter properties; `import type`; relative imports end in `.ts`. `src/index.ts` exports by name.
- `src` imports its own files and the packages of `packages/intake-docs/package.json`; no workspace package.
  `packages/intake`, `packages/intake-files` and `packages/server/src/intake` belong to tracks running now:
  never create, change or import them.
- `src` holds no `fetch`, `node:module`, `node:http(s)`, `node:net` or `node:worker_threads`, and
  `node:child_process` in `src/process/host.ts` only (checks `egress-only`, `script-sandbox`); the words deal, contact, company, companies are no identifier and no string in `src`
  (check `no-crm-code`); the text of a call of eval stands in no file of the package, tests and `.html`
  included (check `no-eval`: put such a fixture together from two strings).
- Bad input never throws out of a public function that returns a `DocResult`. `detail` and every error
  message hold no text of the document.
- Every test file starts with the line `// @vitest-environment node` (so `vitest.config.ts` stays as it is).
  No skip, only, todo, retry or own time limit. Each test takes under 2 s alone (the limit is 5 s, and
  verify loads the machine). Time budget: all test files of the package together at most 75 s, the 1,000
  damaged files of TIMPU1S11 at most 35 s of them; `process.test.ts` at most 8 s (start several children side by side). Never fewer cases to save time:
  read a document once per file, not once per test; take small documents.
- `docs/DECISIONS.md`: a line `- TIMPU1S01B: ...` for each choice the brief left to you, at the end of the
  section `## Final build, track TIMPU1`.
- Shared files get added lines only, and only those a brief names. If more than that seems needed, stop,
  do the rest, and report it.

## Existing code first (builder rule 14 of autobuild/RULES.md)

The pattern is packages/script-sandbox/src/local.ts (this repository's own code; no package may import it, so carry over what fits). Node's `child_process` and permission model do the rest; no pool or worker package. If you find a fitting piece this brief does not name (installed package first, then the npm
registry, then GitHub; MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL over its whole
dependency tree; nothing from n8n or the projects `CLAUDE.md` names), use it. A copied file or function
gets its row in `THIRD_PARTY.md` (in every step you may add one) and keeps its notice. The report has a line `Rule 14:`: what was
searched, what was used.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs this step's checks in autobuild/plan.json (read them; run each with `sh -c` from the
repository root before you report), among them `node tools/verify.mjs --only typecheck`, `--only lint` and
`--only check`. It does not run the full `pnpm verify`: that passes the 1,000 s limit on time alone on this
4-CPU container (1,150 to 1,570 s). You run it once, last, when all else passes:
`pg_ctlcluster 16 main start`, then `pnpm verify` in the background to its end; then
`cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S01B.json`. The report states its true exit code in one of
exactly two forms, on a line of its own:

- `Verify: exit 0 in <s> s`
- `Verify: exit 1 in <s> s, only packages/server/test/limits/import-start.test.ts failed (main, pull request 103)`,
  with vitest's output of that file below it. This test is red on `main` on a fresh database (404
  NOT_FOUND) and pull request 103 repairs it. Do not repair, change or skip it, and do not start the
  run or the step again because of it. The gate accepts this form only when no other file failed.

Any other red run is not done: repair a test of this package; for a test of another package this step does
not touch, run that file alone, note it, and run the whole once more. Never write an exit code the run did
not have. Leave no process running. The reviewer runs the plan's checks, and the full `pnpm verify` again
only when the review changed a file under `packages/intake-docs/src` (same two forms).
