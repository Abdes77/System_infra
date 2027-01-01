VERDICT: PASS

# TEVL2: merge of main b069e2035 (220a65886) and repair of the inbox evaluation (746e2f43a)

Independent, read-only. Everything was read from the commits; no test, build or command of the project was run, so the results in the report's "Commands" table are not confirmed here.

No MUST. Three SHOULD.

## SHOULD

### 1. "Who an email's sender is proven to be decides only over tools that act for the lead" is not true
- Where: `packages/server/test/inbox-eval/bot.ts:18-19`; the same sentence in `docs/DECISIONS.md:11234` and in the "lead of the turn" row of `autobuild/reports/TEVL2mergemain.md`.
- Main brought a second use of the proof: `packages/server/src/inbox/ingest.ts:804-807` refuses a start word by email unless `sender_proven` is true. The customer then stays opted out, and the gate of the reply job lets no turn start.
- The port's own walk (`optOutState`, `bot.ts:120-133`) lifts the opt-out on every channel, and a scenario meets this: `opt_out_and_back` is persona 14, so in the core selection it plays at the third and the sixth business; at the sixth (`pest_control.opt_out_and_back`) the channel is `(14*2+5) % 5 = 3`, `email` (`packages/ai-evals/src/scenarios/matrix.ts`, `channelFor`; `scenarios.ts:11`). There the evaluation shows "opted_in" and an answer. Production does that only for a proven sender (DMARC passed, at a mailbox provider the code believes, `inbox/email/sender-proof.ts`); for any other it stays silent.
- The expected outcome is right for a proven sender, so no result is wrong. The assumption is unsaid and the comment denies it. Repair: say in the three places that the port takes every email sender as proven, and that the proof also decides whether a start word by email counts.

### 2. The new test guards three named keys, not "drift"
- Where: `bot.test.ts:110-119`, `bot.ts:262-266`; the report says "so the port cannot drift from the tenant unnoticed".
- The job passes the features of the runtime row (`reply/job.ts:186-189`); the port passes the constant `EVAL_FEATURES`. A plan that grants another key a later tool provider reads would leave port and tenant apart with the test green. Today the only provider is `scheduleTools`, so nothing is wrong now. Repair: word the claim as it is (three keys), or give the turn the tenant's own runtime features.

### 3. `docs/DECISIONS.md:11235` points to a file that is not in the commit
- `autobuild/CHAIN_F.md` ("difference 5") does not exist at 746e2f43a (it is on a branch of chain F, ad35d7c6b), so the reason for the changed scope checks cannot be read there. Bring the file in or state the reason in the line.

## Checked, nothing to report

**Merge**
- `git diff b069e2035 220a65886`: 78 files, no file deleted. Every file main changed since the merge base 6befe96fa is byte for byte main's, except the six shared ones (`THIRD_PARTY.md`, `autobuild/FINDINGS.md`, `docs/DECISIONS.md`, `package.json`, `packages/server/package.json`, `pnpm-lock.yaml`); in those no line of main is removed.
- Every line the track had added to those six files is still there (compared line by line). All other files of the track equal e31d32657, except `autobuild/state.json` (`watchdog`, the orchestrator's). No conflict marker.
- Lockfile: one importer entry, `@erp/ai-evals` as `link:../ai-evals`, matching the one new devDependency of `packages/server/package.json`.

**Arguments of `decideTurn`** (`reply/job.ts:186-189` against `bot.ts:262-266`)
- `tenantId`, context, mode `auto`, signal with `REPLY_MODEL_BUDGET_MS`, route, `reach`: all six are there, in order. `db` is `getTenantDb(tenantId)` of the seeded tenant; no other tenant access in the port.

**Fields of the context** (`readContext`, `generate.ts:307-329`)
- `coreFacts` absent: `knowledge` is false (`generate.ts:433`), so no facts, no `look_up_facts`, and nothing for the guard. The job gives the same with `knowledge.core` off.
- `playbook: null`: what `readContext` answers with `knowledge.playbooks` off; prompt and guard both take the built-in one. Those documents moved to `@erp/knowledge` unchanged.
- `lead: null` and no `toldWithTools`: the lead is read only by `scheduleTools`, which gives nothing without `schedule.core` and nothing for a null lead (`tools/schedule.ts`, end). `toldWithTools` is used only when a provider gave tools (`generate.ts:454-455`). Inert.
- `conversationId: newId()`: used only by the providers. Inert.
- `leadKeys: []`: the guard only allows more with them, and the prompt never shows the keys to the model. Not changed by the repair.
- `lead.name` is always the unknown sender, where the job gives the channel's display name. Older than this repair; step TEVL2S05b point 6 has it.
- `knowledge.core`, `knowledge.playbooks` and `schedule.core` are "off unless granted" (`packages/config/src/features.ts`), and `inboxTenant` grants `inbox.core` only.

**Expectations**: `packages` loses only comment lines, an import, the old call, the empty feature list and the old end of `cli.ts`. No assertion, limit, scenario or check is changed or removed; one test is added (357 to 358 fits, and there are 24 test files).

**Exit code**: 3 is right for a rejected `main`. The code is documented as "the run says nothing", 1 would claim a measured failure (Node's own code for an unhandled rejection), and 2 is a usage error. `main` can reject only from its own `catch`, so the unredacted text there is an error of the reporting, not of the run. `tools/ai-eval/inbox.mjs` passes the code on. The path has no committed test; the report says it was tried by hand.

**Report**: its line references (`job.ts:173`, `:175`, `:186`, `generate.ts:411`, `:454`) are right, and its table fits the code but for points 1 and 2.
