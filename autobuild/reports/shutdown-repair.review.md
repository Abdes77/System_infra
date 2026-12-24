VERDICT: must change

I reviewed `packages/server/src/shutdown.ts` as committed in 95b2da5e1, on Node 22.24.0 / libuv 1.51.0. The reported defect is repaired. Two new regressions against main remain, both involving pipelined requests, and about six lines fix both. I tested that fix in a scratch copy (`review/fixed.ts`).

How likely are they? Browsers and most proxies do not pipeline. I did not check what the hosting proxy forwards. Finding 1 still matters because it happens in normal operation, not only during a stop.

## Findings

### 1. MUST CHANGE: `trackAnswers` leaks answers for ever (shutdown.ts:28-31)
An entry is removed only on the answer's `close` event. Node emits that only for an answer that has been assigned the socket (`_http_server.js` `assignSocket` / `onServerResponseClose`). With pipelining, the second and later answers wait in `state.outgoing`. If the client disconnects first, they never emit `close`, and `abortIncoming` only destroys the requests.

- **Reproduction:** `cases.mjs leakPipelinedAbort`, against a real `@hono/node-server` `serve`. 200 connections each send 10 pipelined GETs (20 ms handler) and disconnect after 3 ms.

| | entries left in the set | heap growth after GC | later stop with one idle connection |
|---|---|---|---|
| main | no tracking | 0.6 MB | 9 ms |
| repair | 1800 of 2000 | 7.4 MB (about 4 KB each) | **6015 ms** |
| suggested fix | 0 | 0.6 MB | 118 ms |

- **Memory:** any client that can reach the port directly can grow the process without limit and without signing in.
- **Stop:** one leaked entry keeps `open.size` above 0, so `closeIdle` never closes anything. Only Node's keep-alive timer (5 s + 1 s buffer) then ends idle connections, or the 30 s limit if that timeout is longer.
- **Fix:** also drop a connection's answers when the connection closes:
```ts
server.on('connection', (socket) => {
  socket.once('close', () => {
    for (const res of open) if (res.req.socket === socket) open.delete(res);
  });
});
```
A `Set` per socket avoids the scan. Add a test: pipeline, disconnect, expect `trackAnswers(server).size` to be 0.

### 2. MUST CHANGE: pipelined requests already read at the signal lose their answers (shutdown.ts:55)
`for (const res of open) last(res)` puts `connection: close` on every open answer, including one with later answers queued behind it on the same connection. Node ends the connection after the first, so the rest are dropped although their handlers ran (a POST would have been carried out).

- **Reproduction:** `cases.mjs pipelinedInProgress`. `/a` (200 ms), `/b` and `/c` are sent together, SIGTERM after 60 ms.
  - main: `ok /a, ok /b, ok /c`
  - repair: `ok /a, null, null`
  - `pipeAfter` (sent while the loop is held, just before the signal) gives the same result.
- **Fix:** mark only the newest answer of each connection (the set keeps arrival order). Both cases then return all three answers:
```ts
const newest = new Map(Array.from(open, (res) => [res.req.socket, res]));
for (const res of newest.values()) last(res);
```
- **Not new:** requests pipelined *after* the signal also lose the later answers. Main lost all three in `pipeLater`; the repair answers the first. To cover this too, remove the header from the connection's previous unsent answer when another request arrives on it. Otherwise, name the exception in the comment.

The 8 existing tests pass with both fixes in place.

### 3. SHOULD: nothing tests the quiet-turn rule (shutdown.ts:71)
I ran the tests against altered copies of the file. Removing `<= QUIET_TURN_MS` passes all 8 tests, and so does using one `afterPoll()` instead of two. One is in fact enough for safety, because a timer callback is always followed by a poll; the first only gives the time measurement a clean start. Add a test where a callback in the measured turn writes a request on another connection and then holds the loop, or say in the comment that the rule is untested.

### 4. SHOULD: a loop that is never quiet stops only at a timeout (shutdown.ts:71)
With every turn held for 8 ms and 5 idle connections, main stops in 13 ms. The repair takes 6005 ms with Node's default keep-alive, and 30037 ms (the full limit) with `keepAliveTimeout` at 60 s. The apps use the default, so about 6 s is the real bound, and such a load is artificial. A load of 8 ms every 1 ms stopped in 457 ms. Suggested: accept any turn after a second or two of sweeps, since the poll has still happened.

