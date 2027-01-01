# Plan review of track T13B

Planned on opus at high, 23 December 2026, on commit c740877b. Three critics (architecture and
completeness; step design; model, effort and cost) on opus at high the same day: 14, 10 and 14 findings.
Each was checked against the code before it was applied. `node autobuild/ab.mjs validate`: valid, 14 steps
(opus/high 9, sonnet/medium 5), 0 errors, 2 warnings, both on purpose:
- "no step of kind harden": T13BS07 is the harden step; it has the kind `integrate` for gap 2 below;
- "the last step should be kind accept": the documents (T13BS10) follow the acceptance run, as the spec orders.

## Fable: what the session does

T13BS07's review is the only one that `COORDINATION.md` section 13 wants on Fable. The plan starts without
`fable` in `models` and with that review on opus, so doing nothing is safe. T13BS06 and T13BS07 have the
kind `integrate`: when their last gate passes, the result carries `milestone_closed` and nothing is issued.
These are the two gaps. Rehearsed with the real `ab.mjs` in a scratch repository, together with the refused
call, the failed build with its rescue, and pause; `integrate` has no other effect in `ab.mjs`.
`E` stands for this start of a command:

```sh
E='const f="autobuild/plan.json",fs=require("fs"),p=JSON.parse(fs.readFileSync(f,"utf8")),s=p.steps.find(x=>x.id==="T13BS07");'
```

**Gap 1: the gate of T13BS06's review answered `milestone_closed`.** Do not run `next` or `start` yet.
1. Read the usage: `list_events` on this session with `kinds ["rate_limit_event"]`, the newest entry. In
   `rate_limit_info` take the higher of `unifiedWindows.seven_day.utilization` and every
   `usageScopes.*.utilization` (`COORDINATOR_RUNBOOK.md`, "Reading the usage").
2. Under 0.70: run the two commands below. They also set `max_attempts` to 2, because the third and fourth
   attempt of a build would otherwise run on Fable.
   ```sh
   node -e "$E"'p.models=["haiku","sonnet","opus","fable"];p.max_attempts=2;s.review={model:"fable",effort:"high"};fs.writeFileSync(f,JSON.stringify(p,null,2)+"\n")'
   node autobuild/ab.mjs replan
   ```
3. 0.70 or more, or no figure: `node autobuild/ab.mjs next` (or `replan` when a brief was corrected). The
   review runs on opus.
4. Was T13BS07 already issued (a check-in ran `start`)? Go on without Fable: `replan` is refused while a
   step runs.

**While T13BS07 runs with `fable` in `models`.**
- **The Fable call is refused or breaks off** (usage limit, not available). Do not edit the plan: it is
  guarded while an agent is out, and an edit costs a review try. This is the one exception to "Change the
  model or effort of an action" in `ORCHESTRATOR.md`: start the printed review again, same prompt, agent
  type and effort, with `model: opus`. Do the same when a second or third review try is printed. Do not run
  the gate before an agent has worked: three gates without work count as a failed try. If the error is the
  limit of the whole account, end the turn and wait for the check-in.
- **The build fails twice, or its builder reports BLOCKED** (action `rescue`). Never run `retry`: it builds on
  the strongest model, which is Fable now. Take Fable out with the command of gap 2, correct the step or its
  brief if needed, then `replan`. The review of the new attempt runs on opus, with its owed line.

**Gap 2: the gate of T13BS07's review answered `milestone_closed`.** Always, before `next`:
1. Add one line at the end of this file, at the start of the line and without quotation marks:
   "T13BS07 review ran on: fable/high" or "T13BS07 review ran on: opus/high", then the date. T13BS09's gate
   reads it.
2. On opus: add to `autobuild/FABLE_OWED.md`, at its end, with a table head above it if the last block has none:
   "| T13B | T13BS07 (review) | independent review of propose, confirm, dismiss and the workflow start over the whole track (permissions; done on Opus at high) | `git log --oneline --grep '^T13BS0'` |".
3. Take Fable out, whether or not it was used. The review entry of the finished step changes too, only
   because the plan check refuses a reviewer that is not in `models`:
   ```sh
   node -e "$E"'p.models=["haiku","sonnet","opus"];p.max_attempts=4;s.review={model:"opus",effort:"high"};fs.writeFileSync(f,JSON.stringify(p,null,2)+"\n")'
   node autobuild/ab.mjs replan
   ```
**Gap 2 was missed** and T13BS08 is already issued: with `max_attempts` 2 its attempts stay on sonnet; do not
use `retry`. Run `node autobuild/ab.mjs pause "fable out"`, let the step finish through its gate, do 1 to 3,
then `node autobuild/ab.mjs resume` and `next`.

**Code changed after that review** (a rescue of T13BS09, or a repair after the merge of `main` at closing) in
propose, confirm, `checkWrite` or the workflow start: an agent that did not see the change reviews it, on Fable
at high when the usage is under 0.70, else on opus with its commits added to the owed line. Then add here, at
the start of a line, "T13B code reviewed again up to: " and the commit. T13BS09's gate refuses product code
that is newer than the last such commit.

## Critic A, architecture and completeness

