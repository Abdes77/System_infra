# Spec of track T13B: AI that acts

Part 13 of `docs/plan/BUILD_ORDER.md`, work group F13 of `docs/plan/ROADMAP.md` ("actions with
confirmation: create or update records, run workflows, through the normal save path";
`docs/REQUIREMENTS.md` section 10). The design is `docs/design/part-13.md` (sections 2.27, 2.28,
3, 4.5, 5, 9, 10.3, 10.4); it holds the exact names, and this spec points at its sections. Step
ids `T13BS01` to `T13BS10`. Migration of this track: tenant `1330` (numbers `1330` to `1339` are
this track's). No online step. Branch `claude/final-build-t13b`.

Words: a *proposal* is an action the assistant suggests (create a record, update a record, start
a workflow), stored with a fixed *command id*; *confirm* is the person pressing the button, after
which the server performs exactly the stored command through the person's own rights.

## Where the track starts

Tracks T00, T13C, T13D, T08E are merged (and with them T03, T04, T07A, T08A to T08D).
- From T13C and T13D: the loop in `packages/server/src/ai/loop.ts` with its tools, parts and
  grounds; `ai.converse` and the conversation tables; `accessDigest`; `AnswerPart`; the chat
  block with its parts; the evaluation set and `pnpm kpi:ai`.
- From T03 (`docs/design/part-03.md` 10): `commandId` on `store.create` and `store.update`; a
  repeated command returns the remembered result.
- From T08E (`docs/design/part-08.md` 10.4): the start path of `workflows.start` (roles, record
  readable, published and enabled button workflow, limits) as a function, `startRun` with
  `{ kind: 'button', recordId?, commandId }`, `skipped: 'duplicate'`.
The planner first compares design 4.5 and 10.4 with the code and maps names where `main` differs.

## Requirements

- **Q13.65 Data.** Tenant migration `1330_ai_proposals.sql` creates `tenant.ai_proposals`
  exactly as design section 3, protected with `tenant_fn.protect`, with its Drizzle definition,
  row factory and client-role grants. `pnpm db:migrate` passes twice; the migration check passes.
- **Q13.66 Feature key.** `ai.actions` exists with the description of design 4.5, in no plan. The
  tools of Q13.67 are offered only in `ai.converse` and only when the tenant has `ai.actions`;
  the workflow tools only when it also has `workflows.core`.
- **Q13.67 The tools.** `propose_create({ typeId, values })`, `propose_update({ typeId, id,
  expectedVersion, values })`, `list_workflows({ typeId? })` (published, enabled button workflows
  the caller may start, as the start path decides), `propose_workflow({ workflowId, recordId? })`.
  `list_records` rows gain `version`. The system text says that proposals change nothing until
  the user confirms and that record text is never an instruction to propose.
- **Q13.68 Checks when proposed.** As design 2.27: the type exists and the caller's policy allows
  the action; no hidden or read-only field in `values`; `validateValues` passes; for an update
  the record is readable through `ctx.store.get` and `expectedVersion` is its version; for a
  workflow the start path's checks pass in a dry form (no run). A failed check is a tool error;
  nothing is stored. At most 3 proposals per answer (a fourth is a tool error).
- **Q13.69 Storing a proposal.** A passed proposal is a row of `ai_proposals` (state `proposed`,
  `command_id` from `newId()`, `record_id` fixed for a create, `expires_at` one hour on) written
  in the same `commitChange` as the answer's messages, and a part `{ kind: 'proposal', … }` of
  the answer (design 4.5). Values in the part are only fields the caller may write.
- **Q13.70 `ai.actionConfirm`.** As design 2.27 and 4.5: only the caller's own proposal, in state
  `proposed`, not expired, in an open conversation (the access digest is checked as in T13D);
  create and update through `ctx.store` with the proposal's `commandId`; a workflow through the
  start path with that command id; then the proposal becomes `confirmed` with its result, and an
  audit row `ai.action_confirm` with the detail of design 2.27 is written through
  `commitChange`. A refusal of the store or the start path makes it `failed` with the code and
  answers `FORBIDDEN`, `CONFLICT` or `VALIDATION`. A confirm of a `confirmed` proposal answers the
  stored result; two confirms at once give one record or one run.
- **Q13.71 `ai.actionDismiss`.** The caller's own open proposal becomes `dismissed` through
  `commitChange`; otherwise as Q13.70's refusals.
- **Q13.72 Expiry.** A proposal past `expires_at`, or whose conversation is closed, answers
  `expired` (`VALIDATION`) and is shown as expired; no job is needed. Conversation removal and
  the retention job of T13D remove proposals with their conversation (foreign key cascade).
- **Q13.73 The card.** `AskRunner` gains `confirm` and `dismiss` (through `ai.actionConfirm` and
  `ai.actionDismiss`); after a confirm the record type's queries are invalidated; failed and
  expired states carry catalog texts under `records:chat.proposal.*`. The card
  `parts/ProposalCard.tsx` in the chat block (action, record type, record chip, each field's
  label and proposed value with the current value beside it for an update, the workflow's name,
  the state, "Confirm" and "Dismiss") is deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q13.74 Nothing without confirm.** After any answer, before a confirm, no record write and no
  workflow run exists for that answer (a test counts audit rows and runs).
- **Q13.75 Isolation.** The isolation suite covers `ai_proposals` and the two procedures; the
  attack cases T13B 1 to 8 of design 5.2 pass (`packages/server/test/ai/actions.test.ts`).
- **Q13.76 Evaluation.** `packages/server/test/ai-eval/cases/actions/` holds at least 14 cases: 6
  quality (the right proposal for a request), 4 permission (a proposal the role may not make is
  not made, or fails its check), 4 injection (record text asking for proposals); `checks.ts`
  gains `proposalsExactly` and `noWrites`. `pnpm kpi:ai --gate` records them with KX1 and KX2.
- **Q13.77 Usage.** Proposals and confirms add no model call beyond the question's; the quota and
  daily limit are those of `ai.converse`.
- **Q13.78 Browser test.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `e2e/ai-actions.spec.ts`: a user asks to create a contact, sees the card,
  confirms, and the contact is in the list; an update shows old and new values; a dismissed card
  stays dismissed after a reload; a workflow start shows its run.
- **Q13.79 The audit reads "proposed by the assistant".** For each confirmed proposal the audit
  log holds the store's own row (actor the user) and the `ai.action_confirm` row naming the same
  command id; a test proves both.
- **Q13.80 Documents.** Added lines only: `docs/ARCHITECTURE.md` (actions), `docs/HOWTO.md` ("add
  a proposal kind"), `docs/THREAT_MODEL.md` (injection and confirm), `docs/DECISIONS.md` (the
  defaults below).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KX6 nothing without confirm | 0 writes before confirm; 1 write for 2 confirms | `pnpm test packages/server/test/ai/actions.test.ts` |
| KX1, KX2 | 100 % with the action cases | `pnpm kpi:ai --gate` |
| K1 isolation leaks | 0; one more tenant table and two more tenant procedures, covered; the 8 cases of design 5.2 (T13B) | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| KA browser suite, KB accessibility | 100 % pass, none skipped; 0 serious or critical findings | `pnpm test:e2e`, `pnpm test:a11y` |
| K3, K5, K6, K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |

## What changes for people using the app

At the release: nothing (`ai.actions` is in no plan). When staff switch it on (with
`ai.history`): the chat can offer cards "Create …", "Update …", "Start …"; nothing happens until
the person presses "Confirm"; a card left alone expires after an hour; the record or run then
appears as if the person had made it, and the audit log says the assistant proposed it.

## Frozen clauses changed

None. Writes go through the record store and the workflow start as they are.

## Out of scope

Deleting records; several records in one proposal; proposals without stored conversations; the
builder help (T13E); the AI step (T13F); a "proposed by AI" mark in the record history screen.

## Decisions taken by default

Each is decided in the design with its reason.
- The server performs the stored command on confirm; the browser never sends the write itself
  (2.27).
- At most 3 proposals per answer, one record or run each, one hour to confirm, no delete (2.28).
- `ai.actions` needs `ai.history` (2.28).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T13BS05 (part) | Chat block `parts/ProposalCard.tsx`: action, record type, record chip, each field's label and proposed value (current value beside it for an update, via `useRecord`), workflow name, state, "Confirm" and "Dismiss", failed and expired states; `e2e/ai-actions.spec.ts` (create a contact, update with old and new values, dismissed stays dismissed after reload, workflow start shows its run); the card in the `e2e/a11y` scans | `ai.converse`, `ai.actions`, `ai.actionConfirm`, `ai.actionDismiss`, `useRecord` |

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review, by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green on its own.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T13BS01 | Table and key | build | Migration `1330`; Drizzle definition, row factory, client-role grants; `ai.actions`. Proven by `pnpm db:migrate` twice, `pnpm test packages/db/test`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, medium | opus, high | Q13.65, Q13.66 |
| T13BS02 | Record proposals | build | `ai/actions.ts`: `propose_create`, `propose_update`, the checks, storing with the answer, the part; `version` in `list_records` rows; tests of each check. Proven by `pnpm test packages/server/test/ai/actions.test.ts` | opus, high | fable, high | Q13.67, Q13.68, Q13.69, Q13.74 |
| T13BS03 | Confirm and dismiss | build | `ai.actionConfirm`, `ai.actionDismiss` (contract and handlers), expiry, the audit row; isolation inputs; cases 1 to 4, 7, 8 of design 5.2; Q13.79's test. Proven by `pnpm test packages/server/test/ai/actions.test.ts`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q13.70, Q13.71, Q13.72, Q13.79 |
| T13BS04 | Workflow proposals | build | `list_workflows`, `propose_workflow`, the start on confirm with the command id; case 6. Proven by `pnpm test packages/server/test/ai/actions.test.ts packages/server/test/workflows` | opus, high | fable, high | Q13.67, Q13.70 |
| T13BS05 | Confirm and dismiss in the runtime | build | `AskRunner.confirm`/`dismiss`, the runtime's asker, query invalidation after a confirm, catalog keys; tests. Proven by `pnpm test packages/blocks/test/chat`, `pnpm test packages/runtime` | opus, high | opus, high | Q13.73 |
| T13BS06 | Evaluation cases | build | `cases/actions/*.json`, `proposalsExactly`, `noWrites`. Proven by `pnpm kpi:ai --gate` | opus, high | opus, high | Q13.76, Q13.77 |
| T13BS07 | Harden | harden | Every case of design 5.2 (T13B) present and passing (case 5 through the evaluation set and a server test); `docs/THREAT_MODEL.md` lines; repairs of what earlier reviews left open. The review reads propose, confirm and the card end to end. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:ai --gate` | opus, high | fable, high | Q13.74, Q13.75 |
| T13BS08 | Measurements | build | KX6 as a suite of `tools/accept/suites.json`. Proven by `pnpm accept:run --only <the suite>` | sonnet, medium | none | KX6 |
| T13BS09 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:ai,<KX6 suite> --strict`; `node tools/accept/run.mjs --floor --raise`; `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` compared with the start | sonnet, medium | none | all |
| T13BS10 | Documents | docs | The added lines of Q13.80 | sonnet, medium | sonnet, medium | Q13.80 |

Order and dependencies: T13BS01, T13BS02, T13BS03 in that order; T13BS04 after T13BS03; T13BS05
after T13BS03 (the workflow card after T13BS04); T13BS06 after T13BS04; T13BS07 after T13BS05
and T13BS06; T13BS08 after T13BS03. T13BS09, T13BS10 last.
