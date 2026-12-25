# TAS1S06a · Confirming a proposal of a turn, once

Covers Q46.29, Q46.28. Build: opus, high. Needs: TAS1S03a.

## Outcome

`confirmProposal` and `dismissProposal` (`packages/server/src/ai/actions.ts`) also decide proposals made in a turn, for T13B's three kinds. Kind `action` follows in TAS1S06b on the same path.

```ts
export function confirmProposal(ctx: TenantContext, id: string, by?: { decidedBy: 'user' | 'words' | 'switch'; lease?: Lease; begun?: 'now' | 'before'; also?(tx: TenantWriteTx): Promise<void> }): Promise<…as today…>;
// default: { decidedBy: 'user' }. `begun`: the row is `running` already: 'now' by this very call (its first run), 'before' by an earlier one (a repeat).
// `lease`: the turn of the CALLER. `also` runs in the transaction that sets `running`, only when this call set it.
```

- **Two ways to begin, one meaning** (P5). T13B's row stays `proposed` with `decided_at` set; new code writes `running` for proposals with a `turn_id`. `isBegun` = `running`, or `proposed`/`failed` with `decided_at`. Every place that compares states uses it: `showParts`, `settle`, `lockOpen`, `refuseUnlessProposed`, `markFailed` (which today marks only `proposed`), `markConfirmed`, `markDismissed`. Rows and running servers of the old form keep working.
- **To `running` in one statement** that checks the state, the hour and, inside a turn, `state = 'working' and lease_id = mine` under the turn's lock. After a cancel nothing new starts; what was `running` before it is finished. A caller whose statement changed no row reads what it finds.
- **Who may decide a proposal without a conversation** (S16): only the call that holds the turn's lease, with the turn's `access_digest` compared under the lock. From `ai.actionConfirm` such a row is refused with `not_open`, whether the turn still works or its end is not written yet; nothing is closed. When the end is written the proposal has its conversation and T13B's rules hold: after `access_changed` the message is stored as overflowed (TAS1S03c), so one with values is refused with `answer_withheld`. A plain "no conversation means open" would let anyone confirm without digest and grounds.
- **`lease` is the caller's turn, not always the proposal's**: it must equal the proposal's `turn_id` only while the proposal has no conversation. A "yes" (TAS1S06c) is a **new** turn that confirms a proposal of an earlier, ended one; it writes its own entry through `also`. Every start with a lease checks that turn as above. Lock order: conversation, the caller's turn, proposal.
- **Grounds inside a turn** are those of the turn's row (the history given to the model included), not of a message.
- **`failed` only when nothing was written for certain** (P6): for a refusal of a first run, or of a repeat of these three kinds when their evidence, read in the transaction that marks it, says that nothing was written. `INTERNAL` and the answers to try again (`TENANT_BUSY`, `TENANT_MOVING`, `SERVICE_UNAVAILABLE`) leave the row `running`. On a repeat: first look for evidence (`carriedOut`: the version by command id, or the run by its trigger key): found: `confirmed`; not found: run again with the **same** command id; refused then (role, feature or quota gone; not the staff's stop, TAS1S06b): `failed`, because for a create, an update and a workflow start the evidence is sure (kind `action` differs: TAS1S06b). Marking it `confirmed` needs no lease: a late finisher may always do that. The hour counts at the start, not for a begun one. A repeat of these three kinds never waits.
- **A restore in between**: a workspace put back to an earlier moment keeps its turns and proposals (they are not rewound), while a record goes back to an older version number and can reach the proposal's `expected_version` again with other content. So for an update with a `turn_id`: the record has the expected version **and was changed after the proposal was made** (`updatedAt` later than the row's `created_at`): refused as a version conflict, nothing saved.
- **Order**: every id of `depends_on` must be `confirmed`, read under lock: else the new code `confirm_first` (also while it is `running`), and the proposal stays `proposed`. When one of them is `dismissed`, `failed` or expired, the later one is **shown** as `expired`; `expired` is worked out when read, never written.
- The audit row `ai.action_confirm` gains `decidedBy` and `turnId`; ids, kind and type as today, never values.

## Read

- `packages/server/src/ai/actions.ts` from "confirm and dismiss", `ai/proposals.ts` whole, `procedures/ai.ts` (`refusalError`), `packages/server/src/assistant/turns/{store,proposals}.ts`; of `packages/server/test/ai/actions.test.ts` (108 kB) only the cases "T13B case 2" (two presses, a crash; lines 1044 to 1215, 1511 to 1540, 1659 to 1700, 2273 to 2310)

## Owns

- `ai/{actions,proposals}.ts`; `refusalError` in `procedures/ai.ts` if it needs the new code; new `packages/server/test/assistant/turn-confirm.test.ts`

## Do not change

- `packages/server/test/ai/**` passes unchanged. The way a chat proposal is stored, shown and confirmed.

## Interfaces

- TAS1S03b finishes `running` rows with `begun: 'before'`; TAS1S08 saves with `decidedBy: 'switch'`, the lease and `begun: 'now'`; TAS1S06c confirms with `'words'`. **No other function may carry out a stored proposal.** The staff's stop is asked here from TAS1S06b on (it needs TAS8).

## Done when

- Two confirms at once, ten times over, for each kind: one record or run, one audit row, both get the same answer
- **Killed at begin, after the save, and before the mark, for create, update and workflow**: the next confirm ends in `confirmed` with one record; a row begun by the old code too
- **Saved, killed, then the role is taken away: the repeat says `confirmed`, not `failed`**; an `INTERNAL` after the commit never says `failed`
- Cancel between the look and `running`: nothing starts; a lease another call took: nothing starts; **a proposal made, the record's rows put back by the test as a restore does, edited up to the same version number, confirmed: refused**
- A new turn confirms a proposal of an ended one, with `also`: entry and `running` together or not at all; with another call's lease: nothing
- Through `ai.actionConfirm`, proposals of a working turn and of a cancelled one before its end: `not_open`; a create of a turn that ended `access_changed`: `answer_withheld`; a colleague's id: `NOT_FOUND`
- `confirm_first` while the first is open or `running`; shown `expired` when it is dismissed, failed or over; after confirming it the second works and the link is there
- The chat's suites pass with no file changed; the commands below pass and the report has its `Verify: exit 0` line

## Commands

Start the database first: `pg_ctlcluster 16 main start`. While you work run only this step's own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate
runs them again). Last, when every file is final, one full `pnpm verify` to its end, in the background, nothing edited and nothing else running meanwhile (17 to 27 minutes):

```sh
mkdir -p .tmp/tas1; cat > .tmp/tas1/verify.sh <<'SH'
L=.tmp/tas1/verify-$1; rm -f $L.log; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tas1/verify.sh TAS1S06a > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S06a.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S06a.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Two begin mechanisms live side by side: look for a reader that knows only one. Try every pair of confirm, dismiss, cancel, expiry and a dead call. Look for a save that ends as `failed`. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

`unknown` and kind `action` (S06b), "yes" in words (S06c), saving without asking (S08).

## Rules for this step

- **Rule 14 and 15:** this is special to the product (rights, asking, limits, audit), so no package search is needed; the loop is the AI SDK through `runModelSteps`, never one of our own. Reuse the functions named here; never write a second copy. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S06a: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
