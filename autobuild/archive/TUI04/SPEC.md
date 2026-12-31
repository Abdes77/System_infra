# TUI04: workflows: building, approving, watching

Part 59, priority 1. Branch `claude/final-build-tui04`. Written by the chain session from the first cut, **compared with the
code and corrected on 23 December 2026** (section 2 says what was wrong). It wins over the first cut and over the old briefs.
Sources, in this order: the owner's words in `docs/REQUIREMENTS.md` sections 4.1, 21, 23; `autobuild/designs/vanyre/BRIEF.md`;
`docs/design/part-08.md`; the rows of `autobuild/UI_DEFERRED.md` (48 to 57, 103, 293 to 299). What builders need of them is
quoted here: no builder reads them.

Words: a *card* is one step drawn in the editor; a *lane* is a branch drawn as a nested list; the *person* of a run is who
saved the record or clicked the button. `B/` is `packages/builder/src/`, `W/` is `packages/builder/src/workflow-editor/`,
`C/` is `apps/client/src/`.

## 1. What it builds

| Id | Requirement | Steps |
| --- | --- | --- |
| QU04.1 | Builder section "Workflows": list, new from five starting points, duplicate, remove, on and off. | S02a, S02b |
| QU04.2 | Trigger forms: a record is made, changed (any field or chosen ones) or deleted; schedule with its next five times; button; incoming call. Whose rights it runs with. | S04 |
| QU04.3 | The step tree: lanes, add, move, remove; usable by keyboard and on the phone. It has no mock-up. | S05 |
| QU04.4 | Inputs for formulas, texts with placeholders and author texts. The formula input is TUI05's editor (section 5). | S03, S15 |
| QU04.5 | Step forms: condition, create and update a record, wait, e-mail, notify, approval with its recipients, call a connected system, AI step. | S06, S07, S08 |
| QU04.6 | "Run a workflow" on a button; problems at their place; a refused publish explained, and said before publishing what will be refused. | S09a, S09b, S09c |
| QU04.7 | Approvals: open and decided, approve, reject, the number at the menu entry. | S11 |
| QU04.8 | Settings, Workflows: runs of 7 days, failures, limits, cancel all; incoming addresses with a secret shown once; runs with filters, one run with its steps, cancel, retry. | S12, S13, S14 |
| QU04.9 | Browser and accessibility suites from the editor to a finished run. | S10, S16 |
| QU04.10 | A workflow tells its publisher who saved a record only where he may read every record of that type (the `trigger_user` finding, section 3); the run history and an approval follow the same rule. | S01 |
| QU04.11 | The staff's tenant plan view lists the four workflow limits with their defaults. | S15 |
| QU04.12 | A table of rights proves who may see the editor, publish, start, approve, cancel, retry and read a run, and make an address, on the procedures and on the screens. | S17 |
| QU04.13 | The track is measured, and pictures of every screen exist at desktop and phone width. | S16b, S18 |
| QU04.14 | The documents say what is built and how to extend it. | S19 |

Who sees the editor: whoever holds the right for it; staff decide per plan by the feature keys (question 1 of the cut).

**No `workflows.*` key is switched on by this track, in no plan and no seed.** Tests switch the keys on for a workspace of their
own (section 7). Closing the finding (section 3) removes the obstacle; switching on stays the owner's and the keeper's act
(`docs/HUMAN_TODO.md` 8.3).

## 2. What stands in the code

### 2.1 Corrections of the starting spec

1. Record, field and event are **one** trigger kind, `record`, with `on: ('created'|'updated'|'deleted')[]`, `fields?`, `when?`. There are
   four kinds: `record`, `schedule`, `button`, `webhook`. `deleted` stands alone (`deleted_alone`).
2. The five starting points are `recordCreated`, `fieldChanged`, `schedule`, `button`, `outsideCall` (`WORKFLOW_STARTER_KINDS`).
3. The number of open approvals is in `me.get` already (`approvals.open`, up to 100, only with `workflows.approvals`). It
   goes to the **menu** entry (TUI01: `KnownCounts.approvalsOpen`), not to the user menu.
4. No procedure is missing. Two answers are wrong or incomplete and are repaired in S01: `workflows.runs`/`runGet` name the person of
   a run whose record the caller may not read; `approvals.get` hides the comment that `approvals.decide` stores (nobody can read it).
5. `workflows.check` needs `config.edit.workflows` and exists for a member only. Staff edit through `tenantConfig.*` and have no
   `workflows`, `people` or `connections` client: the editor then checks in the browser (2.3) and pickers fall back (4.1).
6. A comment is at most 1,000 characters (`too_long` at `comment`); the contract's 2,000 are UTF-16 units.
7. An incoming address belongs to a **published** webhook workflow (`workflowHooks.create` is `NOT_FOUND` otherwise).
8. `runGet` never shows a value: a step's output is reduced to `branch`, `decision`, `approvalId`, `recordId`, `skipped`, `email`, `status`,
   `waited`. An AI step shows no answer. That is a rule, not a gap; no screen asks for more.
9. The limits are `workflows.runsPerMonth` 2,000, `workflows.callsPerMonth` 5,000, `workflows.emailsPerDay` 200, `workflows.active` 50. The
   constants live in `packages/server/src/workflows/limits.ts`, which `apps/admin` may not import (S15 moves them). A limit counts when it is a whole number of 0 or more, and **0 allows none** (`isLimitValue` of `@erp/config`, main since 25 December 2026); any other value counts as unset.

### 2.2 Procedures (contracts `packages/api-contract/src/contract/{workflows,approvals,workflow-hooks,people,connections}.ts`)

