# TIMPU1S11 · Limits and built attacks (first half of KIMP32)

## Outcome

Each attack we can think of ends with the answer we chose, in time and within memory: the package never throws, never runs or
fetches anything, never writes to disk, and never holds the process that called it.

## Read

- docs/design/part-40-documents.md: 10.1 (limits, "Its own process", last point), D14, section 9 (KIMP32); docs/design/part-40-documents-review.md: A3 and its table; autobuild/SPEC.md: Q40.412, "Corrections"
- packages/intake-docs/src/**; test/node-runner.ts, pdf-write.ts, and of the other tests only the helpers you use
- docs/HOWTO.md: "Keep `pnpm verify` under its limit", "Write a test that runs beside the whole suite" (`grep -n` them)
- notes for you: autobuild/reports/TIMPU1S05.review.md ("Seen and left": a file that begins with an mbox line; HTML of 20 MB) and TIMPU1S04B.review.md ("Seen and left"); also what `grep -n TIMPU1S11 autobuild/reports/*.md` finds in the reports from TIMPU1S06 on
- autobuild/reports/TIMPU1S06.review.md: a Word table of 13,500 rows with merged cells throughout reads in 3.7 s and 488 MB, close to both limits: one of the attacks

## Owns

- packages/intake-docs/test/hostile.test.ts, limits.test.ts, attacks.ts, no-network.ts, test/fixtures/**; repairs in packages/intake-docs/src/** with a case each; docs/DECISIONS.md, THIRD_PARTY.md

## Interfaces

- Every attack goes through the public `readDocument` or, where it needs smaller limits for drawing, `drawWith`, with `nodeRunner({ flags: ['--import', <no-network.ts>] })`, a process each, a few side by side, while a 20 ms timer of the test measures how long its own event loop was held.
- `no-network.ts` replaces `net.Socket.prototype.connect`, `dns.lookup`, `dns.promises.lookup` and the like with functions that write to a file descriptor or end the process with a code the runner reports, so that a call is seen even when the reader swallows the error. One attack proves that the trap works.
- Attacks, made in the test, each with its one expected answer (a code, or the notice `page_unread`, by 10.1): the four of the review's table (10 million text operators on a page; a page that unpacks to 800 MB; 2 million lines drawn; a 14 kB Word file of 1.5 million empty paragraphs); a zip bomb as a Word file, also nested and with a false stated size; a PDF with a
  million objects, one whose page tree goes in a circle, one of four slow pages (`time` after the third, over as many calls as it takes); pages 100,000 points wide and high; pictures whose header states a false size, both ways; HTML nested 200,000 deep, with a `colspan` of a billion, with a 5 MB attribute; an e-mail of 10,000 parts and one nested 200 deep; text of one line of
  25 MB, of a million separators, and a tab-separated one of 5,000,000 characters; XML with an entity that expands (`billion laughs`) and one that names a file; a PDF with JavaScript, a start action and remote references. At least 25.
- Attacks that end at the page limit get a smaller `maxPageMs`. **One runs at the shipped 5,000 ms** (that test has `SPAWN_TIMEOUT`), and so does the PDF of four slow pages if the time allows: else say in the report what stood in.
- `limits.test.ts`: each member of `DocLimits` just inside and just over, checked before the memory it protects is used; `signal` before and during.
- A page's time is read from the reading process's own messages, for pages that were read; one ended at the limit counts as an expected answer, not as a page read.

## Done when

- `hostile.test.ts` prints `KIMP32 attacks: <m> of <m> built attacks end as expected; 0 exceptions; slowest page read <ms> ms; peak <mb> MB; host held at most <ms> ms`, all measured (peak: of the processes that ended by themselves), whole numbers. It asserts the answers, 0 exceptions, no network call; the three figures are judged by the gate (5,000, 512, 1,000)
- `limits.test.ts` passes; no reading process is left after the files
- the report has the `KIMP32 attacks:` line, `Repairs:` with each repair and its case, and each attack that came near a limit
- the commands of the gate note pass and the report has its lines, the full `pnpm verify` included

## Out of scope

- The 1,000 damaged files (TIMPU1S11B); the independent look (S12); limits of the server (TIMPU).

## The made-up documents

`packages/intake-docs/documents/**`, `tools/make-documents.mjs` and `src/testing/**` say what is right; make the code satisfy them.
Change one only when the document itself, looked at, shows that the expected result is wrong: change its data or the script and run the script
again, never the expected file by hand, with the report line `Expected changed: <id>, <what>, <why>`. The reviewer checks each.

## Do not change

Everything outside the paths of "Owns".

Exception, in every step: `packages/intake-docs/test/shapes.test.ts` lists exactly what the package's two entries export. A step whose brief
makes an entry export a new name adds that name to the list there (the list stays exact and complete; no other line of the file changes).

## Rules of this package

- **Nothing the package ships starts a process before TIMPU1S14**: no file of `src` names `child_process`, a thread or a cluster, and nothing
  goes where a check does not look. The owner allowed one file, `src/process/host.ts` (22 December 2026); TIMPU1S14 alone adds it. Readers run inside
  the entry of TIMPU1S01B; tests start it with `test/node-runner.ts`. `tools/checks/**` stays as it is.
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
- Time: all test files of the package together at most 100 s, hooks counted; `hostile.test.ts` and `limits.test.ts` together at most 18 s. Never fewer cases to save time. Measured by the gate with one worker (`--maxWorkers=1`), a step that needs more repairs the cause (small fixtures built once a file, no document read again unless the brief asks for it, no sleeping); the number does not move and no case is dropped or moved out of the package.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S11: ...` at its end for each choice the brief left to you.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Existing code first

No package builds such attacks; the writers of earlier tests (test/pdf-write.ts, the zip helper of test/word.test.ts) are used. Rule 14 of the builder's rules applies to anything else that is not specific to this product; `THIRD_PARTY.md` is yours for a row. Report line `Rule 14:`.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S11
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S11
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S11          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

The full `pnpm verify` is not in the gate (1,150 to 1,570 s here, 1,000 s allowed). You run it once, last, when all else passes; read only
the tail of its log:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S11.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S11.json    # only after "exit 0"

Start no other verify while it runs, and change nothing but `docs/` and your report after it began. A later attempt needs a run of its own.
Report line: `Verify: exit 0 in <s> s`, never for a run with a red test: a test of this package is repaired; one of another package that this step
does not touch is run alone and noted, then the whole runs again. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.

**The reviewer also** reads `git show d1e6fe98284b26026ec0bed3bb8975a5f2584b4d -- autobuild/steps/timpu1-checks.mjs` (made by the track session before this step) and confirms in its report, on one line `Script change:`, that the diff is only the flag `--maxWorkers=1` and the printed wall time,
that the limit is still 100 s, and that the number of the package's tests did not fall below the 1,014 of that commit. Anything else in that diff is reported as a finding, not repaired.
