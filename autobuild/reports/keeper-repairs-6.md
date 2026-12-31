# Keeper's repairs 6: every job that asks a model asks the monthly AI quota first

Order 443 point 1 (chain E, read, not run) and 458 point 3. Branch `claude/keeper-repairs-6-c`, from
main `b069e2035`.

## 1. Every place that calls a model (main at `b069e2035`)

Found from the adapter outwards: `packages/server/src/adapters/model.ts` is the only file of the
product that calls the AI SDK's `generateText`; it exports three ways in (`askModel`, `askText`,
`runModelSteps`). Every caller of the three, followed to the procedure or job that starts it:

| Path | Who pays | Daily allowance | Month's quota `ai.tokens_month` asked before the call | `ai_tokens` written after | Refused by the month today |
| --- | --- | --- | --- | --- | --- |
| `ai.ask`, `ai.converse` (`procedures/ai.ts`, `ai/loop.ts`) | tenant | yes | **yes**, once a request (`authorizeProcedure`, `meta.quota`) | yes, with the request's usage | `402 QUOTA_EXCEEDED`, the text of `limits` |
| `aiBuilder.propose` (`procedures/ai-builder.ts`, `ai/builder-help.ts`) | tenant | yes | **yes**, the same place | yes | the same |
| Intake's column mapping (`intake/ai-map.ts`; no caller in production yet) | tenant | yes | **yes**, itself (`admit`) | yes | no call; the list comes back open, the rules' plan stands |
| Workflow step `ai` (`workflows/steps/ai.ts`) | tenant | yes, `ai_daily_limit` | **NO** | yes | nothing stops it |
| Inbox reply (`inbox.reply` -> `decideTurn` -> `inbox/ai/model.ts`) | tenant | yes, turn `limit`, one notice a day | **NO** | yes | nothing stops it |
| Knowledge extraction (`knowledge.extract`, `knowledge/extract.ts`) | tenant | yes, page `knowledge_ai_limit` | **NO** | yes | nothing stops it |
| Staff: template proposals (`server-admin/procedures/templates-ai.ts`) | the platform | 200 a day per staff member | no tenant to ask | no tenant usage | does not apply |
| Staff: trade playbooks (`server-admin/playbooks/generate.ts`) | the platform | no tenant | no tenant to ask | no tenant usage | does not apply |
| Evaluations (`packages/ai-evals`, `pnpm ai:eval`) | the platform, by hand | none | no tenant to ask | none | does not apply |

No model is called by: knowledge search and look-up (full text, no embeddings), the inbox's lead
data (`inbox.leads` is a name with no caller), documents, print, advertising (no such code in main).

The three job paths also never tell the process what they wrote (`noteLocalUsage`), as the request
path and `ai-map.ts` do, so a worker would see its own spending up to 60 seconds late.

**The quota stops nobody until limits are enforced.** `quotaRefusal` refuses only where the tenant's
`limits.enforce` is 1 or the deployment sets `LIMITS_ENFORCE=1`; else it counts
`over.ai.tokens_month` (design part 6, 2.10). A tenant without a value for `ai.tokens_month` has no
quota.

## 2. Reproduced on main's code

Tests first, on the unchanged sources: 13 red of 85 in five files, 72 green. Red for the reason
reported: with 500 tokens spent of 500 and `limits.enforce` 1 the model was asked by the workflow
step, the inbox reply and the knowledge extraction, and usage was written.

A second fault, found by asking many jobs at once: `quotaUsageCache` (`limits/quota.ts`) let every
caller of a cold entry make its own reading, and a slower one put its older figure over the entry,
so what the process had written meanwhile was forgotten for up to 60 seconds (10 instead of 15 in
the test).

## 3. Measured before and after (alone on the machine, 4 CPUs)

| Suite | Before (main `b069e2035`) | After |
| --- | --- | --- |
| KINB9, 200 conversations, target p95 8,000 ms | 7,583 and 7,543 ms | 7,442, 7,479 and 7,402 ms, with a month's quota in force, so the reading is in the time |
| K2 `--gate` | 23,830 of 23,830, 115 s | 23,830 of 23,830, 125 s |

One more KINB9 run after the change was red before it printed its p95; the command kept no error
text. Section 5 has the later runs with their full log. K2's limit is 100 s: missed on time before and after (order 327).

## 4. The independent review and what came of it

`keeper-repairs-6.review.md`: PASS, no must, five should, eight low; 57 plants, 50 red.

| Finding | What was done |
| --- | --- |
| S1, S2: a quota reading that never ends holds the tenant and the job | repaired: one reading may take 5 s, then it fails for all who wait and the next question reads again |
| S3, S4: five plants no test caught (a3, h2, h5, n2, n3) | a test for each |
| S5: the inbox notice is thin for a stop of weeks | stands, KR6-F2; wanted before limits are enforced for such tenants |
| L1: a limit of 0 means unlimited | older than this; KR6-F3 |
| L5 | corrected in DECISIONS |
| L2, L3, L4, L6, L7, L8 | stand |

Second look by the same reviewer at `7c7b54d45`: PASS, no must, no should, three low. All five plants
that stayed green are red now. SL1 (no test saw a timer left running): a test added. SL2 (a reading
of just under 5 s leaves the AI search little time) and SL3 (a reading slower than 5 s refuses the
call): stand, SL2 as KR6-F4. The second round of neighbours had ended green after all: 355 files,
7,886 tests.

## 5. Checks on the head

- `pnpm verify` at `69a9ef007`, alone on the machine, first run: exit 0; 2,367 files and 96,820 tests
  passed, 34 files and 63 tests skipped, 3,143 s.

- `pnpm kpi:k1 --gate`, the ten local databases dropped and rebuilt first: exit 0; 0 leaks in 3,831
  cases, tenant tables 130 of 130, procedures 306 of 306, jobs 69 of 69; 325 s.
- `pnpm check` (41 checks), `pnpm typecheck`, `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`: exit 0.
- KINB9, 200 conversations, three more runs alone with the full log: one green (p95 7,415 ms, 0
  missing, 0 double), two red at line 170 (166 on main): 0 and 7 of 10 first runs of `inbox.reply`
  came back from the harness. That is before a model or the quota is asked.

- The same on main's own code (`b069e2035`), six runs alone: five green (p95 7,050 to 7,679 ms), one
  red at the same check (4 of 10). A copy of the test with a dump, on the branch: seven of eight
  green, p95 6,903 to 7,253 ms; the red batch ran 450 jobs instead of 454, the four replies never
  came out of the queue. The branch changes nothing in `packages/jobs` or `packages/db`. The branch was red more
  often in its first three runs (2 of 3) than main (1 of 6); the runs are too few to compare rates.
  KR6-F5, with what is not known.

Not run: browser suites (no screen changed), anything against a live model or the deployed service.

## 6. The merge of main (`d4c2ca2bc`, 25 December 2026)

`ads.text` (`writeAdTexts`), new on main, asked the day's allowance only. It asks `refuseAiCall` and
writes through `writeAiUsage` now. The checks on the merge, and what was not run on it, are in
`autobuild/handoff/KEEPER6/HANDOVER.md`; the third look is in the review file: PASS.
