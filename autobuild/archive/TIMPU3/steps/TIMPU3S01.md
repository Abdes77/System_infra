# TIMPU3S01 · Pictures in the adapter

## Outcome

`askModel` can send up to four JPEG or PNG pictures with a user message, on both routes and on the stand-in. No byte of a picture reaches a log, an error or a test listener, and every request without pictures is, byte for byte, the request of today. (Q40.450)

## Read

- docs/design/part-40-documents.md section 4, "What the adapter gains (TIMPU3)"
- packages/server/src/adapters/model.ts, whole; packages/server/src/adapters/index.ts
- packages/server/test/ai/model.test.ts (how `fetch` is stubbed), packages/server/test/ai/model-callers.test.ts (the callers), packages/server/test/intake/documents/request-body.test.ts (the body on both routes)
- packages/server/src/intake/documents/extract.ts, `isAboutAccount` and `outcomeOf` (what they read of an `APICallError`)
- the AI SDK's own types for the file part of a user message: `node_modules/.pnpm/ai@7*/node_modules/ai/dist/index.d.ts` (`FilePart`)

## Reused, not written (say so in the report under `Reused:`)

- The AI SDK's file part (`type: 'file'`; its `image` part is deprecated) and its Anthropic and Bedrock providers.
- `image-dimensions` (already a dependency of packages/server, used in src/procedures/builder.ts): size and kind of a picture from its header, no decoding. No new dependency, no canvas.

## Owns

- packages/server/src/adapters/model-files.ts (new), packages/server/src/adapters/model.ts, packages/server/src/adapters/index.ts (only if it already gives out the other message types)
- packages/server/test/ai/model-files.test.ts (new), packages/server/test/ai/model-unchanged.test.ts (new) and packages/server/test/ai/fixtures/model-unchanged.json (new); docs/DECISIONS.md

## Do not change

- Every existing test and fixture under packages/server/test/ai: they pass unchanged (the folder `fixtures` gets one new file, its six are not touched). `promptText`, `runModelSteps`, `scriptedStep` and `standInModel` stay as they are.
- packages/server/src/intake, packages/server/test/intake, packages/server/test/ai-eval, packages/intake-docs, package.json files, pnpm-lock.yaml.

## Do this first: the proof of "as before"

Before `model.ts` is touched, write `model-unchanged.test.ts` and record its fixture **from the old code**. It stubs `fetch`, sends the messages below, and compares the body of the request (the string) with the fixture; on the stand-in it compares the whole `ModelTurn`. Cases, each on the default and the eu route: one user message; user, assistant with tool calls, tool results, user; a structured `output` with `tools: {}` (use `pieceSchema` of src/intake/documents/answer.ts and a real `buildExtractRequest`); a forced tool; `askText`; empty content; content with characters outside ASCII. The fixture is written only when `RECORD_MODEL_FIXTURE=1` is set. The report says `Recorded from: <commit>`. The test and the fixture import nothing that is new in this step (types of the new form are written in the test), so that they run on the old code too. **The reviewer proves it once** (14 s, tried on 29 December 2026; nothing else may run tests meanwhile) and says so:

```sh
w=$(mktemp -d) && git worktree add --detach $w 4117a99956 && cp packages/server/test/ai/model-unchanged.test.ts $w/packages/server/test/ai/ && cp packages/server/test/ai/fixtures/model-unchanged.json $w/packages/server/test/ai/fixtures/ && (cd $w && pnpm install --frozen-lockfile --prefer-offline && pnpm exec vitest run packages/server/test/ai/model-unchanged.test.ts); git worktree remove --force $w
```

## Interfaces

`model-files.ts`:

```ts
export interface ModelFile { mediaType: 'image/jpeg' | 'image/png'; bytes: Uint8Array }
export const MAX_FILES = 4;                 // in one message
export const MAX_FILE_BYTES = 3_750_000;    // 5 MB as base64, the limit of the EU route
/** ceil(width / 28) * ceil(height / 28) */
export function pictureTokens(size: { width: number; height: number }): number;
/** Throws a plain Error (a programming error) naming the rule and numbers, never bytes. */
export function checkFiles(files: readonly ModelFile[]): void;
/** Tokens of a file from its header. */
export function fileTokens(file: ModelFile): number;
/** The provider's words without anything it may have repeated of the request. */
export function cleanMessage(message: string): string;
```

`model.ts`: `ModelMessage`'s user form becomes `{ role: 'user'; content: string; files?: readonly ModelFile[] }`. Types and functions of this file are given out again from `model.ts` where callers need them (`ModelFile`).

## Behaviour

