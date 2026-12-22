# TIMPU1S12 · Harden: an independent look, as the sender of a hostile document

## Outcome

Someone who did not build it has tried to break `@erp/intake-docs`, and what they found is repaired, each with a test. You are that
person: you have not seen the work. Form your own list of attacks from the design and the code **before** you open any report of an earlier step
(autobuild/reports/**, their reviews) or the track's lines in docs/DECISIONS.md; use those afterwards, to see what was known.
Fable was to do this; it runs on Opus (autobuild/FABLE_OWED.md).

## Read

- docs/design/part-40-documents.md: D2, D8, D14, section 5, 10.1; docs/design/part-40-documents-review.md: A3, A4, B3; autobuild/SPEC.md: all requirements, "Corrections", "Independent review"
- packages/intake-docs/src/**, then test/**; the options of the four parsers as installed (`node_modules/officeparser`, `pdfjs-dist`, `postal-mime`, `htmlparser2`)

## Owns

- packages/intake-docs/src/** and test/** (repairs and cases), docs/DECISIONS.md, THIRD_PARTY.md (only a missing or wrong row)

## Interfaces

Three questions, each answered by trying, not by reading alone. Write small files and run them against the package in `.tmp/` or a test:

1. Can a document **stop or slow** the process? Time and memory of every loop whose length the document sets: spans, columns, style chains, nested forms, glyphs, regular expressions on long input (look at each one), the search for columns and tables (quadratic in runs?), the notices, attachments' names; a promise that is never settled; an unhandled rejection; a child that outlives its caller, floods its channel, forges a message (a page's part is data from a process that read hostile bytes: is it checked?), or is left when the parent throws; many documents at once; a forged `resume`.
2. Can it make the package **fetch, run, open or write** something? External relations and entities, `src` given as a string to the canvas, fonts and character maps by a name from the document, WebAssembly and worker paths, `@font-face`, attachments' names as paths, temporary files, environment; what the child may still do under its flags (network is not covered by Node's permission model; a native addon is allowed).
3. Can it get text a person **cannot see** into a line, a table, a `detail` or an attachment's name, or hide visible text so that data is lost in silence? Beyond the forms D8 lists: white through a colour space, a pattern or a blend; a clip path that shows nothing; a layer switched off; an `ActualText` or `ToUnicode` that says something else than the glyphs drawn (what a person sees is the glyphs: find out what is given, and
   write it down as a limit if it cannot be told); zero-width and direction-changing characters (U+200B, U+202E, tag characters U+E0000 to E007F) inside values; Word: `w:vanish` through every way, text boxes, `altChunk`, ruby, fields; HTML: `<style>`, `<details>`, `<noscript>`, `aria-hidden`, off-screen position, same colour as the background; e-mail: the plain body saying something else than the HTML one, preheader text.

Also check: places after hidden text was taken out; that every notice counts what it says; that shared files and the dependency rules are as TIMPU1S01's brief wants them; that every copied function has its row and notice.

Weigh a finding: high (stops the process, runs or fetches, hidden text in a table), medium, low. Repair every high and medium one, and the low ones that take a few lines; each repair has a case that failed before it. A form that no reader can tell is a written limit in docs/DECISIONS.md, with what the caller should know. Findings of the design itself go under
`Design gaps:` in the report, not into the design.

## Done when

- the report has the list of attacks made before reading any report, each with what was tried and its result; the findings by weight, each repaired with the name of its case or written as a limit
- no high or medium finding is open
- `pnpm test packages/intake-docs` passes with the KIMP31 and KIMP32 lines at target; all files together in at most 75 s
- the full `pnpm verify` was run and its line is in the report (gate note)

## Out of scope

- The server, the job host, tenants and rights (TIMPU's own review); new features; the documents (TIMPU1S13).

## The made-up documents

`packages/intake-docs/documents/**`, `tools/make-documents.mjs` and `src/testing/**` say what is right.
Make the code satisfy them. Change one only when the document itself, looked at, shows that the expected
result is wrong; then change its data or the script and run the script again, never the expected file by hand, and write a
line `Expected changed: <id>, <what>, <why>` in the report (the gate asks for it). The reviewer checks each.

## Do not change

Everything outside the paths of "Owns". No repair makes a rule of the design weaker or takes a case away.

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
  damaged files of TIMPU1S11 at most 35 s of them; what this step adds at most 3 s. Never fewer cases to save time:
  read a document once per file, not once per test; take small documents.
- `docs/DECISIONS.md`: a line `- TIMPU1S12: ...` for each choice the brief left to you, at the end of the
  section `## Final build, track TIMPU1`.
- Shared files get added lines only, and only those a brief names. If more than that seems needed, stop,
  do the rest, and report it.

## Existing code first (builder rule 14 of autobuild/RULES.md)

Repairs only; the same rule holds for a piece a repair would need. If you find a fitting piece this brief does not name (installed package first, then the npm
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
`cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S12.json`. The report states its true exit code in one of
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
