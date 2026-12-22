STATUS: DONE

# T13FS02aa · re-applies T13FS02a (the AI step's call)

The work is T13FS02a's (its report, `autobuild/reports/T13FS02a.md`, is the base of this one), re-applied
from `autobuild/failed/T13FS02a.patch` with `git apply --3way` (exit 0; all four files applied cleanly:
`packages/server/src/adapters/model.ts`, `packages/server/src/workflows/ai-step.ts`,
`packages/server/test/ai/model.test.ts`, `packages/server/test/workflows/ai-step-call.test.ts`; `--3way`
left them staged in the index, nothing was committed). The six `T13FS02a:` DECISIONS lines were already
on the branch (docs/DECISIONS.md lines 4079 to 4084), so nothing more was added there. I checked the
applied code against every item of the brief; nothing needed repair.

## Done when

1. **`pnpm verify` exits 0.** Not run, as the T13FS02aa brief says (`skip_verify`; it runs at T13FS04 and
   at the track's closing). T13FS02a's attempt 4 ran the full verify on this same code: 38554 passed, 37
   skipped, `verify: ok in 1211.2 s`, EXIT 0. The checks the gate runs instead:
   - `pnpm typecheck`: `Tasks: 33 successful, 33 total`, exit 0.
   - `pnpm lint`: `Checked 3239 files ... No fixes applied. Found 92 warnings. Found 36 infos.`, exit 0 (no errors; the warnings are in other files).
     `npx biome check` on this step's 4 files: `Checked 4 files in 21ms. No fixes applied.`
   - `pnpm check`: `check ok: layout, pins, licences, ... ai-tasks, selftest`, exit 0.
   - `pnpm test packages/server/test/workflows packages/server/test/ai packages/workflow packages/config`:
     `Test Files 98 passed (98)`, `Tests 2282 passed | 2 skipped (2284)`.

2. **`pnpm test packages/server/test/workflows/ai-step-call.test.ts packages/server/test/ai/model.test.ts`**
   ```
    Test Files  2 passed (2)
         Tests  86 passed (86)
   ```
   `ai-step-call.test.ts` covers the system text per kind (frame, every choice option listed, number
   rules, the text limit own and default); the neutralised tag variants (`</instruction>`,
   `</ INSTRUCTION >`, `<instruction x="1">`, `</Instruction\n>`, unclosed); each output rule with its
   edge (option with surrounding spaces accepted, case-different option rejected, `1,000` rejected, `-3.5`
   a number, empty text rejected, cut at `maxChars` and at 2,000, surrogate pair at the cut, `max_tokens`
   for each kind); `too_large` with no call; refusal -> `ai_declined`; 400 `APICallError` ->
   `ai_request_refused`; 429, 408, 409, 5xx, `ModelUnavailableError` (both reasons) and other errors
   propagate; `maxOutputTokens` = task limit + ceil(maxChars/2) for `text`, not passed for `choice` or
   `number`; `text` returned in both arms; the default hook goes through the adapter's `askText`.

3. **`model.test.ts`** (describe "askText's abortSignal and textModelReady (T13FS02a)"): an aborted
   `abortSignal` stops a live `askText` (stubbed fetch); an already-aborted signal reaches the request
   aborted; `textModelReady` false on the stand-in on both routes and on an unconfigured eu route, true with
   `ANTHROPIC_API_KEY` and `AI_MODEL`; with a key but no `AI_MODEL`, true only for a task naming its own model.
   Included in the 86 passing tests above.

4. **`docs/DECISIONS.md`** has one `T13FS02a:` line per choice (lines 4079 to 4084): system text and frame;
   `max_tokens` invalid for every kind; per-call output limit for `text`; input cap and `too_large`;
   `ai_request_refused` for a 4xx; `textModelReady`.

## Rule 14 (existing code)
No registry search: the model call is the adapter's `askText` (AI SDK `generateText` on main); only the
product's own prompt, frame and output rules are written here, none generic enough to search npm for.

Deviations:
- `pnpm verify` not run by this step, per the T13FS02aa brief (`skip_verify`).
- (From T13FS02a) the input cap and `maxChars` are counted in code points, as T13FS01 counts option texts;
  the text cut is by code points so it never splits a surrogate pair (recorded in DECISIONS). A number
  answer of `-0` is returned as `0` (JSON has no negative zero).

Skipped: none. No live check was needed; the live `askText` path is tested against a stubbed fetch.
