# TIMPU1S04B · HTML, and what of it a person can see

## Outcome

An HTML page or a pasted fragment gives its lines and found tables, and nothing a person would not see on the page: text hidden by markup or by the
page's own style rules is left out and counted. E-mail uses this code for its HTML body.

## Read

- docs/design/part-40-documents.md: 10.1 ("Word and HTML tables", limits), D8, D14; autobuild/SPEC.md: Q40.407, Q40.408 and "Corrections", 2 and 4
- packages/knowledge/src/html.ts lines 1 to 130; packages/intake-docs/src/core.ts, reader.ts, collect.ts, columns.ts, text.ts; test/read-many.ts

## Owns

- packages/intake-docs/src/html.ts (and files `src/html-*.ts`), one entry in src/core.ts, test/html.test.ts, docs/DECISIONS.md, THIRD_PARTY.md

## Interfaces

- HTML: block elements end a line; headings and list items get their `role`; tables by 10.1 with `colspan` and
  `rowspan` (`merged_cells`), a span bounded so that a `colspan` of a million costs nothing; a table that holds a table gives lines, and the inner
  one is judged for itself (mail programs lay out with tables). `html.ts` exports the function TIMPU1S05 calls with decoded HTML.
- `maxElements`: opening tags are counted in a first pass that keeps nothing; over it the answer is `too_large` (10.1 names no code of its own: a line in docs/DECISIONS.md and `Design gaps:` in the report).
- Hidden in HTML, on the element or in a `<style>` rule whose selector is one tag, class or id (or a list of such): `hidden`, `display:none`, `visibility:hidden`, size 0 or under 2 points, near-white text
  (each channel at least 240, also `<font color>`) where no element around it sets another background. Combined selectors and print rules are a written limit (D8). Scripts, styles, comments and `<template>` are dropped without a notice.
- White text on a dark bar is visible and stays. Text whose colour equals its own element's stated background, by the same simple rules, is hidden like near-white text on nothing.

## Done when

- `html.test.ts`: spans, a table inside a table, a layout table (a cell over 500 characters), one case for each form of hidden text, on the element and by a rule (its text in
  no line, table or notice, and counted), white text on a dark background kept, broken markup, 100,000 nested elements without an exception, 299,999 and 300,001 elements, a `colspan` of a million
- every made-up document of format `html`: no wrong cell in a found table; the `clean` ones found whole
- the commands of the gate note pass and the report has its lines, the full `pnpm verify` included

## Out of scope

- E-mail (TIMPU1S05); a full reading of style sheets; the hostile files as a set (TIMPU1S11).

## The made-up documents

`packages/intake-docs/documents/**`, `tools/make-documents.mjs` and `src/testing/**` say what is right; make the code satisfy them.
Change one only when the document itself, looked at, shows that the expected result is wrong: change its data or the script and run the script
again, never the expected file by hand, with the report line `Expected changed: <id>, <what>, <why>`. The reviewer checks each.

## Do not change

Everything outside the paths of "Owns".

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
- Time: all test files of the package together at most 100 s, hooks counted; `html.test.ts` at most 4 s. Never fewer cases to save time.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S04B: ...` at its end for each choice the brief left to you.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Existing code first

Taken: `htmlparser2`. The pattern for skipping hidden text is packages/knowledge/src/html.ts (`isHidden`, the zero-size expressions, the stack); a package may not import it, so carry over what you need with a `THIRD_PARTY.md` row like that file's own (owner's code). Rule 14 of the builder's rules applies to anything else that is not specific to this product; `THIRD_PARTY.md` is yours for a row. Report line `Rule 14:`.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S04B
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S04B
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S04B          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

The full `pnpm verify` is not in the gate (1,150 to 1,570 s here, 1,000 s allowed). You run it once, last, when all else passes; read only
the tail of its log:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S04B.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S04B.json    # only after "exit 0"

Start no other verify while it runs, and change nothing but `docs/` and your report after it began. A later attempt needs a run of its own.
Report line: `Verify: exit 0 in <s> s`, never for a run with a red test: a test of this package is repaired; one of another package that this step
does not touch is run alone and noted, then the whole runs again. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
