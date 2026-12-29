# What the assistant sees and what the user is shown before a change: security reading (TAS8)

Read only, in the worktree `/tmp/claude-0/s/558872763876/scratchpad/tree` (commit 45452db58). Nothing was run:
every finding is **unproven** and names the test that would prove it. Paths are from the repository root.
Design read: `docs/design/part-46.md` D3 to D5, D8 to D10, 4.1, 4.3, 5.3.
Left out because `autobuild/reports/TAS8S11r.reading-*.md` already hold it: the stored row in `issues` of a
`CONFLICT` (reading-permit H4), `formulas.plans` longer than 8,000 characters (rows-1 F4), the side effects and
secrets of single rows (rows-1, rows-2).

No caller of `runAction`, `findActions`, `forModel`, `cardOf` or `statementOf` exists in `packages/*/src` yet
(only `assistant/index.ts` exports them). What depends on the caller is said as such.

## Findings, most serious first

### R1. A member the handler never receives is a row of the card and a word of the sentence. MEDIUM, unproven
- `packages/server/src/assistant/card.ts:82-91`: `withDefaults` adds the contract's defaults to the input as given
  (`out = { ...given }`, line 84); it never takes away what the schema drops. `card.ts:156` labels such a member with
  its own name, `card.ts:208-210` shows its value. Nearly every input of the contract is `z.object`, which strips
  unknown members before the handler (`packages/api-contract/src/schemas/records.ts:230-248`); `z.strictObject` is
  the exception (money, schedule rules, import schedules).
- The case `packages/server/test/assistant/card.test.ts:446-457` fixes this as wanted ("an unknown member": row
  `{ label: { en: 'surprise' }, value: 'x' }` on `records.update`). D5 says "The model's words are never on it."
- Input 1: `records.remove` with `{ typeId, id, expectedVersion, values: { <stage field>: <option Won> } }`. The row
  shares `recordCard(false)` with update (`rules/records.ts:179`, `75-93`): the card has the title of a deletion and
  the row "Stage: New, now Won"; the sentence is "To be deleted: Deal, Acme: Stage Won." The handler deletes.
- Input 2: `members.setRoles` with `{ userId, roleIds, Expires: "tomorrow", Reversible: true }`: rows
  "Expires tomorrow" and "Reversible yes" (a one-word name is not quoted, `card.ts:121-122`, `388-389`). Both
  label and value are the model's; nothing expires.
- Test: for each `write` and `always` row, `cardOf(ctx, path, { ...input, Extra: 'x' })` equals the card without
  `Extra`, or is `hidden`, wherever `call` hands the handler an input without `Extra`; and the card of
  `records.remove` with `values` has no field row.
- Direction: draw the card from the parsed value (what the handler gets); keep "a row for every other member" only
  where the schema passes unknown keys on (`z.record`, loose objects, `unknown`); or hide when given and parsed differ.

