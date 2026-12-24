# Spec of track TAS8: what the assistant may do

Part 46, the assistant (`docs/design/part-46.md`; read its sections "In plain language", D2 to D6, 3 (4600, 4601), 4.1, 5, 6). Every procedure
of the API becomes an action of the assistant behind one gate, with a class that says whether it runs, asks or is refused. No model is
called in this track. Needs: nothing. Migrations `4600` (tenant), `4601` (platform); numbers 4600 to 4609 are this track's.
Step ids `TAS8S01` and on. Branch `claude/final-build-tas8`.

Rules that bind every step: `CLAUDE.md`; section 10 (the bar), 13 (models) and 14 (context) of
`autobuild/COORDINATION.md`. Step gates run the step's own checks plus `node tools/verify.mjs --only typecheck`,
`--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
`packages/i18n/locales` in every language file there. Nothing here may stop a hosted app from starting when a variable is missing.
Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

## Where the track starts

- `packages/server/src/middleware/rpc.ts`, `rpcStage`, `afterState`: after the tenant state is read it checks `stageRefusal`, the feature key,
  builds the access (`withAccess`), checks `meta.grant` with `holdsAnyGrant`, then `meta.quota` with `quotaRefusal`. These checks
  exist only there. The session, the host and the rate limits stay there.
- The contract: `packages/api-contract/src/contract/index.ts`; `eachProcedure`, `contractToJson` (`json.ts`). About 215 procedures. The handlers:
  `procedures` in `packages/server/src/procedures/index.ts`. `call(procedure, input, { context })` of `@orpc/server` 1.17 runs one in process.
- A per-group folder with a check that every procedure has an entry already exists as a pattern: `packages/server/test/isolation-inputs/`.
- `countDailyKey` (`packages/server/src/ai-limit.ts`): a daily counter under any key.
- `Grounds` (record ids by type an answer drew on) is `Record<string, string[]>`; T13D has it in `ai/grounds.ts`. If T13D is not in `main`,
  declare the same type in `assistant/rules/types.ts` and leave one line for TAS1 to join them.
- There is no switch over all tenants for a feature; `feature` changes reach a tenant within 30 s (`platform_api.tenant_runtime`).
- Staff procedures: `packages/server-admin/src/procedures/`, contract in `packages/api-contract-admin`.

## Requirements

- **Q46.1 One gate.** `gateProcedure(ctx, meta)` in `packages/server/src/middleware/gate.ts` holds the checks stage, feature, grant, quota in the order and with
  the answers of today; `rpcStage` calls it. Its behaviour does not change: `packages/server/test/request-path`, `billing-stage`, `limits` and `permissions` pass with no test
  edited. The access is still built between feature and grant.
- **Q46.2 The rules.** `packages/server/src/assistant/rules/<group>.ts`, one file per contract group, with `defineRules` and the types of design 4.1. Every
  procedure of the contract has one row with the class of design D4. `about` is one English line for the model. A `never` row has `why` and, where there is one, the page to open.
- **Q46.3 The check.** `tools/checks/assistant-actions.mjs`, in `tools/checks/index.json` with a self-test: fails for a procedure without a row, a row
  without a procedure, a `read` row on a procedure whose `effect` is not `read`, a class below `always` for a procedure whose last name part starts with `remove`, `delete`, `send`, `publish`, `rollback`, `invite`, `pay`, `post` or
  which carries a grant and `effect: 'change'`, a `never` row without `why`, and any class but `never` for a procedure whose `scope` is not `tenant` or whose `access` is `lazy`. It also fails when a server file reads record events from the outbox (`onEvent` on a `record.` topic, or the topics `record.created` or `record.updated`, as `jobs/workflows-trigger.ts` does; the store that writes them aside) and has no `registerRecordReaction` (Q46.14). Its message says where to add the row or the registration; `docs/HOWTO.md` has "Tell the assistant about a new procedure" and "Tell the assistant that something reacts to a save".
- **Q46.4 Finding.** `findActions(ctx, { query, limit })`: at most 10 rows this user passes at the gate and whose class is not `never`; path, title, `about`, class, input schema as JSON Schema cut to
  4,000 characters. Words are matched over path, `about`, title and synonyms in the row; no model, no table. What the user may not use is absent, not "forbidden".
- **Q46.5 Running.** `runAction(ctx, path, input)`: row; `NOT_FOUND` when `meta.scope !== 'tenant'` or `meta.access === 'lazy'` (`rpcStage` tests the address before the part that becomes the gate, so the gate alone would let `tenants.mine` through); gate; then `call`. A support session, a preview header and a portal visitor are refused before. An `ORPCError` becomes `{ ok: false, code, issues }`; a
  `TenantBusyError` becomes `TENANT_BUSY` and is not reported (the interceptor of `RPCHandler` does that today and `call` goes past it); any other 5xx is reported as the request path does and answers `INTERNAL`. The output is given back whole to the caller; `forModel(output)` passes every text through `neutral()` (`knowledge/model.ts`; add the word `export` if it is missing) and cuts texts to 500 and the whole to 8,000 characters.
- **Q46.6 Grounds.** Each `read` row says which record ids its output holds, or `none`, or `overflow`. A test runs every `read` row on seeded data and fails when an id of a record stands in the output that the
  row did not name.
- **Q46.7 The card.** `cardOf(ctx, path, input)` gives `{ titleKey, rows: { labelKey | label, value, old? }[] }` from the input, with names of types, fields and records read through the caller's own
  store at the moment of the call; it is never stored. A member unknown to the row is shown with its name and value, never left out. An input that names a field hidden from the caller gives `hidden`, not a card. `statementOf(card, lang)` makes one catalog sentence of a card (action, record, each field with its new value), or null when it is longer than 400 characters.
- **Q46.8 Deciding.** `assistant/decide.ts`, `decide` and `permitCovers` pure, exactly design D4, D6 and 4.1. `Permit = { source: 'words' | 'file'; changes: { kind: 'create' | 'update'; typeId: string; recordId?: string; values: { fieldId: string; value: unknown }[]; used: boolean }[] }`, already resolved: `readPermit(answer, { typed, place, schema, names })` makes it from the
  model's pointers and drops a change when a piece is not literally in the typed parts, a type is not named by one of its names, a value does not parse for its field, or a name was not found exactly once. `permitCovers` answers the first unused entry with the same kind, type, record and **exactly** the same fields and values, else null. A `write` action other than a record's create or update is covered only by its row's own `covers`, else asked.
  `resolveName(ctx, typeId, name)` finds exactly one readable record whose label equals the name (case and outer spaces aside), through the caller's store; more than 50 candidates, none or two: null.
- **Q46.14 Reactions.** A registry in `assistant/reactions.ts`: `registerRecordReaction(name, (ctx, typeId, event) => Promise<boolean>)`; `reactsTo(ctx, typeId, event)` asks every entry and is true when one is; an error counts as true. First entry `workflows`: the tenant has `workflows.core` and the published configuration has an enabled workflow whose record trigger names the type and event (`matchRecordEvent`'s rule without its `fields` and `when`, so rather once too often). A reader that reaches nobody registers too, always false, with its reason in a
  comment: today `jobs/formula-recompute.ts` and `jobs/record-jobs.ts`. T09E's webhooks and parts 43 and 44 register their own; the check of Q46.3 asks for it.
- **Q46.9 The switch.** Tenant `4600`; `assistant.settingsGet`, `assistant.settingsSet` (own row only, through `commitChange`, audit `assistant.settings`); both of class `never`.
- **Q46.10 The stop for all.** Platform `4601`; `platform_api.assistant_mode()`; `assistantMode()` cached 5 s per process, the last known value for at most 5 minutes when the read fails, then `off`; staff `assistantSwitch.get`, `.set` (staff permission `jobs.manage`, audit row with the reason).
- **Q46.11 Features.** `assistant.core`, `assistant.autosave` with the descriptions of design 4; in no plan.
- **Q46.12 Isolation.** Case inputs for the two procedures; attack cases 1, 2, 4, 10 and 17 of design 5.2.
- **Q46.13 Documents.** `docs/ARCHITECTURE.md`, `docs/HOWTO.md` (the two sections of Q46.3), `docs/THREAT_MODEL.md` (section 5.3), `docs/RUNBOOK.md` (stopping the assistant), `docs/plan/decisions/023-ai-layer.md` ("Harness", with the text of design section 11, point 1), `docs/DECISIONS.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KAS1 same answer through both doors, on a workspace address | 100 % of all procedures, those of the sign-in address counted, for 4 roles, feature on and off, stages open and restricted | `pnpm test packages/server/test/assistant/parity.test.ts` |
| KAS2 generated decisions | 0 of 10,000 differ from a table of expected answers written from design D4 and D6 by the step's reviewer, not from `decide`; `always` and `never` never give `run` | `pnpm test packages/server/test/assistant/decide.test.ts` |
| Time of `findActions` | at most 5 ms at p95 over all procedures | printed by its test |
| K6, request path | not slower than `autobuild/kpi.json` at the start by more than its noise | `pnpm kpi:k6` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: no screen, the keys are off. The request path does the same checks in the same order.

