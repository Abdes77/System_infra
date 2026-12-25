# Keeper's repairs 6: independent review

Reviewed: `git diff b069e2035..HEAD` of branch `claude/keeper-repairs-6-c` (HEAD `a63ed5402`), by a
reviewer who did not see the work. Worked in copies (`/home/user/kr6-review`, and a second copy
`/home/user/kr6-review-b` so that two plant runs could go at once); both are removed. Nothing was
repaired or committed.

## Verdict: PASS

No finding of severity "must". The three job paths (workflow step `ai`, inbox reply, knowledge
extraction) ask `ai.tokens_month` before the model, write nothing and send nothing on a refusal, do
not retry a refusal, let a tenant without a value and a tenant in observe through, and never count
another tenant's usage. The request path is still asked once. Five findings of severity "should"
and some "low" follow; none of them lets a tenant spend past the quota beyond what the design
(part 6, 2.12: measured, not reserved) says.

## Findings

### Should

S1. **A quota reading that never ends blocks the tenant in that process for good.**
`packages/server/src/limits/quota.ts` lines 163-181: the shared reading is taken out of `readings`
only when it settles. If `platform_api.usage_now` never answers (a connection that hangs; the
client sets no query time limit of its own, `packages/db/src/platform-api.ts`), every later question
of that tenant and month waits on the same promise: all three job paths, and also the request path
and every other quota that uses the process cache (`authorizeProcedure`, API keys, webhooks,
imports). Before the change each caller made its own reading, so a later one recovered. Reproduce:
`quotaUsageCache({ read })` whose first `read` never resolves and whose later ones answer; the second
and third `usageNow(T1)` stay pending, `read` is called once (my run: `["pending","pending"] reads 1`,
another tenant answered). Wanted: a time limit on the shared reading, after which it is dropped.

S2. **The job paths do not bound the quota question by the job's signal.**
`packages/server/src/ai/allowance.ts` line 43 takes no signal; `workflows/steps/ai.ts` line 65,
`inbox/ai/model.ts` line 112 and `knowledge/extract.ts` line 523 await it bare. With a hanging reading
the step's runner is still pending one second after the job's signal aborted (my run: `pending`,
`pending after abort`). The step's last attempt is saved by `withinLastAttempt` (15 s); earlier
attempts and the other two paths wait for the queue. `intake/ai-map.ts` bounds each question
(`read`). The daily counter was unbounded before too, so this is one more wait of the same kind, not
a new kind.

S3. **Nothing tests that the shared reading is per tenant.** Plant h2 (`quota.ts` line 166, key
`month` instead of `tenant|month`: a tenant that asks while another tenant's reading is under way
gets that tenant's usage) left all 184 tests green, the six of the change and three more files of
`limits`. The code is right; a later edit of the key would go unseen. This is the tenant-isolation
part of the change and should have a test (two tenants asking at once, each gets its own figure).

S4. **Nothing tests the website chats' share per tenant, nor the month on a step's last attempt,
nor double counting on the job path.** Plants that stayed green:
- h5, `inbox/ai/model.ts` line 120: the key without the tenant id (all tenants share one chat counter);
- a3, `workflows/steps/ai.ts` line 65: the question skipped when `ctx.job.lastAttempt`;
- n3, `ai/allowance.ts` line 62: the stored usage added twice to the process's reading (a tenant
  would be refused early for up to 60 seconds);
- n2, same line: usage added although the write failed (the request path has this test, the job
  path does not).

S5. **For the inbox the month's limit is silent for the customer's customers and nearly silent for
the members** (decision "Inbox", `docs/DECISIONS.md`; recorded by the author as KR6-F2 in
`autobuild/FINDINGS.md`). Read and run: a refused turn writes outcome `limit`, marks the message
handled, sends nothing; one `inbox.handoff` notice a UTC day names one conversation, and its text
(`packages/server/src/notifications/locales/en.json` line 31: "The AI stopped answering this customer.
Please reply yourself, or give the conversation back to the AI when you are done.") is not true for
a limit: nothing was handed over and there is nothing to give back. With the day's limit this
lasted hours; with the month's it can last weeks. It is not unsafe (nothing wrong is sent, nothing
is lost, the conversations stay unread in the inbox) and acts only where limits are enforced, but
it should be built before `LIMITS_ENFORCE=1` is set for tenants whose inbox answers in `auto`.

