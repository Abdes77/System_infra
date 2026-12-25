# TAS1S06b · after TAS8: confirming any action

Covers Q46.29, Q46.34. Build: opus, high. Needs: TAS1S05.

**Precondition: TAS8 is merged into this branch (its reviewed head is cac16ad20). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts permit-forms.ts && grep -q takeCovered index.ts`. Where the merged code differs from what is said here, the code is right: follow it and name it under `Deviations:`.

## Outcome

`ai.actionConfirm` and `ai.actionDismiss` take kind `action`, through the same `confirmProposal`.

- To `running` in one statement as TAS1S06a built it, then `runAction(ctx, procedure, input, 'confirmed')` with the command id where the action's row says `repeat: 'command'`, then `confirmed` or `failed`. **`ProposalResult` gains `{ done: true }`** for kind `action`: no output, id or value of the action. `evidenceOf` gives the same, so `resultOf` finds it and a second press is answered `confirmed`; `ai.actionConfirm` answers `state` only.
- **`once` runs once** (S5). T13B's `beginProposal` lets a second caller through when the first has begun; that is right for a write with a command id and wrong here. **Only the caller whose own write made the row `running` may run the action**: its `update … where state = 'proposed'` changed the row, or it inserted the row as `running` in this very call (`begun: 'now'` with the lease, TAS1S08). Everybody else gets the state it finds. A `once` row `running` for more than 2 minutes is **shown** as `unknown` (worked out when read) and never runs again, by a press or by going on (`begun: 'before'`); it can be neither confirmed nor dismissed, and neither can a stored `unknown` of any action. When the first caller finishes after all, `confirmed` wins.
- **`command` and `safe`**: to a **press**, a `running` row younger than 40 seconds answers "being saved" (code `running`) and runs nothing; older, the press runs it again with the same command id. **The next call of the turn (`begun: 'before'` with the lease) does not wait**: the lease says that the first call is over or lost, and the same command id makes a late one harmless.
- **A save that was made never ends as `failed`** (P6). On a repeat the gate may refuse (role, feature, quota, mode) before the procedure can give its first answer. So for kind `action` `failed` only for a refusal of a **first** run by the gate or the procedure; `INTERNAL`, `TENANT_BUSY`, `TENANT_MOVING` and `SERVICE_UNAVAILABLE` leave the row `running`, and `ASSISTANT_OFF` and `NOT_APPROVED` are the stop, see below. A repeat: `ok` gives `confirmed`; refused: **`evidenceOf(row)`**: found: `confirmed`; else `unknown`, stored (a `safe` action leaves no evidence at all). The other three kinds stay as TAS1S06a says. Not every action leaves its evidence in `tenant.command_log` (records, comments, `print.render`, `reports.export`, `approvals.decide`, `schedule.cancel` through its record do; a booking that was cancelled before is found by its status): `schedule.book` keeps the command id in `tenant.schedule_holds` (`schedule/book.ts`), `inbox.messages.send` in `tenant.inbox_messages` (`inbox/outbound.ts`), `workflows.start` in the run's trigger key. One lookup for each path with `repeat: 'command'`, always with this user; a path without one is a failing test, not a silent `unknown`.
- **The stop is asked here** (S14): `runAction` asks it for kind `action` only, while `create`, `update` and `workflow` go straight to the store. So `confirmProposal` asks `assistantMode()` for **every** row with a `turn_id`, before `running`, and before a repeat runs again (after its evidence: what was saved is `confirmed`, whatever the mode): `off` and `read_only` refuse with `assistant_off`; the row stays as it was (`proposed`; one begun before stays `running`), never `failed` or `unknown`. Proposals of the old chat (no `turn_id`) keep their behaviour in every mode: the chat stays as it is for tenants without the assistant (design D17) and has its own stop, the key `ai.chat`. **`ai.actionDismiss` asks no mode**: it saves nothing, and a user must be able to put a card away while the assistant is off.
- **Stopped between that look and the run**: `runAction` asks again and answers `ASSISTANT_OFF` or `NOT_APPROVED` before it calls anything. In a first run nothing ran, `once` included: the row goes back to `proposed`. On a repeat: evidence found: `confirmed`; else it stays `running` and the next press or call asks again. The way back is one new write in `ai/proposals.ts`, **`reopenProposal`** (TAS1S08 uses it too): under the locks, with the caller's lease where it has one, only from `running` and with the evidence empty **in the same transaction**, it sets `state = 'proposed', decided_at = null, decided_by = null`. Without the two nulls `isBegun` stays true: the card could not be dismissed. A late first caller of a `command` action still wins with `confirmed`.
- **The card at the press** (S13): `ai.actionConfirm` takes an optional `cardHash`. The card is made again before `running`; another hash: the new code `card_changed`, nothing saved. The refusal holds the code only, as an issue `{ path: 'proposalId', code }`; the client reads the answer again and gets the new card and hash. **For every row with a `turn_id` the hash is required** (missing: `card_changed`): an old card, or one of a client that does not send it, would else save under a name or an option that was renamed since. Only proposals of the old chat, which have no `turn_id`, are confirmed without it. `hidden`: `expired`.
- Audit `ai.action_confirm`: `decidedBy`, proposal, turn, procedure, type; never input values; for the user's own fields and layout (part 47) neither field id nor name.
- From TAS1S06a: the comment of `ai.actionConfirm` in the contract does not name the code `confirm_first` yet: add it here. A press with `ai.actions` off is refused before the row is read and marks nothing; only a call with `begun: 'before'` looks for the evidence then.

## Read

- `packages/server/src/ai/{actions,proposals}.ts` (TAS1S06a); `assistant/{run,card,mode}.ts`, `assistant/rules/types.ts` (`repeat`); `packages/db/src/command-log.ts`; `procedures/ai.ts`; `packages/api-contract/src/contract/ai.ts`

## Owns

- `ai/{actions,proposals}.ts`; `procedures/ai.ts`; the input of `ai.actionConfirm` in the contract (one optional member) and its comment, with every new code (`confirm_first`, `assistant_off`, `running`, `card_changed`) and what an `action` answers; new `packages/server/test/assistant/action-confirm.test.ts`

## Do not change

- `packages/server/test/ai/**` passes unchanged. `runAction`, the command log.

## Done when

- **20 confirms at once of a `once` action: the handler ran once**, all answers are truthful, and a press after `confirmed` answers `confirmed`, for an action of each `repeat`; killed after the handler, pressed again after 3 minutes: `unknown`, ran once
- A `command` row 20 seconds old: a press answers `running`, the turn's next call finishes it at once; a `once` row then: not run again
- `command`: killed after the save, then in turn role taken, feature gone, mode `off`, quota used up: shown `confirmed`, never `failed`; `INTERNAL` after the commit the same
- **A test walks every row with `repeat: 'command'`** (11 at cac16ad20; the test reads them from the rules, never from a list of its own): done once, asked for its evidence: found; not done: not found; done by a colleague: not found
- 4 modes × 4 kinds by a press: refused or done as above, the row still `proposed` where refused; **the mode changed between the look and `runAction`, for `once`, `command` and `safe`: `proposed` again, can be dismissed, and the next press with `on` runs it once**; a `running` row pressed with `off`: still `running`
- With each of the 4 modes: a proposal of the old chat is confirmed as before, and a proposal of a turn can be dismissed
- `card_changed` (**H18** in the title): a renamed record, a changed option label, a missing hash for a class `write` and an `always` one of a turn, none needed for the old chat's; the right hash, read again with the answer, saves; stored `result` and answer of an action hold no id or value
- Dismiss against confirm at once; a deleted record; a colleague's id: `NOT_FOUND`
- An own field changed by asking (attack 19): no field name and no value in the audit log
- The commands below pass and the report has its `Verify: exit 0` line

## Commands

Start the database first: `pg_ctlcluster 16 main start`. While you work run only this step's own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate
runs them again). Last, when every file is final, one full `pnpm verify` to its end, in the background, nothing edited and nothing else running meanwhile (17 to 27 minutes):

```sh
mkdir -p .tmp/tas1; cat > .tmp/tas1/verify.sh <<'SH'
L=.tmp/tas1/verify-$1; rm -f $L.log; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tas1/verify.sh TAS1S06b > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S06b.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S06b.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. For each `repeat` kind kill between every two statements and press again. Look for a second way into `runAction` with `confirmed`, and for a row that says `failed` although something was saved. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

"Yes" in words (S06c), the switch (S08).

## Rules for this step

- **Rule 14 and 15:** this is special to the product (rights, asking, limits, audit), so no package search is needed; the loop is the AI SDK through `runModelSteps`, never one of our own. Reuse the functions named here; never write a second copy. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S06b: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
