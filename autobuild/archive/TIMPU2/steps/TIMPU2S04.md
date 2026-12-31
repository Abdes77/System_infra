# TIMPU2S04 · Reading and going on

## Outcome

`readPieces` reads what is left of a document in short runs that can stop after any piece and go on later, never pays twice for a finished piece, never passes the time, tokens or turns the customer agreed to, and never lets a word of the document into an error or a log. (Q40.435, Q40.437)

## Read

- the five files of packages/server/src/intake/documents, whole; reports: `grep -A40 '^\(#* *\)\?Interface:' autobuild/reports/TIMPU2S02a.md autobuild/reports/TIMPU2S03.md autobuild/reports/TIMPU2S05.md`
- packages/server/src/adapters/model.ts lines 95 to 260 (input, turn, `ModelUnavailableError`, fixtures) and 486 to 600 and 745 to 800 (which errors come out how)
- packages/server/src/knowledge/extract.ts lines 1 to 110 and, by `grep -n "bounded\|finally\|writeUsage"`, the call itself (the pattern); packages/server/src/workflows/ai-step.ts lines 60 to 77 (`aiStepHooks`)
- packages/server/src/ai/usage.ts, usage.ts lines 1 to 60, ai-limit.ts, limits/quota.ts lines 205 to 262, middleware/stage.ts, middleware/tenant-state.ts, ai/route.ts; `textModelReady` in adapters/model.ts
- packages/server/test/ai/support.ts (`grant`), packages/server/test/ai/model.test.ts lines 180 to 260 (a stubbed `fetch`)

- autobuild/reports/TIMPU2S02a.review.md (its part "For TIMPU2S04") and autobuild/reports/TIMPU2S03.review.md. From the first, to be settled here, each with a test:
  - pass to `buildOpeningRequest` only found tables of the chosen pages;
  - the names of found columns go into the opening uncut and a found table may have 500 of them: bound what `readPieces` hands over by `LIMITS`, so that the opening cannot grow far beyond its limit;
  - `buildExtractRequest` searches all earlier lines when a header line is missing (280 ms a request at 200,000 lines): the time spent between turns must not eat the run's deadline; measure it on a long document.

## Owns

- packages/server/src/intake/documents/extract.ts; packages/server/test/intake/documents/extract.test.ts, extract-resume.test.ts, extract-errors.test.ts (new); docs/DECISIONS.md
- types.ts, pieces.ts, request.ts, answer.ts, bundle.ts, estimate.ts: small repairs a test of yours shows to be needed, each with its test and under `Deviations`

## Do not change

- `packages/intake/**` and `packages/intake-docs/**` (finished tracks: a fault there goes into the report, under `For TIMPK:` or `For TIMPU1:`), `packages/server/src/adapters/model.ts`, `tools/checks/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure, job or screen.
- A test or check is never weakened, skipped or special-cased to get a pass.
- packages/server/test/ai-eval. An existing test of another step: added cases only; if a line of it is wrong, correct it and name file, old and new line under `Tests corrected:` in your report. Your reviewer confirms each.

## Interfaces

```ts
startState(estimate: Estimate): ExtractState                 // budget = 2 × estimate.tokens
raiseBudget(state: ExtractState, tokens: number): ExtractState   // after `tokens`, when the customer agreed to that many more
readPieces(input: { state: ExtractState; pages: readonly number[]; lines: readonly DocLine[]; tables: readonly FoundTable[];
  route: AiRoute; setting: SendSetting; tenantId: string; signal?: AbortSignal; deadline: number;   // ms since 1970
  limits?: Partial<Limits> }):                               // for the evaluation's sizes; the same in every call
  Promise<{ state: ExtractState; rows: ExtractedRow[]; unused: number[]; usage: ReadUsage; ended: Ending }>
