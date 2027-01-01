# TAS1S02c · The stored turn: lease, entries, cancel, time and limits

Covers Q46.22, Q46.23, Q46.33. Build: opus, high. Needs: TAS1S01b.

## Outcome

The reads and writes of `tenant.assistant_turns` and the arithmetic of one call. No model here.

**`packages/server/src/assistant/turns/store.ts`**

```ts
export const LEASE_SECONDS = 40; export const TURN_DAYS = 1; export const CALLS_MAX_BYTES = 262_144; export const MODEL_CALLS = 7; // send and 6 times going on
export interface TurnCall { n: number; name: string; input: unknown; outcome: 'read' | 'shown' | 'asked' | 'yes' | string } // `asked`, `yes`: TAS1S06c; else a proposal id or an error code; never a result
export interface TurnRow { … every column in camelCase; permit: unknown }
export interface Lease { turnId: string; userId: string; leaseId: string }
export class TurnLostError extends Error { why: 'lease' | 'cancelled' | 'ended' }
export const TURNS_AT_ONCE = 3;
export function insertTurn(db, actor, turn): Promise<{ row: TurnRow; lease: Lease | null; created: boolean }>; // no lease when there is no room; `attempts` is 1 with a lease, 0 without; `turn` may hold first `calls` (TAS1S06c)
export function readTurn(db, userId, turnId): Promise<TurnRow | null>;                      // own turns only
export function takeLease(db, actor, turnId): Promise<{ lease: Lease; row: TurnRow } | { none: 'held' | 'room' | 'ended' }>;
export function lockTurn(tx, lease): Promise<TurnRow>;                                      // `for update`; throws TurnLostError
export interface LeftTurn { turnId: string; userId: string; leaseId: null }                 // a turn nobody holds: rule 2
export function lockLeft(tx, left: LeftTurn): Promise<TurnRow>;                             // `for update`; throws TurnLostError; for the end only
export function saveTurn(tx, by: Lease | LeftTurn, patch): Promise<TurnRow>;                // inside a commitChange of the caller
export function addCalls(tx, lease, calls: Omit<TurnCall, 'n'>[], more: { counters?; grounds?; parts?; cutSteps?: number }): Promise<TurnRow>;
/** What a call has not written yet when it stops: `releaseTurn` writes it, or the end does (TAS1S03c). */
export interface LastWrite { calls; counters; grounds; parts; cutSteps: number; declined: boolean; unused: boolean }
export function releaseTurn(db, actor, lease, last: LastWrite): Promise<void>;
export function cancelTurn(db, actor, turnId): Promise<TurnRow | null>;
export function leftTurns(db, userId, o: { olderThanMs: number; limit: number }): Promise<TurnRow[]>; // left alone, rule 7
```

