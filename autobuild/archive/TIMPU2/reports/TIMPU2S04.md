STATUS: DONE

One item is open: the full `pnpm verify`. The coordinator held it back because another one was running on this machine with the same database. Everything else holds. After a full verify that ends with `exit 0`, line 1 becomes `STATUS: DONE` and the verify line is added.

## Done when

- `pnpm verify` exits 0: **not run yet**, see above.
- All tests under packages/server/test/intake pass, with the counts asked for: `pnpm exec vitest run packages/server/test/intake/` gives 12 files, 300 tests passed. By title: `reads:` 13 (8 asked), `fails:` 22 (14), `ends:` 17 (12), `resumes:` 10 (8), `money:` 16 (10), `leak:` 6 (4), `limit:` 37, of them 11 new (19 in the plan's check), `reliable:` 10 (5). The step's first plan check prints `300 tests passed`.
- 100 calls leave no timer or listener behind: `leak: 100 calls leave no timer and no listener behind`.
- The report has its four headings.

Also run, each exit 0: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and the plan checks on types of the tests, on lines removed from tests, on imports of `@erp/intake-docs`, on extract.ts and on docs/DECISIONS.md.

## Interface:

`packages/server/src/intake/documents/extract.ts`

```ts
startState(estimate: Estimate): ExtractState
raiseBudget(state: ExtractState, tokens: number): ExtractState          // TypeError unless a positive whole number
readPieces(input: ReadInput): Promise<ReadResult>
interface ReadInput { state; pages; lines; tables; route; setting; tenantId; signal?; deadline; limits? }
interface ReadResult { state: ExtractState; rows: ExtractedRow[]; unused: number[]; usage: ReadUsage; ended: Ending }
interface ReadUsage { turns: number; requests: number; input: number; output: number; tokens: number }
type Ending = 'done' | 'more' | 'away' | 'unavailable' | 'tokens' | 'limit' | 'daily' | 'quota' | 'feature_off' | 'paused' | 'setting_none' | 'route_changed'
const intakeExtractHooks: { ask; ready; runtime; countDaily; usage; now }   // each null outside tests
```

`request.ts`: `windowFinder(lines): (piece, tables) => DocLine[] | undefined` (new). `pieces.ts`: `hasText` and `pieceOf` are now exported.

For the caller:
- `intake.ai` is not checked here (not in this branch); the caller checks it in every run. The header of extract.ts says so.
- `ReadUsage.requests` is the number of daily requests counted (pages), `turns` the turns sent.
- On the stand-in the hook `ready` must be set, else every run ends `unavailable`.

## Endings:

| ended | test in extract.test.ts |
| --- | --- |
| `done` | `ends: done when nothing is left, and done again when called once more` |
| `more` | `ends: more when the time is up between two waves, with the rows so far`; `ends: more when the signal was ended before the run, with no request`; `ends: more when the signal ends the run in mid-turn` |
| `away` | `ends: away when the provider is away, the piece as it was` |
| `unavailable` | `ends: unavailable when no model is on the route, and for the stand-in, with no request`; 401, 403, 404 in extract-errors.test.ts: `fails: status 401 stops the reading as unavailable, the piece as it was` and its two siblings |
| `tokens` | `ends: tokens when the next turn could pass the budget` |
| `limit` | `ends: limit after the most turns, the rest in unread`; rows: `limit: 20,000 rows with a piece left ends the reading, one row fewer goes on` |
| `daily` | `ends: daily when the requests of the day are used up; pages already counted go on`; `ends: daily before the first page, with no request` |
| `quota` | `ends: quota when the tokens of the month are used up, with no request` |
| `feature_off` | `ends: feature_off when intake.documents is off or the tenant is gone or closed, with no request`; `ends: feature_off in the next run when the feature is switched off under way` |
| `paused` | `ends: paused in the billing stages restricted and shut, with no request; past_due reads` |
| `setting_none` | `ends: setting_none when nothing of a document may be sent, with no request` |
| `route_changed` | `ends: route_changed when the route is not the one the customer confirmed, with no request` |

Their order: `ends: the first reason in the order of the checks is given`.

## State size:

94,040 bytes for the largest state built (UTF-8 JSON, limit 256,000): over 7,800 characters of names in a three-byte script, 500 pages of which 450 are past the limit, more than 500 entries in `unread`, line numbers of 13 digits. Nothing in the code cuts the state at 256,000 bytes: it stays under by the limits of its parts (400 turns, 8,000 characters of names, 500 pages of `@erp/intake-docs`). A document of thousands of pages would need a rule of its own.

## From the review of TIMPU2S02a

- Only found tables of the chosen pages reach the opening: `reads: only the chosen pages: ...`, `reads: the opening is told the found tables of the first 50 chosen pages only`.
- Names of found columns are bounded by `LIMITS`: `reads: 500 found columns with long names do not make the opening long`.
- Time between turns: 20 pieces at the end of 200,000 lines, with five tables whose header line is nowhere, took 290 ms for the whole run, planning included; at 280 ms a request it would be 5.6 s. `reads: the time between turns stays small on a document of 200,000 lines` (limit 4 s), and `reads: the lines handed over for a piece give the request of the whole document` (400 pieces, requests equal).

## Risk:

- **Money**: with a fallback model set, a wave can pass the budget by the second asks, and the first usage is lost when the fallback's answer does not fit the schema. Both are in the header of extract.ts; the adapter is frozen here.
- **Money**: input is our estimate (`requestTokens`), never compared with a real model. A script the estimate counts too low could pass the budget by the difference of one wave.
- **Isolation**: the tenant's state is read by id in each run through the 30-second cache, so switching the feature off takes up to 30 s to stop a reading.
- **Rows**: which tables a wave is told of depends on where a run was cut. With answers that name known tables the rows are the same (50 cuts, fixed seed); a real model may name a new table differently after a cut in mid-turn.
- **Loss**: when the process dies in mid-run its state and usage are not written, so those turns would be asked again.
- Independent review is due: this code decides on spending and on what leaves for the provider.

## Deviations:

- `test/intake/documents/extract-support.ts` is new and not under "Owns": the three test files share their document, model and hooks.
- `request.ts` got `windowFinder`, `pieces.ts` exports two helpers it had: the repair for the time between turns. Requests are unchanged; all older tests of both files pass unchanged.
- Choices where the brief is silent are lines in `docs/DECISIONS.md`. The ones to look at first: a piece that would pass 20,000 rows is left unread whole; an outage does not use up the 400 turns; a database that does not answer ends the run `away`; a closed tenant is `feature_off`; an answer that tells no usage counts at its worst.
- Before the first turn a run can end `tokens` or `daily` with what is past a limit already moved to `unread`; the endings the brief lists as "state unchanged" change nothing.

## Existing code:

No search: the reading of our own pieces, state and limits is platform-specific (rule 14). The model turn is `askModel` on the AI SDK; the counters, quota, stage and usage writer are the platform's own. Nothing was copied.

UI left out: none.

Tests corrected: none.

For TIMPK: nothing. For TIMPU1: nothing.

## Time notes:

No test with a time limit failed.

## Skipped:

No live turn: no model key was used. The failures were run through the real adapter and SDK with a stubbed `fetch`. The live runs belong to TIMPU2S06B.

Verify: exit 0

(The full `pnpm verify` was run to its end on the main tree by the orchestrator after the builder had finished; first line set to DONE on that.)
