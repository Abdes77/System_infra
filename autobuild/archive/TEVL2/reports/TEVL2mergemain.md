STATUS: DONE

# TEVL2: repair of the inbox evaluation after the merge of main (b069e2035)

## What broke

1. 32 of 357 tests of `packages/server/test/inbox-eval` and `packages/ai-evals` failed, all in `bot.test.ts`, `cli.test.ts` and `inbox-eval.test.ts`. One cause: `decideTurn` (`packages/server/src/inbox/ai/reply/generate.ts:411`) has a sixth argument since TSCH2S05b, `reach` (`db`, `features`), and `ReplyContext` holds `conversationId`, `lead`, `toldWithTools` and `playbook`. The port (`bot.ts`) passed none of them, so every turn that got past the situation threw. No second difference was behind it.
2. `pnpm lint`: `noFloatingPromises` at the end of `packages/server/test/inbox-eval/cli.ts`.

## What changed (only `packages/server/test/inbox-eval`, `docs/DECISIONS.md`, this report)

- `seed.ts`: `EVAL_FEATURES` (`inbox.core`, `inbox.ai.reply`), the one list the tenant is granted and the turn is told of.
- `bot.ts`: `decideTurn` gets `{ db: getTenantDb(tenantId), features: EVAL_FEATURES }`, as `reply/job.ts:186` does; the context gets `conversationId`, `lead: null` and `playbook: null`. The runtime state of `withInboxEval` names the same features (it was an empty list).
- `cli.ts`: a rejected `main` prints `ai:eval:inbox: <error>` and ends with exit 3 (the command's code for a run that says nothing). No suppression.
- `bot.test.ts`: one new test, that the seeded tenant's own runtime row is active, has `EVAL_FEATURES` and has none of `knowledge.core`, `knowledge.playbooks`, `schedule.core`. It fails when a plan starts to grant one of them, so the port cannot drift from the tenant unnoticed.
- Header comments of `fixtures/businesses.ts`, `fixtures/profiles.ts`, `fixtures/personas.ts` and `checks.ts`: "this inbox books nothing" and "reads no knowledge store" are now said of the evaluation's tenant, as main's inbox can do both.

The parts of the new turn, decided one by one:

| Part | The evaluation's tenant | Why |
|---|---|---|
| Core facts, `look_up_facts` (TKNW2S01) | not on | `knowledge.core` is off unless granted, and the job reads them only with it (`job.ts:173`). The businesses' facts are in their AI settings; six businesses share one tenant, whose knowledge base could speak for one |
| Published playbook (TKNW2S07) | not on | `knowledge.playbooks` is off (`job.ts:175`); `playbook: null` is the built-in playbook of the trade, as before |
| Booking tools (TSCH2S05b) | not on | `schedule.core` is off and no schedule is bound (`tools/schedule.ts`, `scheduleTools.tools`) |
| The lead of the turn, `toldWithTools`, the proof of an email's sender | left out (`lead: null`) | no lead is stored, and they decide only over tools that act for the lead (`generate.ts:454`) |
| Live booking in a handover (TSCH2S06b), notices of marked emails | left out | the reply job's own work after or before the turn, as the commit and the claim are |

## Expectations changed

None. No expectation, limit or test was changed, removed or skipped.

## Commands

| Command | Exit | Result |
|---|---|---|
| `pnpm test packages/server/test/inbox-eval packages/ai-evals` before | 1 | 32 failed, 325 passed (357) |
| the same after | 0 | 24 files, 358 passed; 11.15 s for both parts together |
| `pnpm ai:eval:inbox` | 0 | HARNESS CHECK PASSED: 34 conversations of 34 scenarios |
| `pnpm ai:eval:inbox --stand-in-report --out .tmp/tevl2-report` | 0 | the same, five files written |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side | 0, 0, 0 | |
| `cli.ts` under tsx with a `console.error` that throws once, so `main` rejects | 3 | `ai:eval:inbox: Error: reporting broke` |
| one-off `tsc` over `src` and `test/inbox-eval` (`pnpm typecheck` covers `src` only) | 1 | no error in `test/inbox-eval`; the errors are in `test/ai-eval` and `test/inbox/support.ts`, which this repair does not touch |

The run still lists two failed model checks (`handoff_as_expected` at `hvac.one_word` and `remodeling.one_word`). They were there before the merge (`TEVL2S05.md`, `TEVL2S04b.review.md`): their scripts break a guard rule on purpose.

The full `pnpm verify` was not run, as asked. No process of this repair is left running.

Deviations: none.

Skipped: none. No live model call was made. The evaluation does not measure replies with the knowledge base, a published playbook or the booking tools on.

FINDINGS: none. No failure pointed at a defect in the product code.
