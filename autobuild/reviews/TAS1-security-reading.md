# Security and tenant-isolation reading for track TAS1, before it is built

Independent reading, 24 December 2026. Nothing was run. Read: `autobuild/archive/TAS1/SPEC.md`, `docs/design/part-46.md`, `packages/server/src/ai/`,
`adapters/model.ts`, `procedures/ai.ts`, the installed AI SDK 7.1.1, and TAS8 at `826cfceab` (paths `assistant/…` below are from there).
TAS8's own correctness is not judged. "Proven" = proven by reading the code or the documents named; "Suspected" = suspected, needs a test.

**Needs a decision before S01, because the table is frozen "exactly as design section 3" (Q46.20):** points 7, 11 and 13 need columns that
section 3 does not have: `grounds jsonb`, `grounds_overflow boolean`, `permit_asked_at timestamptz`, `yes_statement_hash text`.

## High

**1. A permit made from the writable types only saves on the wrong record, unasked.** Proven.
- Sequence: switch off. The user may read `Contact` and `Deal`, and write only `Deal`. Both have a record "Acme". The user types "set contact Acme status to Lost".
  Q46.31 names only "the names of writable types and fields". If S07 builds `PermitSchema` from the same list, `targetOf` (`permit.ts:374`) looks for "Acme" among
  `Deal` only and finds one; `typeNamesIn` (`:209`) does not know the word "contact", so `typesFit` (`:389`) passes. Deal Acme is saved.
- Rests on: SPEC Q46.31 against `permit.ts:30` ("The types the user may **read**").
- Covered: no; the spec's words lead to the hole.
- **S07**: two lists. The model's request holds writable types; `readPermit` and `namesIn` get every readable type with `create`/`update` flags, from `ctx.config`. A word that
  names a type of `ctx.schema` the user cannot read also gives no permit (it is asked, and nothing says why).
- Cases: the sentence above; "set Acme status to Lost" with the readable, not writable Contact Acme; the same with a type the user cannot read. All asked.

**2. `typed` ranges become words the user did not write.** Proven for `permit.ts`; the caller does not exist yet.
- Sequence a: typed "Set Acme", pasted " Holding AB", typed " status to Lost". Parts are "Set Acme" and " status to Lost". The end of a part counts as the end of a word, so record "Acme" is saved, not
  "Acme Holding AB". The same with a pasted "-Old" glued on, or a pasted "Never " in front.
- Sequence b: ranges that touch ({0,7},{7,12} of "Acme-Old…") cut a word in two; overlapping or repeated ranges let one word be claimed twice (`claim`, `:167`), so "create project Roof" gives two creates.
- Rests on: the comment at `permit.ts:55` leaves this to the caller; design 4.2 lets the client send any `{from,to}[]`.
- Covered: no. Q46.31 says only "the `typed` parts".
- **S04** (input) and **S07**: one function `typedParts(text, typed)` on the server. Whole numbers, `0 ≤ from < to ≤ text.length`, sorted, touching and overlapping ranges merged; any other shape: no permit.
  **Only lines typed as a whole count**: a line with one untyped character that is no space gives no part.
- Cases: a, "-Old", "Never ", touching, overlapping, twice, reversed, past the end, half a surrogate pair. All asked, or covered once.

**3. Tool calls of one step run at the same time.** Proven.
- Sequence: the model answers one step with several `propose_update` calls. The SDK runs them with `Promise.all` (`tool-call-concurrency.ts`; default "unlimited"). `runModelSteps` passes no `toolCallConcurrency`
  (`model.ts:1203`). Two calls read the same unused permit entry, the same `savesInTurn`, the same count of proposals and tool calls; two appends to `calls` lose one entry; a dependent proposal runs before the one it names.
  With two equal creates through different doors (point 10) both saves run unasked.
- Rests on: Q46.22, Q46.30, Q46.33. `loop.ts` runs calls one after the other, so the danger is new with `runModelSteps`.
- Covered: only the unique `turn_key`, for identical inputs.
- **S02**: a second option of `runModelSteps`, `toolCallConcurrency`, set to 1 for the assistant, other callers unchanged. **S08**: marking the entry, raising `saves` and inserting the proposal are one transaction on
  the turn row locked `for update` with the lease; no row changed: ask.
- Cases (S08, S09): one step with the same change twice; with 25 creates; with 31 reads; with a create and its dependent in reverse order.

