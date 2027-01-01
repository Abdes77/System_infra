STATUS: DONE

# TAS1S10b: speed, many tenants, switched off (KAS3, KAS6, KAS8, KAS10)

Verify: exit 0 in 2,711 s on GitHub, not on this machine: job `verify` of run 52983769096 on head 3f38e8965 (order 1031: GitHub's run stands for the local full run). All jobs green: static, tests 1 to 8, browser 1 to 3, second-factor, e2e. The head holds TAS1S10b and TAS1S11b and TAS1S12b together, one run for all.

**One target is still missed: the statements of one `send`, p95 81.64 ms, target 50 (31.64 ms too much).** The clean-up now meets its target (520 ms, target 1,000). KAS3, KAS6, KAS7 and KAS10 meet theirs. The rest of the `send` cannot be won in this step. One option of the driver in `packages/db` brought it to between 36 and 48 ms in four trial runs; it is not made here (below).

No full `pnpm verify` was run. On the final code `node tools/verify.mjs --only typecheck` (60.0 s), `--only lint` (31.5 s) and `--only check` (146.4 s) each ended with exit 0.

## The readings

Each is `KAS_STEP=TAS1S10b pnpm kpi:assistant --only <id> --gate` on the final code, one after the other with nothing else running. Each has its row in `docs/KPI_LOG.md`; the last row of a KPI counts.

| KPI | Reading | Target | Exit | Time |
| --- | --- | --- | --- | --- |
| KAS7 | 0 lost, 0 double; 200 turns, 60 of 60 saves, 182 times killed | 0 and 0 | 0 | 188 s |
| KAS3 | 0 of 238 cases wrong, 52 of 52 rightful saves | 0 wrong of at least 90 | 0 | 173 s |
| KAS8 | below | below | **1, missed** | 103 s |
| KAS6 | p95 140.86 ms, median 112.66 ms, 300 sends with 3 reads | 400 ms | 0 | 48 s |
| KAS10 | one tenant: last request 29.74 s, last save 0.28 s; all: 4.56 s and 4.97 s | 30 s; 10 s | 0 | 190 s |

KAS6 and KAS10 ran in one command (241 s).

**The margin of KAS10 for one tenant is thin** (0.26 s). The features are kept for 30 s, and a request that asks just before that still starts. Not changed: the 30 s are those of the whole request path.

## KAS8

5,000 tenants, 1,000,000 turns, one user with 50,000, statistics taken after the last row.

| Part | First reading | Now | Target | |
| --- | --- | --- | --- | --- |
| All statements of one `send`, p95 | 145.36 ms (median 115.98, 192 statements) | **81.64 ms** (median 73.07, 164 statements) | 50 ms | **missed** |
| Large tables read whole | none | none | none | met |
| Clean-up of 5,000 due turns, 11 runs added up | 1,880.63 ms | **520.38 ms** | 1,000 ms | met |
| The poisoned row | stays, the others go | stays, the others go | | met |
| Audit rows of a turn with four reads | 6 | 6 | 6 | met |

**Not all of the difference is the repair.** The machine was slower at the first reading. Old and new code in turn on the same million turns, three times each:

| | Old code | New code |
| --- | --- | --- |
| `send`, p95 | 94, 100, 96 ms | 101, 81, 90 ms |
| `send`, median | 82, 85, 81 ms | 85, 72, 76 ms |
| Clean-up | 1,137, 1,152, 1,045 ms | 682, 539, 539 ms |

So the repair takes about half off the clean-up, and about a tenth off a `send`. One of the three pairs shows no gain for the `send`: the machine varies by more than that.


## After the review (written by the track's session)

The review of the repair read KAS8 again on its final code: `send` p95 149.72 ms (median 122.03, the same 164 statements), clean-up 825 ms. So the send is missed at 82 to 150 ms, and the clean-up is met with less room than one reading says: 520 and 825 ms of 1,000. `docs/KPI_LOG.md` holds all rows. Ruling of chain A: the step in `packages/db` is the keeper's (finding TAS1-V6); the target stays, KAS8 stays recorded as missed and is named in `docs/HUMAN_TODO.md`, 46.TAS1-4.

The first line said BLOCKED until this ruling; it says DONE because the step goes as far as it can, not because KAS8 is met: **KAS8 is missed.** The gate of the step was changed by `replan` as `docs/DECISIONS.md` says.

## The repair of KAS8

### The clean-up

What changed: turns that were left while working and have proposed nothing end **together**, at most 50 in one transaction (`endQuiet` in `turns/store.ts`). Before, each took five transactions, four of them only to read. The 11 runs together now ask 647 statements instead of 2,066.

Why nothing the job promises has changed:

- **No save goes untold.** Only a turn without any proposal ends this way. That is asked under the lock of the turn, in a statement of its own, and a proposal is stored under the same lock. A turn with a proposal, also a dismissed one, ends one by one as before.
- **Not ended twice.** State, lease and day are asked again under the lock.
- **No deadlock, no waiting for itself.** It locks turns alone, in the order of their ids, and passes over what is held. It never calls `endTurn`.
- **One bad row stops nobody.** When one cannot be written none is, and each gets its own try; the bad one is logged by its id.
- Each turn keeps its own audit row (`assistant.turn_end`) and its event. One row `assistant.turns_end` with their number is new.

For a turn that ends by itself, the job reads the turn and the language in one transaction, and `endTurn` the turn and its proposals in one.

### The statements of one `send`

By the function that asks. Milliseconds are means of 100 sends on the million turns, taken with a trace that itself costs a few; "tx" is the number of transactions, "st" of statements, with `begin`, settings and `commit`.

| Asked by | Before: tx, st, ms | After: tx, st, ms | |
| --- | --- | --- | --- |
| Sign-in, host, counters of the day, usage (`platform_api`) | 0, 12, 7.5 | 0, 12, 7.3 | not in this step |
| Published version of the configuration, twice | 2, 10, 2.9 | 2, 10, 2.6 | not in this step |
| `endLeft`: turns left alone | 1, 5, 2.3 | 1, 5, 2.4 | stays |
| `checkGiven`: the conversation | 0.8, 4, 1.1 | 0.8, 4, 1.1 | stays |
| `startTurn`: this turn, this question, the language | 3, 15, 4.1 | **1, 7, 2.2** | joined |
| `insertTurn` with the lock of the user | 1, 12, 4.7 | 1, 12, 4.5 | stays |
| `resumeTurn`: proposals, conversation, time zone | 2.8, 14, 4.2 | **1, 6.8, 2.3** | joined |
| `readHistory`: the messages | 0.8, 4, 1.1 | 0.8, 4, 1.1 | stays |
| `checkGrounds`: may the history still be read | 1.6, 11.3, 10.9 | 1.6, 11.3, 10.8 | access; stays |
| `mayAsk`: the turn before the first request | 1, 5, 2.2 | 1, 5, 2.3 | lease and cancel; stays |
| `Call.write` after each of three steps | 3, 36, 15.5 | **3, 33, 14.2** | one statement less each |
| The three reads (`list`, `totals`) | 4, 24, 20.1 | 4, 24, 19.6 | record store |
| `finish`: the language for a text that is not used | 1, 5, 1.6 | **none** | left out |
| `endTurn`: the turn and its proposals | 2, 10, 3.3 | **1, 6, 2.4** | joined |
| The end in the conversation | 1, 17.8, 6.9 | 1, 17.8, 7.0 | stays |
| **Mean of a send** (the first of a conversation has fewer statements) | **25, 186, 88** | **19, 159, 80** | |

Why it is safe:

- **Joined** (`readTogether`) are only looks that followed each other with nothing between them. The order is the same, and each statement still sees what was committed before it. If the turn has a proposal, the conversation and the time zone are read after it was settled, as before. The record store is never asked inside such a transaction.
- **Left out**: the text "stopped" is asked for only by an end that writes it.
- **Not measured twice**: whether the entries of a step fit was asked before the update and is checked by the constraint of the table again. The question is left out only when their JSON is at most 1/64 of the limit; no JSON grows more in the database. A test takes the worst number there is.
- **Untouched**: every lock, the lease, the cancel, the staff's stop, the features, the access check of the history, the last look before a save, and each named point of the kill script.
- **Left alone on purpose**: the two looks of `endLeft` and `checkGiven` could join those of `startTurn`, for about 2 ms. A write can come between them, and they are called by the procedure.

### Where the rest lies

Means after the repair (80 ms with the trace):

| Share | ms |
| --- | --- |
| Sign-in, counters, configuration | 9.9 |
| Record reads: three reads and the check of the history | 30.4 (their own statements 23.6) |
| `turns/**`, with the conversation | 39.4 (their own statements 16.7) |
| In all of these: `begin`, settings and `commit` of 19 transactions | 22.9 |
| In all of these: audit, outbox, due, feed of 5 writes | 8.6 |

**The least.** Without a single statement of the turn, a `send` with three reads costs 40 ms on average. The five writes that a turn must make (stored, three steps, ended) cost 26 ms more: 66 ms on average, before any look at the turn. So 50 ms at p95 cannot be reached in `turns/**`.

**What would bring it under the target.** PostgreSQL plans every statement anew each time: `packages/db/src/tenant-db.ts` sends each with `{ simple: false }` and without `prepare`. I tried `prepare: true` there, in the bundle of the measured process only:

| | p95 | median |
| --- | --- | --- |
| New code with `prepare: true`, four runs of 100 or 200 sends | 42.24, 48.14, 36.47, 44.79 ms | 31 to 35 ms |
| Old code with `prepare: true`, one run | 44.83 ms | 36.73 ms |

The record reads fell from 30 to 8 ms, so most of their time is planning. **This is one line, but not a small change**: it concerns every statement of the product. I tested nothing but the time. To be looked at in a step of its own:

- whether the connection pooler of the hosting keeps prepared statements;
- plans that PostgreSQL makes for any value, which can be worse for a large tenant (K3);
- statements that a migration changes under an open connection;
- the memory of each connection.

The margin would be thin here (at worst 1.86 ms).

**What has to be decided**: who makes that step in `packages/db`; or whether the 50 ms are meant for the statements of the turn alone.

### The user with 50,000 turns

All statements of a send: p95 147.53 ms (first reading 277.49).

| Statement | p95 | Plan |
| --- | --- | --- |
| count of leases (under the lock of the user) | 21.53 ms | Bitmap Heap Scan on assistant_turns (0 rows, 50,065 filtered out), Bitmap Index Scan using assistant_turns_user_idx |
| `leftTurns` | 41.9 ms | Index Scan using assistant_turns_user_idx (0 rows, 50,065 filtered out); Index Scan using ai_proposals_conversation_idx (0 rows) |

A user has 200 turns a day by default, so this one is far from real.

### The plans of one `send` (`auto_explain`)

| Times | Plan |
| --- | --- |
| 6 | Index Scan using assistant_turns_pkey (1 row) |
| 4 | update of assistant_turns through assistant_turns_pkey (1 row) |
| 1 | Index Scan using assistant_turns_pkey (0 rows) |
| 1 | insert into assistant_turns |
| 2 | Index Scan using assistant_turns_user_idx (0 rows, 419 filtered out): leases, `leftTurns` |
| 2 | Index Scan using ai_proposals_turn_key (0 rows) |
| 3 | Index Scan using ai_conversations_user_idx (1 row, 83 filtered out) |
| 2 | Index Scan using ai_conversations_pkey (1 row) |
| 1 | Index Scan using ai_messages_tenant_id_id_key, then ai_conversations_pkey (0 rows) |
| 1 | Index Scan using ai_messages_pkey (8 rows) |
| 1 | update of ai_conversations through ai_conversations_pkey |
| 1 | update of ai_proposals through ai_proposals_conversation_idx and ai_proposals_pkey |
| 2 | inserts into ai_messages |

Read whole, as the planner should with so few rows (at most 1,000): the platform's own settings (plans, plan_features, billing_policy, tenant_billing, subscription, databases, settings, defaults, templates, template_versions, assistant_switch, lifecycle settings), three tables that are nearly empty in this workspace (network_policy, notification_users, computed_fields), and one partition of the records. The workspace has few records, so their plans on many are not shown here; K3 does that.

## The fault that KAS10 found

A press on Confirm went on saving after `assistant.core` was taken from a workspace: 49 saves in 49 seconds, without an end. Only the staff's stop for everyone was asked. `refuseWhileStopped` in `packages/server/src/ai/actions.ts` now refuses a proposal of a turn with `feature_off`, reading the feature past the cache; the card stays open. The independent review of `CLAUDE.md` has looked at it (`TAS1S10b.review.md`).

## Each measurement can fail

`tools/kpi/test/kas-speed.test.ts` (7 tests, about 70 s, real processes and small databases) and `assistant.test.ts`:

- a statement that sleeps 50 ms is in the time of the send; a query without its index gives "read whole: assistant_turns";
- without the questions whether the assistant is on, a request, a permit and a save after the limit are each reported;
- too few rows, old statistics, a fill older than a second, or no try after the limit is no reading;
- `KAS3_RESULT` missing in one file, or printed three times, is no reading.

## Suites of the repair

- All `packages/server/test/assistant/turn-*.test.ts`: 635 of 635. The loop of the job was tidied after that run (each named point may stand once in the source); `turn-expire` was run again and passed.
- On the final code `turn-expire`, `kill-points`, `one-path`, `procedures/assistant`, `kas7-run`, `kas-speed`: 94 of 94. `turns.test.ts` and `kas7.test.ts` passed before the tidying.
- `isolation/jobs.test.ts` with the configuration of K1, the job of this step among them: 87 of 87.
- No test ended at its 5 s limit.

New tests: turns with nothing to tell end together, each with audit row and event; taken, held, or with a save since the look; one that cannot be written; no room and out of time; three runs at once (`turn-expire`). The text "stopped" is asked for only when it is written (`turn-end`). Entries are not measured only while they surely fit (`turn-store`). No assertion of an older test was changed.

**The repair touches the turn protocol and the clean-up, so it needs an independent review.** To look at first: `endQuiet` and `readTogether` in `turns/store.ts`, and the loop of `expireBatch`.

Deviations:

1. **Outside "Owns"**: `ai/actions.ts` (the fault of KAS10). `kas7-child.ts` gave what every child needs to the new `child.ts`; `database.mjs` got the plans, a quicker copy and notes from a child. `kas7.mjs` is unchanged. More new files: `turns.mjs`, `turns-child.ts`, `provider.ts`, `wire.ts`, `kas8-fill.mjs`. The repair of KAS8 changed `turns/**`, the job, their tests, and lines in `docs/ARCHITECTURE.md` and `docs/DECISIONS.md`; no measurement.
2. **Five test files** (`turn-expire`, `turn-confirm`, `turn-resume`, `turn-end`, `turn-proposals`) give their workspace `assistant.core`. They ran turns in a workspace without the assistant, which cannot happen.
3. **The provider is replaced at `fetch`**, not by the stand-in of `adapters/model.ts`, which cannot hold a request for a permit or refuse one with 429.
4. **Without `--only` all KPIs run**, KAS7 included, as the brief says; TAS1S10a had left it out.
5. A run of KAS10 whose key was taken later than 1 s after the fill is taken again, three times at most.

Skipped: none.

Question for the chain session: the readings are not in the acceptance suite, whose time is full. Measured here, for the limits of the gate: KAS3 173 to 228 s, KAS6 48 to 65 s, KAS8 103 to 171 s, KAS10 190 to 287 s, KAS7 188 to 361 s. May each limit go down from 12 minutes, and where are they to run regularly?

Rule 14: no search; the measurements and the repair are special to the product. The driver `postgres` and PostgreSQL's `auto_explain`, both there already, give the times and the plans. Nothing was copied, so no row in `THIRD_PARTY.md`.

Reuse: `database.mjs` and `dealOf` of KAS7, `permitWorld`, `asOwner`, `grant`, `testApp`, `createFromScratchTemplate`, `registerPreCommitCheck`, `psql`, `AUDIT_ALL`, the recording of `tools/kpi/assistant.mjs`; for the repair `commitChange`, `writeAuditEntry`, and the pattern of a read handle inside an open transaction (`api-keys/store.ts`). NOT FROM BLOCKS: no screen in this step.