| Procedure | Feature, right | In | Out, errors |
| --- | --- | --- | --- |
| `workflows.check` | `workflows.core`, `config.edit.workflows` | `{ id, body }` | `{ issues: { path, code, from?, to?, message? }[], features: string[] }` (`features`: keys the body needs that are off); saves nothing |
| `workflows.list` | same | none | `{ items: { id, key, name, triggerKind, enabled, runs7d, failed7d, open }[], usage: { month: { runs, calls, skippedLimit, skippedChain }, today: { emails }, limits } }`; `limits` has the members `runsPerMonth`, `callsPerMonth`, `emailsPerDay`, `active` |
| `workflows.runs` | same | `{ workflowId?, status?, cursor?, limit? }` (20, at most 50) | `{ items: RunItem[], nextCursor }`; statuses `running waiting paused done failed cancelled` |
| `workflows.runGet` | same | `{ runId }` | `{ run, steps: { id, stepId, name, type, status, startedAt, finishedAt, errorCode, waitUntil, output }[] }`; `NOT_FOUND` |
| `workflows.cancel` | same | `{ runId }` or `{ workflowId }` | `{ cancelled }` (0: already over) |
| `workflows.retry` | same | `{ runId }` | `{ ok }`; `VALIDATION` `not_failed` |
| `workflows.start` | `workflows.core`, any member | `{ workflowId, recordId?, commandId }` | `{ runId }`; `NOT_FOUND`, `FORBIDDEN`, `VALIDATION` `limit_runs`, `CONFLICT` `command_used` |
| `workflowHooks.list/create/rotate/remove` | `workflows.incoming`, `config.edit.workflows` | `{ workflowId }` / `{ id, workflowId }` / `{ id }` / `{ id }` | `{ items: { id, url, createdAt, rotatedAt, disabled }[] }` / `{ id, url, secret }` / `{ secret }` / `{ ok }`; `VALIDATION` `id_taken`, `secrets_unavailable` |
| `approvals.list` | `workflows.approvals`, any member | `{ filter: 'open' \| 'decided', cursor?, limit? }` | `{ items: ApprovalItem[], nextCursor, open }` |
| `approvals.get` | same | `{ id }` | `ApprovalItem & { assignees: { id, name, decision, decidedAt }[] }`; `NOT_FOUND` for whoever was not asked |
| `approvals.decide` | same | `{ id, decision: 'approve' \| 'reject', comment?, commandId }` | `{ state }`; `CONFLICT` with `reason` `not_open` or `decided` |
| `people.list` | `core`, any member | `{ query? }` or `{ ids? }` (100) , `limit?` (20) | `{ people: { id, name }[] }` |
| `connections.list`, `connections.types` | `connectors.core`, `config.edit.workflows` | none | `items: { id, key, name, connector, status, … }[]`; `types: { key, nameKey, enabled, operations: { key, labelKey, input: Field[], output: OutputField[] \| 'declared' }[] }[]`, `Field = { name, type: text\|url\|number\|boolean\|choice\|json, labelKey, required?, requiredWhen?, options?, max?, pattern? }` |

`RunItem = { id, workflowId, workflowName, triggerKind, status, depth, startedAt, finishedAt, errorCode, errorStep, record | null, startedBy: { id, name } | null }`.
`ApprovalItem = { id, title, createdAt, dueAt, state: open|approved|rejected|cancelled, workflowName, record | null, myDecision }`.
A read-only preview (and any preview as a role) is refused `FORBIDDEN` by start, cancel, retry, decide; the three changes of `workflowHooks` lack that guard and get it in S17.

### 2.3 The editor's logic (built by T08D, tested; draw it, never write it again)

- `@erp/workflow/editor`: `workflowStarterKindsOffered(features)`, `workflowStarterBody(kind, { name, typeId?, fieldIds?, timeZone?, roleId? })` (always off, `null` when
  something is missing), `workflowStepTypesOffered(features)`, `workflowStarterStep(type, { id, typeId?, connectionId?, operation?, title?, subject?, body?, instruction?, saveAs? }, trigger)`,
  `workflowTreeLanes(body)` (`{ owner, member, cards: { id, type, lanes }[], open }`), `workflowTreeInsert(body, { owner, member, index }, step)`,
  `workflowTreeMove(body, stepId, 'up' | 'down')`, `workflowTreeRemoval(body, stepId)` (how many go), `workflowTreeRemove(body, stepId)`; refused edits answer
  `{ ok: false, reason, steps? }`; `workflowScheduleNextRuns(trigger, after, 5)`. Reasons (`WorkflowTreeRefusal`): `at_edge`, `branch_last`, `name_in_use`, `lane_closed`, `too_many_steps`, `name_taken`, `unknown_name`, …
- `@erp/workflow`: `workflowBodySchema`, `treeIssues`, `scopeAt(body, stepId)`, `parseTemplate(text)`, `WORKFLOW_LIMITS`, `AI_STEP_LIMITS`, types `Step`, `Trigger`, `Recipients`, `ScopeEntry`, `WorkflowBody`, `WorkflowIssue`.
- `W/list.ts` (`workflowListRows(objects, issues)`: name, trigger facts, enabled, step and problem counts), `W/ops.ts` (`workflowAddOps`, `workflowUpdateOps`, `workflowRemoveOps`,
  `workflowDuplicateOps`, `workflowTakenKeys`), `W/issues.ts` (`workflowDraftIssuesById`, `workflowIssuePlaces`, `workflowValidationIssues(error)`, `workflowPublishRefusals(issues, objects)`),
  `W/button.ts` (`workflowButtonChoices(objects, blockTypeId)`, `workflowRunAction(choice, recordId?)`).
- `@erp/config`: `workflowFormulaIssues(schemaView, body)`, `effectiveConfig`, `toSchemaView`: the check in the browser for staff, loaded only when used (it holds the formula parser).
- The bodies, limits and rules of every trigger and step: `packages/workflow/src/{types,schema,limits}.ts` and `packages/workflow/src/steps/<type>.ts`.

