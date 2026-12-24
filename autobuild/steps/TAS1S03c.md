# TAS1S03c · Ending a turn, the same message twice, turns left alone

Covers Q46.24, Q46.25. Build: opus, high. Needs: TAS1S03b.

## Outcome

`packages/server/src/assistant/turns/end.ts` writes the answer; `packages/server/src/assistant/turns/work.ts` puts the pieces together, so that a procedure (TAS1S04) only checks and calls.

```ts
export function endTurn(at: EndPort, turn: { row: TurnRow; lease: Lease | null }, end: { text: string; stopped: 'done' | 'step_limit' | 'declined'; state: 'done' | 'stopped' | 'cancelled' | 'failed'; code?: string; model: string }): Promise<TurnRow>;
export interface EndPort { db: TenantDb; actor: Actor; keepDays: number; stoppedText: string; accessChanged: boolean } // no TenantContext: the job of TAS1S03d has no user
export function startTurn(ctx, input, counted: () => Promise<TurnRefusal | null>): Promise<{ row: TurnRow; lease: Lease | null } | { answer: AssistantTurn }>;
export function workOn(ctx, held, startedAt: number, deps: TurnDeps): Promise<{ row: TurnRow; written?: WrittenAnswer }>; // `written`: the message this call has just stored
export function endLeft(ctx, deps): Promise<void>;                                       // this user's turns that were left
export function showTurn(ctx, row: TurnRow, written?: WrittenAnswer): Promise<AssistantTurn>;
```

**The end is one `commitChange`** (P7): messages, turn, and `conversation_id`, `message_seq` of its proposals. `createConversation` and `appendExchange` (`ai/conversations.ts`) each run their own; both get an optional member `also?: (tx, at: { conversationId; seq }) => Promise<void>` that runs in the same transaction after the messages. The turn passes `proposals: []` and does its part in `also`, under lock, state and lease; a lost turn throws there and rolls everything back. Present callers pass nothing and stay as they are. A `23505` on the message id: another call ended it; read and answer that.

- **Parts**: the text (as `cutAnswerText`, left out when empty), the components, then **every** proposal row of the turn, whatever its state, as `{ kind: 'proposal', proposalId }`: from the rows, never from the last run, or a save of a killed call is never told. `answerPartsOf` gives nothing unless `done`, so assemble it here.
- A `running` proposal is looked up for evidence before the end (`carriedOut`, nothing is run): found: `confirmed`; else it stays `running` and the part shows its state of now.
- `stopped` in the message: `done`, `declined`, else `step_limit`. Grounds: `groundsWithHistory` joined with the row's; an overflow stays one.
- After **every** end, whatever the state (S26): `text` = '', `calls` = [], `parts` = [], `permit`, `typed`, `place`, lease = null.
- **Without a model's answer** (`cancelled`, `stopped`, `failed`, `access_changed`, left): a turn with a saved, `running` **or open** proposal writes the question, the catalog text "stopped" and the proposals; a turn with none writes only its state.
- **The conversation is full, closed or gone** and the turn has such a proposal (P8): it goes into a **new** conversation with the digest of now; after `access_changed` it holds the question, the catalog text and the proposals only, no model text. Without a proposal the turn alone ends, with its code. A save must never be untold (DECISIONS). This also settles two turns of one conversation.
- **Cancelled**: `cancelTurn` has marked it and emptied the lease; the cancelling call then writes the end while the turn **still owes it** (`owesEnd` of `store.ts`: a proposal of the turn has no conversation yet), under the turn's lock, so that one call wins. `conversation_id` null says nothing here: a turn in an existing conversation has one from the start. When the cancelling call dies in between, `endLeft` and the job of TAS1S03d find the turn by the same condition; no row and no proposal is deleted before.
- **The same message** (S17, P18): `startTurn` looks for the row, then with `findAsked` for a stored question of that id, and only then inserts (`on conflict do nothing`) and counts. Mine: the stored answer. Not mine, or the id of an answer: `NOT_FOUND`. A refused count ends the inserted row as `failed` with its code, so a repeat does not run it for free.
- **Left alone** (P3): `endLeft` ends at most 5 turns of this user that were left alone for 2 minutes (`leftTurns`, cancelled ones that owe their end included). TAS1S04 calls it on each `send`.
- An error of our own: `failed`, code `internal`, reported without data. The end is tried a second time on `TENANT_BUSY` while time is left.
- **The call that ended the turn shows its answer at once**: with `written`, `showTurn` passes the parts through `showParts` only, as `ai.converse` does with a fresh exchange (`shownAnswer`). `answerShown` is false whenever the grounds overflowed (a `totals` over more than 200 records), so without this such an answer would never be seen at all.
- **Every later look** (S18): `showTurn` without `written` reads an ended turn through `findAsked`, `closedFor`, `answerShown` and `showParts`, exactly as `replay` in `procedures/ai.ts`: withheld or closed answers have no parts and no `statement`. `working` gives `progress` (keys `assistant:progress.<tool>`, with the type id where the user may read it) and `retryAfterMs` while another call holds it. It starts nothing.

## Read

- `packages/server/src/ai/conversations.ts` from `findAsked` on; `procedures/ai.ts` (`converse`, `replay`); `ai/parts.ts`; `ai/proposals.ts` (`showParts`); `packages/server/src/assistant/turns/**`

## Owns

- `packages/server/src/assistant/turns/{end,work}.ts`; `ai/conversations.ts` (the optional member); small repairs in `packages/server/src/assistant/turns/**`; new `packages/server/test/assistant/turn-end.test.ts`

## Do not change

- `packages/server/test/ai/**`; what `ai.converse` writes. Lock order: conversation, turn, proposal.

## Done when

- First message and tenth in one transaction (a fault in `also` leaves nothing); **end against cancel against a second call, 200 times: one end, no `40P01`**
- The same `turnId` after `done`, while `working`, from two browsers at once, and **after the row is gone**: no model, no second conversation, nothing counted; a colleague's id then: `NOT_FOUND`
- Conversation full (two turns at 38 messages), removed, closed, each after one save: the save is told in a new conversation; without a save only the state
- **An answer after a `totals` over 201 records is shown by the call that finished it and withheld afterwards**
- Cancel in an **existing** and in a new conversation, killed between the cancel and the end: the next `send` tells what was saved
- Cancelled, stopped, failed, each with a save, with an open proposal and with nothing; a `running` save that lands after the cancel is in the answer
- Left after a save: the next `send` of the user shows it; after every end the row holds no text, call, permit or place
- Shown again after a role was taken, a record is out of reach, the conversation removed: through `turn` and through the same `send`, nothing of it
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
nohup setsid bash .tmp/tas1/verify.sh TAS1S03c > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S03c.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S03c.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Compare what the chat writes before and after the change of its two functions. Look for a saved record that no conversation tells of, and for a turn that can end twice or never. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

The clean-up job (S03d), refusals and limits of a day (S04).

## Rules for this step

- **Rule 14 and 15:** this is special to the product (rights, asking, limits, audit), so no package search is needed; the loop is the AI SDK through `runModelSteps`, never one of our own. Reuse the functions named here; never write a second copy. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S03c: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
