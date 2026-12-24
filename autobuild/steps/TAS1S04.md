# TAS1S04 · after TAS8: the four procedures

Covers Q46.21, Q46.33, Q46.35, Q46.39. Build: opus, high. Needs: TAS1S02a, TAS1S02b, TAS1S03c, TAS1S11a, TAS1S09a, TAS1S12a.

**Precondition: TAS8 is merged into this branch (packages/server/src/assistant/ has decide, runAction, cardOf). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts && grep -q runAction index.ts`. What is said here of TAS8 was read at its commit 826cfceab, before its final
review. Where the merged code differs, the code is right: follow it and name it under `Deviations:`.

## Outcome

`assistant.send`, `.continue`, `.turn`, `.cancel` answer, with the shapes of `packages/api-contract/src/schemas/assistant.ts`. Behind them stands `packages/server/src/assistant/turns/work.ts`; a handler only checks, calls and answers.

| Procedure | Input, output | Effect |
| --- | --- | --- |
| `send`; `continue` | `assistantSendSchema`; `{ turnId }` → `assistantTurnSchema` | `spend`, quota `ai.tokens_month` |
| `turn`; `cancel` | `{ turnId }` → the same | `read`; `change` |

- In `contract/assistant.ts` and `procedures/assistant.ts`, beside TAS8's settings; feature `assistant.core`. All four rows of TAS8's action rules get class `never` (the assistant does not call itself; the check `assistant-actions` asks for the rows).
- **Order of `send`**: refusals that count nothing (support sign-in, preview, portal visitor, restricted workspace: Q46.35; `feature_off` when `ai.chat`, `ai.history` or `ai.actions` is missing; `assistant_off`; `empty` when there is neither text nor file); `endLeft`; the conversation (own, open, not full); `startTurn`, which counts; `workOn`; `showTurn`. Refusals are `VALIDATION` issues `{ path, code }` with the codes of `TURN_REFUSALS`, as `ai.converse` answers its own. A turn, conversation or file that is not the caller's: `NOT_FOUND`, always the same.
- **`continue`, `turn` and `cancel` are never refused for the mode or a missing feature key of the assistant's parts**: with mode `off` `continue` **ends** the turn (`stopped`, `assistant_off`) with what was saved; a refusal would leave it `working` for a day. When `assistant.core` itself is gone the gate refuses, and the clean-up ends it.
- **Limits of a day**: `assistant.user_day` (200) and `assistant.tenant_day` (5,000) are members of `FAIR_USE` (`packages/config/src/fair-use.ts`), read by `fairUseOf(ctx.limits)`; counted once a turn with `countDailyKey`, before the model, inside `startTurn`'s `counted`. Metric `assistant_turns`; tokens as `ai_tokens.assistant`. Both `spend` procedures stand in `QUOTA_SITES['ai.tokens_month']` (`packages/api-contract/src/quota.ts`).
- **At most 3 turns of a user work at a time** (S24): a fourth `send` stores the turn without a lease and answers `working` with `retryAfterMs`; `continue` takes the lease when there is room. The limits of a month are looked at only when a call starts, so 200 turns side by side would pass them.
- **`TurnDeps`**: `text` from TAS8's server catalog (`assistantText`), `state` from `assistantMode()` and `ctx.features` for now (S04b reads them again). New texts, keys `assistant:progress.<tool>` and `assistant:turn.stopped`, in every language file of `packages/i18n/locales` (`pnpm i18n:test-language` writes `ar-XB.json`) and in the server catalog, which must stay equal.
- `startedAt` is when the request arrived, if the request context holds it, else the start of the handler (then say so).
- A provider that is down: `AI_UNAVAILABLE`, and the turn stays `working`. No other error text leaves.

## Read

- `packages/server/src/procedures/ai.ts` (`converse`, `refusalError`), `procedures/assistant.ts`, `procedures/assistant-files.ts`; `device/mode.ts` (`previewAsked`); `assistant/{mode,run,text}.ts` (`outsideAssistant`), `assistant/rules/**`; `packages/server/src/assistant/turns/work.ts`
- `docs/HOWTO.md`: "Set `effect` on a new procedure", "Add a fair-use limit key", TAS8's "Tell the assistant about a new procedure"; `packages/server/test/isolation-inputs/assistant.ts`

## Owns

- The contract, handlers, rules rows, catalog keys, `fair-use.ts` and its test, `quota.ts`, isolation inputs; new `packages/server/test/assistant/turn-procedures.test.ts`
- Can run beside: nothing (every later step builds on it)

## Do not change

- TAS8's settings procedures, gate and decide; clause 5.7 of `docs/contracts/permissions.md` covers these procedures already: read it, and if it does not, report it, never edit it.

## Done when

- Each refusal has a case that proves **nothing was counted and no model asked**, a restricted workspace and a portal visitor too
- Attack cases of the design: a role taken away between two calls (3); A's turn id used by B and by a colleague in A, on all four (4); `continue` twice at once (11): one answer
- 201st turn of a user and 5,001st of a tenant: `user_day`, `tenant_day`; repeated with the same id: the same refusal, no model
- 10 sends of one user at once: 3 work, 7 answer `working` with `retryAfterMs` and finish later; mode `off` between two calls ends the turn
- A question on the stand-in runs from `send` to a stored conversation that `ai.conversationGet` shows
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

You did not see the work. Order of the checks in `send`: anything counted or stored before a refusal is a fault. Try foreign ids on every member of the input. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify` (the
acceptance step runs it on the final code). Flag as MUST a second implementation of something the repository already has.

## Out of scope

Reading the stop again during a call (S04b), the clean-up (S03d), actions (S05), files as content (TAS2).

## Rules for this step

- **Rule 14 and 15:** this is special to the product (rights, asking, limits, audit), so no package search is needed; the loop is the AI SDK through `runModelSteps`, never one of our own. Reuse the functions named here; never write a second copy. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S04: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