### 2.4 Problems of a body

Paths: `trigger.…`, `runAs`, `name`, `steps.<step id>.<member>…`; a text's language ends the path (`steps.<id>.subject.en`). Codes: `invalid_shape`, `duplicate_step`, `unknown_step`,
`step_reached_twice`, `unreachable_step`, `start_missing`, `too_many_steps`, `invalid_name`, `name_taken`, `deleted_alone`, `invalid_schedule`, `invalid_template`, `author_text_formula`, `too_large`,
`unknown_name` (a record that is not known at this place), `run_as_required` (at `runAs`), `trigger_needs_type`, `missing_ref`; and every formula code, whose texts are `formula:issue.<code>` (with `{{name}}`: the covered text).
A draft may hold problems; publishing is refused while one remains. A publish or rollback can also be refused with `run_as_exceeds`, `invalid_formula`, `missing_ref` at `objects.<workflow id>`
and `too_many_active` at `objects`: `workflowPublishRefusals` gives them as data, with `missing` in the eight shapes of `WorkflowMissingRight`.

### 2.5 The builder and the client

- A section is one line of `B/sections.ts` (`{ key, Component, grant, feature }`); its label `builder:sections.<key>`. `useBuilder()` gives `store`, `api`, `source`, `features`. `store.applyOps(ops)` sends operations and
  resolves to `false` when refused (the draft is reloaded and `store.error` says why). `store.error` is the server's English with `path: code`, and `store.publish()` answers only `false`: S02a adds `refused` and `refusedCode` (section 5, row "TUI02").
- Forms to reuse from `B/forms`: `LocalizedTextEditor`, `RecordTypePicker`, `FieldPicker`, `FieldListPicker`, `RolePicker`, `ListEditor`, `OperandEditor`, `parts.tsx` (`Row`, `Group`, `ErrorList`, `selectClass`), `FormLookupsProvider` with `lookupsOf(store.objects)`.
- `@erp/ui` has `Sheet`, `Dialog`, `Tabs`, `Table`, `Badge`, `Switch`, `DropdownMenu`, `Popover`, `Command`, `Skeleton`, `Alert`, `Button`, `Textarea`, `toast`.
- A page of the client is a chunk: `pageChunk(import, pick)`, `loadData(me, client)`, `loadFresh(key, fn)`; a screen is one file of `C/screens/`, whose name is its address (docs/HOWTO.md, "Add a screen to the shell"); no route is written, its loader is not given the address. The pattern is `C/screens/settings.currencies.tsx` with `C/views/settings/currencies.tsx`. `detailHref(pages, typeId, id)` of `C/views/search.tsx` is the link to a record, `null` without a page.
- Catalog: namespace `workflows` holds `status.*` (seven), `errors.*` (every run error code), `callErrors.*`, `startErrors.*`. The editor's texts go into a new namespace `workflowEditor`.
- Running a workflow from a button is built (`packages/runtime/src/render/OpenPageProvider.tsx`, toasts); only the action editor does not offer it (`ACTION_DOS`).

## 3. The `trigger_user` finding, and whose rights a workflow runs with

**The finding** (`autobuild/FINDINGS.md`, 12 December 2026, T08E; `docs/HUMAN_TODO.md` 8.3: "must be closed by a merged track before any `workflows.*` key goes on"). A workflow runs as the person who caused it (`runAs: trigger`) or as a role. A
member may read a record type only under a condition ("tickets without a priority") and still publish a workflow on "a ticket is saved": it runs for every ticket. The publish check (`triggerReadIssues`,
`packages/server/src/workflows/publish-check.ts`) refuses every field such a run would read beyond the publisher, but not the variable `trigger_user`. An e-mail with `{{ trigger_user.email }}` therefore tells him who saved a record he may not read.

**What it means for "whose rights it runs with".** The rule of T08E stays: a workflow runs with the person's or the role's rights, and only someone who himself holds everything it reads and writes, without a condition, may publish it. Who saved a record is a value of that
record (its field `updatedBy`); today it is the one value the rule forgets. The run-as picker may say "nobody learns more through a workflow than he may read himself" only when that is true.

**Decided: it is repaired by its cause inside this track, as its first step (S01), and reviewed on Fable.** Reasons: the editor and its texts are built on this rule, no migration and no stored data are involved (no tenant has the keys on, so no published workflow
changes), the check has one place, and the switch-on waits for exactly this. The rule: on a **record** trigger, whatever `runAs` says, each place that hands on the person counts as a read of `updatedBy` of the trigger's record type, and the publisher must read that type on every record:

1. `trigger_user` in a formula, a template placeholder or the trigger's condition (run as the person **or** as a role: a role's run without fields and condition starts for records the role cannot read either);
2. run as the person only: **every notify step** (each notice stores him as its actor, and `notifications.list` names him to every reader, whatever the text says); a `createRecord` step, or an `updateRecord` step on another record than the trigger's (the written record carries him in `createdBy`/`updatedBy`).

An approval step counts as a read of the record already, and its notices carry no actor. E-mails and connector calls leave in the platform's name. A role run writes and notifies as nobody. A button is not judged: who clicks starts this workflow knowingly and must read the record himself. The refusal is the known `run_as_exceeds` with `{ path, typeId, field: 'updatedBy' }`, so the builder reads it already. The rule holds at publish, at rollback, when a change of the schema gives an unchanged workflow the name, and at a template upgrade, for both kinds of run. The same rule outside the publish check: `workflows.runs` and `runGet`
give `startedBy: null` for a record-triggered run whose record the caller cannot read and whose type he does not read on every record. That a run started at all stays visible, as decided on 12 December (it is no value of the record).
The finding is closed when this track is merged; the track session then writes the line in `autobuild/FINDINGS.md` and S19 the one in `docs/HUMAN_TODO.md`. Should the review refuse the rule, the finding stays open, the sentence "Only somebody who may do all of this himself can publish it" leaves S04, and the pull request says so.