### Low

L1. `ai.tokens_month` of 0, a negative or a fraction is "no quota", so unlimited
(`quotaLimit`, `limits/quota.ts`; my run: `quotaRefusal` null for 0, -1 and 0.5 with 999,999 used and
enforce on). Older than this change and the same on the request path, but now it decides three more
paths: staff who set 0 to mean "no AI" get the opposite.

L2. On the last attempt of an extraction that a limit refuses, two changes are committed:
`knowledge_extract_failed`, then the limit's code (two audit rows `knowledge.extract.mark`, two
events `knowledge.page.extracted`; my run). The end state is right and nothing consumes the event
today.

L3. In observe mode, when the month is over and the day's allowance then refuses, the
`over.ai.tokens_month` just added to the call's counters is never written (`allowance.ts` lines
45-51; read only). The count of "would have acted" is a little low.

L4. `inbox/ai/model.ts` line 100: `runtime?.limits ?? {}`: a tenant whose runtime row cannot be read
has no quota and the default 200 requests. The job has just read the row as active, so this needs
the tenant to vanish in between. As before the change for the day's limit.

L5. `docs/DECISIONS.md` line 11223 says "at most one automation job and two interactive jobs of a
tenant at a time"; the extraction runs on `bulk` (one more), and requests of the API come on top.
The conclusion (few calls under way) stands.

L6. `docs/design/part-13.md` line 760 still names the step's outcome `quota`; the code is
`ai_monthly_limit` (recorded in DECISIONS, the design text not changed).

L7. `packages/server/test/ai/model-callers.test.ts` reads `packages/*/src` and `apps/*/src` only
(not `templates/`, `tools/`), finds a caller by the three names only, and for a job only checks
that the text `refuseAiCall(` is in the file. A new caller of `askAiStep`, `askForFacts`,
`inboxModelTurn` (which asks inside), `proposeDraftOps` or `runAsk` is not seen. The tests of
behaviour carry the weight; the static test is a reminder, not a proof.

L8. A refused inbox turn in a failing reading on the fifth attempt records `failed` and hands the
conversation over (AI paused; my run). Right (closed, nothing sent), noted because a short outage of
the platform database then pauses the AI on conversations until a member gives them back.

## Plants (each alone, in a copy; 57 plants)

Tests of the change: `workflows/ai-step.test.ts`, `knowledge/extract.test.ts`,
`inbox/ai/takeover.test.ts`, `inbox/ai/model.test.ts`, `limits/quota.test.ts`,
`ai/model-callers.test.ts` (86 tests). For plants in `quota.ts`/`mode.ts` also `limits/main-paths`,
`limits/mode`, `intake/ai-map-limits` (184); for the request path also `ai/ai`, `ai/conversations`,
`ai/ai-builder`, `ai/usage` (260). "red n" is the number of red tests.

