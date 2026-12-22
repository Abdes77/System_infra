# TIMPU1S14 · A runner for production (WAITING FOR THE OWNER, not in autobuild/plan.json, not to be built)

This step stands outside the plan on purpose: `ab.mjs` can leave a step out only after an agent was sent to it. Nothing depends on it. It is built, by whoever the chain session names, only when the owner
has said yes to the two changes below, with that answer quoted in docs/DECISIONS.md. A yes by any session is not the owner's.

## Outcome

`packages/intake-docs/src/process/host.ts` exports `processRunner(): ReaderRunner`, which starts the entry as a child process of Node with the restrictions the tests already prove, so that a server can read documents.

## The two changes the owner decides

Two checks refuse every production file that starts a process, but for one named file. Each gets one more named file; no rule becomes wider than that name.

1. `tools/checks/script-sandbox.mjs` (rule Q19.7): today `const CHILD_PROCESS_HOME = 'packages/script-sandbox/src/local.ts';`, compared with `rel !== CHILD_PROCESS_HOME`, and named in the message. It becomes a set of two files, `packages/script-sandbox/src/local.ts` and `packages/intake-docs/src/process/host.ts`, compared with `!CHILD_PROCESS_HOMES.has(rel)`; the
   comment and message name both. Its self-test gets a case for the second file and one that a neighbour, `packages/intake-docs/src/process/parent.ts`, is still refused.
2. `tools/checks/egress-allow.json`: one entry, `{ "file": "packages/intake-docs/src/process/host.ts", "reason": "..." }`; the reason says: starts the document reader's Node child process (design part 40, D14), with Node's permission model (reads the package and its dependencies only, no writing, no processes, no workers), an empty environment, no code from strings, killed at 5 s a page or
   512 MB; it makes no network call of its own. The check fails on an entry whose file does not exist, so entry and file come in one commit.

What it means for the owner: unlike `local.ts`, which runs in development only, this one would start processes in production, on bytes a customer uploaded. What the child could still do: open a network connection (Node's permission model does not cover it; the entry refuses `fetch`, not `node:net`) and run the canvas's native code.
The other way, a service of its own, is in docs/HUMAN_TODO.md.

## Read

- docs/design/part-40-documents.md: 10.1, D14; packages/intake-docs/test/node-runner.ts, test/process.test.ts, src/process/**

## Owns

- packages/intake-docs/src/process/host.ts, a second entry `./process` in its package.json, test/process.test.ts, the two check files and the self-tests of `script-sandbox` and `egress-only`, docs/DECISIONS.md, docs/ARCHITECTURE.md, docs/HUMAN_TODO.md (the item answered)

## Interfaces

- `test/node-runner.ts` moves into `host.ts`, its options `flags` and `entry` kept for tests and a built entry; `test/node-runner.ts` then only calls it, so every test of the package proves the shipped runner.
- `test/imports.test.ts` lets this one file import `node:child_process`. `src/index.ts` does not export the runner.

## Done when

- the owner's answer is quoted in docs/DECISIONS.md; `node tools/checks/selftest.mjs` (or `pnpm check:selftest`) and `pnpm check` exit 0
- all tests of the package pass through the shipped runner, with KIMP31 and KIMP32 at target; an independent review at opus high, by an agent that did not see the work, read the two changed checks
- `pnpm verify` ends with exit 0

## Out of scope

- The hosted build and any use by the server (TIMPU).
