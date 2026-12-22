# TIMPU1S11 · Limits and hostile files (KIMP32)

## Outcome

Whatever bytes arrive, the package answers with a document or an error code, in time and within memory: it never throws, never runs or
fetches anything, never writes to disk, and never holds the process that called it. This is measured on built attacks and on 1,000 damaged files.

## Read

- docs/design/part-40-documents.md: 10.1 (limits, "Its own process", last point), D14, section 9 (KIMP32); docs/design/part-40-documents-review.md: A3 and its table; autobuild/SPEC.md: Q40.412, "Corrections"
- packages/intake-docs/src/**, test/pdf-write.ts, test/process.test.ts, test/word.test.ts (its zip helper), src/testing/index.ts
- docs/HOWTO.md: "Keep pnpm verify under its limit", "Write a test that runs beside the whole suite"

## Owns

- packages/intake-docs/test/hostile.test.ts, hostile-run.ts, hostile-files.ts, no-network.ts, limits.test.ts; repairs in packages/intake-docs/src/** with a case each; docs/DECISIONS.md

## Interfaces

- The built attacks go through the public `readDocument` and `drawPage`, a child each, a few side by side, while a 20 ms timer of the test measures how long its own event loop was held.
- The 1,000 damaged files: a child for each would take over 300 s. So `hostile-run.ts`, started as the reader's child is (the same flags and limits, through `runInChild` with `options.entry`, or `spawn` with the flags `host.ts` exports), reads a part of them one after another with `readHere` and
  reports per file its name, code and ms, and its peak memory (`process.resourceUsage().maxRSS`). Every file that took over 2 s, or at which the part ended early, is read again alone through `readDocument`, and that result counts; so do 40 files chosen by the seed, whose results must be equal. The report says how many. For example 40 parts of 25; each test stays under 2 s alone.
- `no-network.ts`, loaded with `options.nodeFlags` (`--import`), replaces `fetch`, `net.Socket.prototype.connect`, `dns.lookup` and the like with functions that note the call and fail; Node's permission model already refuses writing and processes, and `--disallow-code-generation-from-strings` is always on in the child.
- Damaged files: from a fixed seed, made in memory (never committed) from small files of every format, 200 kB at most and mostly under 50 kB; of the kinds: bytes changed, cut short, parts repeated, parts swapped, lengths and counts in headers changed, for Word also inside the unpacked XML and zipped again, for PDFs also
  inside the text of objects. At least 300 are PDFs and at least 100 of each other format (Word, e-mail, HTML, text, picture). Measured here: `pdfjs-dist` took 58 ms on average and 427 ms at most for a damaged two-page PDF with other work running; so use one-page PDFs. One in ten that reads is also drawn. 1,000 stays 1,000.
- "As the expected code": for a built attack one named code (or the notice `page_unread` where 10.1 says so); for a damaged file any `DocErrorCode` or `ok: true` with a document whose `lines`, `tables` and `places` keep their rules.
- Built attacks, made in the test, each with its one expected answer: the four of the review's table (10 million text operators on a page; a page that unpacks to 800 MB; 2 million lines drawn; a 14 kB Word file of 1.5 million empty paragraphs); a zip bomb as a Word file, also nested and with a false stated size; a PDF with a million objects, one whose page tree goes in a circle, one of four
  such slow pages (`time` after the third); pages 100,000 points wide and high; pictures whose header states a false size, both ways; HTML nested 200,000 deep, with a `colspan` of a billion, with a 5 MB attribute; an e-mail of 10,000 parts and one nested 200 deep; text of one line of 25 MB, and of a million separators; XML with an entity that expands
  (`billion laughs`) and one that names a file; a PDF with JavaScript, a start action and remote references. Attacks that end at the page limit cost 5 s each at the default: give them a smaller `maxPageMs` through `limits`, and run one at the default, inside the test's 5 s only if it fits: else a page limit of 3 s, said in the report.
- `limits.test.ts`: each member of `DocLimits` just inside and just over, checked before the memory it protects is used; `signal` before and during.

## Done when

- `hostile.test.ts` prints `KIMP32: 1000 of 1000 damaged files and <m> of <m> built attacks end as expected; 0 exceptions; slowest page <ms> ms; peak <mb> MB; host held at most <ms> ms` with the numbers measured, and asserts 100 %, 0, at most 5,000 ms, 512 MB and 1,000 ms, and that no network call was noted
- `limits.test.ts` passes; the six formats all answer through `readDocument`, none of them `unknown_format` for a good file; no child process is left after the files
- `pnpm test packages/intake-docs` passes, all its files together in at most 75 s (the gate refuses 100 s)
- the report lists each repair with its case and each file that came near a limit; `Rule 14:` is there
- the full `pnpm verify` was run and its line is in the report (gate note)

## Out of scope

- The independent look (TIMPU1S12); limits of the server (TIMPU).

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
  damaged files of TIMPU1S11 at most 35 s of them; `hostile.test.ts` with all it starts at most 40 s. Never fewer cases to save time:
  read a document once per file, not once per test; take small documents.
- `docs/DECISIONS.md`: a line `- TIMPU1S11: ...` for each choice the brief left to you, at the end of the
  section `## Final build, track TIMPU1`.
- Shared files get added lines only, and only those a brief names. If more than that seems needed, stop,
  do the rest, and report it.

## Existing code first (builder rule 14 of autobuild/RULES.md)

Damaging files by a seed is a few lines (`mulberry32` is in packages/tax/test/calc-generate.ts; copying workspace code needs no row). No fuzzing package is needed. If you find a fitting piece this brief does not name (installed package first, then the npm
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
`cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S11.json`. The report states its true exit code in one of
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
