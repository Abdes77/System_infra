# TAS1: independent reading of the turn protocol (concurrency, kills, repeats, scale)

Read on 24 December 2026, before the build; the reader wrote none of the design. Nothing was run. Security is left to the other reader.
Read: `autobuild/archive/TAS1/SPEC.md` Q46.20 to Q46.34, Q46.37; `docs/design/part-46.md`; main at 8d49ad245; TAS8 at 826cfceab (`git show`); the source of `ai` 7.1.1 (`src/generate-text`).
Marks: **[code]** proven by reading the code or the two texts; **[test]** suspected, needs a test. Short names: `prop` = `packages/server/src/ai/proposals.ts`, `act` = `ai/actions.ts`, `conv` = `ai/conversations.ts`, `model` = `adapters/model.ts`, `gen` = `ai/src/generate-text/generate-text.ts`.

**Verdict.** The base is sound: one row per turn, a lease, calls without results, a command id fixed before the save. No sequence was found in which a *record* create or update is saved twice.
As written it does lose things: turns that nobody ends, saves the user is never told of, a save reported as failed that was made. The eight high points need a rule before their steps are built; P3 and P20 also need columns, so they must be settled before S01.

## 1. State machine of a turn (with the rules proposed below)

```
(none) --send: insert, on conflict do nothing, lease in the same insert--> working+leased
working+leased --call ends unfinished: LAST write releases the lease--> working+free       (P1)
working+leased --killed--> working+leased until lease_until (DB clock) --> working+free
working+free   --continue: one update: state='working', lease free or over, expires_at>now(), attempts+1--> working+leased
working+leased --model's text--> done            } one transaction: conversation, messages, turn, proposals
working+leased --limit, slow, off, access_changed, attempts used--> stopped                 }
working+leased --route missing, provider refuses the request, bug--> failed                 }
working (any)  --cancel, also while leased--> cancelled   (whoever holds the lease fails its next write, P2)
working+free, left alone --next send or list of this user, else the daily job--> stopped    (P3)
done | stopped | failed | cancelled --expires_at--> deleted, with its proposals that have no conversation (P14)
```
Invariant of every write of the row: `state = 'working' and lease_id = mine`, and exactly one row changed. The lease alone is not enough (P2).

## 2. State machine of a proposal

```
(none) --tool, card--> proposed            in one transaction with the entry in calls
(none) --tool, decide = run--> running     same transaction, plus permit entry used, saves+1, decided_by 'switch' (P9)
proposed --confirm (press, words)--> running        lock order: conversation, turn, proposal (P7)
proposed --dismiss--> dismissed ; proposed --1 hour, or card hidden--> shown as expired (never written, as today)
running --action answered ok--> confirmed           needs NO lease: a late finisher may always confirm
running --FIRST run refused before it could write--> failed
running --RE-run refused, or INTERNAL or TENANT_BUSY--> stays running; evidence decides (P6)
running, repeat 'command' or 'safe', older than 40 s --press or next call--> run again, same command id
running, repeat 'once', older than 2 minutes --> shown as unknown (worked out when read); never run again
unknown --the first caller finishes after all--> confirmed
```
T13B today has no `running`: it keeps `state = 'proposed'` with `decided_at` set (`prop:432`, `isBegun` `prop:256`). Both forms must mean "begun" everywhere (P5).

## 3. Interleavings

