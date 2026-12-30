STATUS: BLOCKED

# TAS1S10b: speed, many tenants, switched off (KAS3, KAS6, KAS8, KAS10)

Verify: open, GitHub's run (order 1031)

**KAS8 misses two of its targets**: the statements of one `send` (p95 145.36 ms, target 50) and the clean-up (1,881 ms, target 1,000). KAS3, KAS6 and KAS10 meet theirs. No index is missing. KAS10 found a fault in the product, which is repaired.

No full `pnpm verify` was run. On the final code `node tools/verify.mjs --only check` (149.9 s), `--only lint` (35.5 s) and `--only typecheck` each ended with exit 0.

## The four readings

Each is `KAS_STEP=TAS1S10b pnpm kpi:assistant --only <id> --gate`, one at a time; each has its row in `docs/KPI_LOG.md`.

| KPI | Reading | Target | Exit | Whole command |
| --- | --- | --- | --- | --- |
| KAS3 | 0 of 238 cases wrong, 52 of 52 rightful saves | 0 wrong of at least 90 | 0 | 228 s |
| KAS6 | p95 180.87 ms, median 146.93 ms, 300 sends with 3 reads | 400 ms | 0 | 65 s |
| KAS8 | below | below | **1, missed** | 171 s |
| KAS10 | one tenant: last request 29.78 s, last save 0.32 s; all: 4.91 s and 4.89 s | 30 s; 10 s | 0 | 287 s |

KAS10 has two rows. The first (one tenant 0.81 s) was too kind: the presses on Confirm read the features afresh and so emptied the cache of the process whose requests were counted. The presses now go through the other process; the second row counts.

**The margin of KAS10 for one tenant is thin** (0.22 s). The features are kept for 30 s, and a request that asks just before that still starts. Not changed: the 30 s are those of the whole request path.

## KAS8

5,000 tenants, 1,000,000 turns, one user with 50,000, statistics taken after the last row.

| Part | Reading | Target | |
| --- | --- | --- | --- |
| All statements of one `send`, p95 | 145.36 ms (median 115.98 ms, 192 statements, 200 sends) | 50 ms | **missed** |
| Large tables read whole | none | none | met |
| Clean-up of 5,000 due turns, 11 runs added up | 1,880.63 ms | 1,000 ms | **missed** |
| The poisoned row | stays, the other 4,999 go | | met |
| Audit rows of a turn with four reads | 6 | 6 | met |

**Why the send misses.** The number of turns is not the cause: with 40,000 turns the p95 was 136 ms. The cause is the number of statements:

- 20 read transactions and about 5 writing ones. `begin`, two statements of settings and `commit` around them cost about 32 ms of a send.
- The reads of records by the three tools cost about 28 ms.
- The rest is spread over many short statements; the 8 reads of the turn's own row cost 7.5 ms.

**What I did not do.** The first two groups lie in `packages/db/src` and `packages/records/src`, outside this step. In `turns/**` I see perhaps six read transactions that could be joined to others or left out, by my estimate 10 to 15 ms. That does not reach the target, and it means changing the turn protocol. I did not try it.

**Not only the machine.** I made no measurement that proves how much slower this machine is. Taken as twice as slow, the p95 would still be about 73 ms. The clean-up would be about 0.94 s, but that is arithmetic and not a reading.

**The clean-up**: 50 of the 5,000 turns were left while working and are ended one by one, each with several transactions; that and one failed try on the poisoned turn in each run take most of the time. 50 is my choice (DECISIONS); with more it takes longer.

**What has to be decided**: whether the 50 ms are meant for all statements of a request with three reads, as the brief says and as it is measured, or for the statements of the turn alone; and who may change the settings of a transaction in `packages/db/src`.

### The user with 50,000 turns

All statements of a send: p95 277.49 ms.

| Statement | p95 | Plan |
| --- | --- | --- |
| count of leases (under the lock of the user) | 35.5 ms | Bitmap Heap Scan on assistant_turns (0 rows, 50,066 filtered out), Bitmap Index Scan using assistant_turns_user_idx |
| `leftTurns` | 86.04 ms | Index Scan using assistant_turns_user_idx (0 rows, 50,066 filtered out); Index Scan using ai_proposals_conversation_idx (0 rows) |

A user has 200 turns a day by default, so this one is far from real.

### The plans of one `send` (`auto_explain`)

