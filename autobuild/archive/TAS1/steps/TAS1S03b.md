# TAS1S03b · Going on with a turn

Covers Q46.23. Build: opus, high. Needs: TAS1S02e, TAS1S03a, TAS1S06a.

## Outcome

`packages/server/src/assistant/turns/resume.ts`: what every call does before it asks the model: for the first call of a turn steps 1 to 3 find nothing to do.

```ts
export type Resumed = { messages: SdkMessage[]; grounds: GroundsCollector; row: TurnRow; holdsValues: boolean } | { ended: 'access_changed' };
export function resumeTurn(ctx: TenantContext, held: { lease: Lease; row: TurnRow }, clock: CallClock): Promise<Resumed>;
```

**After steps 1 and 2 the collector starts with the row's grounds and those of the history the model is given** (`groundsWithHistory` of the row's and the history), in the first call too: a proposal or an answer may take a value from there. So every write of the row's grounds holds them, and the end reads no history.

In this order:

1. **Access** (S7): `digestOf(ctx)` differs from the row's `access_digest`, **or `checkGrounds` of the turn's stored grounds finds one record out of reach**: `ended: 'access_changed'`; nothing else is read. A proposal or an input of `calls` may hold a value of that record. (Grounds that overflowed cannot be checked: the turn goes on, and proposals that hold values stay unconfirmable, as in the chat.)
2. **Proposals**: `turnProposals`. One that is `running` is finished with its own command id (`confirmProposal`, this lease, the row's own `decided_by`, `begun: 'before'`). One missing from `calls` gets its entry. `holdsValues`: one of them is no workflow start.
3. **Reads again**: the entries with outcome `read` run through `readAgain`, **at most 2 beside each other** (a tenant has 4 database places and colleagues need some; the spec allows up to 4) and **at most 6 seconds together**; what is left is given as "not read again". The same read twice runs once. `shown` entries are not run. Their grounds are added to the collector by the wrapper's rule (`tools.ts`): with `holdsValues`, a read that no longer fits, because its list has grown, gives `too_many_records` and adds nothing; and of the history only the newest exchanges that fit are given to the model.
4. **What was done, as messages**: the conversation's history, the question (`turnMessage`), then **one assistant message with the tool calls and one tool message with their results** (S9). Not as text of the user message: planted text of a record would then stand in the user's own words. Every result passes the one `neutral` function of `tools.ts`. A proposal's result is its state of now (`proposed: waits for the user`, `confirmed: saved`, `running` and `unknown: not known yet whether it was saved, do not propose it again`, `dismissed`, `expired`, `failed: <code>`); `shown` says that the user has it already. **A call refused now gives neither its input nor a result, only its name and `refused`** (input `{}`).
5. The results are together at most 60,000 characters: those of the oldest reads are left out first and say so; proposals never are.

- Call ids are made by us (`done-<n>`). The task sends no thinking parts back, as the chat's loop does today; say in the report where you saw that the provider takes such a message, and add a line for the live run (`docs/HUMAN_TODO.md`, item `46.TAS1-1`) that checks it once with a key.
- **Attempts** (P3), the present call included: `row.attempts` is exactly 7: `runCall` with `lastStepOnly` (one step without tools), after which the turn ends whatever came but a busy provider or database (such a call does not count), code `slow` when there is no text; more than 7: no model at all, `stopped`, `slow`. So a call that is killed every time cannot be paid for without end. The reads take at most 6 of the 13 seconds in which a step may start, so a call within that number gets its step.
- **`lastStepOnly` in `call.ts`** (TAS1S02e left this open): a step of such a call that is cut or declined gives the lease back as `working` today. It must end the turn instead, with the lease still held: `stopped`, `slow`. Only a busy provider or database leaves it `working`. Built and tested here.
- `row.code` `declined`: this call asks with `attempt: 'fallback'`. A busy tenant while reading (`TenantBusyError`, thrown on) leaves the turn `working` with `retryAfterMs`: `workOn` (TAS1S03c) gives the lease back as `unused`.
- From TAS1S06a: `confirmProposal` with a lease throws `TurnLostError`, not a `ProposalRefusal`, when a start finds the turn lost or cancelled: end the call, touch nothing. `decided_by` of a row begun by the old code is null: pass `'user'`.

## Read

- `packages/server/src/assistant/turns/{call,tools,proposals,store,prompt}.ts`; `ai/{access,grounds}.ts`, `ai/conversations.ts` (`readHistory`, `groundsWithHistory`), `ai/loop.ts` (how tool results go back), `adapters/model.ts` lines 380 to 420 (messages with tool calls)

## Owns

- `packages/server/src/assistant/turns/resume.ts`; new `packages/server/test/assistant/turn-resume.test.ts`; small repairs in `packages/server/src/assistant/turns/**`, named in the report; one line in `docs/HUMAN_TODO.md`

## Do not change

- `ai/**`. What `calls` stores: never a result.

## Done when

- A turn of six steps cut after each step in turn: the same proposals, one row each, whatever the model says after the cut (the script **differs** after the kill: other words, other order of tools)
- Killed between `running`, the write and the mark: finished once, told to the model as saved; one still `running`: told as not known, never as saved
- **Record X read, a proposal made with its value, X taken out of the user's reach, roles unchanged: the turn ends `access_changed`; no value of X in any later prompt, part or card**; a changed digest the same
- Planted text of a record is found, after going on, in messages of role `tool` only, with `‹` in place of `<`
- 30 slow reads: at most 2 at once, 6 seconds, and a model step still runs; the cap of 60,000 at its edge; the same read twice runs once; **a proposal, then a read whose list has grown past 200 when the turn goes on: `too_many_records`, and the card can be confirmed**; a value of the history in a proposal: its record is in the row's grounds
- The seventh model call has no tools and ends the turn; an eighth asks no model; **eight busy answers (429), then an answer: the turn ends `done`**
- The stored row holds no result (a marker in a record's text is searched for in it)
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
nohup setsid bash .tmp/tas1/verify.sh TAS1S03b > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S03b.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S03b.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Kill the call at every statement you can find and go on. Ask what a value copied into a proposal from a record that is gone now can still do. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

Ending the turn (S03c), procedures (S04), deciding again about a save the switch began (S08).

## Rules for this step

- **Rule 14 and 15:** this is special to the product (rights, asking, limits, audit), so no package search is needed; the loop is the AI SDK through `runModelSteps`, never one of our own. Reuse the functions named here; never write a second copy. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S03b: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