| # | Point | What happens as written | Verdict | Rule |
| --- | --- | --- | --- | --- |
| 1 | Two `send` with one `turnId` at once | the second insert waits on the key, inserts nothing, answers `working` | right | insert `on conflict do nothing`, lease in the insert |
| 2 | Killed between insert and the daily count | turn goes on uncounted | right (harmless) | insert first, count after; a refused count ends the row, or a repeat runs it for free (P18) |
| 3 | `continue` straight after a call that answered `working` | the old lease still runs up to 40 s from its start | **wrong** | P1 |
| 4 | Killed while the model thinks | nothing written; next call after the lease asks again | right; tokens of the step are lost | attempts counted at the start (P3), P20 |
| 5 | Killed after a read, before its entry | the read is asked again | right | |
| 6 | Killed after proposal + entry, before the answer | the row is found and told as done | right | the parts of the end come from the rows, not from the last run |
| 7 | Killed between "proposal stored" and `running`, switch off | next call sees an ordinary open card | **unclear**: nothing double, but the save is not made and nobody knows it was meant | P9 |
| 8 | Killed between `running` and the save, create or update | same command id again: one save | right, once P5 is done | |
| 9 | Killed between the save and `confirmed` | record: `carriedOut` finds the version by command id. Other actions: re-run answers the first result, or is refused | record right; others **wrong** | P6 |
| 10 | Killed after the end was committed, before the answer | state `done`; the stored answer is given | right | |
| 11 | Killed after the text, before the end | answer lost, asked and paid again | right, costly | leave time for the write (P11) |
| 12 | Call A outlives its lease, B goes on | A's save and B's re-run share the command id; A's next write fails | save right; A **goes on asking the model** | P4 |
| 13 | Cancel while a step runs | the holder still has its lease: its next append, save or end passes | **wrong** | P2 |
| 14 | Cancel while a save is `running` | save lands; an end written by cancel may not name it | **wrong** | end lists every proposal of the turn that is confirmed, running, unknown or failed; the part shows the state of now |
| 15 | Confirm pressed while the turn is `working` | `conversation_id` is null: refused `conversation_closed` | right by luck | refuse with `not_open`; do not close anything |
| 16 | Two presses at once, kind `action` | second sees `running` | right if it answers "being saved" and does not run | takeover only after 40 s |
| 17 | Press and "yes" at once | same `confirmProposal`: one save | right | |
| 18 | "Yes" sent twice with two turn ids | second finds nothing open and goes to the model as a plain "yes" | odd, no double save | answer from the catalog when the last answer's proposal is confirmed already |
| 19 | "Yes" turn killed after the save | `continue` reads "yes" as a question to the model | **wrong** | P19 |
| 20 | "Yes" while another tab adds an answer | "last answer" was read before the lock | wrong, rare | compare `message_seq` with `message_count` under the conversation's lock |
| 21 | Hour passes between press and save | `refuseUnlessProposed` refuses a begun one: `expired` | right: not made, and said so | check `carriedOut` first, as `act:497` does |
| 22 | Job ends a turn while `continue` takes it | one of them gets the row | right, only with one lock order | P7, and `continue` refuses an expired row |
| 23 | Mode `off` between two calls | `continue` is refused before it takes the lease: turn stays `working` for a day | **wrong** | with mode `off` or the key gone, `continue` ends the turn and does not refuse |
| 24 | Mode `off` while a proposal is `running` | re-run answers `ASSISTANT_OFF`: marked `failed`, though saved | **wrong** | P6 |
| 25 | Two turns on one conversation, 38 messages | the second is `conversation_full` at its end, after its saves | **wrong** | P8 |
| 26 | Conversation removed or closed meanwhile | the end throws | **wrong** | P8 |
| 27 | Two equal calls in one step | run beside each other; unique key gives 23505 | right only with a rule | take the turn's row lock first, then look for the key, then insert |
| 28 | Declined after tools ran | the adapter starts the run again from the question alone | **wrong** | P10 |

## 4. What the installed AI SDK really does (`ai` 7.1.1)

1. `timeout.stepMs` starts a timer per step that covers the model request, the SDK's retries with their waits, **and the tools of that step** (`gen:1047`, cleared `gen:1851`).
2. There is one controller for all steps. When it fires, the whole `generateText` rejects with a `TimeoutError`, or an `AbortError` during a retry wait. The steps before are lost from the result; only `onStep` saw them.
3. The signal does not stop a tool. The SDK waits for running tools, then checks `stopWhen`, and only then `throwIfAborted` (`gen:1043`).
4. **An error thrown in `execute` does not end the run**: it becomes a `tool-error` the model reads, and the loop goes on (`execute-tool-call.ts:162`).
5. Tools of one step run all at once; `toolCallConcurrency` exists, and `runModelSteps` does not pass it.
6. `maxRetries` is 2 by default, waits 2 s and 4 s, or what the provider's `retry-after` says, up to 60 s.
7. `stopWhen` is asked only after a step with tool calls. The SDK takes a promise; our type says `() => boolean` (`model:873`), and `onStep` is not waited for (`model:1233`).

## 5. The time budget

