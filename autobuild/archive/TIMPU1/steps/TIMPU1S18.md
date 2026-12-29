# TIMPU1S18 · Two claims the saving of test time cost, shown again

## Outcome

The tests again show (1) that one page with all three long pictures is drawn within the 5 s of a page, and (2) that one document cannot change how the next is read, in the way production reads. Decided by the chain session on 24 December 2026: a test is never weakened, also not to pass a limit of time.

## Read

- autobuild/reports/TIMPU1S15.review.md (problem 6 and the table of what is shown by fewer processes); `git show 1b027dba0 -- packages/intake-docs/test`
- packages/intake-docs/test/pictures.test.ts (`longPictures`), exact.test.ts, kept-runner.ts, node-runner.ts, process-tasks.ts; src/process/parent.ts, entry.ts, runner.ts; src/pictures/pdf-pictures.ts

## Owns

- packages/intake-docs/test/**; packages/intake-docs/src/pictures/** and src/process/** only for a fault these cases find; docs/DECISIONS.md, docs/design/part-40-documents.md (10.1, one sentence), autobuild/FINDINGS.md (added lines)

## Interfaces

**1. The page with three long pictures.** The case of before stands again: the same three pictures (one bit, a mask painted red, three colours) beside each other on one page, `drawPage` through the shipped limits (`maxPageMs` 5,000), the same expectations of size, place and colour. The three cases of a page each stay. It took about 1.5 s alone and near 5 s when other files ran beside it. So that it does not fail by chance:
  - first look at the cause in the product: making three pictures smaller one after another; if it can be made faster without changing a pixel, do that and measure it alone and with default workers
  - then place it where it runs alone at its time: the same file, but not beside another reading process of that file; if it still comes near 5 s with default workers in 10 runs, report the times and put it into a file of its own that `pnpm verify` runs (vitest gives each file to one worker), never outside of what `pnpm verify` and GitHub's job `tests` run
  - the 5 s of the product, the pictures and the expectations do not move. Give the 10 times in the report: `Three pictures: <min> to <max> ms alone; <min> to <max> ms with default workers`

**2. One document cannot change the next.** Write down in one line what production does, with file and line: whether `readDocument` and `drawPage` with `processRunner` start a process for each job and end it after, also for the later calls of one document (`resume`) and for each drawn page. Then:
  - new `test/fresh.test.ts`: through `processRunner()` itself (no other runner), a document that leaves state behind is read, then a clean one of each kind the first could disturb; the clean one's answer equals the answer of the same document read alone, byte for byte (`toEqual` on the whole result, and the JPEG for a drawn page); the two processes have different ids, and the first is gone
  - a document cannot be relied on to poison a process, so the state is planted for certain: a test entry (as `process-tasks.ts` does) whose reader, on a marker in the first document, changes `Object.prototype`, `Array.prototype.join`, a font or a global of the canvas and a module-level value, and then answers; and a real document as well: one that uses what the parsers keep between documents (fonts, character maps, stand-ins as `officeparser` left them: TIMPU1S12, L3)
  - a control in the same file: the same pair through `keptRunner` (a shared process) gives a different answer, so the case is known to go red when a process is shared; the control asserts the difference
  - the heads of exact.test.ts and kept-runner.ts say in one sentence each that production starts a process for every job, that the shared process there saves test time only, and that fresh.test.ts holds the property
  - if production shares a process anywhere: that is a finding, first in the report and in capitals, and it is repaired

**3. The three cases that failed once** (TIMPU1-F4): find their exact names and files (`Word limits`, `just under maxPixels`, `four slow pages`; the review names them), run each file alone 20 times and the package with default workers 5 times. Report `Once red: <file>, <name>: <n> of <n> runs red since` for each; one that is red again is looked into for its cause (a race, a limit of time under load) and repaired in the cause. Never a retry, a longer limit or a skipped case. FINDINGS gets the result in one line.

## Done when

- both claims have their case, and the control of 2 shows that it can fail
- the report has `Three pictures:`, `Production:` (the one line of 2), `Fresh process:`, `Once red:` (three lines), `Design gaps:`, `Rule 14:`
- the commands of the gate note pass and the report has its lines

## Out of scope

- HTML and e-mail (TIMPU1S16); new limits; the server.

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
- Time: all test files of the package together at most 100 s, hooks counted; the package takes 83 to 94 s now, by the speed of the machine, and this step and the next need room: hostile.test.ts and damaged.test.ts take 20 s each. Find real waste there or in the product (waiting, work done twice, a slow start), never at the cost of what a case proves, and never by reading a hostile document in a process that has read another; say in the report what each saving is and what every changed case still proves. What this step itself adds at most 4 s on a quick machine: 81 to 93 s of the 100 s are in use, by the speed of the machine, so share a started process between attempts that need no fresh one. Never fewer cases to save time. Measured by the gate with one worker (`--maxWorkers=1`), a step that needs more repairs the cause (small fixtures built once a file, no document read again unless the brief asks for it, no sleeping); the number does not move and no case is dropped or moved out of the package.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S18: ...` at its end for each choice the brief left to you.
- Stop only processes you started, by process id, never by name (`pkill`, `killall`): other programs may run on this container.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S18
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S18
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S18          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

No full `pnpm verify` in this step, unless you change a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md`. Then, last:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S18.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S18.json    # only after "exit 0"

and the report line `Verify: exit 0 in <s> s`. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
The reviewer of this step **runs** the step's tests and tries to break them: it plants a document of its own that leaves state behind and sees the case of item 2 go red when the process is shared where it must be fresh (change the runner for the try, then put it back); it puts a slowdown into the drawing for a try and sees item 1 go red; it follows each changed operation to all its callers, and lists in its report what it ran and what it read, with results. A review that ran nothing is no review.
