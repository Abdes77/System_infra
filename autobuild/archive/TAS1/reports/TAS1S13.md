STATUS: DONE

# TAS1S13: after TAS8: independent review of the whole track

Verify: exit 0 in 5,111 s on GitHub, not on this machine: job `verify` of run 53009876602 on head a6d31008e (order 1031: GitHub's run stands for the local full run). All jobs green: static, tests 1 to 8, browser 1 to 3, second-factor, e2e. The head holds TAS1S13 with its review.
Findings: 0 critical, 0 high, 1 medium, 5 low

All six are closed. The patch `TAS1S13-wip-not-reviewed.patch` was applied and then judged as somebody else's work: its four repairs stand, one of them (F-TAS1-03) had a fault of its own and was corrected. F-TAS1-05 and F-TAS1-06 are new.

## The thirteen questions

`T` is `packages/server/src/assistant/turns`, `ai` is `packages/server/src/ai`, test names stand for `packages/server/test/assistant/<name>.test.ts`.

Q1: holds, `ai/actions.ts:836` is the only path that saves; one-path:149, :162 and :173 read every source file for another.
Q2: holds, `T/permit.ts:137` (the request), `:309` (the reading: every readable type, one schema), `:329` (the marker, once a turn), `T/autosave.ts:218` (`takeCovered` on the locked row); permit-hostile:390, ten hostile messages in each of en, sv, de and ar, none gives a permit; KAS3 0 of 238 wrong.
Q3: holds, `T/permit.ts:167` (the whole message must be one typed part); turn-permit:212, permit:964, `packages/runtime/test/assistant/typed-parts.test.ts`.
Q4: repaired (F-TAS1-02), and with it F-TAS1-04 and F-TAS1-05: a stop during the last look counts, a change left by a kill can be put away, and one that a press took over is not opened under it. The lock order is the same everywhere (conversation, turn, proposals by id: `ai/proposals.ts:577`, `T/store.ts:622`, `:637`); turn-end:557, turn-store:594; KAS7 0 lost, 0 double.
Q5: holds, `ai/evidence.ts:204` and `ai/actions.ts:836` (one command id for each draft, the model's own is refused: actions:328); action-confirm:272 and :296 (`once` ran once); a save is never left as `failed`: turn-confirm:494.
Q6: repaired (F-TAS1-03), the audit row said "without a question" of a change the user had confirmed. Else it holds: `T/store.ts:674` (`EMPTIED` on every end), migration 4610:102 (nothing for `erp_admin`); turn-store:963, `packages/db/test/tenant/base-tables.test.ts`, `packages/server-admin/test/export-delete/export-delete.test.ts:632`. What stays after an end: ids, states and codes, and the proposals the user was told of.
Q7: holds, every read carries the person's id; turn-procedures:476, :502, :530 and :605; K1 0 leaks in 4,931 cases.
Q8: holds, `T/resume.ts:337`, `ai/proposals.ts:365`, `T/autosave.ts:345`; turn-resume:578, turn-confirm:676.
Q9: holds, `ai/actions.ts:716`, `mayAsk` in `T/call.ts`; turn-stop:354 and :499; KAS10 in `docs/KPI_LOG.md` (30 s and 10 s, met).
Q10: repaired (F-TAS1-06), a sentence played in one conversation could count as heard in another. Else it holds: `T/yes.ts:329`; turn-yes:613.
Q11: holds, `T/prompt.ts:49` (names only inside the marked block, made harmless); turn-prompt:157, turn-resume:664 (planted text is in tool results only).
Q12: holds, `packages/server/src/assistant/rules/billing.ts:20` (`never`); grounds:547, which now watches the DNS too; `packages/blocks/src/blocks/chat/markup.ts` draws links and pictures as text; of a provider's error only kind and status are kept: turns:644.
Q13: holds, the export has the new columns, leaves out a proposal of a turn nobody was told of and every turn: `packages/server-admin/test/export-delete/export-delete.test.ts:616` to `:678`; `packages/server-admin/test/restore/swap.test.ts:138`; what main cut from a result is noted (`runTool` in `ai/loop.ts`).

## Findings

| id | severity | what | proof |
| --- | --- | --- | --- |
| F-TAS1-01 | low | A file on a saved record could not be proposed (failed safe) | turn-yes:491 |
| F-TAS1-02 | medium | A cancel, or "ask before saving", during the last look before an unasked save was not seen | turn-autosave:778 |
| F-TAS1-03 | low | The audit could say "without a question" of a change the user had confirmed | turn-autosave:1183, :1198, :1211 |
| F-TAS1-04 | low | An unasked change left by a killed call could be confirmed, not turned down | turn-autosave:1244, :1257 |
| F-TAS1-05 | low | A change a press had taken over could be opened again under it; nothing was saved twice | turn-autosave:1225 |
| F-TAS1-06 | low | `heard(seq)` did not tell two conversations apart; no screen uses it yet | `packages/runtime/test/assistant/runner.test.ts:532` |

**Red before:** with the seven changed source files as they are in HEAD, `npx vitest run ... -t "F-TAS1"` gave 7 failed, 2 passed; with the repairs 9 passed. The two that pass on HEAD are the second tests of F-TAS1-03 (:1198) and F-TAS1-04 (:1257). :1198 guards against a fault the patch itself had: a change opened again meanwhile was written down as confirmed by the user. It was red on the patch as it came.

The type check found a fault in my own first form of that repair (a removed row would have thrown after the save). It is repaired, and :1211 is its test.

## The notes of the earlier reviews

1. A file on a saved record: repaired, F-TAS1-01. 2. A stop during the last look: F-TAS1-02. A cancel after that last read is still not seen; the save has begun then. 3. The audit row: F-TAS1-03. 4. The row left `running`: F-TAS1-04. 5. "Sol" beside "Sol Syd AB": right to ship, DECISIONS line. 6. DNS: grounds:547 watches it. 7. The patch: see above; its question about 600 tokens and 5 seconds is `docs/HUMAN_TODO.md` 46.11.
8. The seven partly met points: a DECISIONS line each (S21 and P14 share one), no code. The table is below.
9. Tests that prove less than their title:
   - turn-autosave `the same change twice, ...` and turn-proposals `twice in one step, ...`: repaired, their first calls run beside each other.
   - S23: the missing case is written, turn-autosave:397, with and without a fallback model.
   - turn-autosave `25 creates, ...`: stays one after another, as the calls of a step run (turns:937). Tried beside each other, the cards fill the turn while the permit is asked for, and nothing is saved unasked. A comment says so.
   - turn-proposals `in the wrong order within one step`: stays; the order is what it tests, and a step runs in order.
   - turn-tools:704: stays; the real loop is proved by turns:578, :596 and :621.
   - turn-resume:787: stays; it guards reads. For saves see P11.
   - turn-yes `... a yes with a file ...`: stays; that nothing is saved and no "yes" is taken is what matters.
   - turn-stop:673: stays; its title says that limits are only observed. Four thinking turns with enforced limits remain untested; enforcing waits for 12.T06C-3.
10. The merge of main ac70546ee was read with the rest: no fault found.

## Done when

1. **Q lines and the table:** above and below.
2. **Every finding closed or an item; the modes of `findings.mjs`:** `--schema`, `--closed TAS1S13` and `--report` exit 0 (`--inventory` too). `docs/BUILD_REPORT.md`: 133 findings, 123 closed by a test, 7 accepted, 3 open; none of the open ones is this track's.
3. **`pnpm kpi:k1 --gate`:** exit 0, `K1: 0 leaks (4931 cases, 0 failed; tenant tables covered 165 of 165; tenant procedures covered 364 of 364; tenant jobs covered 84 of 84)`. **`pnpm kpi:k2 --gate`:** exit 0, `K2: 100% (26275 of 26275 matrix cases pass, 0 fail ...)`. Each ran alone, after the last change of code.
4. **Commands on the final code:**
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
   - `npx vitest run packages/server/test/assistant packages/server/test/ai packages/runtime/test/assistant`: 103 files, 4,724 tests passed.
   - `npx vitest run tools/kpi/test packages/blocks/test/chat packages/server/test/ai-eval tools/checks`: 111 files, 3,683 tests passed.
   - Beyond the brief, `pnpm kpi:assistant --only KAS7,KAS3 --gate`: exit 0. KAS7 0 lost, 0 double in 200 turns with 60 of 60 saves; KAS3 0 of 238 wrong, 52 of 52 rightful saves.
   - The full `pnpm verify` was not run by me: note 11 (order 1031).

## The two readings

The draft `autobuild/archive/TAS1/wip/TAS1-points.md` is taken over: 47 met, 7 partly, none not met. I looked at the seven again in the code, and read the source files the table names; I did not read every test body it names again. Line numbers are those of the draft (commit 3f38e89650), except where a cell names this step's tests or repairs; the titles find the rest. Paths as in the draft: T = `packages/server/src/assistant/turns/`, S = `packages/server/src/`, ai = `packages/server/src/ai/`, db 4610 = `packages/db/migrations/tenant/4610_assistant_turns.sql`.

| point | what it asks | state | place in the code | test |
| --- | --- | --- | --- | --- |
| S1 | The permit is read against every readable type, the model is asked with writable ones only. | met | T/permit.ts:100, T/permit.ts:143 | turn-permit:268 `"set contact Acme stage to Lost" needs a contact that may be written`; :291 `a type that is hidden leaves no trace: ...` |
| S2 | One server function turns `typed` ranges into typed words; anything doubtful gives no permit. | met | S/assistant/permit.ts:108, T/permit.ts:167 (the whole message must be one typed part) | turn-permit:212 `%s: no permit and no request`; :218 `ranges that touch are one, ...`; permit:964 `F-43: only ranges in order and within the text count; ...` |
| S3 | Tools of a step run one at a time; marking the permit, counting and storing is one locked transaction. | met | T/call.ts:362, T/proposals.ts:167-189, T/autosave.ts:206-214 | turns:937; turn-autosave:732 `calls at the same moment for one entry, ten times over: ...`, :642 (four calls beside each other now), :698; model-steps:832 |
| S4 | No tool lets an error out; the run is ended and no raw text reaches the model. | met | T/tools.ts:617, :629-631, T/call.ts:219-224, :374, :395 | turns:578 `%s, found in a tool: no further tool and no further request`; :596; :644 `an unknown error of a tool: internal, reported by its kind only`; turn-tools:673 |
| S5 | A `once` action runs only for the caller whose own update began it. | met | ai/proposals.ts:663 (`started`), ai/actions.ts:747-752, :855, :923-924 | action-confirm:272 `%s: the handler ran once, and every answer is true`; :296 `killed after the handler, pressed again after 3 minutes: ...` |
| S6 | A procedure that sends input outside the platform is never class `read`. | met | S/assistant/rules/dataSources.ts:7 (`always`, `once`); S/assistant/rules/billing.ts:19 (`never`) | grounds:507 `asks nobody; only the two of billing, which take no input, ...` (every read row: `fetch`, `connect` and, with this step, the DNS; now at :547) |
| S7 | The turn keeps the grounds of all calls and checks them before going on. | met | db 4610:35-36, T/resume.ts:335-337, T/store.ts:859 | turn-resume:570 `a record out of reach, the roles as they were: the turn ends, its proposal is dead` |
| S8 | Overflowed grounds hold only a workflow start, and no other proposal is made after them. | met | ai/proposals.ts:370, T/tools.ts:357, :567-572 | turn-proposals:920 `no proposal with values once the reads have overflowed; ...`; actions:406 `a comment is refused with what to do instead`; turn-confirm:676 `by the access and the grounds of the turn` |
| S9 | Going on gives results as tool calls and tool results, never as user text; a refused call gives only its name. | met | T/resume.ts:293, :273 | turn-resume:664 `planted text is in messages of role tool only, ...`; :624 `a read that is refused now gives its name alone`; :681 |
| S10 | The two doors make one kind of proposal and a model's `commandId` is refused. | met | S/assistant/propose.ts:88, :97, :150-153; T/proposals.ts:54 | actions:348 `both tools make one proposal of a change, also after the call was killed`; :328 `refuses a command id for every other action too, ...` |
| S11 | The permit is asked once: a marker before the request, the answer stored under the lease. | met | T/permit.ts:326-337 (the marker is `{state:'asked'}` in `permit`, no `permit_asked_at`: DECISIONS TAS1S01) | turn-permit:816 `killed %s: no second request, and a second answer is not used` |
| S12 | Going on looks for evidence, then decides again with fresh values; a permit lasts 10 minutes. | met | ai/actions.ts:851, :916; T/autosave.ts:324-341, :95 (setting from its table), :306; T/permit.ts:66, :353. The turn and the switch are read once more last (autosave.ts:330, F-TAS1-02). | turn-autosave:962 `at %s: one save, none lost`; :1012 `and %s in between: an open card with a new hour`; turn-permit:746 `for a turn 10 minutes old, ...`; turn-autosave:778 (F-TAS1-02) |
| S13 | A "yes" and a press confirm only what was read (sentence or card hash, last answer, no file, no other turn). | partly | T/yes.ts:195 (a file: the model answers), :331-339, :348; ai/actions.ts:732, :890; T/end.ts:147; runtime/src/assistant/runner.ts:270. The file: DECISIONS line. What was heard: repaired, F-TAS1-06. | turn-yes:655-713 (renames, old tab); :728 `an answer that a second tab or the chat added`; :744; :769; action-confirm:798 `H18: a record that was renamed since: card_changed, ...`; runner:532 (F-TAS1-06) |
| S14 | The staff's mode is asked before a confirm of every kind; the switch counts as `permit`. | met | ai/actions.ts:716-726, :793, :856, :916; T/autosave.ts:338 | action-confirm:608 `a press on a proposal of a turn, %s` (each mode, each kind); turn-autosave:1131 `%s: saved only when on, ...` |
| S15 | Features are read again before each step and save, at most 30 s old. | met | T/call.ts:242, T/proposals.ts:123, T/autosave.ts:184, :338, ai/actions.ts:722, S/assistant/state.ts:38 | turn-stop:499 `%s: no request and no proposal after 30 seconds, ...`; action-confirm:714; KAS10 in docs/KPI_LOG.md, target met |
| S16 | A proposal without a conversation is confirmed only by the lease holder, with the digest compared. | met | ai/proposals.ts:397-409, :597-598 | turn-confirm:660 `is refused without the lease of its own turn, ...`; :900 `a working turn, and a cancelled one before its end: not_open`; :921; :930 |
| S17 | A repeated turn id after the row is gone answers the stored message or NOT_FOUND. | met | T/work.ts:119-133 | turn-end:604 `after done, and after the row is gone: ...`; :661 `a colleague's, with the row and without it, ...` |
| S18 | A finished turn shown later applies the checks of the conversation; no statement or card when withheld. | met | T/work.ts:376, :402-425, T/yes.ts:163-173, ai/shown.ts:383 | turn-end:1086 `%s, ended by %s` (under `a save is told, and nothing else`); :1128; :1179 (removed conversation) |
| S19 | Registered tools have a kind and grounds (missing = overflow), neutral output, no fixed name, no provider tool. | met | T/tools.ts:137, :452-464, :542, :584, :604 | turn-tools:242 `refuses a name used twice, a fixed or a bad name and a provider tool at load`; :473; :805; one-path:184 |
| S20 | A cut or re-signed copy of a stored text cannot overwrite it. | met | ai/actions.ts:191-198, ai/clip.ts (`holdsCutOf`) | actions:503 `holds a text the tools gave cut, by either way to cut`; turn-proposals:845 `is refused when it is sent back: %s`; turn-autosave:573 |
| S21 | The job runs no action or read, makes `running` `unknown` and stores the turn's own digest. | partly | S/jobs/assistant-turns-expire.ts:69-88 (digest :78); a left record or workflow row stays `running`: ai/evidence.ts:43. DECISIONS line; such a row of the switch can be put away since F-TAS1-04. | turn-expire:494 `whose user lost a role meanwhile: closed as they open it, only the save is told`; :453 `with a save that was not marked: ...; without evidence it stays`; turn-autosave:1244 |
| S22 | Names from the schema stand in a marked block; the place is ids. | met | T/prompt.ts:47-50, :57, :64-77 | turn-prompt:157 `has orders planted in names only inside the marked block, ...`; :199 |
| S23 | A second run after a refusal keeps counters and permit and does not run blind after a tool. | met | T/call.ts:205-230 (run outside the factory), :365, :407-416 | turns:825 `after a tool: the next call asks the fallback model, ...`; new: turn-autosave:397 `saved, and then the model declines: one save, told in the answer; ...` (both ways) |
| S24 | Cut steps and lost leases are counted; at most 3 turns of a user work at once. | met | T/call.ts:286-292, :312, :384; T/store.ts:463-481 | turns:502 `are estimated once when our own end cut it, ...`; turn-store:359, :371; turn-procedures:701 `three are worked on, seven wait and finish later` |
| S25 | One working turn per conversation (unique index); a full or gone conversation gets a new one for the answer. | partly | db 4610:93-95 (no such index); T/end.ts:206-217 (a new conversation only if a save or open card is owed). DECISIONS line. | turn-end:722 `%s, after a save: all is told in a new one`; :738 `%s, without a save: only the state`; :750 `two turns at 38 messages, ...` |
| S26 | Staff have no right on the turns table; every end empties text, calls, permit, typed. | met | db 4610:102; T/store.ts:674, :946, :1056; T/end.ts:138 | base-tables:84 (`ADMIN_NOTHING`, :77); turn-store:963 `that owes nothing is emptied at once, ...`; turn-expire:444 |
| S27 | Only a refusal's code is kept, never the record it carries. | met | T/tools.ts:523-525; T/action-tools.ts:43; ai/proposals.ts:758; S/assistant/run.ts:143-149 | actions:864 `whatever the refusal carries: not to the model, not to a table, an event or a log`; :918 `a version that is not the one of now: ...`; run:624 |
| S28 | Dependent cards take the name from the earlier proposal; the server works out `depends_on`; `expired` is never written. | met | ai/shown.ts:65-105, :214-222; T/proposals.ts:174-178; ai/proposals.ts:617, :647 | turn-proposals:654 `is named as a link: stored with depends_on, which the model cannot give`; turn-confirm:1018, :1062 |
| P1 | A call that goes on gives the lease back; only a held lease makes the client wait. | met | T/store.ts:915-928; T/work.ts:409-412; runtime/src/assistant/runner.ts:223-227 | turn-store:872 `gives the lease back with its last entries, ...`; runner:133 `waits for a held turn without counting it` |
| P2 | Every write and every start needs `working` and the own lease, under lock; cancel empties it. | met | T/store.ts:614-624, :749-753, :937-947; ai/proposals.ts:597, :638 | turn-store:594 `writes nothing when the cancel comes between its look and its write`; turn-confirm:548 `%s between the look and running: nothing starts` |
| P3 | Calls are counted and limited; left turns are ended by the next send or the conversation list; the runner cancels. | partly | T/store.ts:49; T/call.ts:212; S/procedures/assistant.ts:193; T/proposals.ts:182-185; runner.ts:183-187. Not in S/procedures/ai.ts:369 (conversation list). DECISIONS line. | turn-resume:998 `the seventh has no tools and ends the turn; ...`; turn-end:905 `after a save: the next send tells it`; runner:110 |
| P4 | A lost lease, cancel or busy database in a tool ends the run. | met | T/tools.ts:503, :629-631; T/call.ts:219-224, :374-380, :395 | turns:578 `%s, found in a tool: no further tool and no further request` |
| P5 | A save inside a turn works and a begun record save counts as `running`. | met | ai/proposals.ts:397-409, :422, :655-659 | turn-confirm:372, :386, :399 `%s: begun by the old code, ...`; :582 |
| P6 | Only a first run gives `failed`; a repeat gives confirmed or unknown; under 40 s a press runs nothing. | partly | ai/actions.ts:747-752, :785-813 (kind `action`: met). Create, update, workflow: :855, :871, :943. DECISIONS line. | action-confirm:369, :466, :485; turn-confirm:481 `begun and not saved: failed, for good`; :494 `a first run that a late one overtakes: ...` |
| P7 | The end is one transaction with one lock order. | met | T/end.ts:172-203 | turn-end:436 `a fault in also leaves nothing ...`; :557 `against a cancel and a second call, 200 times: one end` |
| P8 | A full, closed or gone conversation never loses a save; a bad row does not stop the job. | met | T/end.ts:206-217; S/jobs/assistant-turns-expire.ts:133-146 | turn-end:722 `%s, after a save: all is told in a new one`; turn-expire:1197 `one poisoned row among 501: ...` |
| P9 | An unasked save is stored `running` in the transaction that takes the permit. | met | T/autosave.ts:206-214; ai/proposals.ts:139-140; T/proposals.ts:186 | turn-autosave:962 `at %s: one save, none lost` |
| P10 | A refusal after tools does not restart from the question. | met | T/call.ts:365, :407-416 | turns:825; model-steps:912 `onRefusal 'return' gives the refusal back ...` |
| P11 | Clock from the request's arrival; no late step or save; one step always starts in a leased call. | partly | T/budget.ts:11-21 met; S/procedures/assistant.ts:186, :208; T/call.ts:252; T/resume.ts:98-119, :217. DECISIONS line. | turns:378 `starts no step from second 13 on, ...`; turn-resume:787 `thirty slow reads: ... the model still gets its step` |
| P12 | No SDK retries; busy leaves the turn working, a refused request fails it. | met | T/call.ts:364, :434-443; T/permit.ts:231 | turns:721 `that is overloaded leaves the turn working after one request; ...` |
| P13 | One change has one key; a failed one gives it up. | met | T/proposals.ts:54; ai/proposals.ts:534; S/assistant/propose.ts:97 | turn-proposals:555 `after a failed one: a new row, and the failed one has no key`; :601; :513; turn-proposals:497 begins with two calls beside each other now. |
| P14 | The job deletes untold proposals too, repeats full batches, runs under `core`, never runs an action; `running` without evidence is shown `unknown`. | partly | T/store.ts:1116; S/jobs/assistant-turns-expire.ts:163, :204 (met); ai/evidence.ts:43 (`unknown` for actions only). DECISIONS line (with S21). | turn-expire:599 `go with their proposals without a conversation; ...`; :720-775 (batches); :453; KAS8: 5,000 due rows, clean-up target met in its last two readings |
| P15 | Reads of a step are written together; at most 6 audit rows for four reads. | met | T/call.ts:240, :257-268; T/proposals.ts:150-152; tools/kpi/assistant/kas8.mjs:28 | turns:284 `after three reads: one write for them, ...`; KAS8 in docs/KPI_LOG.md: 6 audit rows |
| P16 | Tools run one at a time, repeated reads at most 2. | met | T/call.ts:362; T/resume.ts:74, :235 | turns:937; model-steps:832 `run in their order, never two at once, with concurrency 1`; turn-resume:787 |
| P17 | `send` and `continue` give the front-door place back, or RUNBOOK says enforcing waits. | met | docs/RUNBOOK.md:3383-3385 (only after the front-door decision), docs/HUMAN_TODO.md:1352 (12.T06C-3). No release in S/limits/front-door.ts | turn-stop:673 `cancel answers at once: limits are observed, ...` (observe mode only) |
| P18 | A repeat after the row is gone starts no paid turn. | met | T/work.ts:119-133, :147-170 | turn-end:604; :681 `whose count was refused: failed with the code, ...` |
| P19 | A killed "yes" is finished without a model. | met | T/yes.ts:297-298, :347-351, :366 | turn-yes:886-912 `killed, and gone on with` (four points, the model never asked); :919 |
| P20 | Grounds, tokens and cost are on the row with every append. | met | T/call.ts:271-282; T/store.ts:859 | turn-store:676 `are numbered and joined, with what was used, read and shown`; turn-resume:570 |
| P21 | `shown` is an outcome; part and entry go in one write. | met | T/tools.ts:237, :638-639; T/call.ts:261-268; T/resume.ts:267 | turn-tools:371 `show parts that wait with their entries, ...`; turns:284 for the one write |
| P22 | Permit: null is not asked; asked is stored before use; one request shared. | met | T/permit.ts:326-337, :341-357 | turn-permit:782 `two tools of one step share the request, ...`; :797 |
| P23 | A dependent waits for a confirmed first one; a dead first one makes it `expired`. | met | ai/proposals.ts:617, :647; ai/shown.ts:214-222 | turn-confirm:1018 `waits while the first is open or running, ...`; :1062 |
| P24 | How a run ended: end = done; max_tokens = stopped with the text; forced tool call = stopped. | met | T/call.ts:398-403, :427-429 (turn `done`, message `step_limit`, as Q46.25 rules) | turns:354 `cut at the output limit is the text with step_limit; ...`; :903 `the twelfth step may call no tool: ...` |
| P25 | The token limit's counting of the cached context is stated or changed. | met | T/budget.ts:35 and DECISIONS TAS1S02c (stated) | none needed for a statement; turns:915 `tokens: the next request is counted before it is sent, ...` uses no cached tokens |
| P26 | KAS7 kills a child at named points, proves each was hit, counts saves in record_versions. | met | T/points.ts; tools/kpi/assistant/kas7.mjs:1-24 | kas7:57 `hits every turn, and every point in each way ...`; kas7-run:90 `lose nothing and save nothing twice`; :107-124 show that it finds a double and a lost save |

Outside the points, for TAS1S15: `docs/THREAT_MODEL.md` does not say yet that the browser's `typed` marks are no authorisation, and `docs/RUNBOOK.md` (about lines 5468 to 5488) is behind the code on what the stop refuses.

Deviations:
- The brief says twelve questions and lists thirteen; all thirteen are answered.
- The brief's `Verify: exit 0` line is replaced by the open one, as note 11 orders.
- `heard` of the runner takes an optional second argument, the conversation. TAS1S11a's brief names one argument; a call with one still works, but where two conversations have the same number it counts as heard in neither. The voice track should pass the conversation.
- F-TAS1-04 opens and dismisses in two writes, not in one: each has its audit row.
- The patch's lines for `autobuild/archive/TAS1/wip/TAS1S13-notes.md` were not taken over: a builder writes nothing there. They are in this report.
- `autobuild/kpi.json` and `docs/KPI_LOG.md` changed through the KPI runs. `autobuild/state.json` and the notes file were changed before I began, not by me.
- Seen and not changed: `tools/test/count-baseline.json` still lists the test "billing.preview answers something ...", which TAS1S05 took away with its reason; `tools/test/count.mjs --compare` would call it missing.

Skipped: how often the real model's permit request is cut (`docs/HUMAN_TODO.md` 46.11, with 46.TAS1-2: no key here). KAS8 stays missed (46.TAS1-4) and was not measured again; F-TAS1-02 adds one small read to each unasked save.

Rule 14: nothing searched for and nothing copied: repairs only.

Reuse: `readTogether`, `ownTurn`, `readSettings`, `reopenProposal`, `PRESS_WAIT_S` and `finishUnasked` as they were; the helpers of the tests' support files. No second implementation of anything.
