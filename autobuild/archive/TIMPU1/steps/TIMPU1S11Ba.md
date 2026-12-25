# TIMPU1S11Ba · 1,000 damaged files (second half of KIMP32)

## Outcome

1,000 files damaged by a fixed seed each end with a document or an error code; none throws, holds a page over 5 s, or takes over 512 MB.

## Before you start

TIMPU1S11B built this step completely and stopped at one test of TIMPU1S11 it was not allowed to change. Apply its work with
`git apply autobuild/failed/TIMPU1S11B.patch` (its report: autobuild/reports/TIMPU1S11B.md). Do not build it anew: check it against this brief, make the
repair below, run the commands, write this step's own report (its measured lines from your own runs). In docs/DECISIONS.md the lines that begin `- TIMPU1S11B:` keep that name.

**The repair.** `hostile.test.ts`, "would be seen going out, also by a reader that catches the error", is a race: `test/fixtures/goes-out.ts` makes three calls one after another, the parent rightly ends the process at the first
frame `network`, and the test wants to see all three. It failed in about half of the runs, on the code before S11B too. So: one way out a process. `goes-out.ts` picks one of its `WAYS` by the text it reads, `goOut` in `hostile.test.ts` starts a process for
each, and the test expects exactly its one call from each of the three (`dns.lookup`, `net.Socket.connect`, `dgram.Socket.send`). No assertion gets weaker, no way out is dropped, the parent stays as it is.

## Read

- docs/design/part-40-documents.md: 10.1 (limits), section 9 (KIMP32); autobuild/SPEC.md: Q40.412, "Corrections", 5
- packages/intake-docs/test/read-many.ts, node-runner.ts, hostile.test.ts, no-network.ts, pdf-write.ts; src/process/parent.ts; readers only when a file shows a fault
- notes for you: what `grep -n TIMPU1S11Ba autobuild/reports/*.md` finds in the reports from TIMPU1S06 on

## Owns

- packages/intake-docs/test/damaged.test.ts, damage.ts, damaged-tasks.ts; hostile.test.ts and fixtures/goes-out.ts (only for the repair above); repairs in packages/intake-docs/src/** with a case each in that reader's test; docs/DECISIONS.md

## Interfaces

- A process for each file would take over 300 s. So `readMany` reads them in parts, for example 40 parts of 25, one process a part (`openReader` starts a new one after a kill), two or three parts side by side, with `no-network.ts` loaded. Every file that took over 2 s, was ended, or crashed its process is read again alone through the public
  `readDocument`, and that result counts; so do 40 files chosen by the seed, whose two results must be equal. Report line `Read again alone: <n> slow or ended, 40 chosen, <d> different`.
- Made in memory, never committed, from small files of every format, 200 kB at most and mostly under 50 kB. Kinds of damage: bytes changed, cut short, parts repeated, parts swapped, lengths and counts in headers changed; for Word also inside the unpacked XML, zipped again; for PDFs also inside the text of objects. At least 300 PDFs and 100 of each other format
  (Word, e-mail, HTML, text, picture). One in ten that reads is also drawn. 1,000 stays 1,000. Measured: a damaged two-page PDF took 58 ms on average and 427 ms at most, so use one-page PDFs.
- As expected: any `DocErrorCode`, or `ok: true` with a document whose `lines`, `tables`, `places` and numbers keep their rules. An error a reader did not expect but `core.ts` turned into `corrupt` is counted and printed by its class; look at the first of each class: some are faults of ours.

## Done when

- `damaged.test.ts` prints `KIMP32 damaged: 1000 of 1000 damaged files end as expected; 0 exceptions; slowest page read <ms> ms; peak <mb> MB; host held at most <ms> ms`, whole numbers; it asserts the answers and 0 exceptions, the gate judges the figures
- the seed and the counts by format and kind of damage are printed; a second run gives the same answers
- the report has `KIMP32 damaged:`, `Read again alone:`, `Repairs:` (each with its case), and `under-load: ...`, the last line of `node tools/test/under-load.mjs --runs 20 --file <file> --name <one part's test>`
- `node tools/test/under-load.mjs --runs 20 --file packages/intake-docs/test/hostile.test.ts --name <the test of the repair>` passes 20 of 20, and `hostile.test.ts` run whole with one worker 10 times passes 10 times; both lines are in the report under `Race:`
- the commands of the gate note pass, `tests` three times one after another, and the report has its lines

## Out of scope

- New attacks (TIMPU1S11, S12); features.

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
- Time: all test files of the package together at most 100 s, hooks counted; `damaged.test.ts` at most 28 s. Never fewer cases to save time. Measured by the gate with one worker (`--maxWorkers=1`), a step that needs more repairs the cause (small fixtures built once a file, no document read again unless the brief asks for it, no sleeping); the number does not move and no case is dropped or moved out of the package.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S11Ba: ...` at its end for each choice the brief left to you.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Existing code first

Damaging files by a seed is a few lines (`mulberry32` is in packages/tax/test/calc-generate.ts; copying workspace code needs no row). No fuzzing package is needed. Rule 14 of the builder's rules applies to anything else that is not specific to this product; `THIRD_PARTY.md` is yours for a row. Report line `Rule 14:`.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S11Ba
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S11Ba
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S11Ba          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

No full `pnpm verify` in this step, unless you change a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md`. Then, last:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S11Ba.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S11Ba.json    # only after "exit 0"

and the report line `Verify: exit 0 in <s> s`. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