| Part | Time | Remark |
| --- | --- | --- |
| Start of the function, session, access | not in the design; the clock starts in the handler | `ai.converse` therefore stops at 24 s (`procedures/ai.ts:87`) |
| Lease, history, reads run again | unbounded: up to 30 reads, 4 at once, each up to 2 s wait + 5 s | can pass 14 s: no step ever starts (P11) |
| Steps | begin before 14 s, 20 s each, cut at 28 s | a step begun at 13.9 s has 14 s, not 20 |
| Release or end | one `commitChange`: up to 2 s wait for a place + 5 s limit | after 28 s only 2 s are left, less the start: **does not add up** |
| Lease 40 s | longer than any hosted call | right; after a kill the user waits up to 40 s, 10 s in the usual case (killed at 30) |
| 6 calls | steps of 8 to 13 s: 2 a call, so 12 steps in 6 calls. Steps of 14 s and more: 1 a call, 6 steps | just enough for a normal turn; not enough for slow ones, for kills, or when `working` counts (P1, P3) |
| 20 s for one step | the answer is not streamed: at 60 to 80 tokens a second about 1,200 to 1,600 tokens, thinking included | a longer answer is cut twice and ends `slow` **[test, live]**: task limit at most about 1,200, "answer briefly" |

## 6. Tables, indexes, clean-up, and what one transaction holds

- `commitChange` opens its own transaction of at most 5 s (`tenant-db.ts:76`) and cannot be split over two databases. It holds easily: turn + entry + proposal; or conversation + two messages + turn + 20 proposals.
- It cannot hold: the save of the action (its own transaction, hence `running`), the daily counters (`countDailyKey`, platform database), the monthly tokens (written when the request ends). The spec asks for none of these together; right.
- `createConversation` and `appendExchange` open their own `commitChange` (`conv:657`, `conv:701`): the end cannot join them without a change (P7).
- The indexes are enough for `send`, `continue`, `turn`, `cancel` (primary key), "proposals of this turn" (the partial unique key begins with `tenant_id, turn_id`), and the job (`expires_at`). `(tenant_id, user_id, created_at desc)` is used by nothing named; P3 gives it its use.
- 1,000,000 rows, one day each, are about 200 a tenant: index scans, no partitions needed. One row is rewritten 6 to 10 times; no indexed column changes, so set `fillfactor = 80` and `autovacuum_vacuum_scale_factor = 0.02` **[test]**.
- 256 kB of `calls` rewritten by up to 30 appends is up to 4 MB written a turn at worst; acceptable. A full `calls` must refuse the tool **before** its save (`check` on the size, and a refusal to the model).

## 7. Problems

### High

**P1. A finished call keeps its lease, and the browser burns its six tries in a second.** [code] Q46.22, D10, Q46.40.
Sequence: `send` works 17 s and answers `working`; the runner calls `continue` "at once"; the lease runs 23 s more; it answers `working` without a model, five more times, and the runner gives up. The same after every kill.
Rule: the last write of a call that goes on sets `lease_id` and `lease_until` to null. `Turn` gains `retryAfterMs`, given only when another call holds the lease; such an answer waits and is not one of the six.
Test: S03 "continue right after working asks the model"; S11 "a held lease waits and is not counted".

**P2. The lease does not stop a call after cancel.** [code] Q46.21, Q46.22 ("every write carries `lease_id = mine`"), Q46.29.
Sequence: the call looks: not cancelled; the user cancels; the call's transaction to `running` passes, as the lease is still its own; or its end writes `done` over `cancelled`.
Rule: every write of the row, every new proposal and every step to `running` inside a turn first locks the turn's row and needs `state = 'working' and lease_id = mine`. Cancel also empties the lease. What was `running` before the cancel is finished; nothing new starts.
Test: S02 cancel between look and write (hook); S08 cancel between `decide` and `running`: 0 saves.

**P3. Nobody ends a turn that is left, and the server does not count its calls.** [code] Q46.22, Q46.24, Q46.40, design 3.
Sequence a: the tab is closed after an unasked save. The conversation shows neither question nor save until the daily job, 24 to 48 hours later. b: six slow calls; the runner stops; the turn stays `working`, its open cards are never shown. c: a call killed in every first step can be continued for ever, each time paid; US$ 0.50 never counts it. "Asked again once" has no column to be kept in.
Rule: `4610` gains `attempts int` (raised when the lease is taken) and `cut_steps int` (set to 0 by every step that finishes). The sixth attempt allows one step without tools and then ends `stopped`, `slow`; a seventh ends without a model.
`send` and the conversation list first end this user's turns that are `working`, with the lease over for 2 minutes (at most 5, through the user index). The runner calls `cancel` when it gives up. A turn with an **open** proposal is ended like one with a save.
Test: S01 columns; S03 "left after a save, next send shows it", "seventh call asks no model"; S11.

