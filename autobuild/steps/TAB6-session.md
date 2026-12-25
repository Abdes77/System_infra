# TAB6: what the track session reads at every check-in and after every compaction

`ab` = `node autobuild/ab.mjs`, `needs` = `node autobuild/steps/tab6-needs.mjs`. Every check-in prompt names this page.

**1. Never commit, merge, or edit a brief or plan.json while an action is issued.** The gate takes it for the agent's change and fails the attempt. ab.mjs issues the next action inside a gate that passed or failed, so `ab pause "<why>"` comes **before** that gate. A paused run still runs its gate; `next` then answers `paused`. After an edit: `ab replan` (it commits plan and briefs), then `ab resume`, then `ab next`.

**2. The stop before TAB6S10.** TAB6S11 is of kind `integrate`: after it ab.mjs issues nothing by itself. Then, in this order:

- Read `Plan changes needed:` in autobuild/reports/TAB6S11.md and correct the briefs it names.
- `needs remote`. Exit 1: `ab replan` if a brief changed, then `ab pause "waits for TAB2/TAB3"`, end the turn. At **each check-in**: `needs remote` again and nothing else; no agent, no `ab next`, no `block` (it would skip every step after it).
- Exit 0: `ab replan` if a brief changed, `ab resume`, `ab next`. It names TAB6S10.
- S10 was issued by mistake while the needs are missing: `ab pause`, and start no agent. An agent that was started all the same changes nothing and writes no report; its gate says `no_work`, which costs no attempt the first two times.
- While it waits, TAB2 or TAB3 closing or going into `main` changes the case: `needs` finds a plan and state in autobuild/archive/<track>/ too, and looks at every branch of a track.

**3. After TAB6S10** (also `integrate`, nothing is issued): read its `Plan changes needed:`, correct TAB6-common.md and the briefs S05b, S01b, S04b, S06, S09b, S07, `ab replan`, `ab next`.

**4. The further readings on Fable.** Every review in plan.json is Opus at high and stands by itself; `models` has no `fable`, so no retry, third review or rescue of ab.mjs can reach it. Beside it COORDINATION.md section 13 asks for Fable at high for isolation and rights, and for the guards of part 43. So when one of these steps is done (its last gate passed), and the next builder is started, the session starts **one** more agent, model fable, effort high:

| When this step is done | It reads | File | Repaired by |
| --- | --- | --- | --- |
| TAB6S02 | 4350, `texts_in_use`, the rights, the change of the frozen test and tenancy.md §3 | `.tmp/fable/TAB6S02.md` | TAB6S11 |
| TAB6S05a | S03a and S05a: `TEXT_LIMITS`, `textFacts`, `faultsOfTexts`, `textApply`, both procedures and their entries | `.tmp/fable/TAB6S05a.md` | TAB6S11 |
| TAB6S10 | the merge: `git show --remerge-diff <merge commit>` and the files under `Conflicts:` alone, never the whole diff; isolation, definer functions, rights and gates | `.tmp/fable/TAB6S10.md` | TAB6S12 |
| TAB6S05b | the kind's limits on the real engine, checking before each mail, the return, `experiments.texts.goals` with its permission, what the deletion of a company leaves in the units | `.tmp/fable/TAB6S05b.md` | TAB6S12 |

- **Orders 871, 874 and 877 (25 December 2026)**: Fable runs only as the one independent review of a change to isolation, sign-in or permissions, to money, or to the guards of parts 43 and 44, once per change. So S02 and S05a are done and get no other; S10 and S05b get this one reading each and no second; everything else (building, repairs, briefs, other readings, a merge of `main` in between) is Opus.
- **Before each one read the week's usage** (autobuild/COORDINATOR_RUNBOOK.md, "Reading the usage"): `list_events` on this session, kinds `["rate_limit_event"]`, limit 100; in the newest, `usageScopes`, the scope that begins with 264d05e766ec, `utilization`. **Under 0.70**: start it. **0.70 or more, or no such event**: start none and add a line to autobuild/FABLE_OWED.md (track, step, "second reading of <subject>, review done on Opus at high; usage <n> % / unreadable", the commit). The line is an edit of a tracked file: write it while the run is paused and no agent works, and commit it.
- Its prompt: the subject and commits of the table; "You did not see the work. Read only: `git show`, `git diff`, `git grep` and files of the commit; start no test, no server, no database command and no agent, and change no file but `.tmp/fable/<step>.md`: a builder works in the same folder. For each finding: MUST or SHOULD, file and line, how it goes wrong in one concrete run, what to change. No finding: say what you tried." One try; a call refused for usage counts as 0.70 or more.
- It must be finished before the step that repairs is given out: `ab pause` before the gate of the step ahead of it (TAB6S09a's review; TAB6S07's review) when it is not.

**5. A sonnet step that failed once** (TAB6S03a, S09a, S06, S09b, S08a, S08b) goes to Opus at high (COORDINATION.md section 13): ab.mjs tries it on sonnet again. Pause before the gate of a sonnet builder; when it failed, set `model` to opus and `effort` to high in plan.json, commit that file alone, `ab resume`.

**6. The board.** Before TAB6S09a: a message to the chain session that TAB6 adds one menu entry to apps/admin/src/views/shell.tsx, which TUI01 owns and TUI08 and TUI19 also change, and how many browser seconds it adds (`Browser time:` of the report).

**7. A missed target** (TAB6S08a, TAB6S07): KTB13, K1, K2 or KB3 missed blocks the step on purpose: a mail was wrong, lost or leaked. The rescue plans a repair step with its own review before it and measures again. K4 is written down with its figures and stops nothing; the session names it in the message "ready".

**8. Closing**: case B of S10 means TAB6's pull request goes into `main` only after TAB2's and TAB3's. TAB6's archive step moves TAB6's files by name, `tab6-*.mjs` and this page too.
