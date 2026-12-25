# Review of TUI18S18A

The step holds: the script does the same in 14,802 bytes, and no fault was found in its code. Three gaps in the tests were found and closed. No source file was changed, so the script is byte for byte the builder's.

KW3: 14802 bytes
KW2: 7975 bytes

## Found and changed (all minor, tests only)

1. **"No `unsafe` option" was held by no test.** With `unsafe: true` or `pure_getters: true` in the second minifier every test stayed green, although the brief forbids the first. Added `chat-safe-minifier` in `tools/build/test/widget.test.ts`, which reads the options given to `minify`.
2. **Short names and the page's `Object.prototype` were judged from the sources only.** Added a conversation with the built script on a page whose `Object.prototype` answers for every one-letter name (form, message, answer, "Not sent." and "Try again", a file) in `packages/inbox-widget-chat/test/start.test.ts`. It passes with the 20 names of the step and fails when `posting`, `held` or `localId` is added to them.
3. **`peek` when the look itself throws** (`.catch(nothing)`, a line this step rewrote): a wrong answer there was caught by nothing. Added a case with a broken built-in in `packages/inbox-widget-client/test/peek.test.ts`.

No frozen contract file and no protected path was changed, by the step or by this review. No file was copied and no package added.

## Planted faults

27, one at a time, each taken out again (`git diff` shows no source file). 20 are the first round, 7 the second; the five marked * were missed at first.

- Chat: the wait's text kept from the first wait; the wait's text always the one for messages; only the first lost file told at opening; the refusal not told again at opening; any line above the field told again; a button without its type; an empty name not sent on; every field of the form sent as the name; "Try again" enabled during a wait; Enter during a composition; the browser's type used when a file is chosen. All caught.
- Client: an abort that does not settle the call; the problem of a file lost; a path kept in a file's name; the wrong problem for the size; a blank text beside a file refused; the wrong field for a start without a name; every answer to a message taken as good for the file. All caught. The failed look*: caught now.
- Build: `drop_console`; three members that may be absent shortened. All caught. `unsafe`* and `pure_getters`*: caught now.
- Not caught, and left:
  - *`poll` without its first `blocked` check. `ready` asks the same a few lines later; no difference in behaviour was found by reading its callers.
  - *A lost file told at opening only while the conversation is shown (see "Left as it is").

## Left as it is

- When a session has ended and the panel asks for the name again, a file that was not sent is still told at each opening although the list is out of sight. "Not sent." of a text did the same before this step, and the message is back in sight once the name is given. S23 may decide on both together.
- Whether a real screen reader speaks a line that is added in the same moment as the panel is shown was not tried by the builder and could not be tried here. The states told at opening worked in this way before.
- `tools/build/test/widget.test.ts` loads the chat's script as text only; its conversations are in `start.test.ts`, with the same bytes from `bundleChat()`. The brief names both files; the thing to be proven is proven.

## Ran

- `pnpm exec vitest run packages/inbox-widget-chat packages/inbox-widget-client tools/build/test/widget.test.ts` before any change: 976 passed.
- The same three paths for each of the 27 planted faults: results above.
- `start.test.ts` five times beside ten busy processes on 4 cores, because the new conversation reads a countdown in real time: 52 passed each time.
- Chromium with the built script, `default-src 'none'` and Trusted Types, at 1280 and 390 px, by a script since removed: a 429 at the form, start, message, answer, a refused `.exe`, a failed upload told in the log after closing and opening, reload with the stored session. No page error, no overflow, one session. That "Try again" brings the file to the server was not seen there (my script reloaded too early); `files.test.ts` proves it. The browser is stopped.
- `esbuild` with a `mangleCache`: the 20 names become 20 different single letters.
- The plan's checks, after the last change: the size limit and the three report lines are there; `pnpm typecheck` exit 0; `pnpm lint` exit 0; `node tools/verify.mjs --only check` ok; `pnpm test packages/inbox-widget-chat packages/inbox-widget-client tools/build/test` 29 files, 1048 passed; `pnpm build:widget` 14,802 bytes, under 14,850.
- No full `pnpm verify`, as the brief says for the reviewer. The builder's full run was before the three added tests.

## Read

- The whole diff of the step; `autobuild/RULES.md`, the brief, the builder's report, the step in `autobuild/plan.json`, `autobuild/specs/TUI18/KNOWN_FLAKY.md`
- `packages/inbox-widget-chat/src`: `mount.ts`, `talk.ts`, `attach.ts`, `form.ts`, `dom.ts`, `announce.ts`, `entry.ts`; `locales/en.json`; `test/page.ts`, and `test/start.test.ts` and `test/files.test.ts` in part
- `packages/inbox-widget-client/src`: `client.ts`, `transport.ts`, `messages.ts`, `pace.ts`; the changes of `files.ts`, `input.ts`, `index.ts`; `test/peek.test.ts` in part
- `tools/build/widget.mjs`, `tools/build/test/widget.test.ts` in part
- Callers followed: `fault`, `typeOf`, `UNSAFE_CHARS`, `ready`, `within`, `add`, `addButton`, `addIcon`, `addName`, `addFault`, `sayLost`, `messageOf`, `again`, `bundleChat`, `SHORT_NAMES`
