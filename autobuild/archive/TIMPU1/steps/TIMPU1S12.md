# TIMPU1S12 · Harden: an independent look, as the sender of a hostile document

## Outcome

Someone who did not build it has tried to break `@erp/intake-docs`, and what they found is repaired, each with a test. You are that
person: you have not seen the work. Form your own list of attacks from the design and the code **before** you open any report of an earlier step
(autobuild/reports/**, their reviews) or the track's lines in docs/DECISIONS.md; use those afterwards, to see what was known.
Fable was to do this; it runs on Opus (autobuild/FABLE_OWED.md).

## Read

- docs/design/part-40-documents.md: D2, D8, D14, section 5, 10.1; docs/design/part-40-documents-review.md: A3, A4, B3; autobuild/SPEC.md: all requirements, "Corrections", "Independent review"
- packages/intake-docs/src/**, then test/**; the options of the four parsers as installed (`packages/intake-docs/node_modules/`: `officeparser`, `pdfjs-dist`, `postal-mime`, `htmlparser2`)

## Owns

- packages/intake-docs/src/** and test/** (repairs and cases), docs/DECISIONS.md, THIRD_PARTY.md (a missing or wrong row of this package)

## Interfaces

Three questions, each answered by trying, not by reading alone. Write small files and run them against the package in `.tmp/` or a test:

1. Can a document **stop or slow** the process? Time and memory of every loop whose length the document sets: spans, columns, style chains, nested forms, glyphs, regular expressions on long input (look at each one), the search for columns and tables (quadratic in runs?), the notices, attachments' names; a promise that is never settled; an unhandled rejection; a reading process that outlives its caller, floods its channel, forges a message (a page's part is data from a process that read hostile bytes: is it checked?), or is left when the parent throws; many documents at once; a forged `resume`.
2. Can it make the package **fetch, run, open or write** something? External relations and entities, `src` given as a string to the canvas, fonts and character maps by a name from the document, WebAssembly and worker paths, `@font-face`, attachments' names as paths, temporary files, environment; what the child may still do under its flags and closed doors (Node 22 has no permission for the network; UDP, DNS and listening may be open; a native addon is allowed); can a value of a document or a tenant reach the runner's command line, environment or paths. And the other way round: can a caller by mistake read a document through this package without a reading process (exports, `./process`, `./testing`, `core.ts`)? And what a process that has been taken over could do to its parent: its frames, and the JPEG that `cutBands` decodes in the caller's process.
3. Can it get text a person **cannot see** into a line, a table, a `detail` or an attachment's name, or hide visible text so that data is lost in silence? Beyond the forms D8 lists: white through a colour space, a pattern or a blend; a clip path that shows nothing; a layer switched off; an `ActualText` or `ToUnicode` that says something else than the glyphs drawn (what a person sees is the glyphs: find out what is given, and
   write it down as a limit if it cannot be told); zero-width and direction-changing characters (U+200B, U+202E, tag characters U+E0000 to E007F) inside values; Word: `w:vanish` through every way, text boxes, `altChunk`, ruby, fields; HTML: `<style>`, `<details>`, `<noscript>`, `aria-hidden`, off-screen position, same colour as the background; e-mail: the plain body saying something else than the HTML one, preheader text.

Also check: places after hidden text was taken out; that every notice counts what it says; that shared files and the dependency rules are as TIMPU1S01's brief wants them; that every copied function has its row and notice.

Weigh a finding: high (stops the process, runs or fetches, hidden text in a table), medium, low. Repair every high and medium one, and the low ones that take a few lines; each repair has a case that failed before it. A form that no reader can tell is a written limit in docs/DECISIONS.md, with what the caller should know. Findings of the design itself go under
`Design gaps:` in the report, not into the design.

## Done when

- the report has the line `Attacks listed before any report: <n>` and that list, each with what was tried and its result; the findings by weight, each repaired with the name of its case or written as a limit
- no high or medium finding is open: the line `Open: 0 high, 0 medium`; the reviewer checks both lines against the work
- the lines `KIMP31:`, `KIMP32 attacks:` and `KIMP32 damaged:` are at target and copied into the report
- the commands of the gate note pass and the report has its lines

## Out of scope

- The server, the job host, tenants and rights (TIMPU's own review); new features; the documents (TIMPU1S13).

## The made-up documents

`packages/intake-docs/documents/**`, `tools/make-documents.mjs` and `src/testing/**` say what is right; make the code satisfy them.
Change one only when the document itself, looked at, shows that the expected result is wrong: change its data or the script and run the script
again, never the expected file by hand, with the report line `Expected changed: <id>, <what>, <why>`. The reviewer checks each.

## Do not change

Everything outside the paths of "Owns". No repair makes a rule of the design weaker or takes a case away.

Exception, in every step: `packages/intake-docs/test/shapes.test.ts` lists exactly what the package's two entries export. A step whose brief
makes an entry export a new name adds that name to the list there (the list stays exact and complete; no other line of the file changes).

## Rules of this package

- **One file the package ships starts a process**: `src/process/host.ts` (TIMPU1S14; the owner allowed it on 22 December 2026). No other file of `src`
  names `child_process`, a thread or a cluster, and nothing goes where a check does not look. Tests start the entry with
  `test/node-runner.ts`, which calls the shipped code. `tools/checks/**` stays as it is.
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
- Time: all test files of the package together at most 100 s, hooks counted; what this step adds at most 3 s. Never fewer cases to save time. Measured by the gate with one worker (`--maxWorkers=1`), a step that needs more repairs the cause (small fixtures built once a file, no document read again unless the brief asks for it, no sleeping); the number does not move and no case is dropped or moved out of the package.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S12: ...` at its end for each choice the brief left to you.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S12
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S12
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S12          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

No full `pnpm verify` in this step, unless you change a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md`. Then, last:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S12.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S12.json    # only after "exit 0"

and the report line `Verify: exit 0 in <s> s`. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
