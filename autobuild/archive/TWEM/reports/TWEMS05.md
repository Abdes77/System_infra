STATUS: DONE

## Done when

1. **`pnpm test packages/server/test/inbox/widget/client-contract.test.ts` passes** with `real W01` to `real W19`, `constants:`, `shapes:` and `client-real:`. 27 passed, 20 s in the last run
   (`W13` 5.7 s, every other test under 1 s). Only `W13` and the character sweep of `shapes:` name a longer limit (30 s).
   Before the repairs the same file had 2 of 27 red: `real W06` ("expected the status of the text sample 10 to be 401, saw 200") and `shapes:` for the texts.
2. **`node autobuild/steps/twem-checks.mjs code TWEMS05`**: `409 tests in 10 files`, `code TWEMS05 ok`, exit 0.
   **`pnpm test packages/server/test/inbox/widget`**: `Test Files 5 passed (5)`, `Tests 82 passed (82)`.
3. **Drift is caught.** Each change was made alone in `packages/server/src`, the new test run, the file put back.
   `git status --porcelain packages/server/src packages/db` prints nothing.

Drift proof: all six turned the test red:
- `expiresAt` renamed: `real W01` to `W15`, `W17`, `W18`, `W19`, `client-real:`
- `WIDGET_TEXT_MAX` 1,000: `real W06`, `W08`, `constants:`, `shapes:` (text)
- the token's life 12 h: `real W01`, `W02`, `W03`, `constants:`
- `after` renamed: `real W08`, `W09`, `W10`, `W12`, `W13`, `W19`, `client-real:`
- CORS headers on the refusal: `real W02` to `W07`, `W09`, `W17`, `client-real:`
- an extra member in a listed message: `real W02`, `W03`, `W04`, `W08` to `W13`, `W19`

Verify: exit 0

(1,372 s, 1,561 test files, 58,546 tests; typecheck, lint and check included. No outside red. No code changed after it.)

Contract drift: seven differences, each with its line in `docs/DECISIONS.md`. None is a loosened case: each is asserted on both servers, and each has a `bite:` server of the old kind that fails its case.
- Lengths are code points: 2,000 emoji are a text, 80 a name. **The client itself was wrong here** and refused texts the server takes. Repaired in `src/input.ts` (`lengthOf`), the samples, `W06`, `W07`, `test/input.test.ts`.
- The 200 characters of `after` are code points too: fake, `W09`. (Found in this step.)
- Without a client address no new session is counted: fake, `W14` (11 sessions without one).
- With a readable cursor and no conversation the server gives that cursor back: fake, `W09`.
- The server does not look at `content-type`: fake, `W01` (a start and a message as `text/plain`).
- Any text of 1 to 2,000 characters may be offered as `token` at `POST session`; the fake refused what does not look like one: fake, `W04`, `W05`. (Found in this step.)
- A name is measured before its spaces are joined. The client sends it joined, so only the fake changed: fake, `W07`. (Found in this step.)

Accepted, not repaired: the fake refuses `{ uploadStart }` and `{ fileId }`, which this client never sends (D11); no 60 ms floor on a `401` and IPv6 counted whole (both TWEMS02).

Seen to hold on the real routes in this run: all constants, and the three assumptions of TWEMS02's report (`{ text: 5 }` refused in `W05`, a closed conversation still listed in `W19`, an unreadable `after` of 200 in `W09`).
Of D1 to D12: D1 (the `401` is unreadable, one session check follows: `client-real:`), D2 (`W14`, `W15`, `W18`), D3 (`W03`, `W04`), D4 (`W02`, `W03`), D5 (`W05` to `W07`), D6 (`W12`; more than 100 behind a stuck message is not run) and D10 (`W05`, a list without `Origin`).
The others are choices of the client or of the plan, which the routes do not decide; nothing seen speaks against them.

Also made sharper: `W08` lists a text with CRLF, double spaces and markup, and one of 2,000 emoji, unchanged but for trimming (the client compares its own words); `shapes:` compares what the client would send with what the server would keep, for the samples and
for every single UTF-16 unit in a text and a name (up to U+017F in an e-mail address and a phone number); `W05` refuses a message with another member.

For the chain session: none

Plan changes needed: TWEMS08 only, one addition: `docs/HOWTO.md` should say that 2,000 (text) and 80 (name) are code points, so the screen must not use the `maxlength` attribute or `value.length`, which count UTF-16 units and stop an emoji text at half. TWEMS06 and TWEMS07: none.

Deviations:
- `client-real:` uses a second app over the same tenant and channel, with its own server clock. After the cases moved theirs by days, a visitor's message would carry a later time than the reply to it (reply times come from the database's clock), which cannot happen in real time.
- `pnpm install --offline` could not resolve again (missing metadata in the store), so the three lines of `pnpm-lock.yaml` were written by hand and accepted by `pnpm install --frozen-lockfile --offline`.
- The input sample of 1,000 emoji is replaced by one of 2,000; the one of 1,000 emoji and a letter moved from refused to accepted, as the server has it.
- In `client-real:` the page's clock does not know that the server's moved on, so the expiry is met the hard way: two failed lists, then one session call.

Rule 14: nothing generic in this step

Copied files: none

Skipped: none
