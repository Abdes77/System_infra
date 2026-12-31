# Spec of track T13D: stored conversations and answer components

Part 13 of `docs/plan/BUILD_ORDER.md`, work group F13 of `docs/plan/ROADMAP.md` (conversation
storage and retention; how answers are shown). The design is `docs/design/part-13.md` (sections
2.22 to 2.26, 3, 4.3, 5, 6, 9, 10.3); it holds the exact names, and this spec points at its
sections. Step ids `T13DS01` to `T13DS11`. Migration of this track: tenant `1320` (numbers `1320`
to `1329` are this track's). No online step. Branch `claude/final-build-t13d`.

Words: a *conversation* is one user's chat thread; *parts* are the pieces of an answer (text,
record chip, table, chart); *grounds* are the record ids the assistant read to write an answer;
the *access digest* is a hash of a user's role ids and compiled access policy; a conversation is
*closed* when the digest changed; a message is *withheld* when its grounds no longer all come
back from the store.

## Where the track starts

Tracks T00 and T13C are merged. From T13C: `askModel` with `task`, `route`, `usage`, `model`,
`stop`; `AI_TASKS`; `routeOf`; `countModelUsage`; the errors `AI_DECLINED` and `AI_UNAVAILABLE`;
the evaluation set under `packages/server/test/ai-eval/` and `pnpm kpi:ai`. The planner first
compares design 4.2 with the code.

Today `ai.ask` keeps nothing on the server; the chat block (`packages/blocks/src/blocks/chat/`)
holds the conversation on screen and shows answers as plain text; `AskRunner` in
`packages/blocks/src/hooks.ts` has `ask(messages)`. The loop is in
`packages/server/src/procedures/ai.ts` (`runAsk`, `TOOLS`, `SYSTEM_PROMPT`).

Read on `main` at the start: whether `defineSchedule` (part 2) exists (design 4.3 says what to do
either way); whether `effect` is in `ProcedureMeta` (part 1); whether `QUOTA_SITES` exists (part
6: add `ai.converse` under `ai.tokens_month`); whether `FAIR_USE` exists (part 6: add
`ai.conversationDays`); whether a registry of tables with person columns exists (part 12: add
both tables with `user_id`).

## Requirements

- **Q13.35 Data.** Tenant migration `1320_ai_conversations.sql` creates
  `tenant.ai_conversations` and `tenant.ai_messages` exactly as design section 3, protected with
  `tenant_fn.protect`, with Drizzle definitions, row factories and client-role grants.
  `pnpm db:migrate` passes twice; the migration check passes.
- **Q13.36 Feature key and limit.** `ai.history` exists with the description of design 4.3, in
  no plan. Limit key `ai.conversationDays`: default 90, values 1 to 3,650.
- **Q13.37 The loop moves.** `runAsk`, `TOOLS` and `SYSTEM_PROMPT` move to
  `packages/server/src/ai/loop.ts`; `procedures/ai.ts` re-exports them; `ai.ask` behaves as before
  (its tests pass unchanged).
- **Q13.38 Display tools.** With `ai.history` the loop also offers `show_record`, `show_table`,
  `show_chart` (design 2.25). Each call is checked: the type is readable for the caller; every
  field id is visible; `ids` 1 to 20 UUIDs, `fieldIds` 1 to 6; the chart's query passes
  `schemas.totalsQuerySchema`; at most six per answer. A failed check is a tool error result; a
  passed one records a part. `ai.ask` (without history) does not offer them.
- **Q13.39 Parts.** `AnswerPart` and its Zod schema in `packages/api-contract/src/schemas/ai.ts`
  exactly as design 4.3. An answer's parts are its final text, then the components in call order.
  Text is at most 8,000 characters.
- **Q13.40 Grounds.** The loop collects the ids of every record returned by `list_records` (and,
  later, any tool that returns records), by type, up to 200 in all; more sets `grounds_overflow`.
- **Q13.41 `ai.converse`.** As design 4.3: with `conversationId` null a conversation is created
  (title from the question, `access_digest`, `expires_at`); the stored messages of the
  conversation, as texts, go to the model before the new question; after the answer, one
  `commitChange` writes the user message and the assistant message (parts, stopped, grounds,
  model, tokens) and updates the conversation (`message_count`, `tokens`, `updated_at`,
  `expires_at`). No transaction is open while the model runs. A repeated `messageId` returns the
  stored answer without a model call. A refusal is stored as `stopped: 'declined'` with no parts.
  The daily limit, `ai_requests`, the token metrics and (with part 6) the quota apply as for
  `ai.ask`.
- **Q13.42 Refusals of `ai.converse`.** `NOT_FOUND` for a conversation that is not the caller's;
  `VALIDATION` codes `conversation_closed`, `conversation_full` (40 messages), `daily_limit`,
  `support_session` (a support session), `preview` (a preview request), `feature_off` (no
  `ai.chat`); `AI_UNAVAILABLE` from the adapter.
