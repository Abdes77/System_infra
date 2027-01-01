# TAS1S04 · after TAS8: the four procedures

Covers Q46.21, Q46.35, Q46.39. Build: opus, high. Needs: TAS1S02a, TAS1S02b, TAS1S03c.

**Precondition: TAS8 is merged into this branch (its reviewed head is cac16ad20). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts permit-forms.ts && grep -q takeCovered index.ts`. Where the merged code differs from what is said here, the code is right: follow it and name it under `Deviations:`.

## Outcome

`assistant.send`, `.continue`, `.turn`, `.cancel` answer, with the shapes of `packages/api-contract/src/schemas/assistant.ts`. Behind them stands `packages/server/src/assistant/turns/work.ts`; a handler only checks, calls and answers.

| Procedure | Input, output | Effect |
| --- | --- | --- |
| `send`; `continue` | `assistantSendSchema`; `{ turnId }` → `assistantTurnSchema` | `spend`, quota `ai.tokens_month` |
| `turn`; `cancel` | `{ turnId }` → the same | `read`; `change` |

- In `contract/assistant.ts` and `procedures/assistant.ts`, beside TAS8's settings; feature `assistant.core`. All four rows of TAS8's action rules get class `never` (the assistant does not call itself; the check `assistant-actions` asks for the rows).
- **Order of `send`**: refusals that count nothing (support sign-in, preview, portal visitor, restricted workspace: Q46.35; `feature_off` when `ai.chat`, `ai.history` or `ai.actions` is missing; `assistant_off`; `empty` when there is neither text nor file); `endLeft`; the conversation (own, open, not full); `startTurn`; `workOn`; `showTurn` with what `workOn` has just written (`written`, state `done` only), so that the call which finished the turn shows its answer even when its grounds overflowed. `startTurn`'s `counted` allows everything until TAS1S04c gives it the limits of a day. Refusals are `VALIDATION` issues `{ path, code }` with the codes of `TURN_REFUSALS`, as `ai.converse` answers its own. A turn, conversation or file that is not the caller's: `NOT_FOUND`, always the same. **Every read is by the user's id too**: the turn through `readTurn(db, userId, …)`, the conversation through `findConversation` **before** `readMessages`, `readHistory` or `proposalHeld`, which take a conversation's id alone and trust their caller; proposals through `readProposals(db, userId, …)`. That holds for the conversation a turn's row names as well.
- **`continue`, `turn` and `cancel` are never refused for the mode or a missing feature key of the assistant's parts**: with mode `off` `continue` **ends** the turn (`stopped`, `assistant_off`) with what was saved; a refusal would leave it `working` for a day. When `assistant.core` itself is gone the gate refuses, and the clean-up ends it.
- Both `spend` procedures stand in `QUOTA_SITES['ai.tokens_month']` (`packages/api-contract/src/quota.ts`); tokens count as `ai_tokens.assistant`.
- **No room** (3 turns of this user work already, `store.ts`): `send` has stored the turn and answers `working` with `retryAfterMs`; `continue` takes a lease when there is one. The limits of a month are looked at only when a call starts, so 200 turns side by side would pass them.
- **`TurnDeps`**: `text` from TAS8's server catalog (`assistantText`), `state` from `assistantMode()` and `ctx.features` for now (S04b reads them again). New texts, keys `assistant:progress.<tool>` and `assistant:turn.stopped`, in `packages/i18n/locales/en.json`, the only written language file (`pnpm i18n:test-language` makes `ar-XB.json` from it), and in the server catalog `assistant/locales/en.json`, which must stay equal.
- `startedAt` is when the request arrived, if the request context holds it, else the start of the handler (then say so).
- A provider that is down: `AI_UNAVAILABLE`, and the turn stays `working`. No other error text leaves.
- From TAS1S03c: `workOn` does not name `runCall`: pass it as `run: runCall` in its deps (`WorkDeps`). `startTurn` answers `lease: null` for a turn that is there already and for one without room: then answer `showTurn` and do not call `workOn`; without room add `retryAfterMs` yourself. The `retryAfterMs` of `workOn` goes into the answer. `cancel` is `cancelAndEnd` (null for an id that is not the user's: `NOT_FOUND`). `workOn` throws `ModelUnavailableError` when the provider is down, `startTurn` throws `NotFoundError`.

## Read

- `packages/server/src/procedures/ai.ts` (`converse`, `refusalError`), `procedures/assistant.ts`, `procedures/assistant-files.ts`; `device/mode.ts` (`previewAsked`); `assistant/{mode,run,text}.ts` (`outsideAssistant`), `assistant/rules/**`; `packages/server/src/assistant/turns/work.ts`
- `docs/HOWTO.md`: "Set `effect` on a new procedure", TAS8's "Tell the assistant about a new procedure"; `packages/server/test/isolation-inputs/assistant.ts`

## Owns

- The contract, handlers, rules rows, catalog keys, `quota.ts`, isolation inputs; in `packages/server/test/ai/model-callers.test.ts` the entry of `turns/call.ts` changes from `nobody` to `request` with `assistant.send` and `assistant.continue`; new `packages/server/test/assistant/turn-procedures.test.ts`

## Do not change

- TAS8's settings procedures, gate and decide; clause 5.7 of `docs/contracts/permissions.md` covers these procedures already: read it, and if it does not, report it, never edit it.

## Done when

- Each refusal has a case that proves **nothing was counted and no model asked**, a restricted workspace and a portal visitor too
- Attack cases of the design: a role taken away between two calls (3); A's turn id used by B and by a colleague in A, on all four, **and `send` with an own turn id and the conversation id of a colleague, of another tenant and of nobody: `NOT_FOUND`, the same answer byte for byte, no row, no text of it in the model's request** (4); `continue` twice at once (11): one answer
- 10 sends of one user at once: 3 work, 7 answer `working` with `retryAfterMs` and finish later; mode `off` between two calls ends the turn
- A question on the stand-in runs from `send` to a stored conversation that `ai.conversationGet` shows; one whose `totals` covers 201 records is shown by the `send` or `continue` that finished it and withheld by the next `turn`
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` count the four; the commands below pass and the report has its `Verify: exit 0` line

## Commands

Start the database first: `pg_ctlcluster 16 main start`. While you work run only this step's own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate
runs them again). Last, when every file is final, one full `pnpm verify` to its end, in the background, nothing edited and nothing else running meanwhile (17 to 27 minutes):

```sh
mkdir -p .tmp/tas1; cat > .tmp/tas1/verify.sh <<'SH'
L=.tmp/tas1/verify-$1; rm -f $L.log; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tas1/verify.sh TAS1S04 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S04.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S04.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Order of the checks in `send`: anything counted or stored before a refusal is a fault. Try foreign ids on every member of the input. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

The limits of a day (S04c), reading the stop again during a call (S04b), the clean-up (S03d), actions (S05), files as content (TAS2).

## Rules for this step

- **Rule 14 and 15:** this is special to the product (rights, asking, limits, audit), so no package search is needed; the loop is the AI SDK through `runModelSteps`, never one of our own. Reuse the functions named here; never write a second copy. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S04: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