**P4. A lost lease, a cancel or a busy database inside a tool does not end the run.** [code] `execute-tool-call.ts:162`, Q46.22 "stops without a trace", "`TENANT_BUSY` leaves the turn `working`".
Sequence: the append finds another lease and throws; the SDK gives the model a tool error; the model tries another tool; two calls ask the model side by side until second 28. `TENANT_BUSY` reaches the model as "the tool failed", and it tells the user so.
Rule: one controller per call. A tool that meets lost, cancelled, off, busy or an unknown error notes the reason, aborts the controller (passed as `abortSignal`), and returns a fixed text. `stopWhen` is true once a reason is noted. After `runModelSteps` returns **or** throws, the reason is read before anything is written. No raw error text goes to the model.
Test: S02 "after a lost lease the stand-in is asked 0 more times"; "busy in a tool leaves `working`".

**P5. `confirmProposal` cannot run inside a turn, and a begun record save is not `running`.** [code] Q46.23, Q46.30; `prop:247`, `prop:398-411`, `prop:432`, `prop:463`, `act:496`.
Sequence a: in a turn `conversation_id` is null; `scopeOf` answers `closed`, `lockOpen` refuses `not_found`: every unasked save fails. b: with that repaired, a create killed after `beginProposal` stands as `proposed` with `decided_at`; a next call that looks for `running` tells the model "waits for the user" although the record may exist. c: `markFailed` marks only `proposed`.
Rule: a scope for turns in `prop` (own row, `working`, lease mine, digest equal, grounds kept in the turn) in place of conversation and message. `isBegun` = `running`, or `proposed`/`failed` with `decided_at`; every place that compares states uses it. New code writes `running` for all kinds; rows and running servers of the old form keep working.
Test: S06 kill at begin, after the save, before the mark, for create, update, workflow, action; T13B's suite unchanged; a row begun by the old code.

**P6. A save that was made is marked `failed` when its repeat is refused.** [code] for the codes of `runAction` (826cfceab `run.ts:157-163`, `:216`), [test] for each procedure. Q46.23, Q46.29.
Sequence: `use_action` saved, then the kill. Meanwhile the role, the feature, the quota or the mode changes. The next call repeats with the same command id; the gate answers `FORBIDDEN`, `QUOTA_EXCEEDED` or `ASSISTANT_OFF` **before** the procedure can answer its first result. `failed` is stored, the user is told it was not saved, and does it again: a double save by the protocol's fault. `carriedOut` has no evidence for kind `action` (no type, no record).
Rule: only the first run may give `failed`, and only for a refusal. `INTERNAL` and `TENANT_BUSY` never do. On a repeat: `ok` gives `confirmed`; otherwise look in `tenant.command_log` for the command id of this user (found: `confirmed`); else `unknown`. `once` is never repeated. A press on a proposal that has been `running` for less than 40 s answers "being saved" and runs nothing.
Test: S06 "saved, killed, role taken: not `failed`"; the same with mode `off`; `INTERNAL` after a commit.

**P7. The end cannot be one transaction with T13D's functions as they are, and the lock order is open.** [code] Q46.25; `conv:657`, `conv:701`, `conv:792`, `prop:398`.
Sequence: called one after the other, a kill between them leaves the answer stored and the turn `working`: the next call asks the model, then fails on the unique message id for ever. With a hook, the end locks conversation then turn, the job turn then conversation: deadlock.
Rule: `Exchange` gains an optional `also(tx, stored)` that `apply` calls after the messages: it sets state, empties text, calls and permit, and fills `conversation_id` and `message_seq` of all proposals of the turn. A lost turn throws there and rolls everything back. One order everywhere: **conversation, turn, proposal**. `23505` on the message id: read what is stored, set `done`.
Test: S03 kill between the parts (must be impossible); S03 end against job against cancel, 200 times, no `40P01`.

**P8. After saves, the end can be refused for ever.** [code] Q46.23, Q46.25; `conv:719`, `conv:722`, `conv:725`.
Sequence: two tabs at 38 messages; or the conversation is removed; or a role changes, so the digest differs. Each time the append throws. The saves are made, the user is never told, and the job meets the same error daily: a row that never goes away, before the others in its order.
Rule: when the conversation is full, closed or gone and the turn has a save or an open proposal, the end writes a **new** conversation with the digest of now. After `access_changed` it holds the question, the catalog text and the parts of the proposals only, no model text, `grounds_overflow` as the proposals need it. Without either: the turn alone ends, with its code. All endings that are not `done` follow this (`stopped`, `failed`, `cancelled`, expired). In the job one bad row is logged and passed over.
Test: S03 the three cases, each with one save; S10 one poisoned row among 500.