- **Q13.43 Closing.** `accessDigest(roleIds, policy)` as design 2.23. `ai.conversationGet` and
  `ai.converse` compute it; a difference closes the conversation through `commitChange` (audit
  `ai.conversation_close`), after which `Get` returns `closed: true`, `closedReason:
  'access_changed'`, `messages: []`, and `converse` refuses with `conversation_closed`.
- **Q13.44 Withholding.** `ai.conversationGet` passes each assistant message's grounds through
  `getMany` of the caller's store (slices of 200); a message whose grounds do not all come back,
  or that overflowed, is returned with `withheld: true` and no parts.
- **Q13.45 List and remove.** `ai.conversationList` returns only the caller's conversations,
  newest first, keyset-paged (`limit` 1 to 50, default 20), with `closed` as stored.
  `ai.conversationRemove` deletes the caller's conversation and its messages through
  `commitChange` (audit `ai.conversation_remove`); another user's id gives `NOT_FOUND`.
- **Q13.46 Retention.** Job `ai.conversations.expire` (design 2.26 and 4.3), once a day per
  tenant, deletes conversations past `expires_at` in batches of 500 through `commitChange` with
  the system actor (audit `ai.conversations_expire`, `{ count }`), and repeats until none is left
  (`again`). Its K1 case `tenant job ai.conversations.expire: …` exists.
- **Q13.47 The browser.** `AskRunner` gains the optional members of design 4.3; the runtime
  provides them only when `me.features` holds `ai.history` and `ai.chat`; without `ai.history`
  the block works as today. The chat block's conversation list (a select on narrow screens),
  "New conversation", delete with confirmation, closed and withheld states
  (`records:chat.history.*`) and the parts `RecordChip`, `PartTable` and `PartChart` are
  deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q13.48 Safe text.** `packages/blocks/src/blocks/chat/markup.ts` (pure) turns the text into
  headings, lists, bold and emphasis only; everything else, HTML and web addresses included, is
  text. No element that fetches anything is created. Unit tests for each form and for hostile
  input.