1. **One statement takes the lease**: `update … set lease_id = $new, lease_until = now() + interval '40 seconds', attempts = attempts + 1 where … state = 'working' and expires_at > now() and (lease_until is null or lease_until <= now()) returning …`. `insertTurn` is `on conflict do nothing`, **never an upsert** (the id comes from the browser: an update on conflict would hand a colleague's turn to whoever sends its id; a known id of another user is answered like an unknown one, `NOT_FOUND`), sets `created_at` and `expires_at` from the database's clock and puts the first lease into the same insert, with `attempts = 1` (0 when it gets none): **`attempts` is always the number of calls that held the lease, the present one included**. The clock is the database's. Every query names `id` or `user_id`: there is no index for any other. **At most 3 turns of a user hold a live lease** (S24): in the same transaction, before that statement and before the insert, take `pg_advisory_xact_lock` on a hash of tenant and user, count the user's live leases, and give none when there are 3 (`insertTurn` then stores the row without a lease). Without the lock ten calls at once all count 0.
2. **Every write of the row first locks it and needs `state = 'working' and lease_id = mine`, exactly one row** (P2): the lease alone is not enough, because after a cancel it is still mine. Otherwise `TurnLostError`, and the transaction rolls back: a call that outlived its lease leaves no trace. A lease past its time that nobody took is still mine. **One exception, for the end of a turn that no call holds** (cancelled, left alone, past its day, or refused before it got a lease): `lockLeft` takes the row `for update` and needs it to be `cancelled` and owing its end (rule 7), or `working` without a live lease; otherwise `TurnLostError`. Only `endTurn` (TAS1S03c) uses it, so two that end one turn at once give one end.
3. **The last write of a call that goes on gives the lease back** (P1): `releaseTurn` sets both lease columns to null, in the same write as its last entries and counters. `unused` (the call ended because something was busy, and no model step finished or was cut) also takes `attempts` back by one: the browser does not count such a wait, so the server may not either. Else the browser's next call finds the turn taken for up to 40 seconds.
4. `cancelTurn` locks the row, sets `cancelled` and empties the lease in one write, whoever holds it. A turn that owes its end (rule 7) keeps its text for the end; one that owes nothing has no end to come, so the same write empties it (`text`, `calls`, `parts`, `permit`, `typed`, `place`; S26).
5. **One lock order in all code of this track: conversation, turn, proposal** (P7); the lock on tenant and user of rule 1 comes before a turn and is never taken after one. Write it at the top of the file.
6. `addCalls` joins `grounds` with those stored (at most 200 ids, then `grounds_overflow`; overflow never goes back) and adds steps, tokens and cost used so far, so a killed call loses neither (P20). Past `CALLS_MAX_BYTES`, measured as the constraint of `4610` does (`octet_length(calls::text)` of the joined value, asked of the database before the update: `jsonb` writes spaces that `JSON.stringify` does not), it throws the code `calls_full`; a caller that is about to save asks for room **before** the save.
7. **Left alone** means: `working` and free, or its lease over, for `olderThanMs`; **or `cancelled` and still owing its end**: a proposal with its `turn_id` that is `proposed`, `running`, `unknown` or `confirmed` has no `conversation_id` yet. Export this as one condition (`owesEnd`); the cancel, `leftTurns` and the clean-up job all use it, and nothing is deleted while it holds.
8. Every write is a `commitChange` of actor and object `{ kind: 'assistant_turn', id }`; audit detail of ids, state, code and numbers, never text, input or parts; one event `assistant.turn` with `{ turnId, userId, state }`. Several entries go in one write, because each write costs an audit row and an outbox row (P15).

**`packages/server/src/assistant/turns/budget.ts`**, pure:

```ts
export const NO_NEW_STEP_AFTER_MS = 13_000; export const STEP_MS = 20_000; export const CALL_MS = 25_000; export const NO_SAVE_AFTER_MS = 22_000; export const READS_AGAIN_MS = 6_000; export const SLOW_STEP_MS = 15_000;
export const TURN_LIMITS = { steps: 12, toolCalls: 30, tokens: 200_000, costMicroUsd: 500_000 } as const;
export interface CallClock { mayStart(): boolean; maySave(): boolean; stepTimeoutMs(): number; leftMs(): number }
export function callClock(startedAt: number, now?: () => number): CallClock;
export function overLimit(row: Counters): 'limit_steps' | 'limit_calls' | 'limit_tokens' | 'limit_cost' | null;
export function microUsdOf(model: string, usage: ModelUsage): number;
```

The spec's limits are "no new step after 14 seconds, a step at most 20, never past second 28", and a hosted function is stopped at 30. Our numbers are **earlier, never later**, because the write at the end needs up to 2 seconds for a place and 5 for its transaction (P11; DECISIONS line). `costOf` (`ai/prices.ts`) is null for an unknown model: then count the dearest price of `MODEL_PRICES`, rounded up. 200,000 tokens count every step's whole input, the cached part too, so about five steps of large reads (P25; say so in DECISIONS).

## From the second review of the tables

- A test in the gate (`packages/db/test/assistant-turns-table.test.ts`, which this step may extend) that reads the migration files: `4611` holds no `validate constraint`, `4613` holds all of them. Today only the slow upgrade test, which `pnpm verify` does not run, would notice a scan under the exclusive lock.
- The comments and texts that say the turns are "never in an archive" (4610 is unmerged but already ran: leave the SQL, correct `packages/db/src/tenant-tables.ts` and `docs/HOWTO.md`): true for the tenant export; a backup of the whole database holds them as long as the backup lives. One DECISIONS line says so.

## A draft to start from, and what a hostile reading found in it

`autobuild/archive/TAS1/wip/TAS1-draft-s02c/` holds a patch (made at commit 6262b36fa; `git apply --3way`) and `NOTES.md`, by an agent that did not see S02b. The nine points below have since been put in by another agent (`NOTES.md` names the test of each); 163 tests pass, `pnpm verify` was not run: check each point. Read every line before you take it: you answer for it. Delete the folder at the end. **Where it differs from this list, the list is right:**

1. **30 tool calls are allowed, the 31st is not.** `overLimit` says `limit_calls` only for **more** than 30 (a turn with exactly 30 still gets its step to answer); steps, tokens and cost stay "at the limit". The refusal of the 31st is S02e's.
2. **A cancel does not make room at once**: its model call may run for up to 20 seconds more. The count of rule 1 is live leases **plus** the user's `cancelled` turns whose `updated_at` is less than `STEP_MS` ago. Test: three leased, all cancelled, a fourth insert gets no lease; after that time it does.
3. **A turn used again a moment ago is not "left alone"**: `LeftTurn` gets an optional `freeForMs`; with it `lockLeft` looks at the age again under the lock for a `working` turn (unless it is past `expires_at`) and throws `TurnLostError` when it is too young. `endLeft` and the job pass it; the caller that ends its own refused turn does not.
4. **`takeLease` never waits for a turn's row while it holds the lock of the user**: after the lock take the row with `for update skip locked`; a working turn whose row another transaction holds is `held`. Else one slow write makes every `send` of that user wait up to 5 seconds. Test with an open `addCalls`: a second turn of the user gets its lease meanwhile.
5. **A cancelled turn that owed its end and no longer does** (its open proposal was dismissed before the end came) keeps its text today. `leftTurns` also finds cancelled turns that are not emptied yet, and `lockLeft` takes them; the end then only empties them (S26). `owesEnd` itself, which guards the deletion, stays as it is. Test it.
6. **Errors of the database carry the caller's values**: `findTurn`, `takeLease`, `owes`, every statement goes through the same wrapper as the insert (test: an id that is no uuid, with a marker). The wrapper renames only refusals of the data (SQLSTATE classes 22 and 23); a lost connection, a deadlock, a timeout or a cancelled statement keeps its class and meaning, without the parameters, so that S02e can tell busy from broken.
7. `insertTurn` with first `calls` and `saveTurn` with `calls` or `parts` ask `hasRoom` too: always `calls_full`, never the constraint's error.
8. A test for each guard that no test sees today: `state` and `lease_id` in the `update` itself; `owes` asked in a statement of its own after the lock (two enders at once on a cancelled turn that owes, one held open).
9. `insertTurn` stores `conversationId` unchecked: say in its comment that the caller has checked whose it is.

## Read

- `packages/server/src/ai/proposals.ts` (`decide`, `lockProposal`), `ai/conversations.ts` (`createConversation`), `ai/{prices,usage,grounds}.ts`; `assistant/files/store.ts`; `packages/db/src/contract.ts` (`Change`); migration `4610`
- `packages/server/test/ai/actions-support.ts` (`contextOf`), `packages/server/test/procedures/support.ts`

## Owns

- `packages/server/src/assistant/turns/{store,budget}.ts`; the deletion of `autobuild/archive/TAS1/wip/TAS1-draft-s02c/`; new `packages/server/test/assistant/{turns-support.ts,turn-store.test.ts,turn-budget.test.ts}`

## Do not change

- `packages/server/src/assistant/*.ts` and `assistant/files/**` (TAS8, TAS9, TAS10; TAS8 also has a `packages/server/test/assistant/support.ts`, so our helpers are in `turns-support.ts`). Migrations.

## Interfaces

- Used by every later server step. A name may be made better; then name it in the report under `Names:`.

## Done when

- `attempts` is 1 after an insert with a lease, 0 without, and 1 after the first `takeLease` then; ten `takeLease` at once on two connections: exactly one gets it and `attempts` rises by one; ten turns of one user taken at once: 3 get a lease, and a fourth when one is given back; after its time another gets it, and the first one's writes change nothing and throw
- `leftTurns` finds a cancelled turn that owes its end (one case for each of the four states), in a new and in an existing conversation, and not one that owes nothing, whose text is gone at once; `lockLeft` takes a cancelled one that owes, a free one and one past its day, and refuses a live lease and an ended turn; a busy release leaves `attempts` as before
- **Cancel between a look and the write** (a hook in the test): the write throws, nothing is stored; a call right after `releaseTurn` gets the lease at once
- The same `turnId` inserted twice at once is one row; a colleague's id and another tenant's answer as an unknown one; an expired row gives no lease
- An `addCalls` in a transaction that rolls back leaves neither entry, counter nor ground; grounds of two writes are joined, 201 ids overflow; `calls_full` at its limit, with inputs of many small members, and never an error of the constraint
- The budget at each edge (12,999 and 13,000 ms; 24 seconds used leaves 1; each limit at and past its number; an unknown model); no constant later than the spec's
- No audit row or event holds the text or an input (a test with a marker)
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
nohup setsid bash .tmp/tas1/verify.sh TAS1S02c > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S02c.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S02c.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Try to make two calls write one turn, by pausing one past its lease at each statement. Check that no write is without lock, state and lease (`cancelTurn` and `lockLeft` aside), and what the audit rows hold. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

Asking the model (S02e), proposals (S03a), ending a turn (S03c), the clean-up (S03d).

## Rules for this step

- **Rule 14 and 15:** this is special to the product (rights, asking, limits, audit), so no package search is needed; the loop is the AI SDK through `runModelSteps`, never one of our own. Reuse the functions named here; never write a second copy. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S02c: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