## 4. The screens

General for every screen: loading (`Skeleton`), empty (a sentence and, where he may, the button), error with "Try again", no permission (`NotFound`, naming nothing), read-only. Phone 390 px, keyboard alone, screen reader; focus goes back to the opener of a drawer or dialog. A control that may hold the focus is never
`disabled` while it works: `aria-disabled` and an ignored click. A refusal is a text of ours chosen by its code, an unknown code gives the general text; the server's English is never shown; what was typed survives. **The screen computes no right**: it may hide a button by a feature or grant of `me`, but the server decides and refuses again.

Measures of the mock-ups, with the parts that give them: page head h1 26/32 px bold (`text-2xl font-bold tracking-tight`), one muted line of help under it, main button at the end of the row; card `rounded-xl border bg-card`, padding 24 (20 in a side column), heading 16 px bold; table in such a card, head 40 px, 12 px bold muted on `bg-background`, cell padding 12;
filters as pills 32 px high (`Button size="sm" variant={on ? 'default' : 'outline'}` with `rounded-full`, `aria-pressed`); below 640 px a table becomes cards `rounded-xl border bg-card p-4`, name bold, badge at the end, one muted line; drawer from the end side, `min(480px, 100%)` wide, head and foot with a border, body scrolls with padding 24 and gap 16, foot: Cancel (outline) then Save at the end;
label 14 px semibold above the input, error 13 px under it; status as `Badge`: running and waiting `secondary`, done `default`, failed `destructive`, paused, queued, skipped and cancelled `outline`; overdue: text in `text-destructive`. Amber (`signal`) only on the AI step's card and form. Colours only from tokens, `start`/`end` only.

### 4.1 The editor (builder section `workflows`, grant `config.edit.workflows`, feature `workflows.core`)

- **List.** Table: name, "Starts" (the trigger in words: "When a deal is changed (stage)", "Every Monday at 08:00, Europe/Stockholm", "Button on Company", "Incoming call"), steps, state (On, Off), problems (count; a click opens the workflow). Row menu: Open, Duplicate, Turn on or off, Remove (asks). "New workflow" opens a dialog: the starting points of
  `workflowStarterKindsOffered` as five choices with one sentence each, then only what that one needs (name; record type; fields; time zone, preset to the browser's; role for a schedule or a call). A new workflow is off and has no step. Everything changes the **draft**; a line under the heading says that nothing runs before publishing.
- **One workflow.** Back to the list; name, a switch "On", description; two cards "Starts" and "Runs with the rights of", each opening its drawer; the step tree; the problems that belong to no step at the top. A feature the body needs that is off (`features` of the check) is said there in words.
- **A feature that is off.** While the body needs a function that is off for the workspace (a step type, a schedule, a call), the server refuses every change that leaves the need in place: rename, move, switch off, remove one of two such steps. The page says which function it is and that nothing can be saved until it is on or gone, locks its forms, and offers "Remove all steps that need it" in one operation (not for a trigger) and "Remove the workflow".
- **Saving.** A drawer works on a copy. Save sends `workflowUpdateOps(id, body)`; it is refused only when the body fails `workflowBodySchema` (then the field says why); formula problems may stay in a draft and stay marked. Leaving a drawer with changes asks. Switches, move, remove and add save at once.
- **Check.** `useWorkflowCheck(id, body)`: the server's `workflows.check` 400 ms after the last change, a late answer dropped; without `api.workflows` the browser's own check (2.3). A failed check says so with "Check again" and marks nothing.
- **Trigger.** By kind as in 2.1; `fields` only with `updated`; `when` as a formula. Schedule: hour, day, week, month; the next five times in the zone chosen, live. Button: record type (or none), roles (`RolePicker`, none means everybody). Incoming call: its inputs (name, type; 20 at most), and the sentence that its address is made in Settings, Workflows, after publishing. The kind can be changed after a question (steps that name the record may show problems).
- **Whose rights.** "The person who starts it" (not offered for a schedule or a call: `run_as_required`) or a role of the draft. Text: "It can do and read exactly what that person may." / "It can do and read exactly what this role may." and, under both, "Only somebody who may do all of this himself can publish it."
- **Tree.** Nested lists (`<ol>`): a card shows its icon, its type or name, one line of what it does, its problems. Under a condition or an approval its two lanes with a heading ("If true", "Otherwise"; "Approved", "Rejected"), indented by `ps-*`, on the phone by 12 px with a line at the start side. "Add step" between the cards and at the end of each open lane: a menu of `workflowStepTypesOffered`.
  A card's menu: Edit, Move up, Move down (`aria-disabled` with the reason when refused), Remove (names how many steps go). A step dropped by a rule is never lost silently: `name_in_use` names the steps that use it. After an edit the focus is on the card that moved, was added, or stood before the removed one, and a polite status says what happened. No canvas, no dragging.
- **Step forms.** Exactly the members of 2.3's types, with the limits of `WORKFLOW_LIMITS`. "What later steps can use" (`saveAs`) where the type has one, with its rule in words.
- **Staff** edit in two places of `apps/admin`: a customer's configuration (`tenantEditor`: the customer's feature keys) and a **template** (`templateEditor`: every feature key on, keys without `x_`, no versions), so staff see the section in every template from the merge on. Neither has a `workflows`, `people` or `connections` client. Their publishing is not checked against anybody's rights, so the sentence about publishing is not shown to them. People and connections are shown by id with the sentence that they can be chosen inside the workspace; stored values are kept.