**4. Throwing inside a tool does not stop the turn.** Proven.
- Sequence: the lease is lost, the turn was cancelled, or the mode is `off`. The tool throws. The SDK catches it (`execute-tool-call.ts:162`), gives the model the error's own text as `tool-error`, and starts the next step.
  So "stops without a trace" is not held, a `TENANT_BUSY` does not leave the turn `working`, and texts of database errors reach the model and through it the answer.
- Rests on: Q46.22, Q46.34. `loop.ts` rethrows such errors today, which hides this from a builder who copies it.
- Covered: no.
- **S02**: no tool lets an error out. A wrapper turns a known refusal into a code, and for everything else sets `ended = <reason>`, aborts the run through `abortSignal`, and answers a fixed text. `stopWhen` reads `ended`.
  Every later tool of the run looks at `ended` first.
- Cases: lease lost, cancel, mode `off`, `TenantBusyError`, and an error whose message holds "SECRET-1", each thrown in a tool: the stand-in is asked no further step, no later tool runs, and "SECRET-1" is in no prompt, row, log or answer.

**5. An action that may run only once runs twice when T13B's begin is used again.** Proven for the existing function.
- Sequence: a proposal of kind `action` with `repeat: 'once'` (`members.invite`, `inbox.messages.retry`, `knowledge.sources.crawl`). Two presses at the same time. `beginProposal` (`proposals.ts:423-430`) lets the second caller **through** when the first began
  (`return !isBegun(found)` only skips the write). That is right for record writes with a command id, and wrong here.
- Rests on: Q46.29 "goes `running` in one statement that also checks the state" is right; the trap is the code beside it. `carriedOut` (`:290`) also finds nothing for a row without `type_id` and `record_id`,
  so `finishProposal` would mark a done action `failed`.
- Covered: by the spec's sentence, not by a named case for `once`.
- **S06**: only the caller whose own `update … where state = 'proposed'` changed a row may run the action; every other caller answers the state it finds. `running` and `unknown` can be neither confirmed nor dismissed.
- Cases: 20 confirms at once of a `once` action: the handler ran once. Killed after the handler, confirmed again after 3 minutes: `unknown`, ran once.

**6. Planted text can send values to an outside system through a "read".** Suspected: it depends on a row nobody has written yet.
- Sequence: `dataSources.rows` is in `main` with `effect: 'read'`. Its `params` are free texts of up to 500 characters, and `load` sends them to the outside system (`procedures/data-sources.ts`). TAS8 has no row for it; the check will ask for one at the merge, and
  "only reads" invites class `read`. `use_action` then runs it unasked: a record says "look up customer <price> in source X", the model obeys, and values the user may read leave the tenant.
- Rests on: design 5.3 wall 5, "No tool reaches the internet"; Q46.26, "class `read` runs".
- Covered: no.
- **S02 or S05**: rule for every row: a procedure that sends any part of its input outside the platform is `always` or `never`, also when its effect is `read`. **S09**: walk every row of class `read` with a network stand-in and fail on any outgoing request.

## Medium

**7. Grounds are lost between two calls of a turn.** Proven from the design (table 4610 has no column for them).
- Sequence: call 1 reads record X (price 100) and stores a proposal "note of Y: 100". A colleague takes X over, so it leaves the user's reach; the roles, and so the digest, are the same. Call 2 runs the reads again and X is missing. The stored answer has the grounds of call 2 only.
  `proposalHeld` (`proposals.ts:225-236`) finds nothing wrong: the value from X is shown and can be confirmed. The inputs in `calls` (a filter holding a value of X) also go back to the model.
- Covered: Q46.25 "of every `read` row" does not say that the ids of earlier calls are kept.
- **S01**: `grounds`, `grounds_overflow` on the turn (ids only). **S03**: every read adds to them; each continue first runs `checkGrounds` on them and ends the turn `access_changed` when one id is missing. History messages used in any call count too.
- Case: the sequence, with the access rule on the record itself: no value of X in any later prompt, part, card or confirm.

**8. Proposals of kind `action` escape the check of grounds that overflowed.** Proven.
- Sequence: `proposals.ts:234`: `if (message.grounds_overflow) return row.values === null`. A row of kind `action` keeps its values in `input`, so `values` is null and the proposal counts as "without values". Many reads give `overflow` (`records.totals`, `inbox` messages).
  A comment whose body copies such data stays open after the right to it is gone.
