# TIMPU1S14 · The runner for production, and the one file two checks allow for it

## Outcome

A server can read documents: `@erp/intake-docs/process` exports `processRunner(): ReaderRunner`, which starts the entry as a child process of Node, shut in as the tests
already prove. The owner allowed exactly one file for this, `packages/intake-docs/src/process/host.ts`. What the child is refused, and by what, is tested and written down word for word;
nothing says more than a test shows. This is a security step.

## Read

- docs/design/part-40-documents.md: 10.1 ("Its own process" and the last point), D14; docs/design/part-40-documents-review.md: A3
- packages/intake-docs/test/node-runner.ts, process-tasks.ts, process.test.ts, imports.test.ts, hostile.test.ts, no-network.ts; src/process/**; `ReaderRunner` in src/types.ts
- autobuild/reports/TIMPU1S01B.md and TIMPU1S01B.review.md, and what `grep -n TIMPU1S14 autobuild/reports/*.md` finds
- tools/checks/script-sandbox.mjs, egress-allow.json, selftest.mjs; tools/checks/test/egress-only/egress-only.test.ts; tools/checks/fixtures/script-sandbox, egress-only
- docs/OPEN_QUESTIONS.md (its head and row D12); 12.TIMP-9 in docs/HUMAN_TODO.md. Entries missing there: stop, `STATUS: BLOCKED` (main is not merged yet)

## Owns

- packages/intake-docs/src/process/host.ts, runner.ts, entry.ts; the comment of `ReaderRunner` in src/types.ts; package.json (`"./process": "./src/process/runner.ts"`); test/host.test.ts, node-runner.ts, process-tasks.ts, process.test.ts,
  no-network.ts, imports.test.ts (one exception), email.test.ts (its trap only)
- under tools/checks only: script-sandbox.mjs, egress-allow.json, new cases in fixtures/script-sandbox/**, fixtures/egress-only/**, test/script-sandbox/**, test/egress-only/** (what stands there keeps every line). Not egress-only.mjs: its list says all that is needed
- docs/DECISIONS.md; docs/OPEN_QUESTIONS.md (D12 and the head); docs/HUMAN_TODO.md (12.TIMP-9); docs/design/part-40-documents.md (10.1 and D14, only what says too much)

## Interfaces

**The checks.** script-sandbox.mjs: `CHILD_PROCESS_HOME` becomes `CHILD_PROCESS_HOMES`, a `Set` of two full paths, each with its reason in a comment; no pattern, no folder; the message names both. egress-allow.json: one entry for host.ts. Its reason says what it
starts (the document reader's Node child process, design part 40 D14, from a fixed list of arguments), that host.ts itself makes no call, and what in the child is refused by the runtime, what is only closed in JavaScript and what is open. Cases: `packages/intake-docs/src/process/parent.ts` importing `node:child_process` fails in
both checks (a fixture each, so the self-tests run them); host.ts passes in both (a vitest case each on a temporary root; for `egress-only` with the entry copied from the real list, and the same root without the entry fails).

**host.ts.** Tried on a draft at TIMPU1S05: all tests of the package passed with it but the import rule. Move the code of test/node-runner.ts here, with these differences:
- `childRunner({ flags, entry })` is for this package's tests; `runner.ts` exports only `processRunner`, which takes **no** option, starts nothing but `new URL('./entry.ts', import.meta.url)` (another `entry` throws) and takes `maxMemory` only as a safe integer above 0.
- `spawn(process.execPath, [a list], { cwd, env: {}, stdio: 'pipe' })`: no shell, nothing of a document, a tenant or `process.env` in program, arguments, folder or environment. It imports only `spawn` and the type `ChildProcess`.
- Reading: `src`, `package.json` and `node_modules` of the package and the folders of its dependencies; no longer `documents` and `test` (test/node-runner.ts adds its own folder).
- Memory: `VmRSS` of `/proc/<pid>/status` (in kB on every machine; pages are not 4,096 bytes everywhere). Without it `start` throws; when it cannot be read later, the child is ended. The look is every 25 ms, so a child can pass 512 MB for a moment (measured: 558 MB): say so.
- test/node-runner.ts then only calls `childRunner`, so every test of the package, KIMP31 and KIMP32 included, runs through the shipped code.

**The network.** The hosted functions run Node 22 (`runtime: 'nodejs22.x'` in tools/build/functions.mjs; this container: 22.24.0). Node's documentation of 22 and 24 has no permission for the network; that of 25 has one (`--allow-net`; without it `--permission` refuses). It also says that
the permission model "does not provide security guarantees in the presence of malicious code". So "no network" is not true in general and stands nowhere. Tried here with a listening server and a UDP socket outside the child:

| | How | Doors |
| --- | --- | --- |
| Refused by the runtime | `--permission` | writing, other files, processes, workers, `process.binding('tcp_wrap')` |
| Closed by the entry | first thing in `entry.ts`: `fetch`, `WebSocket`, `EventSource` (done), and `connect` of the class of `process.stdin`, which **is** `net.Socket`: replaced by a function that throws, not writable, not configurable | `net.connect`, `new net.Socket().connect`, `tls.connect`, `http`, `https`, `http2`, unix sockets: the server saw 0 connections (9 before) |
| Open | closing them needs `node:dgram`, `node:dns`, `node:net`, which `egress-only` and imports.test.ts refuse in `src` | UDP (`dgram`), DNS questions (`dns`), listening (`net.Server`), and through a listening server's handle a raw TCP `connect` |

- Close the second row that way: no network module is imported, loaded or named through a built-up name; one held object loses a method. Do the same with `process.kill` (the child could signal its caller). The reviewer judges whether this keeps to the sense of the checks.
- A closed door is no guarantee: code already running in the child can use the open row, or load native code (`--allow-addons` is needed for the canvas; `process.dlopen` took a file outside the readable folders). What speaks for documents: no reader or parser that is loaded names `dgram`, `dns` or a server
  (only `@napi-rs/canvas` names `http(s)`, now closed). A test keeps it so: after one document of every format, `process.moduleLoadList`, or a trap on their functions, shows no use.
- **Not yours to do**: a second allow entry. It is a question for the chain session, in the report word for word: may `packages/intake-docs/src/process/doors.ts` be added, with `{ "file": "packages/intake-docs/src/process/doors.ts", "reason": "the reading process of documents: imports node:net, tls, http, https, http2, dgram, dns
  and module only to replace their functions with ones that throw, before any parser loads; it calls none of them" }` and the same exception in imports.test.ts? Tried in a scratch file: every door above was then refused, still in JavaScript only. Real guarantees would be Node 25 or later, or the reader as a service without a way out.
- The traps of no-network.ts and email.test.ts replace `connect` before the entry does, and the entry then takes their place: a trap must still see a call that is refused (for example by wrapping the value the entry sets). Their controls must show it.

**The documents**, in this commit:
- docs/DECISIONS.md, in the track's section: `- OWNER (22 December 2026, in the conversation of the chain session, which reported it; asked "should I allow that one file (packages/intake-docs/src/process/host.ts) in the two process-spawning security checks, or keep the checks unchanged?"): "Allow the one file". ...`, then the three limits (one
  named file, both checks, an independent review), "Answers D12 with option (a)", and that D12's words "no rights" said more than Node 22 gives, with the table above in one sentence.
- docs/OPEN_QUESTIONS.md: row D12 goes; the head says D12 was answered on 22 December 2026 with option (a), and where; its number of open questions is counted from the rows. 12.TIMP-9 in docs/HUMAN_TODO.md: `(done 22 December 2026: ...)`, the text kept.
- 10.1 says "makes no network call": correct it, and whatever else says more than the tests, in place and short.

**imports.test.ts**: `src/process/host.ts` alone may import `node:child_process`; it may name no other starter and no network module, `fetch` included (the allow entry takes the file out of `egress-only`). A case for each, and one that a neighbour is still refused.

**Settled by the chain session (22 December 2026, 12:18 UTC).**
- No entry for `doors.ts`: a second file is the owner's to allow and the owner is being asked. Build so that a later yes is one small step: the place in `entry.ts` where the network would be closed is one line. The tests of the open doors exist and pass by **stating the gap**
  (UDP, DNS and listening are expected open, with the reason in the test's name or a comment): never a skipped test. The question stays in the report.
- Say in plain words, in the allow-list reason (short), at D12's answer, in the design (10.1 or D14) and in the report: (1) what the runtime refuses and what is only closed in JavaScript; (2) UDP, DNS and listening are open unless `doors.ts` is allowed, with the smallest example; (3) memory can pass 512 MB for a moment before the kill
  (558 MB measured); (4) what ends the child when the calling process itself is killed, for each place the code runs (a hosted function, the worker), and that a child stuck in a loop cannot notice; (5) whether the hosted functions allow a child process at all is untested.
- For (4) add what is possible without a shell string or a new allowed file: the child ends itself when its input closes, with a test that kills the caller (a waiting child is gone, by pid; a looping one is named as the limit).
- For (5) add one line to docs/HUMAN_TODO.md beside 12.TIMP-9, marked as Claude's work and not the owner's (accounts: docs/ACCOUNTS.md): on a deployed preview, check that a hosted function can start this process, that `/proc` and the limits work there, and what the child can reach; the feature key of door C stays off until that check has passed.
  The step deploys nothing itself.

## Done when

- `test/host.test.ts`, through the shipped runner: every row of the table, tried inside the child against a TCP server and a UDP socket of the test that count what arrives; the environment is `{}` although the parent's holds a key and `HTTPS_PROXY`; the command line (`/proc/<pid>/cmdline`) equal for two documents whose bytes, hint and `detail` differ, one with `--inspect` and quotes in it;
  another entry and a wrong `maxMemory` throw; an endless loop is gone at the shipped 5,000 ms, typed arrays past `maxMemory`, each by pid; `runner.ts` exports only `processRunner`
- it prints `Doors: <n> closed (net, tls, http, https, http2, raw socket, unix socket, fetch, WebSocket, EventSource); <m> open (dgram, dns, listen, TCP handle)`, each name put where the attempt put it
- `node tools/checks/selftest.mjs` and `pnpm test tools/checks/test/script-sandbox tools/checks/test/egress-only` pass
- the report has: `Checks changed:` with `git diff` of the two files under tools/checks word for word; `Doors:`; `Guaranteed by the runtime:`; `Closed in JavaScript only:`; `Open:`; `Smallest example:` (the shortest code that sends a byte out of the child, and whether any document reaches it: if one does, first and in capitals);
  `For the chain session:` (the question above; a caller that is killed, not one that exits, leaves a child in an endless loop running); `Design gaps:`
- the commands of the gate note pass and the report has its lines, the full `pnpm verify` included

## Out of scope

- The hosted build, use by the server, any switch (TIMPU); docs/ARCHITECTURE.md (S13); a second allow entry; another Node version.

## Do not change

Everything outside the paths of "Owns". No other check, test or limit is changed or loosened, for no reason; if the step cannot be done inside that, report it.

Exception, in every step: `packages/intake-docs/test/shapes.test.ts` lists exactly what the package's two entries export. A step whose brief
makes an entry export a new name adds that name to the list there (the list stays exact and complete; no other line of the file changes).

## Rules of this package

- `src/process/host.ts` is the only file of `src` that names `child_process`; none names a thread, a cluster or `getBuiltinModule`; no module name is
  put together, and nothing goes where a check does not look.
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
- Time: all test files of the package together at most 100 s, hooks counted; what this step adds at most 7 s (the shipped 5,000 ms once, everything side by side). Never fewer cases to save time. Measured by the gate with one worker (`--maxWorkers=1`), a step that needs more repairs the cause (small fixtures built once a file, no document read again unless the brief asks for it, no sleeping); the number does not move and no case is dropped or moved out of the package.
- docs/DECISIONS.md is over 2 MB and the other shared documents are large: never open them whole. This track's section:
  `awk '/^## Final build, track TIMPU1$/{s=1} s' docs/DECISIONS.md`. Add a line `- TIMPU1S14: ...` at its end for each choice the brief left to you.

## Existing code first

test/node-runner.ts is the code; packages/script-sandbox/src/local.ts was its pattern. No package is needed. Rule 14 of the builder's rules applies to anything else. Report line `Rule 14:`.

## Gate note (autobuild/CHAIN_C.md, differences 5 and 8)

The gate runs these; each must exit 0 before you report. Do not open `autobuild/plan.json`; a check that is itself wrong is reported, not changed.

    node autobuild/steps/timpu1-checks.mjs guard TIMPU1S14
    node autobuild/steps/timpu1-checks.mjs tests TIMPU1S14
    node autobuild/steps/timpu1-checks.mjs report TIMPU1S14          # last, after the report is written
    node tools/checks/selftest.mjs
    pnpm test tools/checks/test/script-sandbox tools/checks/test/egress-only
    node tools/verify.mjs --only typecheck
    node tools/verify.mjs --only lint
    node tools/verify.mjs --only check

The full `pnpm verify` is not in the gate (1,150 to 1,570 s here, 1,000 s allowed). You run it once, last, when all else passes; read only
the tail of its log:

    pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/timpu1-verify-TIMPU1S14.json
    (pnpm verify > .tmp/timpu1-verify.log 2>&1; echo "exit $?" >> .tmp/timpu1-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpu1-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpu1-verify-TIMPU1S14.json    # only after "exit 0"

Start no other verify while it runs, and change nothing but `docs/` and your report after it began. A later attempt needs a run of its own.
Report line: `Verify: exit 0 in <s> s`, never for a run with a red test: a test of this package is repaired; one of another package that this step
does not touch is run alone and noted, then the whole runs again. Leave no process running.

**The reviewer** runs the commands above. This replaces the full `pnpm verify` of reviewer rule 4 and of the reviewer's prompt; only a review that
changed a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md` runs it, with the `Verify:` line in its own report.
The reviewer has seen none of the work and first writes its own list of ways, before opening the builder's report. It answers three questions by trying, each with what was tried: can anything else now start a process
(another file, `childRunner` or an entry of one's own through the package's exports or a relative path, the child itself); can a value of a document or a tenant reach the command line, the environment or a file path; does each limit really end
the child (time, memory, `signal`, the caller's end)? It also reads the diff of tools/checks line by line and holds every sentence on the network against a test. A finding is repaired with a test that failed before; none stays open but the killed
caller's looping child and the open row of the table, which are named, not hidden.