- **Q13.49 Frozen clause.** `docs/contracts/permissions.md` gains §5.5 (the design's §5.4; main uses §5.4 for file bytes) with the wording of design
  section 6, a `- CONTRACT` line and the review report of its step.
- **Q13.50 Isolation.** The isolation suite covers both tables and the four procedures
  (`packages/server/test/isolation-inputs/ai.ts`), and the attack cases T13D 1 to 9 of design
  5.2 pass (`packages/server/test/ai/conversations.test.ts`; the rendering cases through the unit tests of `markup.ts`).
- **Q13.51 Evaluation.** Cases under `packages/server/test/ai-eval/cases/chat/` gain at least 6
  more: 3 that expect components (`partsInclude` check added to `checks.ts`), 2 injection cases
  that try to make the assistant show other records, 1 permission case on a hidden field in a
  table. `pnpm kpi:ai --gate` stays at 100 %.
- **Q13.52 Documents.** Added lines only: `docs/ARCHITECTURE.md` (conversations, parts, closing,
  withholding, retention), `docs/HOWTO.md` ("add a component to answers"), `docs/RUNBOOK.md`
  (raising `ai.conversationDays`), `docs/THREAT_MODEL.md` (stored answers; rendering),
  `docs/HUMAN_TODO.md` (design section 8, T13D line), `docs/DECISIONS.md` (the defaults below).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation leaks | 0; two more tenant tables, four more tenant procedures and one job, all covered; the 9 cases of design 5.2 (T13D) | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| KX4 rendering | 0 elements that fetch anything made from answer content (the browser check is deferred with the screens, owner 9 December 2026) | `pnpm test packages/blocks/test/chat` |
| KX5 closing and withholding | 100 % of cases 2 and 3 of design 5.2 (T13D) | `pnpm test packages/server/test/ai/conversations.test.ts` |
| KX1, KX2 | 100 % (with the new cases) | `pnpm kpi:ai --gate` |
| KA browser suite, KB accessibility | 100 % pass, none skipped; 0 serious or critical findings | `pnpm test:e2e`, `pnpm test:a11y` |
| K3, K5, K6, K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |

## What changes for people using the app

At the release: nothing (`ai.history` is in no plan). When staff switch it on: the chat lists the
user's past conversations, kept 90 days; answers can show record chips, small tables and charts,
read with the viewer's own rights; when the user's roles or rules change, their earlier
conversations close; an answer that drew on a record the user can no longer see is hidden. A
support sign-in never stores a conversation.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/permissions.md` | §5.5 new (AI conversation text; the design's §5.4, which main uses for file bytes), wording in design section 6 | T13DS05 |

T13A's §5.3 and part 3's §5.4 (file bytes) are already there; this track adds §5.5 after them and, after
merging `main`, writes the merge line the guard asks for.

## Out of scope

Proposals and confirm (T13B); builder help (T13E); the AI step (T13F); semantic search; sharing a
conversation with another user; exporting conversations (part 11's export takes the tables when
it lists tenant tables); a "proposed by AI" mark in record history.

## Decisions taken by default

Each is decided in the design with its reason.
- Storage behind its own key `ai.history`; `ai.ask` stays for tenants without it and for support
  and preview (2.22).
- Closing on the access digest, not on `permissionsVersion` (2.23), decided lazily at read.
- Stored answers are withheld when their grounds no longer come back; at most 200 ids per answer
  (2.24).
- Parts are the final text, then at most six components, as references only (2.25).
- 90 days, 40 messages per conversation, deletion by the user and by a daily job (2.26).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T13DS08 (part) | Chat block: conversation list (a select on narrow screens), "New conversation", delete with confirmation, closed and withheld states (`records:chat.history.*`), the parts `RecordChip` (`useLabels`), `PartTable` (`useRecord`, "not available"), `PartChart` (`useTotals`, chart renderer) rendered through `markup.ts`; `e2e/ai-history.spec.ts`, `e2e/ai-rendering.spec.ts` (cases 5, 6); the block in the `e2e/a11y` scans | `ai.converse`, `ai.conversationList`, `ai.conversationGet`, `ai.conversationRemove` |

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review, by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green on its own.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T13DS01 | Tables and key | build | Migration `1320`; Drizzle definitions, row factories, client-role grants; `ai.history`; `ai.conversationDays` read from `ctx.limits` (and `FAIR_USE` if it exists). Proven by `pnpm db:migrate` twice, `pnpm test packages/db/test`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, medium | opus, high | Q13.35, Q13.36 |
| T13DS02 | The loop moves; parts and display tools | build | `ai/loop.ts`, `ai/parts.ts`, `ai/grounds.ts` (collection); `packages/api-contract/src/schemas/ai.ts`; tests of each display check and of grounds collection; `ai.ask` tests unchanged. Proven by `pnpm test packages/server/test/ai` | opus, high | opus, high | Q13.37, Q13.38, Q13.39, Q13.40 |
| T13DS03 | Conversations on the server | build | `ai/access.ts`, `ai/conversations.ts`; `ai.converse`, `ai.conversationList`, `ai.conversationRemove`; isolation inputs; `conversations.test.ts` with cases 1, 4, 7. Proven by the test, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q13.41, Q13.42, Q13.45 |
| T13DS04 | Closing and withholding | build | `ai.conversationGet`; the digest check on `Get` and `converse`; `checkGrounds`; cases 2 and 3. Proven by `pnpm test packages/server/test/ai/conversations.test.ts` | opus, high | fable, high | Q13.43, Q13.44 |
| T13DS05 | The contract clause | build | permissions §5.5 with its record line; the review lists the file. Proven by `node tools/checks/frozen.mjs`, `pnpm test:contract` | opus, medium | fable, high | Q13.49 |
| T13DS06 | Retention | build | `jobs/ai-conversations-expire.ts` (or the `cron.ts` entry, design 4.3); its K1 case (case 8). Proven by `pnpm test packages/server/test/ai`, `pnpm kpi:k1 --gate` | sonnet, high | opus, high | Q13.46 |
| T13DS07 | Safe text | build | `markup.ts` and its tests (hostile input included). Proven by `pnpm test packages/blocks/test/chat` | opus, medium | opus, high | Q13.48 |
| T13DS08 | The runtime asker | build | `AskRunner` members; `RuntimeDataProvider` asker (only with `ai.history` and `ai.chat`); catalog keys; tests. Proven by `pnpm test packages/blocks/test/chat packages/runtime/test/data` | opus, high | opus, high | Q13.47 |
| T13DS09 | Evaluation cases and harden | harden | The cases of Q13.51 and the `partsInclude` check; every case of design 5.2 (T13D) present and passing (case 9 through the evaluation set); `docs/THREAT_MODEL.md` lines; repairs of what earlier reviews left open. The review reads storage, closing, withholding and rendering end to end. Proven by `pnpm kpi:ai --gate`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | fable, high | Q13.50, Q13.51 |
| T13DS10 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:ai --strict` plus the suites of KX4 (unit) and KX5 registered in `tools/accept/suites.json`; `node tools/accept/run.mjs --floor --raise`; `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` compared with the start | sonnet, medium | none | all |
| T13DS11 | Documents | docs | The added lines of Q13.52 | sonnet, medium | sonnet, medium | Q13.52 |

Order and dependencies: T13DS01, T13DS02, T13DS03, T13DS04 in that order; T13DS05 after
T13DS04; T13DS06 after T13DS03; T13DS07 needs nothing of this track; T13DS08 after T13DS04 and
T13DS07; T13DS09 after T13DS05, T13DS06 and T13DS08. T13DS10, T13DS11 last.
