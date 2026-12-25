# TIMPU1S05 · E-mail

## Outcome

An e-mail file is read like any other document: its subject and its body as lines and found tables, and its attachments
handed on with their bytes, within limits, so that the person can import a price list that came by mail. Nothing the
message points at is fetched.

## Read

- docs/design/part-40-documents.md: 10.1, D8, D14, section 1 (what is left out); autobuild/SPEC.md: Q40.406
- packages/server/src/inbox/email/mime/parse.ts lines 95 to 180 (options of `PostalMime.parse`)
- packages/intake-docs/src/core.ts, reader.ts, collect.ts, html.ts, text.ts

## Owns

- packages/intake-docs/src/email.ts, one entry in src/core.ts, test/email.test.ts, docs/DECISIONS.md

## Interfaces

- Everything is page 1. The subject is the first line with role `heading` (none when empty). The body is the HTML body when, read
  with `html.ts`, it holds a found table; else the plain body; else the HTML body as lines. A body that is only in an attachment is not opened.
- `PostalMime.parse(bytes, { forceRfc822Attachments: true, attachmentEncoding: 'arraybuffer' })` plus its own limits for nesting and header size
  (read the installed package's types for their names); an attached message is an attachment of type `message/rfc822`, never opened.
- Attachments in their order: `name` without a path, control characters or line ends, at most 255 characters, `attachment_<n>` when
  there is none; `mediaType` lower case without parameters. At most 50, and together at most `maxBytes`; each further one is counted in one notice
  `attachment_skipped`. Pictures the HTML shows inside the body (related parts) are not attachments: notice `pictures_skipped` with the count.
- A message with neither header nor body is `corrupt`; one with headers and no text and no attachment is `empty`.

## Done when

- `email.test.ts`: plain only; HTML only; both, with and without a table; quoted-printable and base64 with å and Arabic in ISO-8859-1
  and UTF-8; 51 attachments; attachments over the size together; an attached message with an attachment of its own; an inline picture; a file name with a path;
  hidden text in the HTML body; a body with remote pictures, read by `nodeRunner` with a preloaded file (`flags: ['--import', ...]`) that makes `net.Socket.prototype.connect` and `dns.lookup` end the process; a text cut in the middle of a base64 part: a `DocResult`, no exception
- every made-up document of format `eml`: no wrong cell in a found table
- the commands of the gate note pass and the report has its lines, the full `pnpm verify` included

## Out of scope

- Opening attachments (the caller does, TIMPU); a message of 10,000 parts (TIMPU1S11); `.msg` files.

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
- Time: all test files of the package together at most 100 s, hooks counted; `email.test.ts` at most 2 s. Never fewer cases to save time.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S05: ...` at its end for each choice the brief left to you.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Existing code first

Taken: `postal-mime` for the message, `html.ts` and `text.ts` of this package for its body. packages/server/src/inbox/email/mime/parse.ts shows its options; a package may not import it. Rule 14 of the builder's rules applies to anything else that is not specific to this product; `THIRD_PARTY.md` is yours for a row. Report line `Rule 14:`.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S05
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S05
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S05          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

The full `pnpm verify` is not in the gate (1,150 to 1,570 s here, 1,000 s allowed). You run it once, last, when all else passes; read only
the tail of its log:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S05.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S05.json    # only after "exit 0"

Start no other verify while it runs, and change nothing but `docs/` and your report after it began. A later attempt needs a run of its own.
Report line: `Verify: exit 0 in <s> s`, never for a run with a red test: a test of this package is repaired; one of another package that this step
does not touch is run alone and noted, then the whole runs again. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
