**TPO1, check of the corrected briefs.** Read-only: nothing edited, no test, server or database command run. Finished about 04:45 UTC.

**Verdict:** no MUST. Five SHOULD, each one sentence. All 16 earlier findings are answered by the changes; finding 1 of critic-health.md is answered except for the gap in finding 1 below. Lines are those of the copy (`/tmp/claude-0/s/097644694715/scratchpad/replan-door/steps/`).

## Findings, in order of building

**1. SHOULD · TPO1S09.md:28-29 (with TPO1S06.md:34-35, :52 and TPO1S08.md:32-33) · a dead sign-in leaves no trace on a channel that is not `active`**
- `moved` relies on `version`. A dead sign-in raises `version` only on the channels it turns, and it turns `active` ones only.
- Order of events:
  1. Facebook and Instagram are both `sign_in_again`, and somebody signs in anew.
  2. `test` asks Facebook's `accounts`: the page is listed.
  3. Instagram's `accounts` is answered 401 for the stored token. No channel is `active`, so nothing is turned and no `version` rises.
  4. Facebook's answer is written. `status`, `version`, `connected_at` and `refresh_failed_at` are all unchanged, so Facebook becomes `active` on a dead sign-in.
- The same happens when a `paused` channel is taken up again while another call gets the 401. Meta is the exposed vendor, since it has no renewal that would set `refresh_failed_at`.
- It heals at the next call or check, so it is not a MUST.
- New sentence, after "turns all active channels of that connection at once": "In the same change it raises `version` of every other channel of the connection that is `paused` or `sign_in_again`, without event or notice, so that an older list cannot make one of them `active`."
- Add to Done when: "both channels `sign_in_again`, Facebook's list good, then Instagram's `accounts` 401: neither becomes `active`; the same for going on with a paused one."
- Basis: read in the briefs, order of events inferred. There is no posts code yet.

**2. SHOULD · TPO1S09.md:31 · `account_missing` "in both its doors"**
- `sendForSignIn` has no channel. TPO1S07d turns 190/492 into `account_missing` for every operation, `accounts` and `granted` included.
- Order of events: Meta answers `accounts` with 190/492. The door must "turn on `account_missing`", but the only target it has is `{ connectionId }`. All channels of the connection go down for one page, or `channelsDown` gets a target without an id.
- New sentence: "At `sendForSignIn` only `sign_in` turns anything: `account_missing` there names no channel, turns nothing and counts as not answered."
- Add to Done when: "`accounts` answered 190/492: no channel is turned, a miss."
- Basis: read in the briefs. Whether Meta ever answers so there is not known.

**3. SHOULD · TPO1S09.md:26 and TPO1S09d.md:31 · the word `not_built` is missing**
- TPO1S07.md:39 now answers `not_built` as well as `not_configured`. Both lists of what counts as answered name only `not_configured`, and "everything else is a miss".
- Order of events: a channel's network has no wire, for example because the pretended networks were switched off. Each check is a miss, due again in an hour, so that company's chain wakes every 10 minutes for ever without a request.
- New sentence, in both places: "`not_configured` and `not_built`" in place of "`not_configured`".
- Basis: read in the briefs. It costs little and is rare outside development.

**4. SHOULD · TPO1S09d.md:36 and :40 · a wanted look that starts a moment early is lost**
- `wantCheck` writes `check_due_at` and queues a job "for its time". The new rule lets an event's run answer `again` only when it had no time to ask.
- Order of events:
  1. `check_due_at` comes from Postgres' `now()` plus an hour, and `runAt` from the process's clock, which is a second behind.
  2. The pointer is claimed when `run_at <= now()` (packages/db/src/queue.ts:951-957), and the job runs at once.
  3. The channel is not due for another second. The run asks nothing, ends as done and closes its event.
  4. With no chain alive, the look comes at the next tick: up to 10 hours later, or 20 with a lost claim.
- New sentence: "`runAt` is the very `check_due_at` that `wantCheck` has written (given back by its update, no second clock). A run that finds its network due only later answers `again` for the rest of the wait, without `loop`."
- Basis: the queue and `runAt` (packages/jobs/src/enqueue.ts) read in code; the two clocks are inferred.