| Finding | Done |
| --- | --- |
| 1 MUST a proposal of a withheld answer can be confirmed | Applied, one rule for propose, show and confirm. T13BS03A checks the answer's grounds at confirm (`answer_withheld`). Over 200 records they cannot be checked, so T13BS02B refuses a create or update from then on and lets no later read overflow an answer that holds one: no card is shown that can never be confirmed. A workflow start holds only ids its start path checks again, so it stays allowed. DECISIONS line in T13BS02B |
| 2 MUST begin does not check the conversation under the lock | Applied in T13BS03A: conversation, then proposal, locked; no row means nothing is performed; both races tested |
| 3 MUST `failed` although carried out | Applied: `isBegun` covers `failed`; crash test; workflows in T13BS04B |
| 4 MUST no confirm row in the audit when the conversation is removed | Applied: finish writes the audit row in any case |
| 5 MUST values of a confirmed record without a re-check | Applied in T13BS02C: `getMany`, one call per type |
| 6 SHOULD the answer after closure tells new ids | Applied, also for an already confirmed one: only `state: 'confirmed'`. Settling never performs |
| 7 SHOULD the proof is swept after 14 days | Applied more simply: `carriedOut` reads `tenant.record_versions` only; no function in `@erp/db` |
| 8 SHOULD cut text overwrites a long one | Applied in T13BS02B (`cut_value`), also when text was added around the cut |
| 9 SHOULD the same proposal twice | Applied in T13BS02B |
| 10 SHOULD a begun proposal cannot be recognised | Applied: `begun` in the part, named in the deferred card's row |
| 11 SHOULD the dry form skips the month's limit | Applied: `monthRunsUsedUp` (T13BS04A), asked when a workflow is proposed |
| 12 SHOULD Q13.77 has no test | Applied in T13BS02C and T13BS03A, and in `covers` |
| 13 SHOULD the link between the two audit rows | Applied: `version` in the detail; the test matches by record id and version |
| 14 SHOULD tied to a conversation | Applied: `scopeOf`, `isBegun`, `carriedOut`, `proposalHeld`, `beginProposal`, `finishProposal`; T13BS10 names them for TAS1 |

## Critic B, step design

| Finding | Done |
| --- | --- |
| 1 MUST the delete case can never pass | Applied in T13BS06 |
| 2 MUST the example `S099:kpi:k1` | Applied in T13BS08 and its check: no `kpi:` suite may be lowered |
| 3 MUST the measurement is not checked | Applied: a fresh passing run of each lowered suite is required |
| 4 MUST verify under 1,800 s in the acceptance step | Applied as T13DS10a: vacuum, three phases, two shards of 1,000 s; the full `pnpm verify` at closing |
| 5 MUST the moment for reading the usage does not exist | Applied: the gaps above |
| 6 SHOULD T13BS03 too big | Applied: T13BS03A (functions) and T13BS03B (procedures, isolation) |
| 7 SHOULD `kpi:k1` near its 240 s | Applied: no further `ai.converse` call in the world; the gate of T13BS03B runs K1 under 240 s |
| 8 SHOULD codes and texts of the asker | Applied in T13BS05: the full table |
| 9 SHOULD six tools, not four | Applied |
| 10 SHOULD checks the brief does not name | Applied (K1 left T13BS04A; T13BS08 names the check phase) |

## Critic C, model, effort, cost

| Finding | Done |
| --- | --- |
| 1, 2 MUST the Fable moment and its place | Applied: this file; the reports of T13BS06 and T13BS07 point here; T13BS09 checks the line and the owed row |
| 3 MUST Fable reachable through the ladder | Applied: `fable` only between the gaps, with `max_attempts` 2 there. Rejected in part: a sonnet step's second attempt stays on sonnet at high, because the ladder is in `ab.mjs`, which a track may not change |
| 4 MUST, 5 SHOULD T13BS02A and T13BS04A | Applied: opus at high |
| 6 MUST verify time in T13BS09 | Applied, see B4 |
| 7 SHOULD a failed long suite repeats the gate | Applied: a second attempt reports BLOCKED; cheap checks first |
| 8 SHOULD the reviewer's verify | Applied: only when the review changed code, and then the gate asks for its line |
| 9, 10 SHOULD repeated KPI runs | Applied: K1, K2 and K4 only in the gates (T13BS03B runs K1 once to measure it); K1 dropped from T13BS04A for the isolation test of the workflows |
| 11 SHOULD Fable's reading | Applied in T13BS07: the track's commits by `--grep`, sources by name, tests by title, no verify without a change |
| 12 SHOULD code changed after the review | Applied: check in T13BS09 and the section above |
| 13, 14 SHOULD large documents and reports | Applied: `cat >>` for DECISIONS, line numbers, an `awk` over the reports' open points |

## Lines the session adds


"--only check" (103 s, one core) runs beside the step's own tests in the gates of T13BS02A to T13BS07, since
the gate of T13BS01 took 700 to 860 s one after another. Both must exit 0; no check left out, no limit changed. The
KPI runs stay alone, because they measure time.

T13BS07 review ran on: fable/high, 23 December 2026
