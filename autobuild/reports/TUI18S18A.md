STATUS: DONE

The chat's script does the same in 14,802 bytes instead of 15,358, with the words S18 had cut given back and lost files told again when the panel opens. 558 bytes are free up to the limit of 15,360, which is unchanged. Nothing is committed.

KW3: 14802 bytes
Verify: exit 0 in 2751 s
Rows built: none

KW2: 7975 bytes (7,966 before), made by esbuild alone; its global and members are unchanged.

## What was done, in the order it was measured (gzip level 9)

| Step | Before | After |
| --- | --- | --- |
| Second minifier (`@swc/core`) over esbuild's result, chat only | 15,358 | 14,881 |
| Words given back; lost files and refusals told again at opening | 14,881 | 15,046 |
| Doubled code: one judge of file names (`typeOf` of the client), one `fault`, `add` without threading `document` and `add` through every function, one check before a list goes out, smaller ones | 15,046 | 14,966 |
| The second minifier writes ASCII only | 14,966 | 14,957 |
| Short names for 20 members of own objects | 14,957 | 14,838 |
| Four file texts reworded (-14), `send` and the disabled buttons without a second flag, `within` | 14,838 | 14,802 |

Taken out of the final script, the short names alone cost 125 bytes (14,927) and the second minifier alone 526 (15,328), so both still pay.

## Done when

- **At most 14,850:** `pnpm build:widget`, exit 0: `KW3: 14802 bytes gzipped of 15360`.
- **The built script in a whole conversation:** `packages/inbox-widget-chat/test/start.test.ts`, "a whole conversation, a reload in it, and the page keeps its globals and built-ins". It has the form with a missing name, a message, an answer, a text of 2,001 characters refused by the client, a 503 and "Try again", a 429 wait of 2 s, a file whose bytes arrive, and a reload with the stored session (still one session on the server). `test/page.ts` now passes bytes on, so that a `PUT` works.
- `tools/build/test/widget.test.ts` runs the built **client** (KW2) through its conversation, as before. For the chat it checks the bytes: ASCII only, no source map, two `credentials:"omit"`, the same bytes twice, and the short names. It does not load the chat into a page; that is in `start.test.ts`.
- **No new global, built-ins as they were:** the same conversation test compares every global and built-in before loading and after the file was sent, with the final bytes.
- **Short names** are guarded by four tests: none stands in `wire.ts`, `ports.ts`, `browser.ts`, `store.ts` or the catalog, or is written as a text; none is a word in TypeScript's own declarations of the language and the browser; none is optional in its type.
- **Chromium**, 1280 and 390 px, built script, `default-src 'none'`, Trusted Types, by a script outside the repository: a 429 at the form, start, message, answer, a 429 on a message, "Try again", a refused `.exe`, a sent file, a failed upload told again at opening, a reload. No sideways overflow. The console had only the inline script the policy blocked on purpose, the two 429 and the upload I aborted. The window has the same 1,235 names with and without the script (measured without the policy, panel opened). The browser is stopped.
- **Checks:** `pnpm typecheck` and `pnpm lint` exit 0; `node tools/verify.mjs --only check` ok; the size line is unchanged. The narrow tests ran with `pnpm exec vitest run` on the same three paths; the exact `pnpm test <paths>` command of the plan was not run by itself, but those files are part of the full verify.
- **`pnpm verify`:** exit 0, `2302 passed | 34 skipped` files, `92676 passed | 63 skipped` tests, no rerun of a red test. An earlier start was stopped by me after a minute, to correct a number in `docs/DECISIONS.md`.

Beyond the brief, once and not kept in the repository: all 935 tests of both packages passed with every source replaced by its version from the two minifiers (without the short names, which the tests' own client does not know).

## For the reviewer

- **`@swc/core` wrote "…" as it is**, where esbuild had written `\u2026`. A page in another encoding would have shown wrong signs. `asciiOnly` prevents it, with a test.
- **Short names and `Object.prototype`:** a member that may be absent would be looked for on the page's own prototype, where a short name may stand. So such members (`askAgain`, `posting`, `localId` and others) keep their long names, which costs about 45 bytes.

## What a visitor notices

- "Too many messages at once. Please try again in {time}." for what is sent; "Too many attempts to connect. ..." for a start, "Try again" of the conversation or an earlier visit.
- Longer again: lost connection, cannot connect (with "Please try again later."), kinds of files, size, name of a file, "No more files" (with "You can still write."), and the three form fields. "This cannot be sent. At most 2,000 characters." is unchanged.
- At each opening of the panel, a screen reader is told of files that were not sent or of which nobody can know, and of a refusal in red above the field, for as long as they stand there. "Not sent." of a text already worked so.

## Planted faults

30, one at a time, all caught, all taken out again (the diff before and after is the same). By area:
- Waits: the text always for messages; always for connecting.
- Told again: lost file not told; refusal not told; `unknown` not told; `unknown` told as failed; told although sent; told while closed; a good word told again; a refusal not said at once.
- File names: upper case endings; edges kept; the browser's type ignored; the problem lost.
- Forms: sending while disabled; the form sent during a wait; an empty phone sent; Enter also breaking the line.
- Client: a list without renewal; a time limit that does not abort; a look at nothing that says alive; an element without its own direction; credentials sent.
- Build: no ASCII output; a stored, an answer's, a browser's and an absent member's name shortened; KW2 through the second minifier; no second minifier.

## Deviations

- A name such as `..pdf`, of which the server keeps no ending, is now refused when it is chosen, with the same words; before, only at "Send".
- The client's entry `.` exports two more names, `typeOf` and `UNSAFE_CHARS`; none is gone.
- `chat-self-contained` expected a line break at the end of the script; the second minifier writes none, so the test now expects the end without it. Tests of the start form's wait expect its new text.
- Added: a paragraph in `docs/ARCHITECTURE.md`, a line in `docs/HOWTO.md`, 7 lines in `docs/DECISIONS.md`.
- `autobuild/state.json` was already modified when I started; I did not touch it.

Searched (rule 14): nothing generic was written. The minifier is the installed `@swc/core`; no new package, no copied file.

Not tried: a real phone, a real screen reader, a browser other than Chromium.

Skipped: none