### 4.2 Approvals (`/approvals`, `/approvals/$id`; feature `workflows.approvals`, every member)

List: tabs "Open" and "Decided" (`?tab=decided`), newest first, "Load more"; title, workflow, record (link, or nothing when he may not read it), asked on, due (overdue marked in words), and in Decided the state and his decision. Empty: "Nothing waits for you." One approval: head with title and state; card with workflow, record link, asked on, due; card
"Who was asked" with each person's decision, time and comment; while open and not decided by him an optional comment (1,000 characters, counted; "The others who were asked can read it") with Approve (primary) and Reject (outline, asks first). The same `commandId` is sent again on a repeated click. `CONFLICT` reloads and says who or what decided; `NOT_FOUND` is the not-found page. After a decision: a toast, the list, `me.get` read again (the number).
A record he may not read is not hinted at: no "hidden record".

### 4.3 Settings, Workflows (`/settings/workflows`, `/settings/workflows/runs`; feature `workflows.core`, `config.edit.workflows`)

- **Page.** What was used: runs and calls this month, e-mails today, enabled workflows, each "used of limit" with a bar and words near (80 %) and at the limit; "not started because of the limit" and "stopped: too many workflows in a chain" when over 0. The published workflows: name, starts by, on or off, runs and failures of 7 days (a click opens the runs filtered), open runs, "Cancel all open runs" (asks, names the number, says what was cancelled).
  A builder link for whoever may open it. Empty: "No workflow is published."
- **Addresses** (feature `workflows.incoming`, webhook workflows): a drawer with the addresses (URL, made on, secret changed on, removed), Copy, "New address", "New secret" (asks: the old one stops at once), "Remove" (asks). The secret appears once in a dialog that closes only by "I have copied it", with the recipe of the signature: header `x-erp-signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>`, `POST`, JSON object of at most 64 kB, 120 calls a minute, 300 s of clock difference, answer `202 { runId }`, `404` for every refusal.
  **The secret** lives only in the state of the open dialog: mutation with `SECRET_MUTATION` (`gcTime: 0`), never in the query cache, an address, a log, a toast, a test's message, a picture or a trace.
- **Runs.** Filters workflow and status in the address (`?workflow=&status=`), newest first, "Load more", refresh every 10 s while the tab is visible and a shown run is open. Row: workflow, started by (trigger kind and the person, nothing when `null`), record link, status, started, duration, the error in words (`workflows:errors.<code>`). A run opens in a drawer (`&run=<id>`): its steps in order with name or type, status, times, wake-up time, the output in words, the error;
  Cancel while it is open (asks), "Try again" when failed (from the failed step, said so). `NOT_FOUND`: "This run is no longer there."

### 4.4 A button runs a workflow; a refused publish

"Run a workflow" is the seventh action of `ActionEditor`: the workflows of `workflowButtonChoices` for the record types the block's event can hand on (the block's own type; for a button, which names none, the types the blocks of its page name), off ones marked; the record operand only when the workflow takes one (preset to the event's `id`, else to the page's parameter); a sentence when there is none. A refused publish or rollback shows, above the section, one card per workflow with its problem in words, the missing rights (`missing`, types and fields by name;
`updatedBy` as "who saved the record") and "Open the workflow"; `too_many_active` names the limit. One check answers all problems of a publish together: what stands at another object keeps the builder's own line, each problem is said once. **Before publishing** (S09c): the page of a workflow says, naming nothing, when the workflow or the role it runs with uses something the person may not see, so that whoever only renames it is not surprised by the refusal; a notice, no judgement.

## 5. What is shared with other tracks (read on 23 December 2026, 21:20 UTC; corrected on 25 December 2026 after the merge of main 67c333883b)