| Plant | Caught by |
| --- | --- |
| a1 step: question removed | red 6: ai-step "used up: ai_monthly_limit…", "one token left…", "no value, or … observe…", "20 steps at once…", "limits.aiRequests used up…", model-callers |
| a2 step: only the month removed | red 4: the four month tests of ai-step |
| a3 step: not asked on the last attempt | **none** |
| b1 inbox: question removed | red 6: takeover "the AI tokens of the month used up…", "the daily AI limit notifies once…", model "used up: refused before the model…", "a turn's tokens stop the next one…", two daily tests |
| b2 inbox: only the month removed | red 4: takeover month test, three month tests of model.test |
| c1 extraction: question removed | red 2: extract "stops at the AI tokens of the month…", "stops at the daily allowance…" |
| c2 extraction: only the month removed | red 1: extract "stops at the AI tokens of the month…" |
| c3 extraction: not asked on the last attempt | red 2: extract month test, "a quota that cannot be read…" |
| d1 step: asked after the call | red 4: ai-step "used up…", "one token left…", "20 steps…", daily |
| d2 inbox: asked after the call | red 4: takeover month test, model "used up…", "a turn's tokens…", daily |
| d3 extraction: asked after the call | red 3: extract month test, daily, "a quota that cannot be read…" |
| e1 step: usage written on a refusal | red 4: ai-step "used up…", "one token left…", "20 steps…", daily |
| e2 inbox: the same | red 3: takeover month test, model "used up…", daily |
| e3 extraction: the same | red 2: extract month test, daily |
| f1 step: refusal thrown | red 3: ai-step "used up… tried once", "one token left…", "20 steps…" |
| f2 inbox: month refusal thrown | red 1: takeover "…the run is not tried again" |
| f3 extraction: month refusal thrown | red 1: extract month test |
| g1 no limit: refused (allowance) | red 40, all three paths |
| g2 no limit: refused (quota.ts) | red 11, among them quota "checkQuota resolves under the limit…", ai-step and model "no value…" |
| g3 enforce when nothing is set | red 4 |
| h1 another tenant's usage (cache entry not per tenant) | red 3: quota "a tenant's quota never reads another tenant's usage", "enforce: 402…", model "…another tenant's never do" |
| h2 another tenant's usage (shared reading not per tenant) | **none** |
| h3 another tenant's written usage added | red 1: quota "the usage cache adds what this process wrote…" |
| h5 website chats' counter not per tenant | **none** |
| i1 day and chats not counted | red 6, all three paths |
| i2 chats' own share not counted | red 1: model "used up: … no request of the day or of the chats counted" |
| i3 day not counted | red 6 |
| i4 the plan's `aiRequests` ignored | red 5 |
| j1 request path: day counted twice | red 2: ai "refuses the call past limits.aiRequests…", ai-builder "shares the daily limit with ai.ask" |
| j2 request path: month asked twice | red 1: quota "observe: the call goes through and over.records.count is in the request usage" |
| j3 request path: month not asked | red 2: ai-builder "answers 402 once the month's AI tokens…", conversations "the month quota answers 402…" |
| j4 request path: usage added twice to the reading | red 1: quota "a successful write is added; a failed one is not" |
| j5 `ai.converse` asks `refuseAiCall` as well | **none** (in enforce nothing differs but one more reading; in observe the second `over` goes to counters nobody writes) |
| k1 shared reading undone | red 2: quota "one reading for all who ask meanwhile…", "a reading that failed is not kept…" |
| l1 observe refuses (allowance) | red 2: ai-step "no value, or … observe…", model "without a value…; in observe…" |
| l2 observe refuses (quota.ts) | red 2: the same |
| m1 month asked after the day was counted | red 1: model "used up: … no request of the day or of the chats counted" |
| m2 month asked after the chats' share | red 1: the same |
| n1 job usage not added to the reading | red 4: ai-step "one token left…", "20 steps…", extract month test, model "a turn's tokens…" |
| n2 added although the write failed | **none** |
| n3 added twice | **none** |
| o1 limit off by one | red 9 |
| p1 month reported as day | red 6 |
| p2 inbox: chats' refusal reported as month | red 1: model "used up…" |
| p3 step: `own` reported as month | none; the step has no `own`, the plant changes nothing |
| q1 `limits.enforce` not passed on | red 7 |
| r1 extraction: last-attempt mark after the question again | red 1: extract "a quota that cannot be read…" |
| s1 extraction: month refusal leaves no mark | red 1: extract month test |
| t1 last month's entry served | red 1: quota "`month` restarts at a month boundary…" |
| u1 a failed reading kept | red 1: quota "a reading that failed is not kept…" |
| u2 a reading never forgotten | red 2 |
| y1 job usage written twice | red 20 |
| aa1 observe: `over` not written with the call | red 2 |
| bb1 inbox: only `aiRequests` taken from the limits | red 4 |
| dd1 chats' share of the default, not of the plan | red 1 |
| ee1 inbox: month refusal ends `silent`, no notice | red 1: takeover month test |
| ff1 month quota measured against the newest day | red 3 |

Asked plants a to l: all caught, each by a test that names the thing; j2 only by a test of another
quota (`records.count`), which is the same code line.

## The callers (point 3)

