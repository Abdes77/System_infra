# TIMPU1S17 · Attack on the doors S15 closed, and the clock and pictures of the caller

## Outcome

Someone who did not build TIMPU1S15 has attacked what it closed, by running. What gives way is repaired with a test or named; nothing is called closed that was not attacked. The clock of a taken-over process cannot be fed for ever, and the documents say exactly what the caller decodes.
Decided by the chain session on 24 December 2026. This is a security step.

## Read

- packages/intake-docs/src/process/**, src/pictures/bands.ts, canvas.ts, draw.ts, src/read.ts; docs/design/part-40-documents.md: 10.1, D5, D14; then test/host.test.ts, process-tasks.ts, attempt.ts, parent.test.ts
- first your own list of ways (the clock too: the reviewer of TIMPU1S15 closed a third hole in `clock.ts`, a loop after `WebAssembly.instantiate`; attack that repair), written before you open autobuild/reports/TIMPU1S15.md and its review; the form of docs/THREAT_MODEL.md (its headings and one entry), the end of autobuild/FINDINGS.md

## Owns

- packages/intake-docs/src/process/**, src/pictures/**, src/read.ts, src/types.ts (comments), test/**; tools/checks/egress-allow.json (**only** the words of the reason of host.ts); docs/DECISIONS.md, docs/design/part-40-documents.md (10.1, D14), docs/THREAT_MODEL.md and autobuild/FINDINGS.md (added lines)

## Interfaces

Made-up files, keys and servers of the test only; print names and counts, never the content of a real key or file of this machine. Everything runs in a child of the shipped runner with an entry of the test that plays the attacker.

**1. The wrapper of `process.dlopen` and the canvas's path functions.** They are closed in JavaScript only. Try at least, each with its result in the report:
  - an add-on that is not the canvas, by its path, by a relative path, a path with `..`, a link, a `file:` address, an object with a changing `toString`; the canvas's own file replaced or a second copy of it elsewhere; a file named like one of the allowed ones in another folder
  - `require`, `createRequire`, `Module._extensions['.node']`, `Module._load`, `require.cache`, `import` with a type; `process.binding`, `_linkedBinding`; the original `dlopen` through a property somebody kept, another realm (`node:vm`), `Reflect`, a prototype changed before or after, `Error.prepareStackTrace`, async hooks; loading the canvas a second time to get functions that were not taken away; the canvas's classes reached through an instance
  - through an add-on on this disk (`@swc/core` reads a made-up `.env` and `/proc/<caller>/environ` when it can be loaded): does it also **write, change or delete** made-up files, and start a program? Try it on the code of TIMPU1S14's commit for the owner's text, and on today's
  What gives way is repaired if it can be within "Owns", with a test that failed before; if not it is named as open in a test, in D14, and in the reason of host.ts. No second allow entry, no `doors.ts`.

**2. The clock.** Today a process that reports a page starts the 5 s again, up to the 12 s of a call. Make the caller refuse what no honest reader sends: a page twice, a page out of order where order is promised, more pages than the document said, a page that starts the clock without anything finished. Find out what it cannot refuse and say so: the words in every document of this track are "5 s without a finished page,
12 s in all, for a call; not when the caller itself is killed, then as TIMPU1S15 measured; a program that a taken-over process started is not ended with it" (try the last one if an add-on can start one; else "nobody has tried").

**3. What the caller decodes.** `cutBands`, `wholeImage` and `cropPlace` decode the JPEG of the process in the caller, with the native canvas (Skia), after `checkImage`. The caller cannot pass the page on as it is, because the model gets bands no provider shrinks (D5), so this stays; cutting in the reader is part 40, section 15.1, point 3, and is not built here. Do:
  - state in the report under `The caller decodes:` what, by which library, and every check before it (start of the file, size of the header against the frame, pixels, bytes, the last row), with file and line; add a check that is missing and cheap, such as a limit on the bytes, that the file is one whole baseline JPEG as our own encoder writes it (no other markers than it writes, no thumbnail or profile, nothing after its end), refused before decoding
  - try damaged and hostile pictures through it: at least 300 changed copies of one drawn page and the forms above; the caller lives, holds its loop no longer than it may, and gives `corrupt` or a picture
  - one line in docs/THREAT_MODEL.md in its form and one in autobuild/FINDINGS.md: the caller decodes a picture that a taken-over reader may have made; what checks it; what removes it (the reader outside the server)

**4. The words.** D14, 10.1, the comment of host.ts and the reason in egress-allow.json are held against what 1 to 3 showed. docs/OPEN_QUESTIONS.md and docs/HUMAN_TODO.md are not yours: D12 is asked anew on another branch. Its present words are: a taken-over process can still read any file the server may read, its keys included, and probably change or delete files, if certain other program parts lie on the machine; write picture files over other files even without them;
send what it read out in several ways; run program text of its own; a program part could start another program, nobody has tried. For each of these say in the report under `For the owner's question:` whether it is true of the code before TIMPU1S15 and of today's, with the test or attempt that shows it.

## Done when

- each closed door has a test named in the report with the attempts against it; each repair failed before
- the report has `Attacks listed before any report: <n>` with the list and results, `Got around:` (each way that worked, or `none of <n>`), `The caller decodes:`, `Clock:`, `For the owner's question:`, `Checks changed:` (the diff of the reason, word for word, or `none`), `Open: <n> high, <n> medium, not counting design gaps`, `Design gaps:`, `Rule 14:`
- the commands of the gate note pass and the report has its lines

## Out of scope

- The reader outside the server; `doors.ts`; the server; the hosted build; HTML (TIMPU1S16).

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
  `test/node-runner.ts`, which calls the shipped code. `tools/checks/**` stays as it is, but for the reason named under "Owns".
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
- Time: all test files of the package together at most 100 s, hooks counted; what this step adds at most 4 s on a quick machine: 81 to 93 s of the 100 s are in use, by the speed of the machine, so share a started process between attempts that need no fresh one. Never fewer cases to save time. Measured by the gate with one worker (`--maxWorkers=1`), a step that needs more repairs the cause (small fixtures built once a file, no document read again unless the brief asks for it, no sleeping); the number does not move and no case is dropped or moved out of the package.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S17: ...` at its end for each choice the brief left to you.
- Stop only processes you started, by process id, never by name (`pkill`, `killall`): other programs may run on this container.
- Shared files get added lines only, and only those a brief names. If more seems needed, do the rest and report it.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S17
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S17
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S17          # last, after the report is written
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

No full `pnpm verify` in this step, unless you change a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md`. Then, last:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S17.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S17.json    # only after "exit 0"

and the report line `Verify: exit 0 in <s> s`. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
The reviewer of this step **runs** the step's tests and tries to break them, tries attacks of its own that the builder did not list, follows each new or changed operation to all its callers, and lists in its report what it ran and what it read, with results. A review that ran nothing is no review.