- **Order**: with files, the user content is the file parts in their order, then one text part. Without files (absent or an empty list) the content is the plain string of today. An empty `content` with files sends the files alone.
- **Refused before any call**, on the stand-in too, in `runTurn` before the first ask: more than 4 files in one message; no bytes; more than `MAX_FILE_BYTES`; a media type that is neither of the two; bytes whose header is not of the stated type or has no size. A plain `Error`, not `ModelUnavailableError`, and not retried.
- **The two routes** send the same picture: test the body of both (base64 in the provider's image block, media type, order).
- **Stand-in**: a message without files counts exactly as today. One with files counts `estimateTokens(JSON.stringify(<the message without files>))` plus `fileTokens` of each. Fixtures match on the text as today.
- **The checks and `mockTurn` stay synchronous up to the answer**: the evaluation sets its fixture and calls `askModel` in the same tick for turns side by side.
- **Errors**: for an input with files, **the whole of `sdkTurn`** stands in one try/catch, also what comes after today's own (`usageOf(result.usage)`, `result.output` and the getters read there, which throw outside the catch today). What it throws is cleaned before anybody sees it, so that `spentBefore` of `runTurn` keys the cleaned error:
  - `APICallError` (also the one that `providerFailure` takes out of a `RetryError`): a new `APICallError` with the same `statusCode` and `isRetryable`, the cleaned message, `data` reduced to `{ error: { type } }` when `type` is a string of at most 60 letters and `_`; `url: ''`, `requestBodyValues: {}`, no response body, headers or `cause`.
  - **The cleaned message** (`cleanMessage`, a pure function of model-files.ts), because a provider echoes parts of a request: first every run of 24 or more characters of `A-Z a-z 0-9 + / _ - =` becomes `[data]`; then it is cut at the first `"`, `'` before a word, `` ` ``, `<` or line break (as `isAboutAccount` cuts), then at 500 characters. If the original matches `TOO_LARGE` and the cut one no longer does, the matched words of the sentence are put behind it. So `requestRefusal`, `outcomeOf` and `isAboutAccount` give the same answers as for the original: test it for 400 too long (also with a quote before the sentence), 400 credit balance, 401, 413, 422.
  - `ModelUnavailableError`, `NoObjectGeneratedError` and `NoOutputGeneratedError`: as today, but without a `cause` that holds the request. Look at what the installed SDK really puts on them; do not guess.
  - an error named `TimeoutError` or `AbortError`: a new error of the same name without a `cause`.
  - anything else: `Error('model: a request with files failed (<name of the error>)')`.
  An input without files keeps every error as it is today (test 'keeps a refused request (400) and a programming error as they are').
- **Listener**: `setModelTurnListenerForTests` gets the input with every `bytes` replaced by an empty `Uint8Array`; without files it gets the very same object as today.
- The caller's arrays are neither changed nor kept: after the turn nothing of the adapter refers to the bytes.

## Tests

- `model-files.test.ts`, titles starting: `files:` (at least 8: order, both routes, png and jpeg, several messages, empty list, empty content), `refused:` (at least 6, each also asserting that no request was made, on the stand-in and live), `counts:` (at least 3: 1344 x 896 gives 1,536; the size of the bytes does not matter; no files as before), `leak:` (at least 10, among them on **each** route a 400 whose body repeats the picture's base64 inside its message, in quotes, without quotes and broken by line breaks, and an error thrown while `result.output` is read). A `leak:` test uses a small picture with a marker in its bytes and looks for the marker, and for a piece of its base64, in: the error walked to its end (own and hidden properties, `cause`, `errors`, `util.inspect` with `showHidden`, `JSON.stringify`), the console, the listener, a rejection of the fallback ask, a `RetryError` that ends too large.
- `model-unchanged.test.ts`, titles starting `unchanged:` (at least 14).
- Small pictures: made by hand as bytes, or `packages/intake-docs/documents/files/photo-01.png` and `photo-03.jpg` read from disk.

## Working on this machine

- **A session may be cut off.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests.
- `pg_ctlcluster 16 main start && pnpm db:setup` once before any test.
- **Slow commands finish sooner, without running less.** `pnpm typecheck`, `pnpm lint` and `pnpm check` at the same time take 77 s, in turn 142 s: one call, a log and an exit code each. Never two `vitest` runs at once, nor one beside a KPI, an evaluation or a full verify: they share one database. One `vitest` run beside **one** lane that does typecheck, lint and check in turn is fine; `pnpm verify` does the same. While you work, run only the files you touch. A script you write to check or measure something ends in about a minute, unless a reliable answer needs longer.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU3S01').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes up to 50 minutes and the gate does not run it:
  `mkdir -p .tmp; nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpu3s01-verify.log 2>&1 & echo $! > .tmp/timpu3s01-verify.pid`
  and then **one** background command that waits (`run_in_background`, time limit 2 hours): `until tail -n 1 .tmp/timpu3s01-verify.log | grep -q "^exit " || ! kill -0 "$(cat .tmp/timpu3s01-verify.pid)" 2>/dev/null; do sleep 10; done; tail -n 1 .tmp/timpu3s01-verify.log`. If the last line is no `exit <code>`, the run was cut off: say so under `Verify notes:` and start it again. Change nothing meanwhile. Not again when that log ends with `exit 0` and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- **A test with a time limit that fails** is run once more alone: if it passes, its figure goes into the report under `Time notes:`; if it fails alone, the code is too slow. The defaults are 5 s a test and 10 s a hook; no test of this track sets another.
- A line of an existing test that you change or remove is named under `Tests corrected:` with the path of its file and the reason; else the line reads `Tests corrected: none`.
- Under `autobuild/` write only `autobuild/reports/TIMPU3S01.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 5 MB: never open it whole), under `## Final build, track TIMPU3` (add the heading if it is not the last one), one line each, starting `- TIMPU3S01:`.
- No live model call, no key, no server started, nothing pushed, no commit.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.

## Done when

- every check of this step passes, and `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- the report has `Interface:` (the exported names as built), `Reused:`, `Recorded from:`, `Errors kept:` (what a cleaned error still has) and `Risk:`

## Out of scope

- Pictures in `askText`, `runModelSteps`, the chat or workflows; PDFs or any other file; anything of src/intake; docs other than DECISIONS.