### 5. NOTE: under overload, the accept phase delays the stop (shutdown.ts:101-113)
Each turn accepts one connection, for up to 512 turns. With 6 ms of work per request and a new connection about every 3 ms (one run each):

| | listener closed after | connections answered | reset | of those, connected before the signal |
|---|---|---|---|---|
| main | 0 ms | 31 | 30 | 29 |
| repair | 3469 ms | 539 | 459 | 0 |

The comment's promise holds: everything waiting at the signal was served. But the queue built up during the phase is reset when the cap is reached, and this time comes on top of the 30 s grace. It needs traffic still arriving faster than the process can serve it. State it in the comment, or cap the phase by time as well.

### 6. NOTE: closing many idle connections widens the unavoidable race (shutdown.ts:71)
`closeIdleConnections()` on 2000 idle connections took 39.7 ms in one synchronous call. A request arriving on one of the last can therefore be lost up to about 45 ms after the look, not 5 ms. This is reasoned from the timing; I did not produce a loss. Main has the same loop without the look first.

### 7. NOTE: `shutdown()` alone does not know earlier answers (shutdown.ts:50)
It is still exported from `apps/client/server/index.ts`. Without an earlier `trackAnswers`, an answer in progress gets no `connection: close`, and a finished answer still going to a slow client can be cut, as on main. Both production entry files use `stopOnSignals`, so they are covered. Say so in the comment on `shutdown`.

### 8. NOTE: weaknesses main already had
- A connection that never sent a byte is not idle to Node, so it holds the stop for the full 30 s (main 30018 ms, repair 30009 ms).
- A second SIGTERM kills the process at once, because of `process.once`. SIGTERM followed by SIGINT waits correctly for the open answer on both.
- With one hanging answer, idle connections now close after about 6 s instead of 4 ms. The total stop is 30 s on both.

## Claims in the comments, checked against the sources
- **One poll between two `setImmediate` callbacks:** correct. `uv_run` calls `uv__io_poll` once per turn, before the check phase. That call repeats up to 48 times when 1024 events are ready, so large numbers of connections are covered.
- **One accept per turn:** correct for libuv 1.51 (`uv__server_io` calls `uv__accept` once, with no loop).
- **Shadowing `closeIdleConnections`:** sound. `httpServerPreClose` calls `server.closeIdleConnections()` on the instance, so the empty own property is used. The call is synchronous, and no own property remained afterwards. It is better than the earlier `node:net` version, because `server.close()` still clears the connection-checking interval. It relies on Node internals, but the tests catch a change: removing the shadow fails 3 tests, and not deleting it fails 2.
- **`connection: close` with Hono's `writeHead`:** correct. The header set earlier is merged, and clients received it.
- **"Its last byte is with the kernel":** correct for normal answers. Finding 1 is the exception.

## Tests
- `packages/server/test/shutdown` passed 8 of 8 in four runs. `tools/rehearse/test/switch.test.ts` passed 7 of 7.
- Main's file fails 5 of the 8, so the tests do detect the defect.
- Naive sweep, no `open.size` check, no `acceptWaiting` and no marking of open answers are each caught.
- No existing assertion was weakened; `switch.test.ts` is not in the diff.
- I found no assertion that a slow machine turns into a false pass. One could fail falsely: "closes an idle kept-alive connection" needs one turn of 5 ms or less within the 5 s test timeout.

## What I tried that did not break it
- **Kept-alive clients sending at random moments around SIGTERM** (30 clients, loop held up to 12-15 ms):

| | runs | requests | lost |
|---|---|---|---|
| repair, short gaps | 39 | 9142 | 0 |
| repair, long gaps (up to 400 or 800 ms) | 21 | 930 | 2 |
| main, short gaps | 34 | 7333 | 107 |

  Both losses in the repair were sent after the last idle sweep: the race HTTP itself cannot close.