Followed from `packages/server/src/adapters/model.ts` (the only file that calls `generateText`;
`adapters/index.ts` re-exports it as `@erp/server/adapters`):

- `askModel`: `procedures/ai.ts` (`ai.ask`, `ai.converse`, through `runAsk` of `ai/loop.ts`) is a
  request, asked by `authorizeProcedure` (`middleware/rpc.ts` 323-329) and for API keys by
  `api-keys/stage.ts` 269; `QUOTA_SITES['ai.tokens_month']` holds the two and `aiBuilder.propose`.
  `knowledge/model.ts` `askForFacts`, called only by `knowledge/extract.ts` 534, after `refuseAiCall`
  523. `intake/ai-map.ts`, which asks `quotaRefusal` itself in `admit` (unchanged, no production caller).
- `askText`: `workflows/ai-step.ts` `askAiStep`, called only by `workflows/steps/ai.ts` 74, after
  `refuseAiCall` 65; the runner is called only by `jobs/workflows-step.ts` 259.
- `runModelSteps`: `inbox/ai/model.ts` 134 after `refuseAiCall` 112, called only by
  `reply/generate.ts` 461 (`decideTurn`, only from the job `inbox.reply`); `ai/builder-help.ts` 703
  (`proposeDraftOps`: the request `aiBuilder.propose`, asked by `authorizeProcedure`; and staff's
  `server-admin/procedures/templates-ai.ts`, no tenant pays); `server-admin/playbooks/generate.ts`
  (staff); `packages/ai-evals` (by hand).
- `refuseAiCall`: three callers, the three job paths. `writeAiUsage`: the same three, each in
  `finally`, never on a refusal. `InboxAiLimitError`: thrown in `inbox/ai/model.ts` 128, caught only in
  `reply/generate.ts` 472 (decision `limit`). `quotaUsageCache`/`quotaRefusal`: also the request path,
  API keys, webhooks, imports, portal, kept files; their tests are in the neighbours and green.
