VERDICT: approve

Reviewed f9652ce48 (parents 5ccf23f8a and main 406ae9800) on Node 22.24.0. Nothing must change: main's timing property and its wait for the after-answer work both survive the merge, and so does the no-loss repair. There are two SHOULDs. One is a gap in the new test; the other is a small timing leak that main already had.

"Main" below is main's `shutdown.ts`. "Merge" is HEAD's. Both ran in the same child process with a real `@hono/node-server`, main's `after-answer.ts` and real signals.

## Findings

### 1. SHOULD (new in this merge): the new test does not prove the order in its title
`packages/server/test/shutdown/shutdown.test.ts:255`, "waits for the work after the last answer, and gives up at its limit".

- **What it proves:** the wait, and the limit.
- **What it misses:** that `lastWork` is called only after the last answer. `events` holds only `work` and `stopped`, and is first read after the server closed.
- **Reproduction:** in a scratch copy I called `lastWork()` at the start of `shutdown` and awaited that promise at the end. All 19 tests of the shutdown and after-answer files still pass.
- **Why it matters:** `afterAnswerDone` resolves at once when nothing is pending. Called too early, it would miss the work of a request read later. The code is right today (`shutdown.ts:114-131`); only the guard is missing.
- **Fix (tried):** add `server.once('close', () => events.push('closed'));` before the `shutdown` call, and expect `['closed', 'work']`, then `['closed', 'work', 'stopped']`. The right code passes and the altered copy fails.

### 2. SHOULD (main already had it, not a condition for this merge): the end of the connection can wait for the first synchronous part of the work
`packages/server/src/auth/after-answer.ts:49-55` and `:60`. The work starts in the microtask right after `finish`, before Node has sent the FIN. The answer's own bytes are not delayed, but a client that sends `Connection: close` can time the FIN.

Median FIN delay after the answer, with an artificial 120 ms synchronous block in the known address's work:

| | known | unknown |
|---|---|---|
| main, client asks for close | 120.6 ms | 0.35 ms |
| merge, client asks for close | 120.6 ms | 0.29 ms |
| main, in progress at SIGTERM | 121.9 ms | 1.8 ms |
| merge, in progress at SIGTERM | 122.2 ms | 1.7 ms |

- **In the product it should be far smaller:** the mail is rendered once per process, ahead of time (`instance.ts:458-462`), so little synchronous work is left. I did not measure the real route.
- **Fix (tried):** `sentBy(outgoing).then(nextTurn)` in `answering`. On the merge the known address then reads 0.32 ms (unknown 0.34) and, at SIGTERM, 1.72 ms (unknown 1.90). All 19 tests pass.
- This changes sign-in code, so it needs its own review.

### 3. NOTE (main already had it): work behind a pipelined answer is never done if the client leaves
`after-answer.ts:49-55`. Node emits neither `finish` nor `close` for an answer still queued behind another when the connection ends. Its work stays in `pending` for the life of the process.

- **Reproduction:** three pipelined requests, client gone after 80 ms. The work was done for 1 of 3, and a later stop took the full limit: main 10,013 ms, merge 10,008 ms.
- **Effect:** a client that pipelines on purpose can leave entries in memory and make every stop use its 10 s. It is the same Node behaviour as finding 1 of the earlier review, in a different file. `trackAnswers` handles it by listening on the socket; `sentBy` could do the same.

### 4. NOTE (main already had it): a client that leaves before the handler reaches `afterAnswer`, during a stop
The server closes, `lastWork` finds nothing pending, and the process exits before the handler hands over its work. Main and merge do the same (SIGTERM at 80 ms, client gone at 130 ms, handler at 400 ms: no work done). Only a client that gave up is affected.

### 5. NOTE: small gaps in tests and documents
- The test takes its limit from the exported constant, so changing `AFTER_ANSWER_GRACE_MS` to 20 s passes everything.
- A `lastWork` that rejects is not tested: `then(done, () => {})` passes everything. Main has no such test either.
- `docs/DECISIONS.md`, "Repair of the graceful stop", still says `stopOnSignals(server)`. One clause on the second argument would be accurate.