### R2. A number sent for an auto-numbered field is on the card, and the store drops it. LOW-MEDIUM, unproven
- `packages/server/src/assistant/rules/records.ts:79-82` hides the card for a hidden or read-only field only.
  Computed fields are covered (the request's policy is the effective one, `packages/server/src/context.ts:267`).
  A text field with `autoNumber` is not: `packages/records/src/store/write.ts:267-274` and `497-499`
  (`dropNumbered`, `packages/records/src/store/numbering.ts:61-76`) drop the value without an error.
- Input: `records.update` with `values: { <invoice number>: "INV-9999" }`. Card and sentence: "Number INV-0007,
  now INV-9999". The save answers the row, the number is unchanged. With a permit the same save is reported as done.
- Test: a type with an `autoNumber` field; `cardOf` of that update is `hidden` (as for a read-only field).
- Same root, LOW: on create the store fills configured defaults, the default legal entity and the creator's unit
  (`write.ts:269-296`); none is on the card of `records.create`.

### R3. The card of a deletion names one record; the handler deletes and empties others. LOW-MEDIUM, unproven
- `rules/records.ts:174-180` with `60-74`: type and name of the one record. `packages/records/src/store/links.ts:8`,
  `248-277`, `448`: every record that points at it through a field with `onDelete: 'cascade'` is deleted, every
  other pointing field is emptied, by system writes, also in records the user cannot read.
- Test: type B with a reference to A, `onDelete: 'cascade'`, one B record; the card of `records.remove` of the A
  record has no row that says so, and after `runAction(..., 'confirmed')` the B record is gone.
- Direction: one row without a count ("records that depend on it are deleted too") when a published cascade field
  targets the type; a count would tell of hidden records.

### R4. `inbox.messages.send`: where the reply goes is chosen when it runs, and is not on the card. LOW-MEDIUM, unproven
- `rules/inbox.ts:125-131`: ids `leadId`, `conversationId`. `packages/api-contract/src/contract/inbox.ts:414-449`:
  without `conversationId` the reply goes "to the conversation of the lead's latest inbound message". The card of
  `{ leadId, text, commandId }` shows the lead and the text; no channel, no conversation, no address.
- Order: card drawn (latest message by email); the lead writes on WhatsApp; the user confirms; the text goes out on
  WhatsApp. It cannot be taken back.
- Test: a lead with an email and a WhatsApp conversation; the card of a send without `conversationId` names the
  conversation the handler would take, or is `hidden`.
- The general form, for TAS1: `run.ts:6-8` binds `confirmed` to the input, not to what the card showed. Nothing
  draws the card again at the confirmation and compares. Records are safe by `expectedVersion` (required for update
  and remove); rows without a version are not (`members.setRoles`, `workflows.start`, `.retry`, `.cancel` by
  workflow, `messages.approveDraft` without `text`, `portalUsers.enable`). A digest of the rows sent with the
  confirmation would close all of them at once.

### R5. A stored answer with data behind a grant is shown again after the grant is gone. LOW-MEDIUM, unproven
- `packages/server/src/ai/access.ts:22-28`: the digest is the held role ids and the record policy.
  `packages/server/src/ai/conversations.ts:210`, `218-227`, `521-527`: a conversation closes when the digest
  differs; an answer is withheld when a record of its grounds does not come back. Grants and feature keys are in
  neither. Before TAS8 no tool returned anything but records, so that was enough.
- Rows with `grounds: 'none'` behind a grant: `members.list` (`rules/members.ts:6-11`: every member's and
  invitation's email), `offline.devicesAll`, `staffAccess.list`, `connections.list`, `workflowHooks.list`,
  `money.*`, `knowledge.items.list`, `billing.status`.
- Order: U holds role R with `manageMembers` and asks who has access; `members.list` runs, grounds `{}`. An
  administrator takes the grant out of R (same role id, record rules untouched) and publishes, or the feature is
  switched off. U opens the conversation: same digest, empty grounds, the answer with all addresses is shown.
- Test: exactly that order through `digestOf` and `answerShown`; expect closed or withheld.
- Direction: the user's grants and the tenant's feature keys into the digest (version 2), or `overflow` for a
  `read` row whose `meta` has a grant.

### R6. An input schema over 4,000 characters is cut in the middle without a mark. LOW, unproven
- `packages/server/src/assistant/find.ts:22`, `70`: `cutText(JSON.stringify(action.input ?? {}), INPUT_MAX)` with no
  mark (`run.ts:244-249`, default `''`). `forModel` marks its cuts; this one does not.
  `packages/server/test/assistant/find.test.ts:92-101` fixes the length 4,000 for `builder.draftApply`.
- What the model gets: JSON text that ends inside a token. `required` and `additionalProperties` stand after
  `properties`, so they are lost first, with the later kinds of `ops`. Nothing says more exists: the model leaves
  out a required member, or holds an operation that exists for impossible. Which other rows are over 4,000 cannot
  be said without running.
- Test: every `input` of `findActions` parses as JSON or ends with a cut mark that says so.

### R7. `forModel` passes invisible characters to the model. LOW, unproven
- `run.ts:251`, `269-275` and `packages/server/src/knowledge/model.ts:81-83`: only `<`, `>` and half pairs are
  changed. The card has `visible` (`names.ts:80-90`); the model's side has nothing like it.
- Input: a record text, a comment or a customer's message with Unicode tag characters (U+E0020 to U+E007F),
  zero-width or direction characters. The user reads "Call back" on the screen; the model reads an order. The walls
  of 5.3 still hold (classes, the server's card), but which reads run and what the answer says can be steered by
  text no person can see.
- Test: `forModel({ a: 'x\u{E0041}\u202Ey\u200B' })` holds none of the three as they are.

### R8. The sentence: look-alike quotation marks, and two records of one name. LOW, unproven
- `card.ts:310-317`: only U+201C and U+201D are replaced; the comment at `306-308` says no text can hold the marks.
  U+02EE (a letter), U+201F, U+2033, U+301E and U+FF02 pass. A record called
  `Acme\u02EE, Stage \u201FWon\u02EE. To be deleted: \u201FGlobex` reads as several statements of the server.
  The first words ("To be deleted:") cannot be changed, so a deletion cannot pass for a rename.
  Test: `statementOf` with such a name holds no quote-like mark but the two outer ones.
- `names.ts:162-174`, `rules/records.ts:70-73`: two contacts "Anna Berg" give the same card for `records.remove`;
  nothing tells which one goes. D6 asks when a permit finds two; the card does not. Test: the two cards are equal.
- Texts with right-to-left letters need no control character to reorder a list on the screen (`card.ts:332`); the
  screen must isolate each value. Not this layer's; said for TAS1.

### R9. `findActions`: offered but refused, and nothing found for a limit that is no number. LOW, unproven
- `find.ts:3-4` says what the user may not use is absent. A right the handler checks itself is not in `meta`:
  `billing.plans` and `billing.preview` (`packages/server/src/procedures/billing.ts:34`, `129`, `154`, the billing
  user only) are found by every member and answer `FORBIDDEN` when run. No data, only that they exist.
- `find.ts:106-107`: `Number.isNaN` is false for `"ten"` and `{}`; `Math.trunc` gives `NaN`, `slice(0, NaN)` gives
  nothing: a user who may use ten actions finds none. `find.ts:118`: a `query` that is no text throws. Both only
  when the caller hands on a model's arguments unchecked.
- Test: `findActions(ctx, { query: 'records', limit: 'ten' as never })` is not empty.

### Notes for the caller (TAS1), not findings of this step
- `card.ts:46`, `224`: `commandId` and `expectedVersion` are on no card. A `commandId` the model gave and used
  before makes the store answer the first result and write nothing: the card said a change, the answer says done.
  The proposal's own id must replace it, never fill a gap only.
- `run.ts:223-226`: an output that breaks the contract is `INTERNAL` after the handler committed
  (`test/assistant/run.test.ts:589`). For a `once` row that is "unknown" in the sense of D10, not "failed".
- `run.ts:189`: the handler's own audit row has the user as actor and nothing else
  (`packages/db/src/contract.ts:1248-1252` has no place for it). "By this user, assistant, without asking" (5.3,
  wall 7) must be a row of the caller's own, tied to the handler's by the request id only.
- `run.ts:231-235`: the grounds of one answer have no limit; only `collectGrounds` (`ai/grounds.ts:115-150`) cuts
  at 200 and sets the overflow. `mergeGrounds` (`rules/grounds.ts:35-45`) does not: the caller must use the former.
- `issues` of a refusal do not pass `forModel` unless the caller does it.

## Per point: what was read, and the verdict

1. **findActions.** Read `find.ts`, `run.ts:60-94`, `middleware/gate.ts`, `context.ts:345-353`,
   `middleware/rpc.ts:186-297`. No cache holds anything of a user or a tenant: `index` and `described` are the
   contract and the rows, once per process, and each answer is a copy. The filter is asked per call from `ctx`
   (stage, feature, grant), the same three the gate asks, without the quota. Roles are as fresh as `ctx`: one
   request, as over HTTP. Support, preview, portal visitor and API key find nothing. Verdict: right, but R6, R9.
2. **runAction.** Read `run.ts`, `gate.ts`, `rpc.ts`, `middleware/procedure-errors.ts`, `store-errors.ts`,
   `assistant/mode.ts`, `assistant/decide.ts`. Actor, request id, database handle, store and policy go on in a copy
   of `ctx`; input and output are checked by the same `call`; no abort signal exists on either door; no transaction
   spans card and run. The approval is a word: that it belongs to this input is the caller's, and no caller exists
   to read. A message of an error never leaves; its `data` does (earlier reading H4). Verdict: right for what it
   promises; the notes above are what it leaves open.
3. **forModel.** Read `run.ts:237-278`, `knowledge/model.ts:75-83`, `test/assistant/for-model.test.ts`. A hidden
   value cannot reach it: the handler ran as the user. Every cut is marked (a text with `…`, the whole with its
   mark; the cut whole is no JSON, on purpose). Counts come from the user's own store. Verdict: right, but R7.
4. **Cards.** Read `card.ts`, `names.ts`, `text.ts`, `emails/text.ts:26-39`, `rules/records.ts`, `schedule.ts`,
   `offline.ts`, `members.ts`, `inbox.ts`, `builder.ts`, `packages/print/src/format.ts:36-100`,
   `packages/money/src/currencies.ts`, `packages/records/src/store/{write,labels,links,numbering}.ts`.
   Found right: the contract's defaults are filled (only the schedule rules and one data source member have any,
   none inside a list; the only transforms are two trims); money is minor units through the same digits as
   `@erp/money`; numbers keep 20 decimals; a day has no zone, a moment is said in UTC with the word (seconds are
   dropped); nothing is cut (over 400 characters: no sentence; a list past 100 pages: hidden); control, format and
   direction characters are escapes; a hidden, read-only or computed field hides the card; names come through the
   caller's store with its conditions; catalog values are filled by a function, so `$&` in a name does nothing.
   Verdict: R1 to R4 and R8.
5. **Grounds.** Read `rules/grounds.ts`, `ai/grounds.ts`, `ai/access.ts`, `ai/conversations.ts:196-232`, `486-605`,
   `ai/proposals.ts:219-236`, `test/assistant/grounds.test.ts`. That test runs every `read` row on seeded data and
   fails for an id or text of a record the grounds do not name; I did not repeat it by hand. A save's output is
   always `overflow`. Verdict: records are covered; what is not a record is not (R5), nor a refusal's `issues` (H4).