- New codes: `ai_monthly_limit` (`workflows/codes.ts`, text in en.json, a test holds each code to a
  text); `knowledge_ai_month_limit` (`knowledge/extract.ts`, text in en.json; no procedure shows a
  page's code, KR6-F1).

No path to a model for a tenant was found that is not asked. Not reached by a test of mine: the
staff paths and the evaluations (no tenant, read only), `inbox.leads` (a name without a caller).

## Tried to break (point 4)

- Parallel jobs: the author's test (20 at once pass, the next 20 are refused) is green and is what
  the design says. Two inbox runs at once with room for one: one reply, the others `limit`, usage
  written once. Across processes the 60 seconds hold by reading; not run with two processes.
- The turn of the month: with an injected clock, January's 500 refuse at 23:59:59, two seconds later
  the entry is read again and the tenant passes; a late write dated January is not counted in
  February; a reading under way over the turn answers each asker for its own month (2 readings).
- A reading that fails: step: four attempts thrown, the fifth ends the run `retries_exhausted`, no
  call, no usage. Inbox: thrown for the queue with no turn written; last attempt: turn `failed`,
  nothing sent, AI paused. Extraction: the author's test. All closed.
- A reading that never ends: findings S1 and S2.
- A limit changed while refused: raised by one token, the next step passes at once and its own
  tokens stop the one after (limits are read per job; the runtime reader keeps them 30 s).
- The last attempt: extraction and inbox as above; the step's month question on a last attempt has
  no test (plant a3).
- A page superseded while the quota is read (also on the last attempt): the run ends quietly, the
  newer page keeps its hash and has no error code.
- Draft mode: month used up, no draft, nothing queued, turn `limit`.
- Website chat's share: a month refusal uses neither the chats' share nor a request of the day (the
  author's test; plants m1, m2, i2, dd1 red). Per tenant: not tested (h5).
- Real limits, not injected ones: an override row in `platform.tenant_overrides`
  (`ai.tokens_month`, `limits.enforce`) read by the real `runtimeReader()` stops the step
  (`ai_monthly_limit`), the inbox turn (`limit`) and the extraction (`knowledge_ai_month_limit`).
- Lost, sent or written twice: nothing lost or sent. Written twice only L2. After the 60 seconds a
  write that ends while the entry is read again is forgotten until the next reading (my run: 10
  instead of 15), as DECISIONS says is still open.

## The decisions and the texts (point 5)

No decision is wrong or unsafe for a customer. Month first, then the chats' share, then the day:
right, and tested. `intake/ai-map.ts` left alone: right. `ai_monthly_limit` in place of the design's
`quota`: fine, recorded. The step fails and does not wait for the month's end: right. The
extraction's mark before the question on the last attempt: right, tested (plant r1 red). "Measured,
not reserved": true to design 2.12 and said plainly; the sentence on the queues is incomplete (L5).
The inbox decision is the weakest (S5). The texts in en.json are true and plain:
`ai_monthly_limit` "The workspace used all the AI its plan allows this month.",
`knowledge_ai_month_limit` "The workspace has used this month's AI allowance.", and
`knowledge_ai_limit` now rightly says "today's". ARCHITECTURE, HOWTO and RUNBOOK say what the code
does. The report's "13 red of 85 on main's code" holds: with main's sources under today's tests 14
of 86 are red (the fourteenth is the caller list added later), 72 green.

## Proved by running

- The six test files of the change: 86 of 86 green.
- Neighbours, 177 files, 4,618 green, 2 skipped: `packages/server/test/{ai,limits,inbox/ai,knowledge,
  workflows,intake,usage-sweep,notifications,adapters}`, `i18n.test.ts`, `packages/i18n`.
- Second round of neighbours (isolation, isolation-jobs, inbox, jobs, request-path, billing, api-keys,
  webhooks, `packages/server-admin`, `packages/api-contract`): 355 files, 7,886 green, 9 skipped (it had ended before the cut-off).
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each.
- 57 plants, each alone; the table above.
- Main's sources under the new tests: 14 red, 72 green.
- 17 tests of my own (not kept): the items of "Tried to break" except where marked read.

## Only read

- KINB9 and K2 figures of the author's report (not measured again).
- Two processes (API and worker) each with their own 60-second reading.
- The staff paths, the evaluations, `intake/ai-map.ts` (its own tests ran green; no change there).
- `pnpm verify` as a whole, `pnpm test:e2e`, the contract suite with `ERP_CONTRACT=1`: not run.
- ar-XB.json (the pseudo-locale; the checks and the i18n tests pass).
- L3, L4, L7.

## Commands

| Command (in the copy) | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | done |
| `npx vitest run` the six files | 6 files, 86 passed |
| `npx vitest run packages/server/test/ai … packages/i18n … i18n.test.ts` | 177 files, 4,618 passed, 2 skipped, exit 0 |
| `python3 plants.py` (per plant: edit, `npx vitest run <files> --reporter=json`, `git checkout -- .`) | 57 runs; 50 red, 7 green (a3, h2, h5, j5, n2, n3, p3) |
| `git checkout b069e2035 -- packages/server/src packages/i18n` then the six files, then back | 14 failed, 72 passed |
| `npx vitest run` my four files `-t zzreview --silent=false` | 17 passed |
| `pnpm typecheck` / `pnpm lint` / `pnpm check` | exit 0 / exit 0 (92 warnings, 45 infos) / `check ok`, 41 checks |
| `npx vitest run` isolation, isolation-jobs, inbox, jobs, request-path, billing, api-keys, webhooks, `packages/server-admin`, `packages/api-contract` (at `a63ed5402`) | 355 files passed, 3 skipped; 7,886 tests passed, 9 skipped; exit 0 (it had ended before the cut-off; line corrected by the reviewer at the second look) |

## Second look (commit `7c7b54d45`, `git diff a63ed5402..7c7b54d45`)

### Verdict: PASS

The repair of S1 to S4 holds. One reading may take `QUOTA_READ_LIMIT_MS` (5 s); then it fails for
all who wait, the next question reads again, and a late answer is thrown away. Each of the five
plants that stayed green before is now red. No new "must" or "should"; three "low".

### Plants (each alone; only the file named was run)

| Plant | Caught by |
| --- | --- |
| a3 step: not asked on the last attempt | ai-step "used up: refused on the last attempt as on any other" |
| h2 shared reading not per tenant | quota "two tenants who ask at once each get their own figure" |
| h5 website chats' counter not per tenant | model "the website chats' share is each tenant's own" (and "used up: refused before the model…") |
| n2 usage added although the write failed | model "room for two turns lets two through: a turn counts once, and not when its write failed" |
| n3 usage added twice | the same test |
| z1 the time limit removed (`withinLimit` answers the reading alone) | quota "a reading that never ends fails for who waits, and the next one asks again" |
| z2 the late answer written over the newer entry | the same test |
| z4 a reading that passed its limit stays in `readings` | the same test |
| z3 the timer left running (no `clearTimeout`) | **none** |

### Findings

Low only.

SL1. Nothing notices a timer left running (plant z3, `packages/server/src/limits/quota.ts`,
`withinLimit`). The harm would be small: one timer of at most 5 s per reading, whose rejection is
handled by the race; a process that shuts down would wait up to 5 s for it.

SL2. 5 s fits the callers, but two edges are thin (read, not run):
- a request: the function is stopped at 30 s and `ai.converse` gives its loop 24 s from the start
  of the handler (`CONVERSE_TIME_MS`, `procedures/ai.ts`); the quota is asked before the handler, so a
  reading that answers just under 5 s leaves 1 s, not 6, for the last tool call and the write;
- the step's last attempt: the job stops waiting for the runner after 15 s
  (`LAST_ATTEMPT_RUNNER_MS`), and the model call gets its own 15 s only after the question, so a
  slow reading lets the call run up to 5 s after the run was recorded `retries_exhausted` (its
  usage is still written). The daily counter before the call could do the same before this change.
The inbox turn's 15 s budget starts before the question and includes it. The extraction waits at
most 5 s, then 14 s for the call.

SL3. A reading slower than 5 s that would have answered is refused too: while the platform
database is that slow, no job of the tenant asks a model (closed; each is tried again by its
queue), and each new question starts a new query while the old one may still run at the server.
Right for a quota; said here so that nobody reads the limit as free.

S2 of the first look is answered by the limit, not by the job's signal: the question still takes no
signal, but it now ends within 5 s. S5 stands (KR6-F2), L1 is KR6-F3, L5 is corrected in DECISIONS.

### Proved by running

- The nine plants above, at `7c7b54d45`.
- My probe of S1 again, with a limit of 100 ms: the first question fails after 102 ms ("quota:
  reading the usage took too long"), the second is answered by a second reading (2 readings).
- My probe of S2 again, with a limit of 300 ms and a reading that never ends: the step's runner on
  the last attempt throws after 302 ms, no model call, no usage.
- A read that rejects after its limit, and a question nobody waits for: no `unhandledRejection`
  (0 seen); after a quick reading no timer is left.

### Only read

- That `Promise.race` handles the late rejection (the probe agrees).
- The time limits of SL2 and the queue's own limits; no run with a real slow database.
- The new tests' texts, the changed lines of DECISIONS, FINDINGS (KR6-F2, KR6-F3) and of the
  author's report.
- The second round of neighbours was not run again (`pnpm verify` runs it). It had in fact ended
  green at `a63ed5402` before the cut-off; the line in "Commands" above is corrected.

### Commands

| Command (in the copy, at `7c7b54d45`) | Result |
| --- | --- |
| `python3 plants.py` a3 h2 h5 n2 n3 z1 z2 z3 z4, one vitest process at a time, one test file each | 8 red, 1 green (z3); 2 min 8 s in all |
| `npx vitest run` my two probe files `-t zzreview --silent=false` | 3 passed, 14 s |
| `git worktree remove --force` of both copies | done |

## Third look (merge `494f6dda4`, commit `a9e41bed5`)

### Verdict: PASS

The merge lost no line of either side, the one thing main brought that clashed with the quota repair (a new caller of a model, the texts of an ad) is repaired in `a9e41bed5`, and the new timer test catches plant z3. No must, no should, two low.

### The merge (point 1)

- `autobuild/FINDINGS.md`: the branch added 5 lines and main 45 since the common base `b069e2035`; all 50 are in the merge, word for word. Neither side removed a line. No conflict marker is left.
- `docs/DECISIONS.md`: the branch added 13 lines and main 926; all 939 are in the merge. Neither side removed a line. No conflict marker is left.
- Clash in meaning: main brought `packages/server/src/ai/ads-text/` (`writeAdTexts`), a caller of the model adapter that counted only the day's requests. `a9e41bed5` makes it ask `refuseAiCall`.
- At `a9e41bed5` the callers of `askModel`, `askText` and `runModelSteps` outside the adapter are the ones `model-callers.test.ts` lists. The only uses of `countDaily`, `countDailyKey` and `writeUsage` outside `ai/allowance.ts` are the request path (`procedures/ai.ts`, `procedures/ai-builder.ts`, `middleware/usage.ts`), `intake/ai-map.ts` with its own question, and staff's own counter (`templates-ai.ts`).
- Main changed none of these files: `limits/quota.ts`, `ai/allowance.ts`, `middleware/rpc.ts`, the three job paths, `en.json`.

### `writeAdTexts` (point 2)

- Order: the checks of the brief, the feature `advertising.text`, the billing stage, then `refuseAiCall` (month, then day), then the call. A refusal by the brief, the feature or billing asks no quota and counts no request. Right.
- Time limits: `at` is taken before the question and the call must end by `at + ADS_TEXT_TOTAL_MS` (17 s). The question's wait of at most 5 s is therefore inside the 17 s, and at least 12 s are left for the call.
- Usage on a refusal: none written, no request of the day counted (the new test; plant A2 red).
- Observe: the texts are written and `over.ai.tokens_month` is written with the call's usage (the new test).
- The new test, "says allowance once the AI tokens of the month are used up, and counts nothing", is good. It proves that the first call's own tokens stop the next one with one reading only, that two refusals ask no model and write no usage, that two requests a day suffice for the two calls let through, and that observe lets the call through.

### Plants (each alone; only `write.test.ts` and `model-callers.test.ts`, 77 tests, or `quota.test.ts` for z3)

| Plant | Caught by |
| --- | --- |
| A1 the month not asked (the day still is) | write "says allowance once the AI tokens of the month are used up, and counts nothing" |
| A2 usage written on a refusal | the same test, and write "counts one request for a call with repairs, and says allowance once it is used up" |
| A3 the month's refusal thrown (the job would be tried again) | write "says allowance once the AI tokens of the month are used up, and counts nothing" |
| A4 the usage written but not added to the process's reading | the same test, and write "the usage that cannot be written fails nothing and logs no word of the brief" |
| A5 the question's answer ignored | the same test, and write "counts one request for a call with repairs…" |
| z3 the timer of the reading left running (point 3) | quota "a reading that answered in time leaves no timer behind" |

In A5 the text `refuseAiCall(` stays in the file, so `model-callers.test.ts` stays green; the behaviour test is what catches it.

### Findings

Low only.

TL1. `writeAdTexts` answers `allowance` for the day and the month alike (`packages/server/src/ai/ads-text/index.ts`, `refusedAs('allowance')`), as the inbox turn does. Whoever shows it cannot say "tomorrow" or "next month".

TL2. A quota reading that fails or passes its 5 s is thrown from `writeAdTexts` as a plain error. The function's comment names only `ModelUnavailableError('provider')` as what it throws for the job to be tried again. It is closed (no model call, no usage). A caller that tells the two apart would have to know. No file under `packages/*/src` calls `writeAdTexts` yet, so no job was there to follow.

### Proved by running

- The six plants above, at `a9e41bed5`, one vitest process at a time, single files only.
- The line count of the merge: every line either parent added to the two conflicted files since `b069e2035` is in `494f6dda4`.
- With plants A1 to A5 in place only the tests named turned red; the rest of the two files, `model-callers.test.ts` included, stayed green.

### Only read

- The order and the time limits of `writeAdTexts`, TL1 and TL2.
- That main changed none of the quota's files (by the names of the changed files, not by a test).
- Not run: any suite, `pnpm verify`, the other tests of `ads-text` beyond `write.test.ts`.