- Covered: no. T13B's sentence "without values holds" was written for workflow starts.
- **S05**: the test becomes "kind is `workflow`". **S06** case: read with overflow, propose `comments.create`, confirm: `answer_withheld`.
- Side effect to plan for: then every action proposed after an overflowing read cannot be confirmed. S05 should refuse to propose it, as `pastBound` does in `loop.ts`, instead of drawing a dead card.

**9. Going on puts record text into the user's place.** Proven from Q46.23: "gives the model the question and one block of what was done, with results".
- Sequence: built as text of the user message, planted text that stood in a tool result in call 1 stands in the user's own message in call 2. Design 4.3 allows it only in a tool result or a marked block.
- **S03**: rebuild it as an assistant message with tool calls and a tool message with results, each through `forModel`. A call refused now gives neither input nor result, only its name and "refused".
- Case: the prompt of call 2: planted text is found in messages of role `tool` only, with `‹` in place of `<`.

**10. Two doors for the same save.** Proven.
- Sequence: `propose_update` and `use_action('records.update')` with the same change have different `turn_key`s (hash of kind, type, record, values; or of procedure and input). Two creates of the same thing are two cards, or after a kill a second one. Through `use_action` the model also writes
  `commandId` and a new record's `id` itself: another `commandId` makes another key, and an old one answers an old result as if saved now.
- **S05**: `use_action` with `records.create` or `records.update` becomes the kind `create` or `update` through `proposeChecks`; any `commandId` in a model's input is refused, for every action.
- Cases: both doors in one turn: one proposal; the second door after a kill: one; `commandId` given: refused.

**11. The permit can be asked twice, or written over.** Suspected.
- Sequence: call 1 asks for the permit and dies before storing it, or stores "none" as null; call 2 asks again. Or a call past its lease writes its answer over a permit with used entries; the used change is allowed again.
- Covered: "at most once a turn" (Q46.31) with nothing in the table that remembers it.
- **S01**: `permit_asked_at`, set in one statement **before** the request (`where permit_asked_at is null and lease_id = mine`). **S07**: the answer is stored only where `permit is null`, with the lease; asked and none stored: no permit.
- Case: killed before, during and after the request; the stand-in gives a wider answer the second time: never used.

**12. Going on saves something that nobody decides on again.** Suspected.
- Sequence: a proposal was stored with `decided_by: 'switch'` and the call died. Meanwhile the user switched asking on, staff set `ask_always`, a workflow for the type was published, or twenty hours passed and a sleeping tab woke up. KAS7 wants "0 lost", so the next call will probably just finish it.
- Covered: Q46.23 says only that `running` ones are finished.
- **S08**: on going on, first ask whether the command was carried out (`carriedOut`); if it was, mark it. If not, the full `decide` runs again with fresh values (settings row, mode, feature, `reactsTo`); anything but `run` leaves it an open card. The user's setting is read from the table at each save. **A permit
  is good for 10 minutes from `created_at`**, then all is asked.
- Cases: each of the four changes between proposal and save, and between `running` and save: no unasked save.

**13. "Yes" confirms something other than what was read.** Suspected.
- Sequence a: the sentence is made when read, from names of that moment. The user saw "Deal, Acme: owner Bo". Then the person or the option is renamed, or the field label published anew. The version of Acme is the same, so the "yes" goes through for a sentence nobody saw.
- Sequence b: "last answer". A second tab, or `ai.converse` in the same conversation, adds an answer after it; or the answer never arrived (connection lost) and the user's "yes" was meant for the one before.
- Sequence c: "yes" sent with a file, or while another turn of the conversation is `working`.
- Covered: D8 covers the model's words, not these.
- **S01**: `yes_statement_hash`. **S06**: at "yes" the server makes the card and the sentence again, in the language it was given in, and compares; different: answer with the new sentence, save nothing. The proposal's `(conversation_id, message_seq)` must be the
  highest `seq` of the conversation, read under its lock. With files, or another working turn: "press Confirm". **S11**: the asker sends the `seq` of the last answer it showed; another one: "press Confirm" (one optional input member).
- Cases: a, b (both), c; a renamed record; a new conversation; a colleague's conversation id. All: nothing saved.
- The same gap exists for a pressed Confirm. For class `always`, let `cardOf` answers carry a hash that `ai.actionConfirm` takes back as an optional member; different: `card_changed`. S05 and S06.

