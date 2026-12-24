# Review of TWEMS03

Two faults in the recovery of the client, both fixed with tests that fail against the old code. The rest of the diff holds against the brief and `TWEM-wire.md`.

## Found and fixed

Both in `packages/inbox-widget-client/src/client.ts`, tests in `packages/inbox-widget-client/test/client-recovery.test.ts`.

1. **Medium: asking during a session check was lost (rules 3 and 7).** A send, or `setVisible(true)` (the page's `online` event), was ignored while a session check was under way. When that check then failed, the visitor waited the whole backoff: measured 299 s with the network back. Now the next check comes 3 s after the failed one, once; after that the waits grow as before, and a `retry-after` is still kept. Two tests `offline-and-back:`.
2. **Low: `refused` for good after an outage of the lists (rule 5).** A readable `401` stopped the client whenever no list had been good since the last check, also when earlier lists had merely failed. The brief says the *first* list after a good check. A session that ended during such an outage now leads to a new check. A new session that never worked still stops, so there is still never a second new session. Tests: one `expired-readable:`, one `one-new-session:` (this one guards the old behaviour). A browser on another site cannot read a `401`, so this matters little there.

`docs/DECISIONS.md` has two new lines (`TWEMS03 (review)`).

## The builder's reading of "never more than one new session"

It counts the session made by `start`. I kept it: it is what the sentence says. Its price, for later steps to know:

- While a new session has not worked yet and its lists fail, the status is `reconnecting` but a send goes out at once and can end `failed`, where rule 7 lets it wait.
- If the server revokes such a session before its first good messages call, a browser on another site stays in `reconnecting`, with sends failing, until the 12 hour renewal or a new `start` after `stop`. It needs a revocation in that short time.

## Checked, no change needed

- Each rule of the brief against the code: start and sharing, tokens of other tabs, pauses and `retry-after`, one list and one send at a time, both backoffs, renewal, lost answers, order and matching in `messages.ts`, wrong clocks, stop and start again, listeners that throw or call back.
- A throwaway random test, not kept: 400 runs of 40 steps (sends, network loss, lists down, sleep, clock jumps, revoked sessions, visibility). No message on the server twice, no double id, no send left open, no timer left after `stop`, one list per 3 s at the end. The runs that did not end `live` all had a revoked session: refused by the first list after a check, or a new session that had not worked yet.
- The tests go through `browserFetch` and the fake, and none waits for real time. No secret or visitor's text in an error.
- Scope: only owned files and the helper `test/client-world.ts`. The two `THIRD_PARTY.md` rows and the head comments are there. No frozen contract file changed. The builder's `Verify:` line has no `outside red`.

## Commands run after the fixes, all exit 0

- `node autobuild/steps/twem-checks.mjs code TWEMS03` (353 tests in 8 files)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (`egress-only` is part of `check`)

No full `pnpm verify`, as `TWEM-verify.md` tells reviewers. The builder's record of the full run is from before these fixes.