- **500 unaccepted connections with unread requests at SIGTERM:** repair answers 500, main 1.
- **New connections arriving continuously around the listener close** (16 runs): 8 resets, all connected after the signal and at most 0.3 ms before the close. Any listener close has this race. Main had 72, of which 71 connected before the signal.
- **POST bodies in pieces across the signal:** 10 of 10. **Streaming answers:** 5 of 5 complete.
- **20 MB answer to a paused client:** complete; main cuts it at 4.3 MB.
- **Early 401 while the body is still being sent:** 4 of 4 received.
- **Clients that disconnect** during a slow, hanging, streaming or big answer, a partial POST or a partial header (60 in all): 0 entries left.
- **Cost of tracking:** about 1.2 µs per request. A normal stop with idle connections takes about 0.1 s, against about 10 ms on main.

Not tested: the full `pnpm verify`, the upgrade rehearsal (both excluded by the brief), and a real hosting proxy. I changed nothing in the checkout, and every server I started has ended.

---

# Second look

VERDICT: approve

I reviewed `packages/server/src/shutdown.ts` and its tests as committed in 0c1562c5e. Findings 1 to 4 are repaired, and 5 and 7 are stated in comments. I found nothing that must change.

## Earlier findings, rerun

| case | before | now |
|---|---|---|
| 1: entries left after 200 pipelining clients disconnect | 1800 | 0 answers, 0 connections; heap +0.6 MB, same as main |
| 1: stop after that | 6015 ms | 109 ms |
| 2: `/a /b /c` pipelined, in progress at the signal | only `/a` | all three |
| 2: the same, sent while the loop is held | only `/a` | all three |
| 2: the same, sent after the signal | only `/a` (main: none) | all three |
| 4: every turn 8 ms, default keep-alive | 6005 ms | 2262 ms |
| 4: the same, keep-alive 60 s | 30037 ms | 2259 ms |

Finding 3 is closed: removing the quiet-turn rule now fails a test.

## Trying again to lose a request or leak an entry
- **Pipelining, each batch in one write** (15 clients, 15 runs, loop held 6 ms every 20 ms): 7477 requests, 0 lost.
- **Pipelining, about half the batches in separate writes** (20 runs): 9700 requests, 11 lost. All 11 were sent after the signal, as a separate write, and followed an answer that already said `connection: close`. They were sent at most 10.9 ms before the client saw that answer. Main lost 161 of 3788 in 8 runs.
- **Ordinary storm:** 4126 requests in 20 runs, 0 lost. With long gaps, 499 in 12 runs, 1 lost, sent after the last idle sweep (HTTP's own race).
- **Continuous new connections** (6 runs): 5 resets, all connected after the signal, at most 5.5 ms before the listener closed.
- **Disconnecting clients** (60, six kinds): 0 entries left.
- **Unchanged and correct:** 500 of 500 waiting connections answered, POST in pieces 10 of 10, streaming 5 of 5, 20 MB to a paused client complete, early 401 4 of 4, SIGTERM then SIGINT.

## The four new tests
- The suite passed 12 of 12 in three runs.
- I found no luck in them. They wait for events, not for time. The only time assertion is a lower bound (more than 1500 ms, against about 2.1 s expected), so a slow machine cannot break it, and each measured turn always contains one 8 ms hold.
- Each of the seven altered copies I tried fails at least one test: no quiet rule, no limit of 20, no socket `close` listener, every answer marked, no `removeHeader`, newest *unsent* answer marked, no check for open answers.
- No existing assertion was changed.

## Notes, none blocking
- **NOTE, pipelining after an announced close:** once an answer has gone out with `connection: close`, a further request on that connection is lost even if it had already reached the kernel. That covers the 11 above. HTTP allows it, and a client must be ready to send again. The sentence "every request that arrived is answered" is slightly too strong here; one clause in the comment would settle it.
- **NOTE, cost during a stop:** `closeWithNewest` copies and walks all open answers of the connection for each new request, so the work grows with the square of the pipeline length. One client pipelining 10,000 hanging requests delayed another client's answer by about 0.13 s, and 40,000 by about 0.19 s. It happens only while stopping. Handling just the previous newest answer would avoid it.
- **NOTE, layout:** one line in the `closeIdle` comment ("missed, so a turn that took long is not used, unless ...") was not wrapped again.
- Finding 6 (many idle connections closed in one call) and the weaknesses main already had (finding 8) stand as described.

Not tested: `pnpm verify`, the upgrade rehearsal and a real hosting proxy. I changed nothing in the checkout (`autobuild/kpi.json` and `docs/KPI_LOG.md` show as modified, but not by me), and every server I started has ended.