| What | Settled |
| --- | --- |
| **Formula editor** | **TUI05 (chain D) builds the one component**: `@erp/ui/formula-editor`, `FormulaEditor` (its S04), `B/formulas/LazyFormulaEditor.tsx` and `B/formulas/names.ts` `formulaNames(types, typeId, { cross, lang })` (its S06); none is built yet, and its spec names TUI04 as a caller. TUI04 writes **no** second editor: `W/inputs/FormulaInput.tsx` is the one file that knows how a formula is drawn, S03 draws a plain `Textarea` there. **Since the merge of 25 December 2026 (`ea7626fc4`) the files are in the tree and S03b makes the seam; S15 only looks that it stands.** Before it was: **The seam was to be made once, in S15**: (1) the files are in the tree: use them; (2) else, when `origin/claude/final-build-tui05` says in its `autobuild/state.json` that S04 **and** S06 are done: take exactly these files with `git show`, byte for byte, same path, with their tests, export line and texts (whoever merges second keeps TUI05's); (3) else the stand-in stays, QU04.4 is **not met** and is reported so, and whoever merges second changes that one file: `packages/builder/test/workflow-editor/formula-input-source.test.ts` goes red in his tree until he does. |
| **TUI02** (chain A, building; its S08b) | `DraftStore.refused: readonly DraftIssue[]`, the issues of the last publish or change the server refused, kept by the reload, emptied by the next success: **one member, TUI02's name and meaning**, written by whoever comes first and kept as TUI02 has it by whoever merges second. Ours beside it: `refusedCode`. In `VersionsSection.tsx` and `Builder.tsx` each track draws its own kind of object (roles, workflows). Both change `docs/contracts/configuration.md` and `tools/contract-frozen.json` (merge lines, section 6), and both add a workspace to `tools/seed/index.mjs` (as TUI06, TUI09 and TUI17 change that file). |
| **TUI02's condition editor** (`@erp/builder/condition`, order 119) | **Not used.** It edits the stored expression `Expr` of roles, filters and views; a workflow keeps its conditions as formula text (`Trigger.when`, the condition step's `when`: `{ formula }`), which `Expr` can neither hold nor give back. The formula input is the one for them. |
| **Shell** (TUI01, in the tree) | `registerShellEntries({ key, place, labelKey, opens, feature, right?, order, icon?, number? })` of `packages/server/src/shell/registry.ts`, called in the module's own procedures file; a page is one file `C/screens/<address with dots>.tsx` with `default`, `loadData?`, `entry?`. In the tree since 25 December 2026: S11 and S12 register their entries themselves, and for that alone one file of `packages/server/src` is open in each; an entry states a right that stands and gives none, a change of a right is `STATUS: BLOCKED`. No route and no `userMenu` line is written. Every screen of a module sold apart exports `entry`. S15 only checks. Entries: `approvals` (place `menu`, `/approvals`, `workflows.approvals`, order 40, icon `clipboard-list`, `number: { textKey: 'workflows:approvals.count', count: (_ctx, known) => known.approvalsOpen ?? 0 }`), `workflows` (place `settings`, `/settings/workflows`, `workflows.core`, right `config.edit.workflows`, order 96 (95 is `scheduling`), icon `workflow`, `soldApart: { aboutKey: 'workflows:about' }`: in a workspace without the function whoever holds the right, and who pays, sees it with a lock and what it does, but only once a public plan contains it; today none does). |
| **`apps/admin/src/views/tenants/plan.tsx`** | TUI08 (chain D) rebuilds the page and owns the names (`admin.limitNames`, `routes/plans/limit-names.ts`). TUI04 adds one line to `DEFAULTS` there (the four keys from `@erp/config`) in S15 and, only when `limit-names.ts` is in the tree and lacks them, their four names. |
| **Builder files** | `B/sections.ts`, `B/source.ts` (`BuilderApi`), `B/store.ts`, `B/Builder.tsx`, `B/context.tsx`, `B/versions/VersionsSection.tsx`, `packages/builder/package.json` are also changed by TUI02, TUI05 and TUI06: only the lines a brief names, no reformatting, no moved code. TUI05 may make `Builder.tsx` draw sections in `Suspense`: our section brings its own, and what must outlive a new mount of a section (the open workflow) lives in the builder's context. TUI06's list draws every draft problem through `IssueText`; those of workflows leave it for one component of ours (S09c). Connections are loaded by `useConnections` of `B/datasource-editor/connections.ts`, not a second time. |
| **Blocks `form` and `detail`** | TUI09's. Not touched. |
| **Drawer and page frame** | In the tree (TUI06, `C/views/settings/parts/`): S11 to S14 use `PageFrame`, `PageStateView`, `useReturnFocus`, `usePhone`; a drawer that saves a form uses `FormDrawer`, one that only shows a `Sheet`. No generic part is made here. |
| **Texts** | `packages/i18n/locales/en.json`: namespaces `workflowEditor` (new, one line in `NAMESPACES`) and `workflows`, one key `builder:sections.workflows`; then `pnpm i18n:test-language`. |

## 6. How every step works

- **Gate.** The gate of a step runs its own checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and `tui04-checks.mjs verified <step>`: proof of one full `pnpm verify` of exactly the code that is committed (hashes of every product file at the start of the run, at its end and at the gate). Below, `checks` stands for `node autobuild/steps/tui04-checks.mjs`.
- **The full verify**, once, when the step's own tests pass and nothing will change any more:
  `setsid nohup node autobuild/steps/tui04-checks.mjs run <step> verify >/dev/null 2>&1 &`, then `checks wait <step> verify` (four minutes at most per call) until it prints `exit <code> in <n> s`. It takes 1,000 to 3,000 s here; nothing heavy runs beside it, and no file under `packages`, `apps`, `tools`, `templates` or `e2e` changes after it. Exit 0: the line `Verify: exit 0` stands alone in the report.
- **Who runs the full verify** (chain A, 29 December 2026, and order 1031; this goes before every other sentence here and in the briefs about running or waiting for it). **No builder and no reviewer starts or waits for a full verify.** They run the step's own tests, typecheck, lint and check on their final code and write `Verify: to run` alone on a line of the report (a reviewer only when he changed a file under `packages`, `apps`, `tools`, `templates` or `e2e`). The track session then pushes that code to the track's draft pull request; when every job of GitHub's run is green on it, the line becomes `Verify: GitHub <commit>`, and `checks verified` asks GitHub whether that is so and whether that commit holds exactly the code of the tree. When the machines of GitHub are taken for 20 minutes, the track session runs it here as below.
- **A red run.** What the step or the track caused is repaired. A red test may be **set aside** only when all of this holds, and `verified` checks it: the track changed neither the test nor anything it imports, at any depth; it passes when its file runs alone; it is written down in `autobuild/FINDINGS.md` (one line: date, step, file, test, the first line of its error, load of the machine) and in the step's report with its output. Then the report has `Verify: exit 1, set aside: <file>, <file>`.
  There is no list of allowed reds. A red that reaches changed code: find the cause; only when it is shown to be the machine's load run the verify again, alone (three runs at most, then `STATUS: BLOCKED` with the files). That line in `autobuild/FINDINGS.md` is the one thing besides the report a builder writes under `autobuild/`. **S18 needs a plain exit 0.**
