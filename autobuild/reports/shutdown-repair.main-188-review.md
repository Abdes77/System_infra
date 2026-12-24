VERDICT: approve

I could not break the stop on the merged code beyond what main already does. No finding blocks the merge. Checked at HEAD f39b5238f, which holds main cc4631227; `after-answer.ts`, `api-server.ts` and `app.ts` are identical to main. "Main" below is `git show origin/main:packages/server/src/shutdown.ts` with main's signal handler, run on the same after-answer and options.

## Measured
Real processes: `serve` with `API_SERVER_OPTIONS` and `stopOnSignals(server, afterAnswerDone)`, Node 22.24.0, load average 4 to 8.

| Case | Branch | Main |
|---|---|---|
| 20 idle kept-alive connections (120 s keep-alive), signal to exit | 120 ms, code 0 | 7 ms |
| Idle connections beside one hanging answer | stay open; a late request on one gets 200 and `connection: close`; exit 10 ms after the hang is released | closed at once, so the late request fails; the hanging answer lacks `connection: close`; exit 13 ms after |
| 10 unread requests and 10 in the accept queue, each owing a mail | 20 of 20 answered, 20 of 20 mailed, exit 255 ms | 11 of 20 answered, 9 connection errors, 11 mailed |
| 12 stops under load (24 clients, 0-8 ms think time, a quarter of requests owing a mail) | 0 of 2,968 lost, no mail lost, exit at most 80 ms | 108 of 2,879 lost |
| Pipelined, 3 requests with mail, in flight | 3 answers in order, one `connection: close`, 3 mailed | 3 answers, 3 mailed |
| Pipelined behind a hang, client leaves during the stop | both mails sent, exit 0.1 s after leaving | same |
| 5 `connection: close` clients in flight | 5 answered, 5 mailed after the socket closed | same |
| Mail takes 3 s | exit after 3.0 s, mailed | not run |
| Mail takes 60 s | exit at 10.1 s | not run |
| Answer hangs past 30 s, mail owed takes 1 s | cut at 30.0 s, mailed, exit at 31.0 s | not run |

**Two mechanisms together.** They fit. In the 20-mail case every mail began with the answer finished and the socket closed. The server's `close` event can come before the work begins (seen with the `connection: close` clients), but the work is already in `pending`, so `afterAnswerDone` waits for it. The longest stop by design is 30 s + 10 s.

**Timing property.** It holds. Same route, 30 ms of blocking work against none, alternating order; medians:

| | Work | No work |
|---|---|---|
| Ordinary, `connection: close`: answer / end after answer (n=60) | 6.5 / 0.1 ms | 6.3 / 0.1 ms |
| Ordinary, kept alive: answer (n=60) | 6.3 ms | 6.4 ms |
| In flight at the stop: answer / end after answer (n=12) | 109.8 / 1.5 ms | 109.3 / 1.4 ms |

This is an artificial block, not the real sign-in route. By reading only: if the answer left just before the signal on a kept-alive connection, blocking work can delay the idle sweep and so that connection's end. It needs a stop within those milliseconds, and ordinary operation shows the same block to any next request.

## Findings

**SHOULD 1 (older than this branch): a handler still running after its client left is not waited for, and its mail is lost.** `packages/server/src/auth/after-answer.ts:195`, used at `packages/server/src/shutdown.ts:127`.
- `afterAnswerDone` knows only work already given away. Once the client is gone the server has no connections, `close` fires, `pending` is empty and the process exits.
- Reproduction: the handler sleeps 600 ms before `afterAnswer`, the client leaves after 100 ms, SIGTERM 50 ms later. Exit after 8 ms (main 6 ms), no mail.
- Also at the 30 s cut: a handler that gives its mail at 31 s; exit at 30.0 s, no mail.
- The window is small and needs the client to leave. Possible repair (not tried): have `answering` keep its `given` promise in a set that `afterAnswerDone` also waits for. It can be a follow-up; until then the header's "a client API that stops waits for it" is too strong.

**SHOULD 2 (older, now contradicted by a comment): a connection that never carried a request holds the stop for the full 30 s.** `packages/server/src/shutdown.ts:115,116`; `packages/server/src/api-server.ts:14-15`.
- Node does not count such a connection as idle, so the sweep skips it.
- Exit after 30.0 s on branch and main, also when the connection was still in the accept queue.
- `api-server.ts` names exactly this case (a proxy opening a connection ahead of its first request), then says a stopping server does not wait. Correct the comment at least. A host that kills after 30 s would also cut the wait for mails.

**NOTE 3: pipelined requests in one packet, answered synchronously, during a stop: only the first is answered.** `packages/server/src/shutdown.ts:33`.
- Three `/sync` requests in one write gave one answer with `connection: close`; the others were dropped without an error. The first answer is the newest known when it is written.
- Main answered none, having closed the connection. The comment at `shutdown.ts:79-83` covers it only loosely ("one more request on a connection whose answer already said close"): here the requests had already arrived. Asynchronous handlers are not affected (3 of 3).

**NOTE 4 (as on main): a second SIGTERM kills the process at once.** `packages/server/src/shutdown.ts:162`, `process.once`. SIGTERM twice, 200 ms apart: ended by the signal, open answer and mail lost. SIGTERM then SIGINT is fine (code 0, answered, mailed). It matters only where a wrapper repeats the signal.

**NOTE 5 (known, in FINDINGS.md): `apps/admin/server/index.ts:39` has no graceful stop.** SIGTERM ends the staff API at once.

## New here, and already on main
- **New:** idle connections closed only right after a short poll and with no answer open; `closeIdleConnections` disabled during `server.close()`; `connection: close` also on answers begun before the stop, newest only; accept queue emptied on the signal; `stopOnSignals`.
- **Already on main:** 30 s and 10 s limits, `lastWork`, `connection: close` on requests arriving after the stop, a 100 ms sweep, exit code 0, everything in after-answer.ts, 120 s / 125 s timeouts.
- **Cost:** an idle stop takes about 0.1 s instead of a few ms.

## RAN
- My scripts in `/tmp/claude-0/s/046184036809/scratchpad/review3/`: `server.ts`, `lib.mjs`, `a.mjs` (cases), `b.mjs` (load; its first timing run compared two different routes, so I report `c.mjs`), `c.mjs` (timing), `d.mjs` (queued unused connection, late handler). The first start failed on my own missing `package.json`; fixed and run again.
- Vitest with `--root packages/server`: `test/shutdown`, `test/auth/after-answer.test.ts`, `test/request-path/api-server.test.ts`: 32 of 33 passed. The admin case failed because that call does not load `.env.test` (`ADMIN_AUTH_SECRET` unset). With the variable set, `api-server.test.ts` passed 4 of 4.
- Read-only git commands. No checkout file changed; no process of mine left running.
- Not run: the full suite, `pnpm verify`, the real entries against a database, the real sign-in route during a stop, a slow reader of a large answer (covered by the branch's own passing test).

## READ
- In full: `shutdown.ts` (branch and main), `after-answer.ts`, `api-server.ts`, the three server entries, the three test files and the shutdown fixture.
- In part: `app.ts` and `routes/sso.ts` around `bindAnswer`; `auth/instance.ts` and `sso/identity.ts` around `afterAnswer`; the shutdown test in `tools/rehearse/test/switch.test.ts`; the request listener of `@hono/node-server` 2.1.11; Node's `closeIdleConnections`; the branch's changes to `docs/DECISIONS.md` and `autobuild/FINDINGS.md`.
- The FINDINGS.md change summarises earlier reviews, so I saw those summaries. I did not open the earlier review reports.