**5. SHOULD · TPO1S09e.md:15 against :25 · the step owns too little to do its own check**
- "How" wants the 7 days asked again **under the lock** of `remove`. "Owns" allows one optional argument in remove.ts, for how long the revoke is waited for.
- Order of events when built by "Owns":
  1. The job reads that the sign-in is 7 days old.
  2. Somebody signs in on it anew.
  3. `remove` asks only whether a channel names it, and deletes the new sign-in.
- The Done-when line "a new sign-in on it between the read and the lock: stays" would catch this, but the builder would have to go outside "Owns".
- New sentence for "Owns": "in posts/channels/remove.ts two optional arguments: how long the revoke is waited for, and `unusedSince`: under the lock, a connection whose `connected_at` is later than this time is left as it is, and nothing is revoked."
- Basis: read in the briefs.

## Your questions

- **S07, the Page's token:** sound. I checked it against `page.ts`, `page-tokens.ts` and `send.ts`. The token read uses `call.hosts`, so `graph.facebook.com` beside the request's own host is right and needed. `me/accounts` with `fields` passes `isPlainMetaRead`. The new `not_configured` is also right for a reused `meta_ads`, since both connectors use the same client.
- **S07e, S07b, upload addresses:** sound. `secretsKeysProblem()` exists in `secret-box.ts`. Without a row, YouTube's `www.googleapis.com` counts as a whole; that can only give a needless `lost`, and nothing is uploaded there before its row exists. The names of the three functions agree in both briefs.
- **`moved` beside `stale`:** they agree in S06, S06b, S08 and S09, but for finding 1.
- **One question for each network, `tell`, `stored`:** they agree between S06, S07c, S09 and S09d, but for finding 2.
- **S09d, can the chain die?** Not from the keys. `bulk` has one place a company (`perTenant: 1`), so keys `#1` and `#2` never run at the same moment and take each other's place. A crash between `send` and `complete` (run.ts:414-419) heals by the repeat. If all five attempts fail, the next tick starts a new chain.
- **Can it double?** At most two waiting jobs, and one again after the next wake, as the brief says. A tick that loses its `again` is covered by the 10-minute limit.
- **Can it starve others?** No. Each `again` is a new job, so other `bulk` jobs of the company get their turn between runs. In the cron drain, one hang takes about 5 of the 12 s. After that the check needs 7 s and waits 60 s.
- **`endsAt`:** right. `runHandler` knows `limitMs`, and the drain gives `min(20 s, left())` and starts a job with 3 s left.
- **S09e, a sign-in in use:** none can be removed. A channel that is `active`, `paused` or `sign_in_again` names its connection, and `add` and the removal meet on the connection's row lock.
- **S09e, one just being connected:** *Connect* takes over only connections that never got a token, and the job leaves those alone. One harmless case stays. Somebody starts a new sign-in on an old unused connection from the general Connections page, and the job runs in those minutes. That sign-in fails and is started again; nothing in use is lost.
- **S09e in plan.json:** complete. The dependency on S09d brings S08b with it. S13 now waits for S09e, and the review list names it. The protect list fits, and `packages/jobs` is rightly closed. The step can be built once finding 5 is in.

## Ready

- **As they stand:** TPO1S06, S06b, S06c, S07, S07b, S07c, S07d, S07e, S08, S08b, S09c, and the changes in plan.json. TPO1S08b.md:85 lacks a comma after "(TPO1S08c)".
- **Once their sentences are in:** TPO1S09 (1, 2, 3), TPO1S09d (3, 4), TPO1S09e (5).

## Not read

- In full: the unchanged briefs S01, S02, S04, S04b, S10, S12, S14 to S17 and S18 to S21. I searched most of them (not S18b, S19b) for the changed names and found no conflict. Of S03, S05, S08c, S11, S13 and S18b I read the "What to build" part.
- Not opened: design part 58 beyond a few lines, and the research pages.