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
  hidden text in the HTML body; a body with remote pictures, with `globalThis.fetch` and `net.Socket.prototype.connect` replaced by
  functions that fail the test (put back in `afterEach`); a text cut in the middle of a base64 part: a `DocResult`, no exception
- every made-up document of format `eml`: no wrong cell in a found table
- the full `pnpm verify` was run and its line is in the report (gate note); `Rule 14:` is in the report

## Out of scope

- Opening attachments (the caller does, TIMPU); a message of 10,000 parts (TIMPU1S11); `.msg` files.

## The made-up documents

`packages/intake-docs/documents/**`, `tools/make-documents.mjs` and `src/testing/**` say what is right.
Make the code satisfy them. Change one only when the document itself, looked at, shows that the expected
result is wrong; then change its data or the script and run the script again, never the expected file by hand, and write a
line `Expected changed: <id>, <what>, <why>` in the report (the gate asks for it). The reviewer checks each.

## Do not change

Everything outside the paths of "Owns".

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
  damaged files of TIMPU1S11 at most 35 s of them; `email.test.ts` at most 2 s. Never fewer cases to save time:
  read a document once per file, not once per test; take small documents.
- `docs/DECISIONS.md`: a line `- TIMPU1S05: ...` for each choice the brief left to you, at the end of the
  section `## Final build, track TIMPU1`.
- Shared files get added lines only, and only those a brief names. If more than that seems needed, stop,
  do the rest, and report it.

## Existing code first (builder rule 14 of autobuild/RULES.md)

Taken: `postal-mime` for the message, `html.ts` and `text.ts` of this package for its body. packages/server/src/inbox/email/mime/parse.ts shows its options; a package may not import it. If you find a fitting piece this brief does not name (installed package first, then the npm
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
`cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S05.json`. The report states its true exit code in one of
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