- **The reviewer** who changed no product file runs only the step's checks. Who changed one runs the full verify again with the same command (it replaces the log) and writes its line into his report.
- **Every reviewer** (chain session, 24 December 2026) runs the step's tests, plants faults and sees a test turn red for each (then takes them out), follows each changed function to **all** its callers, and lists in the report what he ran and what he read. A review that ran nothing is done again.
- **A step with a form:** the reviewer asks **and runs** three things, and the report answers each per form. (1) What does it send when a person opens it and saves without touching anything, and is that exactly what the server would do by itself? (2) For an edit: does an untouched save change nothing: no field written, no default over a stored value, no empty over a limit or a setting?
  (3) Does the procedure behind it read a missing member as "none" or "unlimited"? Above all: an untouched save of a trigger form or of "whose rights" changes neither the trigger nor the rights. The builder writes a test for (2) per form.
- **State kept on the client** (keeper's order 387): what the builder or a page keeps beyond the runtime's cache (a map at module level, a store, browser storage, an unsaved draft kept between visits) is keyed by the user id of `me.get` or dropped when that id changes; no record value ever goes to localStorage. The reviewer of a step that adds such state signs in as a second user in the same browser: is anything of the first shown or sent?
  The cache of the runtime itself is repaired by another track: not here.
- **Fields offered for a draft** (chain session, 24 December 2026): a picker of fields or names offers only what the person may read under the **draft**. `workflows.check` belongs to TUI05: a step that would change it, or that needs a judgement of a draft against rights on the server, builds no second rule; it stops with `STATUS: BLOCKED` and the need, and the chain session sends the commit that has `draftPolicy`.
- **Blocks first** (`autobuild/RULES.md` 17, `docs/REQUIREMENTS.md` 4.2). Before a screen or a part of one is coded: (a) an existing block with its settings on a configured page; (b) the existing block with one more setting, added to the block itself; (c) a general new block with settings, offered in the builder; (d) hand-coded only for what cannot be a block today, with the line `NOT FROM BLOCKS: <screen>: <reason>` in the report. Each brief says which case it is: S09a is (b); the editor (S07, S08, S09b, S09c) and the pages S11 to S14 are (d). The data and the operations of those pages stay in their own hooks, so that part 60 can move the screens to blocks (`docs/design/part-60.md`, `TBLK12`).
- **`ownWork()`** (`C/own-api.ts`): a new screen that writes, or asks, after a wait does it through this, taken once as it opens; after an answer nothing is said, drawn or read once `cache.mine()` is false. The reviewer signs in a second person while an answer is pending. In the builder `useBuilder().api` is it already.
- **New checks of main** (25 December 2026): no `URL.canParse` (`url-can-parse`: `new URL` in a `try`); a new job names its account (`job-account`); a new tenant table or column has its line in `packages/server-admin/src/lifecycle/export-columns.ts`. No remaining step adds a job, table or column; one that would: `STATUS: BLOCKED`.
- One run at a time of what uses the database, the ports or a browser. `pg_ctlcluster 16 main start` first. Stop every server you started. Never `playwright install`. git only to read; never `autobuild/ab.mjs`.
- No limit raised, no test skipped, retried or loosened. Every `fc.assert` is awaited or returned. A server procedure proven wrong outside your step: `STATUS: BLOCKED` with file and line.
- Existing code first (`autobuild/RULES.md` 14, 15): the parts named here before a new one; no package is added.
- Every default you take: one line `- TUI04Snn: …` at the end of `docs/DECISIONS.md` (3 MB: never open it whole). Report `autobuild/reports/<step>.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`; per screen the test names of its states (loading, empty, error, no permission, read-only, keyboard).

**For the track session only:**

- **Models.** Fable runs the reviews of permission changes only in this track: S01, S01b, S01c, S01d, S01e and S17, and only while the account's Fable usage of the week is under 70 %. Above it, or when it cannot be read, they run on `opus` at `high` by an agent that did not see the work, with a line in `autobuild/FABLE_OWED.md`. `ab.mjs` prints `fable` for other agents too (the fourth attempt of a step, the third of an Opus step, a rescue's retry, the third review try), because it takes the strongest tier of `plan.models` and refuses a review on a tier that is not listed there.
  **Any agent printed on `fable` that is not one of these reviews is started on `opus` at `high`, and so is the second attempt of a Sonnet step** (`autobuild/COORDINATION.md` section 13). This goes before `autobuild/ORCHESTRATOR.md`, "do not change the model".
- **Merges of main.** Done on 25 December 2026 **before S07** (main 67c333883b, commit 4e033bbe17), because the shell had landed. Once more right **before S15** only when TUI05 or TUI08 has landed since; in that merge commit: `pnpm install`, `pnpm contract:record` with the merge lines it prints, `node tools/verify.mjs --only typecheck` and `--only check`. Once more **before S18** when the split of the browser suite (orders 112, 126) or TUI05's shortening of the existing specs (order 110) has landed since; after it S15's row of section 5 is looked at again. Not between, unless the chain session asks.
- **The browser suite's room.** The limit of 2,400 s is never raised. Main alone read 2,103 s and, on a loaded machine, about 2,358 s (order 124). When S18 reads over the limit, the track is reported as "test:e2e not met", waits for the split and is measured again after merging it; it is not closed before.

## 7. Tests and their time

- Every state, form, refusal and key is proven by component tests (vitest project `browser`: `packages/builder/test/workflow-editor/`, `apps/client/test/`). Pattern of the builder tests: `packages/builder/test/schema-editor/helpers.tsx` (a memory source with the real `applyOps`).
- The browser proves the way through: **one journey** `e2e/workflows.spec.ts` and **one scan file** `e2e/a11y/workflows.spec.ts` (nine `scanBoth`, English and `ar-XB`: five in S10, four in S16). `pnpm test:e2e` runs both, `pnpm test:a11y` the second. The track may add **60 s in all**: 30 s in S10, 60 s in total in S16. Every step that adds browser time writes `Browser seconds: <n>`. Both files run alone, in any order and three times over: unique names, an `afterEach` that puts the workspace back (draft discarded, version rolled back, own runs cancelled), and no count compared with a fixed number.
- The tests' own workspace is `flows` (`flows.ws.localhost:3000`, CRM template, `admin@`, `sales@`, `viewer@flows.test`), added to `tools/seed/index.mjs` by S10 **without any `workflows.*` key**. The browser suite's own start, `tools/e2e/reset.mjs`, gives it the keys by an override in `erp_e2e` after the seed and before any server runs (as it sets the flag `logs` there), so no 30 s cache of the server or the worker is in the way and nothing waits. No seed holds a key, and no other test uses this workspace.
- The stack runs its own worker (`tools/dev/stack.mjs`); wait for a run with `expect.poll`, never a pause.