## The five questions

**1. Timing: holds.**
- The added listener and the tracking run before the app and never look at the address. The `connection: close` header depends only on the stop and on the order of answers on the connection.
- Apart from `Date`, the bytes for known and unknown addresses were identical, in ordinary operation and at SIGTERM.
- Median answer times on the merge: 6.18 against 6.18 ms in ordinary operation (20 each), and 161.2 against 161.0 ms at SIGTERM (8 each).
- No work began before its answer's `finish` in any run.

**2. The wait: holds, in main's order** (last answer, server closed, `lastWork`, exit). Six sign-in-like requests, SIGTERM while the loop was held:

| | answered | work done before exit |
|---|---|---|
| main, unread on kept-alive connections | 6 of 6 | 6 |
| merge, the same | 6 of 6 | 6 |
| main, still in the accept queue | **1 of 6** (5 reset) | 1 |
| merge, the same | 6 of 6 | 6 |

The limit is still 10 s, and every kind of `lastWork` ends as on main:

| `lastWork` | main | merge |
|---|---|---|
| rejects | exit 0 at once | the same |
| never ends | exit 0 after 10,011 ms | exit 0 after 10,020 ms |
| throws synchronously | uncaught, exit 1 | the same |

`afterAnswerDone` is an async function, so the last case cannot come from the client API.

**3. No loss: holds with `lastWork` present.** 25 kept-alive clients at random moments around SIGTERM, 12 runs each: the merge lost 0 of 2,104 requests, main 14 of 2,183. No answered request had its work missing at exit.

**4. Portal and merge: clean.**
- **Portal bundle:** 1,451 files, 0 from better-auth or from `auth/`, `billing/` or `procedures/`. The same scan finds 413 in the client API. `shutdown.ts` imports only `node:` modules, and the portal passes no `lastWork`, as on main.
- **Nothing of main was lost.** I compared HEAD with a fresh automatic merge of both parents. The conflicts were in `apps/client/server/index.ts`, `FINDINGS.md`, `DECISIONS.md` and `shutdown.ts`; both sides' text and code are kept, with this branch's entries moved to the end of the two documents.
- **Main's tests are unchanged.** Against main, the only test files are the two new ones under `test/shutdown/`.

**5. The tests: both halves of the wait are proved without luck, the order is not (finding 1).** Only `setTimeout` is faked and the test waits for events, so machine speed does not decide the result. Three runs passed 19 of 19. Altered copies:

| change | caught |
|---|---|
| `stopOnSignals` does not pass `lastWork` on | yes, by the signal test (30 s time-out) |
| called but not awaited | yes, 3 tests |
| no limit | yes |
| limit of 9 s or 11 s in place of the constant | yes, both |
| `lastWork` called at the start | **no** (finding 1) |

So the signal test does prove that `stopOnSignals` passes `lastWork` on.

## New in this merge, and what main already had
- **Main had:** `afterAnswer`, `bindAnswer`, the third parameter of `shutdown`, the 10 s limit, and the client API passing `afterAnswerDone`.
- **This branch had:** the no-loss stop, `trackAnswers`, `stopOnSignals`.
- **New here:** `stopOnSignals(server, lastWork?)` hands `lastWork` to `shutdown`, the client entry uses it, main's wait sits inside this branch's `server.close` callback, plus one new test and an extension of the signal test.

## Also checked
- In the checkout, the shutdown, after-answer, sign-in reset order, sign-in reset timing, portal app and rehearsal switch tests: 51 of 51 passed.
- Not run: `pnpm verify`, the upgrade rehearsal, the browser suites, Vercel's launcher. My timing runs used a stand-in handler, not the real sign-in route; that route was covered by main's own tests above.
- The checkout is unchanged, and every process I started has ended. The test run used the local test database, and its global setup removed 0 stale tenants.

Scripts: `/tmp/claude-0/s/046184036809/scratchpad/review2/pkg/run.mjs`, `/tmp/claude-0/s/046184036809/scratchpad/review2/pkg/child.ts`, `/tmp/claude-0/s/046184036809/scratchpad/review2/bundle.mjs`.