## Independent review

Step S11, on Fable at high effort, before the merge: this decides what the assistant may do for a user (`autobuild/COORDINATION.md` section 13, point 1).

## Frozen clauses changed

`docs/contracts/permissions.md`, new clause 5.6, wording in design section 6 (5.5 is T13D's; if T13D is not merged the number stays 5.6). With a `- CONTRACT` line and the review of its step.

## Out of scope

The model, turns and proposals (TAS1); rows for procedures of tracks not yet merged (they add their own, the check asks for it); bulk actions.

## Decisions taken by default

- One row per procedure in the server, not in `ProcedureMeta`: the public contract stays as it is.
- When a class is in doubt, the stricter one is taken.
- If the platform row cannot be read for 5 minutes the assistant is off: it is the emergency stop.

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| Staff: show and change the mode with a reason | `assistantSwitch.get`, `assistantSwitch.set` |

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on
the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAS8S01 | The gate | build | Q46.1; the existing suites unchanged. `pnpm test packages/server/test/request-path packages/server/test/billing-stage packages/server/test/limits` | opus, high | opus, high | Q46.1 |
| TAS8S02 | Tables, keys | build | `4600`, `4601`, Drizzle, factories, grants, definer function. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q46.9, Q46.10, Q46.11 |
| TAS8S03 | Rule types, the check | build | Types, `defineRules`, the check with fixtures, rows of `records`, `comments`, `workflows`, `approvals`. The check's self-test | opus, high | opus, high | Q46.2, Q46.3 |
| TAS8S04 | Rows, first half | build | Groups `ai` to `knowledge` as design D4. `pnpm check` | sonnet, medium | opus, high | Q46.2 |
| TAS8S05 | Rows, second half | build | Groups `limits` to `workflowHooks`; the check goes live. `pnpm check` | sonnet, medium | opus, high | Q46.2, Q46.3 |
| TAS8S06 | Running and finding | build | `runAction`, `findActions`, `forModel`. `pnpm test packages/server/test/assistant` | opus, high | opus, high | Q46.4, Q46.5 |
| TAS8S07 | Grounds and cards | build | Q46.6 over all `read` rows; cards. The same suite | opus, high | opus, high | Q46.6, Q46.7 |
| TAS8S08 | Deciding | build | `decide`, `readPermit`, `permitCovers`, `resolveName`; the registry of reactions with its part of the check and fixtures; KAS2. `decide.test.ts`, `pnpm check` | opus, high | opus, high | Q46.3, Q46.8, Q46.14 |
| TAS8S09 | Settings and the stop | build | Procedures for users and staff, the cached mode. Tests, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q46.9, Q46.10, Q46.12 |
| TAS8S10 | Both doors compared | test | KAS1, attack cases; clause 5.6. `parity.test.ts`, `node tools/checks/frozen.mjs` | opus, high | opus, high | Q46.12 |
| TAS8S11 | Independent review | review | What design 5.4 lists for TAS8; findings repaired, each with a case. `node tools/checks/findings.mjs --closed TAS8S11` | opus, high | **fable, high** | all |
| TAS8S12 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K6 compared; Q46.13 | sonnet, medium | sonnet, medium | Q46.13 |

Order: S01 and S02 first (independent of each other); S03; S04 and S05 after S03; S06 after S01 and S03; S07 after S05 and S06; S08 after S03; S09 after S02; S10 after S07 to S09; S11, S12.
