# TAS1S03a · Review

No changes needed.

Second try: the gate's lint was red only because my first test run, started in `packages/server`, left 54 test mails (all to `example.test`, 12:07 UTC) in `packages/server/.tmp`; I removed that folder and `node tools/verify.mjs --only lint` is ok (exit 0). The only other trace of that run is vitest's git-ignored cache `packages/server/node_modules/.vite`, left in place.

## What was checked

Read: the brief, the whole diff, and around it `turns/{store,call,tools}.ts`, `ai/{loop,grounds,clip}.ts`, `checkWrite`, `getMany`, `normalizeValue`, `checkButtonStart`, `canonicalJson`, `runModelSteps`, migrations 4611 to 4613.

The three questions of the brief:

- **One insert.** `insertProposals` is the only insert of `tenant.ai_proposals` in the sources of `packages`, `apps` and `tools`; the other one found is the test helper of TAS1S01.
- **The tolerated id.** `unsaved` is built only from rows of this turn and this user (`proposalsOfTurn` filters tenant, user and turn). It holds open creates within their hour, compared by type. A link to anything else gets one answer (`unknown_record`), whether the record is hidden, of an unreadable type, or not there. A workflow on such an id still passes every check of `checkButtonStart` but the reading of the record. The proposals named are looked at again under the turn's lock.
- **The hash.** `canonicalJson` keeps types, order of lists and nulls apart, `kind` is always in the text, and ids and values are the normalised ones of `checkWrite`. Two different changes give different texts; only the version of an update and the record id of a create are left out.

Also:

- **One transaction and order of locks.** Turn first, then key, count, insert, entry. A lost lease, a cancel, a full turn or a throw of `also` rolls everything back. `waiting` and `shown` are emptied only after the commit.
- **Calls beside each other.** Two proposals of one run would both write the same waiting reads. That cannot happen: `runCall` sets `toolCallConcurrency: 1`, and the SDK waits for a running tool at a time limit.
- **Counting.** The counters of `storeInTurn`, `countStep` and `last()` count each call once.
- **Grounds.** The fit is asked before the row is stored, `holdsValues` holds back later reads, and a repeat adds nothing.
- **Row without a conversation.** `scopeOf`, `proposalHeld`, `lockOpen` and `decide` refuse with `not_open` before any write; a colleague and another tenant get `NOT_FOUND`.
- **Audit and event**: ids, kind and type only.
- **Tests.** Each "Done when" item has a test that uses the real database and store; none was weakened. `turn-tools.test.ts` only moved its helpers and gained the four tools. No frozen contract file and no path under "Do not change" is in the diff.

## Commands

- `npx vitest run packages/server/test/assistant/ packages/server/test/ai/actions.test.ts packages/server/test/ai/model-callers.test.ts` from the root (first try): `Test Files 27 passed (27)`, `Tests 1594 passed (1594)`.
- The earlier run from `packages/server` had 21 red files. It was started in the wrong folder, with a filter that also took in `test/assistant-files`; I did not look into its failures one by one. The run from the root is the valid one.
- `node tools/verify.mjs --only lint` (second try): `verify: ok in 10.3 s`.
- `--only typecheck`, `--only check` and `pnpm verify` were not run by me, as the brief says when no file of the step changes. The builder's log ends with `VERIFY-END exit 0 in 2565 s` and is newer than the step's source files and its new test file.

## Notes for later steps (no fault of this step)

- **TAS1S05**: `ToolAnswer.stored` lets an answer pass the wrapper without the size bound, the check of the grounds and an entry in `calls`. Only `chatProposal` sets it today. When registered tools get their path of proposals, only `storeInTurn` should lead to it.
- **TAS1S06a**: once a turn's proposal has its conversation, the chat's Confirm accepts it without looking at `depends_on` (the builder's report says so too).
- The builder's red test of the first full run (`limits/status.test.ts`, order of quotas) was not examined here; it is outside the diff.