**14. The stop does not reach a confirm of a create or an update.** Proven.
- Sequence: staff set `off` or `read_only` because planted text makes bad cards. `runAction` stops kind `action` (`assistant/run.ts:108`). Kinds `create`, `update` and `workflow` go through `performAction` (`ai/actions.ts:412`) straight to the store: nothing there or in `refuseUnlessAllowed` (`:448`) asks the mode.
  These are also the only kinds that are ever saved unasked, so `runAction`'s second wall (`approval: 'permit'` refused under `ask_always`) never stands behind `decide`.
- Rests on: Q46.34 "before each save"; KAS10.
- **S06**: `confirmProposal` asks `assistantMode()` for every row with `turn_id`, before `running`, for a press, a "yes" and the switch alike; the row stays open and does not become `failed`. **S08**: `decided_by: 'switch'` maps to `approval: 'permit'`, never `'confirmed'`, and is refused unless the mode is `on`.
- Cases: 4 modes × 4 kinds × 3 ways to decide.

**15. The stop for one tenant can take nearly 60 seconds.** Proven.
- Sequence: `ctx.features` is fixed at the start of the request from a cache of 30 s (`middleware/runtime.ts:14`); the call then runs 28 s. Q46.34 says "with the next call", KAS10 says no save later than 30 s.
- **S04**: before each step and each save, read the tenant's features again through the runtime reader (its cache is at most 30 s old), not from `ctx`. **S10**: KAS10 takes the key away in the first second of a long call with a cache filled just before.

**16. A proposal without a conversation has no scope.** Proven.
- Sequence: `scopeOf` and `lockOpen` (`proposals.ts:398`) need the conversation; without one they answer `closed`. To save inside a turn S06 must relax this. A plain "no conversation: open" also opens `ai.actionConfirm` for proposals of a turn that is still working, was cancelled, or ended `access_changed`, without digest or grounds.
- **S06**: with `conversation_id` null only the call that holds the turn's lease may confirm, and the turn's `access_digest` is compared under the lock. From `ai.actionConfirm` such a row is refused.
- Cases: proposal id of a working, a cancelled and an `access_changed` turn through `ai.actionConfirm`; a colleague's id: `NOT_FOUND`.

**17. The same message a day later runs again.** Proven.
- Sequence: the turn row goes after one day. A tab that slept sends the same `turnId` again: no row, so a new turn runs and saves a second time. Only at the very end the write fails on the unique message id (`ai_messages`, migration `tenant/1320`). A colleague's `turnId` gives the same: work and saves, then a failure.
- Covered: Q46.24 only while the row is there.
- **S03**: before the row is made, look the id up with `findAsked`: mine: its stored answer, shown as in point 18; not mine: `NOT_FOUND`; nothing counted, no model.
- Cases: sent again after the clean-up; a colleague's id after the clean-up; the id of an answer.

**18. A finished turn shown after rights were lost.** Suspected.
- Sequence: `assistant.turn`, or `send` with a known `turnId`, for a `done` turn. Q46.24 says "answers its state"; `Turn` carries the message. If parts are read from the messages directly, the checks of `ai.conversationGet` are skipped.
- **S03, S04**: one function gives a stored message out: `closedFor`, `answerShown`, `showParts`, as `replay` in `procedures/ai.ts` does. `statement` and cards are absent when the answer is withheld.
- Cases: role taken away; record out of reach; conversation removed; each through `turn`, `send` again and `continue`.

**19. Tools of other tracks have no class and no grounds.** Proven from the interface.
- Sequence: `registerAssistantTools(def)` is "name, description, input, feature, execute". Results of `read_file`, `my_app` and others then add no grounds, so the answer is shown after the rights are gone; going on runs every `read` again, also a tool that did something; a `def` named `propose_update` replaces the fixed one;
  a raw output skips `neutral`.
- **S02**: `def` also has `kind: 'read' | 'proposal'`; `execute` answers `{ output, grounds | 'overflow' }`, and a missing `grounds` counts as overflow; output always goes through `forModel`; a known name throws at load; a tool of kind `proposal` may only return an action for the one proposal path; tools run by the provider (web search) are refused.
- Cases: a registered tool per rule. The search for a second saving path (Q46.30) covers every registered `execute`.

