# TAS1S03a · Proposals made inside a turn

Covers Q46.23, Q46.28. Build: opus, high. Needs: TAS1S01b, TAS1S02c, TAS1S02d.

## Outcome

The tools `propose_create`, `propose_update`, `list_workflows` and `propose_workflow` work inside a turn. A proposal is stored **at once**, not with the answer, because a turn can be killed and a save without asking (TAS1S08) needs its row first.

```ts
// packages/server/src/assistant/turns/proposals.ts
export const PROPOSALS_PER_TURN = 20;
export function turnProposals(db: TenantDb, userId: string, turnId: string): Promise<ProposalRow[]>;            // oldest first
export function turnKeyOf(action: ProposalAction | { kind: 'action'; procedure: string; input: unknown }): string; // sha-256 of the canonical form
export function storeInTurn(ctx, run: ToolRun, call: { name: string; input: unknown }, draft: ProposalDraft, more: { dependsOn: string[]; begin?: Begin }): Promise<{ row: ProposalRow; created: boolean }>;
/** For TAS1S08: the row begins `running` in the same transaction; `also` marks the permit; what it throws rolls everything back and comes out of `storeInTurn` as it is. */
export type Begin = { decidedBy: 'switch'; also(tx: TenantWriteTx, turn: TurnRow): Promise<void> };
```

- `storeInTurn` is **one** `commitChange`: lock the turn (`lockTurn`), look for the key, count the turn's proposals, insert, `addCalls` with the waiting reads (`run.waiting`), `run.grounds` whole (the history the model was given included: a value may come from there) and this entry (outcome = the proposal's id). The lease is `run.held.lease`; `run.held.row` becomes the row it has written. The turn's lock comes first, so two equal calls never meet at the unique key.
- From TAS1S02e: a write that carries `run.waiting` passes `countedCalls(run)` plus its own call as `toolCalls`, empties `waiting` and `shown` together and replaces `held.row`. The tokens of the step under way are not known yet and stay with `runCall`.
- `turnKeyOf` hashes kind, type, record and values (of a create without the record id we made), or procedure and input, of `canonicalJson`, **without `expectedVersion`**: the same change read again at a newer version, perhaps the turn's own save, is the same change. `sameAs` in `ai/actions.ts` is private and keeps the version: export it, take the version off before you call it, and leave the chat as it is. The same change again in one turn answers the **first** proposal, also from a later call or after a decline. **A `failed` proposal gives its key up** (set to null in the transaction that marks it), so that a change refused by a version conflict can be proposed again (P13).
- The checks are T13B's: `runProposalTool(ctx, call, { made, max, workflows })` takes the limit already; `made` are the turn's rows **that are not `failed`** (it would answer a failed one again), `max` is 20; `storeInTurn` counts all rows, failed ones too, against the 20, and its key has the last word: the tool answers with the ids of the row it gives back, not of the draft. A repeat that `made` finds stores nothing new but still gets its entry in `calls`. `ai.converse` keeps its 3.
- **Depending on an earlier proposal**: a create's result tells the model the record id it will have (`recordId`). A later proposal of the turn may name it: as a link value, or as the record of a workflow. **The server works `depends_on` out from the ids of this turn's rows; it is never taken from the model** (S28). Find out in `checkWrite` (`packages/records/src/store/rights.ts`) and `checkButtonStart` what they say of a record that does not exist yet, and let pass only that one refusal, only for ids of open creates of the same turn and the right type. An update of such a record is refused with `not_saved_yet` and the hint to put the values into the create.
- `insertProposals` (`ai/proposals.ts`) is written for a conversation; widen it (`{ conversationId, messageSeq, userId } | { turnId, turnKey, dependsOn, userId, … }`), so that there is one insert. `ProposalRow` gains `turnId`, `dependsOn`, `decidedBy`, `procedure`, `input`; `conversationId` and `messageSeq` may be null there. What needs a conversation (`scopeOf`, `proposalHeld`, `lockOpen`, audit details) refuses a row without one with `not_open` and closes nothing; TAS1S06a gives it its rule.
- **Texts that were cut** (S20): `sendsCutText` looks for the text up to the cut and "…". Our tools also pass `neutral()`, which turns `<` into `‹`, so compare after the same `neutral` on both sides, and refuse a value that equals the stored one but for these signs: a Confirm would overwrite the whole text with its copy.
- `storeInTurn` sets `run.holdsValues` after a proposal that is no workflow start, and a call that goes on begins with it set when the turn has such a row. (`holdsValues` of `runCall`; TAS1S03b works it out). In the other direction, as `runProposal` in `ai/loop.ts` does: a proposal with values, or any proposal once `holdsValues` is set, is refused with `too_many_records` when the records it read itself no longer fit `run.grounds` or that has overflowed.
- Audit action `ai.action_propose`: ids, kind, type; never values.

## Read

- `packages/server/src/ai/actions.ts` (`runProposalTool`, `proposeChecks`, `sameAs`, `sendsCutText`), `ai/proposals.ts`, `ai/loop.ts` (`runProposal`, `pastBound`), `packages/server/src/assistant/turns/{store,tools}.ts`, migration `4611`

## Owns

- `packages/server/src/assistant/turns/proposals.ts`; the four tools in `packages/server/src/assistant/turns/tools.ts`; `ai/{actions,proposals}.ts`; new `packages/server/test/assistant/turn-proposals.test.ts`

## Do not change

- What `ai.converse` stores and answers; `packages/server/test/ai/actions.test.ts` passes unchanged. The store of records.

## Done when

- Row, entry and waiting reads come together or not at all (a fault thrown between them); a lost lease or a cancel leaves none
- The same change twice in one step, in two calls of the turn and after a decline: one row; in another turn: another row; two that differ in one value: two; after a `failed` one: a new row; **an update again at a newer version while the first is open: one row**
- The 21st proposal is refused with `too_many_proposals`; the chat still stops at 3
- A deal that names a company proposed before it: stored with `depends_on`; naming a dismissed one, one of another turn, of the wrong type, or an invented id: refused; in reverse order within one step: refused
- A note of 600 characters read through `list_records`, with and without `<` near the cut, sent back: refused
- **A proposal, then a `totals` over 201 records, in one call and after going on; **a proposal in a conversation whose history already rests on 150 records, then a list of 60**: the read is refused, the answer is shown and the card can be confirmed
- `ai.actionConfirm` for a proposal of a working turn: `not_open`, and its state unchanged; a colleague's or another tenant's: `NOT_FOUND`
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
nohup setsid bash .tmp/tas1/verify.sh TAS1S03a > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S03a.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S03a.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Check that no second insert of a proposal exists, that the tolerated refusal cannot be reached with an id the user may not see, and that the hash cannot be equal for two different changes. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

Confirming (S06a), kind `action` (S05), saving without asking (S08).

## Rules for this step

- **Rule 14 and 15:** this is special to the product (rights, asking, limits, audit), so no package search is needed; the loop is the AI SDK through `runModelSteps`, never one of our own. Reuse the functions named here; never write a second copy. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S03a: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