### Medium

**P9. An unasked save loses its intent between two transactions.** [code] Q46.30. See interleaving 7. Rule: when `decide` says `run`, insert the proposal as `running` at once, with `decided_at`, `decided_by 'switch'`, the used entry and `saves + 1`. One window and one transaction less; the next call finishes it as any `running` one. Test: S08, KAS7 "60 saves: 0 lost".

**P10. A declined run starts again without knowing what it did.** [code] `model:1280-1281`; only with a fallback model set. Tools of the first run have saved; the second run gets the question alone, proposes the same in other words, and its answer does not mention the save. Rule: an option of `runModelSteps` that gives the refusal back instead; the caller goes on only when `calls` is empty, else it rebuilds the block and asks the fallback model as the next step. Test: S03 a stand-in that declines after a proposal.

**P11. The budget does not add up at both ends.** [code] for the numbers, [test] for how often; section 5. Rule: the clock starts when the request arrives; no new step after 13 s; everything cut at 25 s ("never past second 28" holds); no save starts after 22 s. Reads run again get at most 6 s together; what is left is given as "not read again"; one model step always starts in a call that holds the lease. A cut counts as `slow` only if the step had at least 15 s. The end is tried a second time on `TENANT_BUSY` while time is left. Test: S02 (clock injected), S03 "30 slow reads: a step still runs".

**P12. Retries of the SDK hide an overload and outlive the switch.** [code] section 4, 6. A `retry-after` of 30 s ends as an `AbortError`: taken for `slow`, it ends a turn that Q46.22 wants left `working`. And a retry may start a request up to 20 s after "off": KAS10 allows 10. Rule: `maxRetries: 0` for the task; the next call is the retry. Sort by our own reasons, not by error names: overloaded or busy: `working` with `retryAfterMs`; route missing or a refused request: `failed`. Test: S02 429 with `retry-after: 30`; S10 KAS10 with a failing provider.

**P13. The key of a proposal is too strict and too loose.** [code] design 3 `turn_key`, Q46.28. Strict: an update fails with `conflict`; the model reads the new version and proposes the same values; the key answers the failed one, and the wish cannot be done in this turn. Loose: `propose_update` and `use_action('records.update')` give two keys for one change, and a `commandId` in the input makes every input new. Rule: `use_action` for `records.create` and `records.update` becomes kind `create` or `update`; `commandId` is dropped before the hash (`canonicalJson`); a `failed` row gives its key up (set to null, same transaction). Test: S05.

**P14. The clean-up leaves rows and may not keep up.** [code] Q46.24, Q46.33, design 3; `prop` rows go only by the conversation's cascade. a: proposals of a turn that ended without a conversation stay for ever, with their input. b: one batch of 500 a day against 5,000 turns a day. c: the feature: a tenant that lost `assistant.core` keeps its rows. d: the job is no user: `appendExchange` needs a user id and a digest. Rule: the job deletes in the same transaction the proposals with `conversation_id is null` of the deleted turns; a full batch answers `again` (as `jobs/ai-conversations-expire.ts:21`); feature `core`; `for update skip locked`; it ends a turn as its `user_id` with the turn's digest, and never runs an action: `running` with evidence is `confirmed`, else shown `unknown`. Test: S03; S10 KAS8 with 5,000 due rows in one tenant.

**P15. One audit row, one event and one feed tick for every tool.** [code] for the number, [test] for the load; `packages/db/src/write-path.ts:286`, Q46.23. A question with four reads and one continuation is about eight `commitChange`: at 1,000,000 turns a day 8 million audit rows and events, and each tick wakes the polling screens of the tenant. Rule: reads of one step are written together, before the next model request (let `stopWhen` be async, section 4, 7); a proposal keeps its own transaction and takes the waiting reads with it; the last reads go with the release. Measure rows per turn in KAS8 (target: at most 6 for four reads). Test: S02, S10.

