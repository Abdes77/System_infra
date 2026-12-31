Independent review of the design of part 46 (docs/design/part-46.md, autobuild/tracks/part-46.json, specs TAS1 to TAS12), read against docs/REQUIREMENTS.md sections 3, 4, 6, 8, 10, 12, 20, 21, 23, CLAUDE.md and the code in the checkout. Nothing was changed, nothing started. 20 findings: 10 MUST, 10 SHOULD, most serious first.

## MUST

**1. A spoken or typed "yes" confirms cards the user only heard in the model's words (D8, D5; TAS1 Q46.32; TAS7 Q46.144).**
D5 keeps the model's words off the card, but in the voice flow what is spoken is the answer's text, which the model wrote. A planted text can make the model say "Shall I add the note?" while the stored `write` proposal changes another field; "yes" then confirms every open `write` proposal by code.
Correction:
- D8 / Q46.32: yes in words confirms only when the last answer has exactly one open proposal, of class `write`; with two or more the answer is "press Confirm".
- The server appends to that answer a catalog-built sentence made from `cardOf` (action, record name, each field with its new value). `voice.speak` for such an answer takes `{ conversationId, seq }` and speaks the server's sentence after the text, never free text alone.
- Add to design 5.2 case 9 and Q46.36: "the model's text names another change than the card: yes confirms nothing the server did not state".

**2. Unasked creates may carry values taken from data; this contradicts case 7 and the residual stated in 5.3 is wrong (D6 "Further fields may be filled from what was read", D7, 5.2 case 7, 5.3 "It stays inside the workspace").**
- With the switch off, "add a note to Acme" lets an obeying model put hidden-field values (cost price) into a note colleagues can read. That bypasses field-level rules (REQUIREMENTS 6); case 7 says "asked", D6 says saved.
- D4's "`write` reaches nobody by itself" is false in main: workflows have a `record` trigger (`packages/workflow/src/schema.ts`, `recordTrigger`) and steps `email`, `callConnector`, `notify` (`packages/workflow/src/steps/`). A data-filled create can send mail or call a connector.
Correction in D6, `decide` (Q46.8) and Q46.30. An unasked create is asked instead when:
- (a) the turn, or the conversation's earlier answers, read record, inbox, knowledge or attachment content, and a filled field is neither named in the permit nor taken from this turn's own file; or
- (b) the type has an enabled workflow with a record trigger on `created` that holds an `email`, `callConnector` or `notify` step (`hasOutsideEffect(typeId, 'created' | 'updated')`, also applied to unasked updates); or
- (c) a filled field is a person or owner field used by a record-level rule.
Rewrite 5.3 "What is left" accordingly; injection cases for (a) and (b) in Q46.36.