| Times | Plan |
| --- | --- |
| 9 | Index Scan using assistant_turns_pkey (1 row) |
| 4 | update of assistant_turns through assistant_turns_pkey (1 row) |
| 1 | Index Scan using assistant_turns_pkey (0 rows) |
| 1 | insert into assistant_turns |
| 2 | Index Scan using assistant_turns_user_idx (0 rows, 416 filtered out): leases, `leftTurns` |
| 2 | Index Scan using ai_proposals_turn_key (0 rows) |
| 2 | Index Scan using ai_conversations_pkey (1 row) |
| 1 | Index Scan using ai_messages_tenant_id_id_key, then ai_conversations_pkey (0 rows) |
| 1 | update of ai_proposals through ai_proposals_conversation_idx and ai_proposals_pkey |
| 3 | inserts into ai_conversations and ai_messages |

Read whole, as the planner should with so few rows (at most 1,000): session, user, member, settings, tenants, storage_state, defaults, config_state, notification_users, computed_fields, tenant_domains, and one partition of the records (11 rows). The workspace has few records, so their plans on many are not shown here; K3 does that. **For `tenants` I did not look into it**: it counts as small although 5,000 were made, so the planner's number for that table, or which schema's table it is, should be checked by the reviewer.

## The fault that KAS10 found

A press on Confirm went on saving after `assistant.core` was taken from a workspace: 49 saves in 49 seconds, without an end. Only the staff's stop for everyone was asked. `refuseWhileStopped` in `packages/server/src/ai/actions.ts` now refuses a proposal of a turn with `feature_off`, reading the feature past the cache; the card stays open. Test: "the assistant switched off for the workspace: a card is refused and stays" in `turn-confirm.test.ts`. **This changes who may save, so it needs the independent review of `CLAUDE.md`.**

## Each measurement can fail

`tools/kpi/test/kas-speed.test.ts` (7 tests, 294 s alone on this machine, real processes and small databases) and `assistant.test.ts`:

- a statement that sleeps 50 ms is in the time of the send; a query without its index gives "read whole: assistant_turns";
- without the questions whether the assistant is on, a request, a permit and a save after the limit are each reported;
- too few rows, old statistics, a fill older than a second, or no try after the limit is no reading;
- `KAS3_RESULT` missing in one file, or printed three times, is no reading.

## Suites around the change

- `turn-confirm`, `turn-stop`, `kill-points`, `ai/actions`, `isolation/assistant` with both KPI test files: 216 of 216.
- `turn-expire`, `turn-resume`, `turn-end`, `turn-proposals`, `procedures/assistant`: passed after the repair.
- `turn-yes`, `turn-autosave`, `action-confirm`, `one-path`, `injection-set`: passed in the first run with the repair.
- `kas7.test.ts`, `kas7-run.test.ts`: passed after the split of the child. **The full KAS7 was not run again.** The rest of `test/assistant` and `test/ai` was not run.
- No test outside the step ended at its 5 s limit.

Deviations:

1. **Outside "Owns"**: `ai/actions.ts` (the repair). `kas7-child.ts` gave what every child needs to the new `child.ts`; `database.mjs` got the plans, a quicker copy and notes from a child. `kas7.mjs` is unchanged. More new files: `turns.mjs`, `turns-child.ts`, `provider.ts`, `wire.ts`, `kas8-fill.mjs`.
2. **Five test files** (`turn-expire`, `turn-confirm`, `turn-resume`, `turn-end`, `turn-proposals`) now give their workspace `assistant.core`. They ran turns in a workspace without the assistant, which cannot happen. No assertion was changed.
3. **The provider is replaced at `fetch`**, not by the stand-in of `adapters/model.ts`, which cannot hold a request for a permit or refuse one with 429.
4. **Without `--only` all KPIs run**, KAS7 included, as the brief says; TAS1S10a had left it out.
5. A run of KAS10 whose key was taken later than 1 s after the fill is taken again, three times at most; it happened once in the gate run.

Skipped: none.

Question for the chain session: the readings are not in the acceptance suite, whose time is full. Measured here, for the limits of the gate: KAS3 228 s, KAS6 65 s, KAS8 171 s, KAS10 287 s, and KAS7 349 to 361 s (TAS1S10a). May each limit go down from 12 minutes, and where are they to run regularly? `kas-speed.test.ts` adds about five minutes to the suite on this machine; may it stay there?

Rule 14: no search; the measurements are special to the product. The driver `postgres` and PostgreSQL's `auto_explain`, both there already, give the times and the plans. Nothing was copied, so no row in `THIRD_PARTY.md`.

Reuse: `database.mjs` and `dealOf` of KAS7, `permitWorld`, `asOwner`, `grant`, `testApp`, `createFromScratchTemplate`, `registerPreCommitCheck`, `psql`, `AUDIT_ALL`, the recording of `tools/kpi/assistant.mjs`. NOT FROM BLOCKS: no screen in this step.