**P16. Tools of one step, and reads run again, take all database places of the tenant.** [code] section 4, 5; `packages/db/src/tenant-work.ts:12-14` (4 places, 2 s, then busy). Six tools at once, or 4 repeated reads, and a colleague gets 429 where limits are enforced. Rule: `runModelSteps` passes `toolCallConcurrency`; the assistant uses 1 (also gives `calls` one order), and at most 2 repeated reads at once. Test: S02, S03.

**P17. Four thinking turns close the door for the whole workspace, `cancel` included.** [code] `packages/server/src/limits/front-door.ts`; `docs/HUMAN_TODO.md` 12.T06C-3. A request keeps its place for 25 s while the model thinks; the fifth request of the tenant in the process waits 2 s and gets 429. Only where limits are enforced; off by default today. Rule: `send` and `continue` give their place back once the lease is taken, with a cap of their own (for example 8 a tenant a process); otherwise say in `docs/RUNBOOK.md` that enforcing waits for it. Test: S04.

**P18. A repeat after the row is gone starts a new, paid turn.** [code] Q46.24; `conv` `findAsked`. An offline tab sends the same `turnId` two days later: no row, so the model is asked, saves may run, and the end fails on the message id (`23505`). Rule: `send` looks for the row, then for `findAsked(turnId)`, before it inserts; the stored answer is given. A refused daily count ends the inserted row as `failed`, code `user_day`. Test: S03, S04.

**P19. A "yes" that was killed is read as a question.** [code] Q46.32, interleaving 19. Rule: the turn stores the proposal it confirms (an entry `yes` in `calls`) in the transaction that sets `running`; `continue` sees the entry, finishes the proposal, and writes the catalog answer without a model. Test: S06.

**P20. Grounds, tokens and cost of a killed call are gone.** [code] Q46.23, Q46.25, Q46.33. A read that no longer returns a record leaves its id out, though a proposal of the first call may carry its value; and confirm checks exactly these grounds. Tokens written only at the end of a call are lost with it, in the turn's limit and in `ai.tokens_month`. Rule: `4610` gains `grounds jsonb` (record ids only, at most 200) and `grounds_overflow`, joined at every append; each append also carries steps, tokens and cost so far. Test: S03 "record out of reach after the kill: grounds still name it"; the security reader should see this one too.

### Low

- **P21.** `calls.outcome` has no word for display tools and `open_page`: after a kill the model shows the table again. Add `shown`; part and entry in one write; the block tells the model what is shown. S03. [code]
- **P22.** `permit`: null must mean "not asked", an empty list "asked, none", stored before its first use; two tools in one step share one request. S07. [code]
- **P23.** `depends_on`: the first must be `confirmed` under lock; `running` answers `confirm_first`; `dismissed`, `failed` or expired makes the later one shown as `expired`. S06. [code]
- **P24.** How a run ended: text with stop `end` is `done`; tool calls left is "go on"; `max_tokens` is `stopped` with the text; a tool call under `toolChoice: 'none'` throws (`gen:1481`) and must be `stopped`, not `failed`. S02. [code]
- **P25.** 200,000 tokens count the whole context again at every step, cached part included: about 5 steps of large reads. State it, or count without cache reads. S02. [test]
- **P26.** KAS7 as `tools/kpi/jobs.mjs` needs a child process killed with SIGKILL at **named** points (not at random moments), proof that each point was hit, and leases moved back in the database: 200 waits of 40 s are over two hours. Count saves in `record_versions` by command id, and by turn and value. S10. [code]

## 8. Additions to `4610` and `4611` that the rules need

`4610`: `attempts int not null default 0`, `cut_steps int not null default 0`, `grounds jsonb not null default '{}'`, `grounds_overflow boolean not null default false`; named checks for `state`, the length of `text` and the size of `calls`; `fillfactor` 80.
`4611`: `turn_key` may be null (a failed row); check "`conversation_id` or `turn_id`"; the two checks of `1330` are replaced by name, as its comment foresees. Q46.20 says "exactly as design section 3": the design's table must be changed with it, before S01.

## 9. Kill points KAS7 must hit

1 after the insert; 2 after the lease; 3 during a model step; 4 after a read, before its entry; 5 after proposal and entry; 6 after `running`, before the save; 7 after the save, before `confirmed`; 8 after `confirmed`, before the model hears it; 9 after the last text, before the end; 10 after the end, before the answer; 11 between "yes" and its answer; 12 in the job, mid-batch. Each with the switch on and off, once with the call paused past its lease (SIGSTOP, SIGCONT) instead of killed, and once with cancel in the same moment.