## 8. KPIs and acceptance

| KPI | Target | How |
| --- | --- | --- |
| K1 | 0 leaks, every tenant table and procedure covered | `pnpm accept:run --only kpi:k1 --strict`; a time over 240 s alone does not hold the track up: then `pnpm kpi:k1 --gate` and its full reading |
| K2 | 100 % of the matrix | `pnpm accept:run --only kpi:k2 --strict` |
| K6 | first load at most 4 kB over main's reading and under 350 kB; navigation p95 at most 150 ms; parser and editors not in the first load | `pnpm accept:run --only kpi:k6 --strict`; `pnpm bundle:report` in S02a, S02b, S11, S15 |
| KU4a | the track's browser tests take at most 60 s in all; `test:e2e` under 2,400 s, else reported as not met with both halves of the suite green | `node autobuild/steps/tui04-checks.mjs journeys …` |
| KU4b | 0 serious or critical accessibility findings, English and `ar-XB` | `pnpm accept:run --only test:a11y --strict` |
| KU4c | the rights table: 100 % of its rows, each on the procedure and on the screen | `pnpm test packages/server/test/workflows/rights-table.test.ts apps/client/test/workflow-rights.test.tsx` |
| KU4d | the secret of an address: 0 occurrences outside its dialog (query cache, page after closing, addresses, console) | `apps/client/test/workflow-hooks.test.tsx`, `e2e/workflows.spec.ts` |
| KU4e | the screens cost the normal pages nothing: 0 added requests on a page of the app; at most one `workflows.check` per 400 ms pause while editing | `apps/client/test/workflow-rights.test.tsx`, `packages/builder/test/workflow-editor/check.test.tsx` |

Scale and switching off (`autobuild/COORDINATION.md` section 15): the track adds no table, job, query or procedure; at 5,000 tenants nothing changes. Off for one tenant: its override of the feature keys; off for all: the plan's keys; no deployment.

Acceptance commands: `pnpm verify`; `pnpm accept:run --only test:e2e,test:a11y,kpi:k1,kpi:k2,kpi:k6 --strict`; `node autobuild/steps/tui04-checks.mjs floor`; `node tools/checks/frozen.mjs --reviewed`; `node tools/checks/e2e-gate.mjs --reviewed`; `node autobuild/steps/tui04-checks.mjs keys` (no `workflows.*` key in a plan, seed, template or migration); `… shots`.
The pictures are JPEG in `autobuild/reports/TUI04-screens/`, `<name>-desktop.jpg` (1440 x 900) and `<name>-phone.jpg` (390 x 844), as TUI08 and TUI09 do.

## 9. Out of scope, and what was asked for and is left out

**Asked for by the rows of `autobuild/UI_DEFERRED.md` or by the first spec, and left out or reduced. S19 names each as not built, with its reason:**

| Asked for | What is done instead, and why |
| --- | --- |
| Row 103: a browser test builds and publishes a workflow with the AI step and sees its run's output | The form is built, scanned (S10) and tested; the browser test of a **run** is left out: the browser stack has no AI provider, the step's run is proven on the server with the stand-in (`packages/server/test/workflows/ai-step.test.ts`), and a run never shows the answer (2.1, 8), so there is no output to see. |
| First spec: a scan of every screen; rows 54, 57 | Nine scans, each of a state that holds many parts: list with a refused publish, tree, schedule, approval with people, AI step, open approvals, a decided one, Settings with an address, runs with a failed one. **Not scanned**: the drawers of condition, create, change, wait, e-mail, notify and connected system, the button and incoming-call triggers, "Runs with the rights of", "New workflow". Reason: 60 s in all (order 112); they are made of the parts the scanned drawers hold, and labels, descriptions, focus and keyboard are proven by component tests. |
| First spec: a browser test per screen | One journey over all pages (order 109: "prefer one journey over several pages"). A connected system is not called in the browser: component tests, and `connector-step.test.ts` on the server. |
| QU04.4 | Nothing is left out: TUI05's editor is in the tree and used since S03b. |

**Out of scope:** switching any key on. A canvas, dragging, joining branches, a test run from the editor. Values in the run history (2.1, 8), an export of runs. The steps "post an invoice", "script" and others of later tracks (they add a form to `W/steps/index.ts`). The block "approvals waiting for you" on Today, the notification list (`/inbox`, TUI01 B). The audit log's own view (TUI02).
The automation card of the AI platform (`docs/REQUIREMENTS.md` section 23). People and connections for staff. The two other findings of 12 December (limits at UTC midnight; a run in flight at a restore point): accepted as low, not touched.

## 10. Decided by default

The person of a run counts as `updatedBy` (section 3). Approvals stand in the menu for every member with the feature, also at 0. Deciding happens on the approval's own page, not in the list. Comments are read by everyone who was asked. A drawer saves by its button, never while typing. Workflows are a function sold apart (`soldApart`): the lock appears when staff put `workflows.core` into a public plan. The documents step follows the acceptance step, as the track's order says (the plan check warns).
