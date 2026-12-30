# Review of the keeper's repairs 26

Reviewed: 39c10c6c2e, 2c66622c4d, 45b517d3ab and the merge 62121acdc2. Verdict: repair 45b517d3ab first. Nothing was changed by this review.

1. MUST, `packages/inbox-widget-client/test/attacks.test.ts:396-400` (45b517d3ab). The case no longer reaches one kind of write, and its comment is untrue.
   - The client renews its session after 12 hours (`RENEW_AFTER`, src/pace.ts) and `accept` (src/client.ts:466) then stores the new token together with the kept cursor. Recorded with a temporary probe, since removed:
     - Before: writes at 0 s, 3 s, 43,200 s (new token, `seen: c2`), 86,400 s (new token, `seen: c2`), 90,006 s.
     - Now: 0 s, 3 s, 86,403 s (new token, no `seen`: the old one had ended, a new conversation), 90,012 s.
   - So a fault that stores something wrong only when a session is renewed and goes on would now pass here. The assertion on both forms does not notice: the cursor form comes from the write at 3 s.
   - "Thousands of polls, which store nothing else" is untrue: that day also stored two renewals.
   - Repair: `w.sleep(12 * HOUR)` in place of `w.sleep(23 * HOUR)`. Measured: the renewal is written at 46,803 s with `seen: c2`, the case passes, and it is as fast as the version under review. Correct the comment, and assert that a second token was written with a `seen`, so that this cannot be lost unnoticed again.
2. 39c10c6c2e, delete-advertising: no finding. The stand-in keeps customers, sessions, invoices, idempotency keys and planned refunds by id or customer, the set-ups plan no answers and move no clock; the shared invoice counter is only a number. The refusals and the check of the other tenant come after both set-ups, as before. Green 3 of 3 runs (4 cases).
3. 2c66622c4d, posts/text: no finding. Same limit (40 times, floor 1 ms) and at least three runs each. Quadratic work is about 100 times slower at ten times the length, which more runs do not bring under 40. The comment is true. 141 cases green.
4. 62121acdc2: no finding. Every line of both parents' `autobuild/FINDINGS.md` is in the merge, repeats counted, and no conflict marker is left.

Run: the three test files alone, all green. Not run: `pnpm verify` (single files only were asked for).

## After the review (the keeper)

Repaired as proposed: the lid is shut for 12 hours, the comment says what is written, and the case asserts that a renewed token was stored with the cursor.

## Review of the net change 78c67cbacb..97a48eb739 (claude/keeper-repairs-27-a)

Approve, no finding. `packages/inbox-widget-client/test/attacks.test.ts`, "attack-flood: an hour of failing ...": all 160 combinations of before are still tried (4 targets, session alive or dead, early or late, 10 failures each), now in 16 cases, with the same three limits (1,201 calls, 21 a minute, one new session). The healthy hour keeps its two exact assertions, once instead of four times; it never depended on the target. The failures hold no state, so the order proves nothing that is now lost; no time limit was raised. The slowest case takes about half of what it did: 0.58 s against 1.22 s here. Run: the attack-flood cases, all 22 green; not run: `pnpm verify`.