interface ReadUsage { turns: number; requests: number; input: number; output: number; tokens: number }
export const intakeExtractHooks: { ask; ready; runtime; countDaily; usage; now }   // null outside tests, as extractHooks
```

It never opens the document again and never changes its input: the state given back is a new one. It is called again with that state until `ended` is final. **First of all it keeps only `chosenLines(lines, pages, limits)`, and uses nothing else for the opening, the pieces, the context and the count of pages**: the customer agreed to those pages.
`raiseBudget` gives `budget` = `state.tokens` + 2 × `tokens`, never less than it was; not a positive whole number: a `TypeError`. `Ending`, a closed list:

| ended | when | the caller |
| --- | --- | --- |
| `done` | nothing is left | final |
| `more` | pieces are left: no time for a turn, or the signal ended the run | calls again |
| `away` | the provider is away (`ModelUnavailableError` `provider`, any error not named here) | calls again after 60 s |
| `unavailable` | no model on the route, the stand-in in production (`textModelReady` false), `ModelUnavailableError` `route`, 401, 403, 404 | stops |
| `tokens` | the next turn could pass the budget | asks the customer again, then `raiseBudget` and calls again |
| `limit` | 400 turns or 20,000 rows: the rest is in `unread` | final |
| `daily`, `quota` | the day's requests, the month's tokens (`ai.tokens_month`) | later |
| `feature_off`, `paused`, `setting_none`, `route_changed` | `intake.documents` is off; stage `restricted` or `shut`; the setting; `routeOf(features)` is not the route the customer confirmed | stops |

**Before the first turn**, in this order, each without a request leaving and with the state unchanged: setting, tenant state (missing: `feature_off`), feature, stage (`stageRefusal({ effect: 'spend' }, …)`), route, model ready, month's quota, time. The tenant's state is read by `tenantId` in every call, never taken from the caller, so switching something off stops a reading under way. The design wants the feature `intake.ai` on as well; that key is track TIMPA's and not in this branch: the header of extract.ts says that the caller must check it in every run until both are merged.

**Time.** A turn gets `min(15 s, time to deadline − 1 s)`; none starts with less than 10 s to the deadline: then nothing is sent, counted or changed. The turn is asked with `task: 'intake.extract'`, no tools, the schema as `output`, `timeoutMs`, `abortSignal`, **`maxRetries: 0`** (the SDK would ask again on its own) and **`maxOutputTokens: 4,000`** (`AI_TASK_OVERRIDES` can raise the task's own limit, and the budget counts on 4,000); a test reads the input given to `ask`. Our own timer bounds the wait too, because the stand-in honours neither. The run's signal ends all turns. No timer or listener stays behind.

**The opening** runs alone while `layout` is `null`: first on `openingLines(lines, 0)`, after a failure once more on half; if both fail, all pieces go to `unread`, never read without known columns, and `ended` is `done`. If it finds no table, the pieces that lie wholly in the lines it saw are done and their lines unused; the others are asked.

**Pieces** then go in waves of up to 4 side by side; the answers of a wave are applied in the order of the pieces, whatever came first, so the same answers always give the same tables and rows. Another wave starts when there is time. `done` holds the ids of finished pieces. What is still to ask is worked out again from `planPieces`, so the state stays small, **by lines and not by ids**: a line covered by an entry of `done` (its id names the lines), `open` or `unread` is not planned anew, so a halved piece does not come back whole beside its halves. Neighbouring entries of `unread` on one page are joined.
`over` of the plan goes into `unread` once, in the first call, with `pages_over_limit` (the number of pages) and `text_over_limit` (the number of lines).

**A failed turn** (our time limit, `stop` `max_tokens` with no whole answer, `stop` `refusal`, `NoObjectGeneratedError`, `NoOutputGeneratedError`, `{ ok: false }` of the check, `APICallError` 400, 413, 422): the piece is halved and its halves asked; one that cannot be halved is asked once more; after two failures at its smallest it is `unread` with `pieces_unread`. A turn ended by the run's signal or by a provider that is away is no failure of the piece: it stays as it was. In a wave with one of those the other answers are kept.
How the adapter ends, tried here (ai 7.1.1): a refusal is **returned**, `stop: 'refusal'`, no object, with usage; an empty answer and one cut in the middle reject with `NoObjectGeneratedError`, whose `usage` counts; empty at the output limit rejects with `NoOutputGeneratedError` without usage; a whole answer with `stop: 'max_tokens'` is good.

**Money.**
- Every turn's usage is counted by `countModelUsage` under `intake.extract` into one `UsageCounters`, written once in a `finally`, whatever happened; what was stored goes to `noteLocalUsage`. `state.tokens` gets the same number.
- **A turn without usage.** Cut off by our time limit or by the run's signal after it was sent, or `NoOutputGeneratedError`: the provider bills it, so its input (`requestTokens`) and 4,000 output are counted. `ModelUnavailableError`: its own `usage`, often 0. An `APICallError` or a failure of the network: nothing, the provider did no work. So an outage never uses up the customer's budget. One `money:` test each.
- One request of the daily allowance (`countDaily` with `limits.aiRequests` or `DEFAULT_DAILY_REQUESTS`) and one `ai_requests` per **page**: before the first turn on a page, once for the document (`pagesCounted`). The opening counts the page of its first line. Refused: no turn on that page, `daily`.
- A turn starts only when `state.tokens`, plus the worst cost (`requestTokens` and 4,000) of every turn of the wave already chosen, plus its own, is within `budget`; else the wave is smaller; none possible: `tokens`. A fallback model (`AI_FALLBACK_MODEL`) may ask a second time inside one turn, so a wave can pass the budget by that much; and when the fallback's answer does not fit the schema, the error carries only the second usage, so the first is lost (tried: 18 tokens instead of 36). Say both in the header.

**Nothing leaks.** No error of the provider, the SDK or zod is rethrown, logged or put into the state, not even as `cause`. The state holds names of tables and columns, ids and numbers, no value, no line. It is plain JSON of at most 256,000 bytes.

**Tests** by title: `reads:` at least 8, `fails:` at least 14 (every row of the failures), `ends:` at least 12 (every ending, with "no request left" where it applies), `resumes:` at least 8, `money:` at least 10, `leak:` at least 4, `limit:` at least 6, `reliable:` at least 5. Among them:
- a document of at least 30 pieces stopped after **every** single wave, the state through JSON each time, and at 50 points chosen with a fixed seed (a signal in mid-turn included): the same rows as in one go, none lost or twice, no finished piece asked again (count the requests);
- stopped after a halving, and after a join of `unread`: no line asked or given twice; going on after `tokens` and `raiseBudget`; `pages: [3]` with a marker on page 1 that is in no request, and one daily request, for page 3;
- `limit:` one below, at, above: 20,000 rows; 400 turns; the budget; 256,000 bytes of state with the longest names in a three-byte script; `deadline` 9,999, 10,000 and 10,001 ms away, in the past, `NaN`; page 51 and character 200,001 in `unread` with their notice;
- `reliable:` two readings at once of one tenant and of two (usage of each counted, no shared state); the tenant's state cannot be read (a code, nothing sent); usage cannot be written (the rows are kept); the clock jumps back;
- answers that arrive in every order of a wave give equal results; the deadline 8 s away: no turn, state deep-equal; a turn that never ends is given up in time;
- a value with `<`; an error whose message, `cause`, `text` and `requestBodyValues` hold a marker: not in the result, the state, stdout, stderr or a rejection;
- an answer that adds a column in every piece; a model that always fails: the turns end, and the tokens stay within the budget;
- on the real database: usage rows and the daily counter of two tenants reading at once are each their own. Fixtures: `setMockFixtures` is read synchronously inside `askModel`, so an `ask` hook may set the fixture just before each call.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU2S04').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes 17 to 25 minutes and the gate does not run it:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpu2s04-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpu2s04-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPU2S04.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPU2`, one line each, starting `- TIMPU2S04:`.
- **A test with a time limit that fails** is run once more alone, with nothing else running: if it passes, its figure goes into the report under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- all tests under packages/server/test/intake pass, with the counts above
- 100 calls leave no timer or listener behind (a test)
- the report has `Interface:`, `Endings:` (each with its test's title), `State size:` (bytes of the largest state built) and `Risk:`

## Out of scope

- Pictures (`bytes`, TIMPU3); jobs, storage, waiting 60 s, the confirmation (TIMPU).