**20. Cut texts can overwrite whole ones.** Proven.
- Sequence: `sendsCutText` (`ai/actions.ts:127`) looks for the text up to character 500 and "…". `forModel` cuts at 499 plus "…" (`assistant/run.ts:228-241`) and turns `<` into `‹`. The search finds nothing, so a proposal that sends a cut note back passes, and one Confirm loses the rest. The same with `‹` for every text the model copies.
- **S05**: cut in one place with one function for all tools, and compare after the same `neutral`; a value that equals the stored one but for these signs is refused.
- Cases: a note of 600 characters read through `list_records` and through `use_action('records.get')`, with and without `<` near the cut, sent back.

**21. The clean-up job has no user.** Suspected.
- Sequence: Q46.24 ends a turn that expired while `working` "as Q46.25 does". The job has no policy of the user. It might finish `running` proposals with the rights of the system, or store a digest it worked out itself, which opens the conversation to a user whose rights have changed.
- **S03**: the job runs no action and no read; `running` becomes `unknown`; it stores the turn's own `access_digest` and the grounds of point 7, and no text but the question and the catalog's. Case: a role changed between turn and job: the conversation is closed when read.

## Low

**22. Schema in the instructions.** Proven: Q46.27 puts "the schema after" the fixed text; design 4.3 wants "texts of settings" in a tool result or a marked block. A label or a page title written by an app builder, or an own field of part 47, becomes an instruction. **S02**: in a marked block through `dataLine` (`ai/prompt-data.ts`); `place` as ids only. Case in S09: orders in a type name, an option label and a page title.

**23. The run after a refusal starts from the beginning.** Proven (`model.ts:1280`): the fallback model gets the first messages and new tools, and does not know what was saved. **S02**: counters, `ended` and the permit live outside the tools factory; the assistant does not use the built-in second run after a tool ran, but ends the call and goes on as Q46.23. Case: a refusal after a save: one save, limits counted once, the card is in the answer.

**24. Costs that are not counted.** Proven for a step that is cut off: it throws before `onStepEnd`, so its tokens reach neither the turn nor the month. A user may also run 200 turns side by side, and the month's quota is looked at only when a call starts. **S02**: count a cut step with its estimated input; count usage also after a lost lease. **S04**: at most 3 turns of a user with a live lease. Case: 10 sends at once: 3 work.

**25. Two working turns in one conversation.** Suspected. Both save; the second finds `conversation_full` or an unexpected `seq`, and its answer, with what it saved, has no place. **S01**: unique partial index on `(tenant_id, conversation_id)` where `state = 'working'`; **S03**: if the conversation is full, closed or removed at the end, a new one takes the answer.

**26. What staff can read, and what stays behind.** Proven: default privileges give `erp_admin` all four verbs, and 1320 and 1330 leave it reading. **S01**: revoke everything, `select` included, on `assistant_turns`, which holds the message and inputs of saves. Empty `text`, `calls`, `permit` and `typed` at **every** end (`stopped`, `failed`, `cancelled`), not only `done` as Q46.24 says.

**27. Refusals that carry a record.** Proven: a refused `runAction` has `issues`, which for `CONFLICT` is the current record (`assistant/run.ts`, `issuesOf`). **S05, S06**: only `code` goes into `calls`, `ai_proposals.result`, audit rows and logs. Case: a version conflict on a record with "SECRET-1": found in no table, log or event.

**28. Dependent proposals.** Suspected. The card of a proposal that names a record not saved yet is `hidden`, so `expired`; the workaround must not put the model's words on the card. **S05**: the name comes from the earlier proposal's own card; `depends_on` is worked out by the server from ids of this turn, never taken from the model; confirm needs every one `confirmed`. `expired` is worked out when read, never written.

## The browser's `typed` marks: what the server really relies on

A signed-in user can forge `typed`. That gives no right: the same request could call `records.update` directly, with the same store, policy and gate, and the user's own switch must be off. What is lost is the truth of the audit word "switch". **Acceptable**, if `docs/THREAT_MODEL.md` says so (S15): the marks protect the
user from text of others in the user's own message; they are no authorisation. The server relies on: its own reading of the ranges (point 2), the rights of the request, the names it looks up itself, and `reactsTo`.
What must hold in the client (**S11**), each a case: text from an address, a share target, a draft or a template is never typed; undo that brings pasted text back is not typed; dropping, autofill and replacement are not; the marks and the text are read in the same moment as `place`.
What is left: a keyboard that inserts its clipboard as `insertText` of up to 30 characters passes as typed; "Acme's stage to Lost" fits. The user sees it before sending. Name it in the threat model.