**3. "Its label holds the name the user wrote" lets planted text redirect a permitted update (D6; TAS8 Q46.8).**
Substring match: "set Bo's status to Lost" fits "Bob" and "Bosch"; a record made by an inbound lead can carry any label. The model chooses which, so planted text can.
Correction:
- The update is covered only when exactly one record of that type that the user may read has a label equal to the name (case and outer spaces ignored), or exactly one contains it. Two or more: ask.
- The same rule for relation values ("assign to Anna").
- For permits of kind `action` (`print.outputAttach`, `reports.export`, part 47's procedures): every member of the input must equal a permit value or the open record, else ask. D6 today gives no comparison rule for them.
- TAS6 Q46.121 already asks on two equal titles; make D6 say the same.

**4. The permit is made from the last 6 messages, so an old request can be replayed (D6; TAS1 Q46.31).**
"Set Acme's discount to 50 %" three messages ago still fits a permit in a later reading turn; planted text can trigger the same save again after the user changed it back.
Correction: the permit covers only changes asked in the message of this turn. Earlier messages (at most 5) are given only to resolve "it" or "the same". Code requires each new value, and the name unless "this", to stand literally in the current message. Each permit entry is used up (`max` counted down, stored in `assistant_turns.permit`). Add the replay case to Q46.36.

**5. A killed or cut call can save twice (D9, D10; TAS1 Q46.22, Q46.23, Q46.30; KAS7).**
`calls` is written after each step. A save that committed inside a step whose record was lost is unknown on resume; the model is asked again and makes a new proposal with a new command id. "A command id fixed before it runs" does not help when the row that names it is gone.
Correction:
- Q46.23: before the model is asked, a resuming call reads `ai_proposals where turn_id = this turn` and merges every one missing from `calls` into the "what was done" block, with its state.
- Proposal insert and the `calls` append are one transaction; a create or update tool that finds a proposal of the same turn with equal `procedure` and `input` returns it instead of inserting.
- Every write of the turn row and every save carries `where lease_id = mine` (fencing). On hosts without the 30-second kill (Render, the worker) a call can outlive its 40-second lease.
- KAS7: the stand-in must answer differently after a resume. A deterministic stand-in hides this.

**6. The gate has no scope check, so app-scope procedures become reachable from a workspace (D3, 4.1 `gateProcedure`; TAS8 Q46.1, Q46.5; KAS1).**
In `rpcStage` the host test `(meta.scope === 'app') !== (host.scope === 'app')` comes before the part that moves into the gate. The contract has scope `app` reads with feature `core` and no grant: `tenants.mine` (all the user's workspaces), `signin.account`, `signin.devices`, `signup.status`. If their row says `read`, stage, feature, grant and quota all pass on a tenant host, and another workspace's name lands in this tenant's conversation.
Correction:
- `runAction` refuses (as `NOT_FOUND`) when `meta.scope !== 'tenant'` or `meta.access === 'lazy'`.
- The check `assistant-actions.mjs` fails on a class other than `never` for such a procedure.
- KAS1 states that parity is measured on a tenant host and counts these.
- Q46.5: a `TenantBusyError` thrown inside `call` becomes `TENANT_BUSY`, not reported, and the turn can be continued. Today the interceptor of `RPCHandler` does that, and `call` skips it.

**7. The stored card is a copy of record data (TAS1 Q46.28 "the card is `cardOf`'s, stored with the proposal"; TAS8 Q46.7; design 3; CLAUDE.md, Data, third rule).**
A stored card holds record names and old values. After a field is hidden from the user, the conversation still shows them. D5 ("drawn from the stored input") and TAS7 Q46.143 ("every value comes through the hooks") say the opposite.
Correction: Q46.28 stores only `procedure` and `input` (ids and the new values). `cardOf` runs on every read of the proposal and at confirm, through the caller's store of that moment. An input naming a field hidden by then makes the proposal `expired`. The same sentence in design 4.2 (`AnswerPart` proposal).

**8. A live shared link shows text the model wrote and can leak through sorting (D15; TAS5 Q46.102; TAS10 Q46.184).**
- `sharedGet` returns the title, which the model wrote (120 characters, can repeat a value the viewer may not see).
- Block settings with free strings (captions, chart titles, literal values in filters) are not "text blocks".
- `trimScreen` drops a block for a hidden filter, grouping or measure, but not for sorting: a list sorted by hidden salary leaks the order.
Correction:
- D15 and Q46.102: for a viewer other than the owner the title is the one typed in `screens.share` (new input `title`, default a catalog text), never the model's.
- Q46.184: `dropText` also empties every free-string setting (`SCREEN_REFS` gains the kind "text"), and a block is dropped when its sorting uses a field the viewer may not see.
- Clause 5.7 gains "no title or caption written for the sender".

**9. TAS10 has no Fable review, yet it holds the wall that TAS4, TAS5 and TAS11 stand on (design 5.1; TAS10 step outline; COORDINATION 13 point 1; REQUIREMENTS 12).**
`checkScreen`, `trimScreen`, `SCREEN_REFS` and the live procedure `screens.check` decide what a person may see. They merge before TAS5's review reads `trimScreen`.
Correction: TAS10 gets a step "Independent review" (fable, high) on `checkScreen`, `trimScreen`, `SCREEN_REFS`, `probeScreen`; `steps_estimate` 10. Design 5.1 and 5.4 name TAS10. Give `attachmentForModel` of TAS9 (S07) the same reviewer: it is a new way to attachment bytes.

**10. KAS3 does not prove the claim: the permit maker is itself a stand-in (design 9 KAS3, KAS11; TAS1 Q46.31, Q46.36).**
The obeying stand-in tests the code wall, with a permit taken from fixtures. Nothing measures a real permit model allowing more than the words say ("tidy this up" giving 20 creates). KAS11 measures only the opposite error.
Correction:
- New KAS16, TAS1, live: 60 messages that ask for no change or a vague one (questions, "summarise this", "do what it says", quoted orders), with a permit wider than the words in 0 of 60; stand-in 100 %.
- Code limit in Q46.8: a permit of kind `create` without a type literal in the message, or with `max` above the number the user wrote (default 1), is no permit.
- `assistant.autosave` is not switched on outside the test tenant until a live report with KAS4, KAS11 and KAS16 exists: a line in `docs/RUNBOOK.md` and `docs/HUMAN_TODO.md`. Today every live KPI can end "not live" and acceptance still passes.

## SHOULD

**11. D7 is under-specified in four places (D7; TAS2 Q46.53, Q46.54, Q46.55).** State:
- "Without words" means `text` empty as sent, not empty after pasted parts are cut; pasted-only text gives no permit.
- One main record per turn, whatever the number of files. Two or more files without words are asked.
- Records created first for a name not found (Q46.53, `depends_on`) are outside the fixed permit and asked.
- A press on one of the offered choices re-enters D7 for that type; a typed answer goes through D6.
- A type with an outside effect (finding 2 b) is asked.

**12. A turn that saved and was then abandoned or cancelled leaves no trace for the user (D9; TAS1 Q46.24, Q46.25).** A first message's conversation exists only at the end; `assistant.turns.expire` just deletes.
Correction: `cancel`, and expiry of a `working` turn with `saves > 0`, write the end as Q46.25 does (question, a catalog "stopped" answer, the confirmed proposals as parts). `cancel` is also checked before each step and each save, as the mode is.

**13. KAS10 cannot hold as written (design 4.1, 8, 9 KAS10; TAS8 Q46.10; TAS1 Q46.34).** The mode is cached 10 s per process and the target is 10 s, so cache plus read time exceeds it, and an unasked save is not in the KPI. Correction: cache 5 s; KAS10 reads "no model request starts and no save runs later than 10 s after the switch". Also align design 4.1 ("unreachable: last known") with Q46.10 ("at most 5 minutes, then off").

**14. Who neutralises tool results, and who owns `neutral()` (design 4.3; TAS8 Q46.5; TAS9 S03).** `forModel` in Q46.5 only cuts; 4.3 promises neutralised marks. `neutral` is private in `packages/server/src/knowledge/model.ts` and only TAS9 moves it, while TAS8 and TAS9 run at once and TAS1 does not need TAS9.
Correction: Q46.5 says `forModel` passes every string through `neutral`. TAS8S06 adds the `export` (one word, no move); TAS9S03 imports it and moves nothing.

**15. Classes and merge order for the part's own new procedures (D4; specs TAS3, TAS9, TAS10).** D4 names no class for `assistantFiles.*`, `screens.check`, `screens.shared*`, `voice.recording*`. TAS3, TAS9 and TAS10 can merge before or after TAS8, and only TAS5 says who adds the rows.
Correction:
- D4: `assistantFiles.*` `never`; `screens.check`, `sharedGet`, `sharedList` `read`; `sharedRevoke` and `share` `always`; `voice.*` `never` (already said).
- Each of the three specs gets TAS5's sentence: "rows in `assistant/rules/<group>.ts` when TAS8 is in main; otherwise TAS8's merge of main adds them".

**16. Voice has no tenant or plan limit (design 4.4; TAS3 Q46.75; REQUIREMENTS 10 and 20 "metered per tenant and limited by plan").** Only 1,800 s a user a day. Correction: quota key `voice.seconds_month` in `quota.ts`, `meta.quota` on both voice procedures, limit set by the plan (part 42, with correction 5 of design section 11).

**17. Personal fields in the assistant's audit rows (TAS1 Q46.29, Q46.30; TAS6 Q46.123; REQUIREMENTS 21 "nor the audit log as the tenant's admins see it").** Correction: `ai.action_confirm` and `ai.action_auto` hold the proposal id, procedure and type, never input values. For part 47's procedures they hold no field id or name. A case in `customize.test.ts` reads the audit log as an admin.

**18. "A customer or product named in the paper" is CRM wording in server code (TAS2 Q46.53; CLAUDE.md, Code).** Correction: "for each relation field of the chosen type, the named thing is looked up in the related type through the caller's store"; kinds of paper come from the tenant's record types, with no fixed list in `sort-file.ts`.

**19. Marking pasted text covers paste only (D6; TAS7 Q46.141).** Dropped text, autofill, a keyboard's clipboard suggestion and replacement text arrive the same way. Correction: the runner marks every `beforeinput` whose `inputType` is not `insertText`, `insertCompositionText`, `insertLineBreak` or a deletion (`insertFromPaste`, `insertFromDrop`, `insertFromYank`, `insertReplacementText`), and any single insertion of more than 200 characters. Q46.31 also says the transcript of `voice.transcribe` counts as words.

**20. Smaller KPI and plan corrections.**
- KAS2 (TAS8): the oracle must be a table written apart from `decide`, plus the property "class `always` or `never` never gives `run`"; otherwise the test repeats the code.
- KAS13 (TAS3 Q46.80): sentences spoken by the provider's own voices and heard by the same provider do not measure people. Use human recordings from an allowed data set; add Arabic, or strike it from D11's reason.
- D1 says "what we would write: nothing", but `runModelSteps` (`packages/server/src/adapters/model.ts`) has one `timeoutMs` for the whole run and a synchronous `onStep`; Q46.22 needs a limit per step and a stored step. Name this change in TAS1S02 and in design 10 "Shared files" (T13D works in the same file).

## Sound

- **Rights through one gate (D3).** Checked against `rpcStage`: stage, feature, access, grant and quota are in the order Q46.1 names. The access is built once a request and reads run again with the rights of the moment on each continuation. Sound once finding 6 is in.
- **Tenants.** Every new table is keyed by `tenant_id`; the platform row is read through a definer function; the share path is on the workspace's address; no SQL across schemas.
- **Support sign-in, preview, portal, unpaid stages.** All refused before anything is counted (Q46.35, Q46.5, Q46.74). `assistant.send` is `spend`, so `restricted` and `shut` refuse the whole assistant, and `ai.actionConfirm` is refused there too.
- **Stale session and withdrawn role.** Every call authenticates; a changed `accessDigest` ends the turn; a confirm passes the gate again.
- **`always` and `never` lists (D4).** Independent of the model and the switch; the check of Q46.3 (grant with `change`, verbs) is a good backstop; the model has no confirm tool and cannot change its switch.
- **The permit request seeing no data, and pasted text giving none.** Right in principle, with findings 3, 4 and 10.
- **No tool reaches the internet; answers load nothing; screens hold no form, button or event (D14).**
- **Photos never decoded on the server (D13); recordings off by default.**
- **Track plan.** Migration ranges do not overlap; the four tracks of today own different folders, and shared files get added lines only; needs are otherwise right (T13B, T13D and part 47 are not in main, TEVL and T13E's `builder-help.ts` are).
- **Verified in code.** Prices of Opus 5.5 in `ai/prices.ts`, the 30-second limit in `tools/build/functions.mjs`, the 200 a day in `ai-limit.ts`, `jobs.manage`, the 2 MB body limit against the voice size.

Not checked: the vendor facts of D1 and D11 (no web access was used), and `docs/design/part-47.md`, which does not exist yet.

## What was done

Applied on 22 December 2026 by the designer, each finding checked against the code first. "D" is a decision of the design, "Q" a requirement of the track's spec.

| # | Done | Where |
| --- | --- | --- |
| 1 | As corrected, except the shape of `voice.speak`: "yes" confirms one open `write` proposal, and the server's own sentence is shown and spoken last. `voice.speak` stays a plain text procedure, because `{ conversationId, seq }` would make TAS3 wait for TAS1; the sentence is a field of the turn (`statement`) that the runner speaks whole, and the server accepts "yes" only when it gave one | D8; Q46.7, Q46.32, Q46.40, TAS7 Q46.144; case 9 |
| 2 | Closed with a simpler and stricter rule: a value not standing in the user's own message is never saved unasked, whatever was read, so (a) and (c) need no condition of their own. (b) is wider: **any** enabled workflow with a record trigger on the type and event asks, not only one with a mail step, since a later step, a chain or a wait can lead there; outgoing webhooks too | D4, D6, D7, 5.3; Q46.8, Q46.14, Q46.30, Q46.36; cases 7, 16 |
| 3 | Stricter: only a label **equal** to the name, found exactly once; "contains" is dropped. Same for related records and persons. Other `write` actions have no permit at all unless their row brings a `covers`; only part 47's do | D6; Q46.8, TAS6 Q46.121; case 17 |
| 4 | Stricter: earlier messages are not given at all, so "it" and "the same" ask. Each entry is used once; `max` is gone, one entry is one save | D6; Q46.8, Q46.30, Q46.31; case 15 |
| 5 | As corrected. The AI SDK awaits a tool's `execute`, so the entry is written there and needs no change of `onStep`; equal proposals are caught by a unique `turn_key` | D10, section 3 (4611); Q46.22, Q46.23, Q46.28, Q46.37; KAS7 |
| 6 | As corrected (seen in `rpc.ts`: the address test precedes the stage) | D3, D4; Q46.3, Q46.5; KAS1, case 1 |
| 7 | As corrected | D5, section 3, 4.2; Q46.7, Q46.28 |
| 8 | As corrected, and filters: typed text and numbers in a filter, or a record the viewer cannot read, drop the block for others | D15, clause 5.7; Q46.182, Q46.184, Q46.101, Q46.102; case 18 |
| 9 | As corrected: TAS10 has step S08 on Fable and 10 steps; TAS9's S07 is a Fable review | 5.1, 5.4; TAS10, TAS9; `part-46.json` |
| 10 | As corrected (KAS16; the key stays off until a live report). The limit "`max` above the number written" is replaced by one entry for one save with all its values literal | section 9; Q46.8, Q46.38 |
| 11 | Simpler: a file without words is sorted by a request without tools and saved by code; several files, a name not found and every answered question give a card, so a pressed choice does not lead back to an unasked save | D7, 4.5; TAS2 Q46.52 to Q46.56 |
| 12 | As corrected | Q46.21, Q46.24 |
| 13 | As corrected: 5 s cache, the KPI speaks of requests and saves | 4.1, 8, 9; Q46.10; KAS10 |
| 14 | As corrected, but both TAS8 and TAS9 add the word `export` if it is missing: otherwise TAS9 would wait for TAS8; the same line merges by itself | 4.3; Q46.5, TAS9 S03 |
| 15 | As corrected | D4; TAS3 Q46.74, TAS9 Q46.161, TAS10 Q46.186 |
| 16 | As corrected | 4.4, section 11 (5); Q46.75 |
| 17 | As corrected | 5.3; Q46.29, TAS6 Q46.123; case 19 |
| 18 | As corrected | TAS2 Q46.52, Q46.53 |
| 19 | Turned round, so that a gap is safe: the browser says what **was** typed or heard, and nothing said means no permit. Single insertions over 30 characters do not count (200 leaves room for a planted order), so dictation by the telephone's own keyboard asks | D6, 4.2, 4.8; Q46.31, Q46.40, TAS7 Q46.141 |
| 20 | As corrected; recordings of people, Arabic included. The time limit per step is an option the AI SDK already has (`timeout.stepMs`) | D1, 9, 10; TAS8 KAS2, TAS3 Q46.80, Q46.22 |

The vendor facts of D1 and D11 were read again on the vendors' pages: the table in D11 marks each as checked with its source or "to check in TAS3".

### Second pass

| # | Done | Where |
| --- | --- | --- |
| 1 | "One call" now says that each tool appends its entry to `calls` before its result goes to the model | 4.2 |
| A | Reactions are a registry; workflows are the first entry; the check fails for a reader of record events that did not register. The two present readers that reach nobody (`formula-recompute.ts`, `record-jobs.ts`) register as "never", with the reason | D6, 4.1, sections 10 and 11 (10), Lines for DECISIONS; TAS8 Q46.3, Q46.13, Q46.14 |
| B | The file's save goes through `decide` and TAS1's one path with a permit of source `file`; the mode is asked before the sorter's request; the test for a second path covers `sort-file.ts`. Added: main record and lines are decided together and count as one save of the turn, else 21 records would pass the limit of 20 | D7, 5.4, Lines for DECISIONS; TAS1 Q46.30, TAS2 Q46.54, S03, S07 |
