**TPO1 check of S06, S09, S09d, S09c (read-only; nothing edited or run)**

**None of the four is ready as it stands.** S06 needs two sentences, S09 two, S09d three and S09c one. There are eight findings, four of them MUST. No step has to be split. S09d is the fullest; if one must shrink, move "unused sign-ins" out of it.

`packages/server/src/posts/` does not exist yet. Everything about S03 to S08c is therefore read from their briefs. Only `connectors/`, `packages/jobs`, `packages/posts` and `tools/kpi` were read as code.

## 1. MUST · TPO1S06.md:30-33 (answer.ts), used by TPO1S09.md:27-28
**An older answer brings a dead channel back to `active`.**
1. The check, or `test`, asks `accounts` and gets a list with the page in it.
2. Before it writes, a call through the door is answered 190/492, or 401 for the stored token. `channelsDown` sets `sign_in_again`.
3. The older answer is written. `connected_at` is not later than `since`, and `refresh_failed_at` is null, because neither signal touches those columns. The channel becomes `active` again.

It then stays dead but shown as healthy until the next call or check. This also breaks KPO11's "0 calls after the first signal".

Add to "To become `active`":
> "Besides, the channel's `status` and `version` must still be those read before the first question was sent, else the answer is `stale`: a dead token or a lost page seen by another call in between changes neither `connected_at` nor `refresh_failed_at`, and nothing else would show it."

Add to Done when, in S06 with a plain SQL turn and in S09 with the real signals:
> "a channel turned to `sign_in_again` between the answer and the change, by 401 and by 190/492: it stays `sign_in_again`."

## 2. MUST · TPO1S06.md:48 ("asks once") and TPO1S09.md:27 ("asks `accounts` once")
**One question cannot speak for Facebook and Instagram.**
- `sendForSignIn` takes one `network` and applies that network's feature and switch (S07).
- `pretendedWire(network)` lists only its own network's accounts (packages/posts/src/stand-in/wire.ts:195-199). S07c keeps one state file per network.
- If the check asks as Facebook, Instagram's channel is "not listed". It never comes back from `sign_in_again`, and a `blocked` page is never seen.
- If Facebook is switched off, that counts as "answered" for the whole connection. Instagram is then not looked at.

For both briefs:
> "`accounts` is asked once for **each network that has a channel on this connection**, with that network's name. Its answer, its switch or its missing feature judges only that network's channels, and in the check `checked_at` and `check_due_at` are written for each network by its own outcome; `checkConnection` answers `'missed'` when one of them was missed."

Add to S09 Done when:
> "Facebook switched off, Instagram on: Instagram is asked and written."

## 3. SHOULD · TPO1S06.md:37-38
**The list has no end.** "An empty page is no end while `next` is there" has no limit. A vendor that repeats a `next` keeps `found`, `add` and `test` asking for ever; only the check has `until`.

> "A `next` that was already followed, or more than 200 pages, ends the question as an incomplete list."

Inferred, no sentence proposed: a Google sign-in with dozens of accounts needs one call an account. It may never finish inside one check, so it is a miss every hour and its lost pages and end warnings never come. Let S09 report it as `For the live check:`.

## 4. SHOULD · TPO1S09.md:13, 27, 29-31, with TPO1S09d.md:34
**Two places turn the same `sign_in`, and two briefs claim the same columns.**
- S09 gives the turn to the door and also counts the check as a signal of its own.
- `tell` is read once a run and handed to `checkConnection`, but the door has no member for it. The door would read all members after the last answer, which S09d:34 forbids.
- "It alone writes `checked_at` and `check_due_at`" contradicts S06:31, where answer.ts writes them for `add` and `test`.

Sentences for S09:
> "The door alone turns on `sign_in` and `account_missing`, for both doors. Both get an optional member `tell` (this step may add it in transport.ts): given, it is used, else the door reads it before the change; `checkConnection` and `test` hand theirs on and do not turn a second time. The door's answer says whether the refused token was still the stored one."

> "In the check it alone writes both columns; for `add`, `test` and going on, answer.ts writes them (TPO1S06)."

## 5. MUST · TPO1S09d.md:32-33
**The run's end is not 20 s on the hosted app, and a job cannot know it.**
- Hosted, the queue is drained by the cron route with at most 12 s: packages/server/src/routes/cron.ts:34, and packages/jobs/src/drain.ts:184, `min(20 s, left())`. A job may start with only 3 s left. docs/ACCOUNTS.md:24 says no worker exists on Render yet.
- `JobContext` has a `signal` but no end time.

What goes wrong:
1. `until` is set to start + 20 s, and a vendor hangs.
2. The run is cut at 12 s and counts as `failed`, and its `again` is lost.
3. It is retried. After 5 attempts it goes to the dead queue.

> "The run's end is the job's real limit, not 20 s: `JobContext` gets an optional `endsAt` (ms), set in `runHandler` from `limitMs`; `until` is `ctx.endsAt`. The drain of the cron route gives at most 12 s and may start a job with 3 s left: then nothing is asked and the run answers `again`."

- Add to Owns: "`endsAt` in packages/jobs/src/{registry,run}.ts, with one case in packages/jobs/test".
- Add `packages/jobs/test` to the step's test command in plan.json.
- Add to Done when: "with `timeLimitMs` 12,000 and a vendor that hangs: the run ends as `again`, not as failed".
- The brief names no queue. `automation` has one place a tenant and also carries workflows (reason in the comment on `webhooks`, packages/db/src/queue.ts). Add: "Queue `bulk`."

## 6. MUST · TPO1S09d.md:33, 39
**`again` chains pile up without end.**
- The queue's key is `<job>:<event or tenant>#<n>`, and a plain `again` takes `n + 1` (packages/jobs/src/run.ts:189-196, registry.ts:28-36).
- While a miss stands (a vendor down, or `facts` answered 403 for weeks), each start of the schedule sees a near `check_due_at` in the rows and starts its own hourly chain beside the old one. Each `wantCheck` job does the same under its event's key.
- After ten days about 24 chains wake at the same minute.

> "Every `again` carries `loop: true` (packages/jobs/src/registry.ts: only so is there one chain a tenant). A run started by an event (`wantCheck`) answers `again` only without a wait; a later look is left to the schedule's chain, as `totals.sync` leaves it."

Add to Done when:
> "a vendor that hangs over five starts of the schedule and three `wantCheck`: one waiting job of the tenant's chain, one question an hour."

## 7. SHOULD · TPO1S09d.md:32-38
**One connection's error, or a revoke, takes the run from the others.**
- The brief does not say what a throw does. An example is `facts` over the 16 kB check of 5802, or a wire that throws. The lane stops, both columns stay old, and that connection stands first again every time. The error's message goes to the queue's failure row after scrubbing.
- Removing an unused sign-in calls the vendor's revoke, up to 10 s (`OAUTH_TIMEOUT_MS`, connectors/oauth/flow.ts:65). No rule reserves time for it.

> "An error of one connection stops no other: it counts as a miss, both columns written in a change of their own, and the run fails only at its end with a fixed text and the error's class, as connections-oauth-refresh.ts does. Unused sign-ins come after the lanes, one at a time, each only while 12 s are left before `until`, or while its vendor needs no revoke."

If finding 5 is taken, 12 s are never left in the drain. Then write "while the revoke's own time and 1 s are left".

## 8. SHOULD · TPO1S09c.md:25-34
**The clock and the hang cannot be real.**
- S07 fixes a read at 5 s and lets no caller change it. "One network hangs for a day" is then at least 24 × 5 s a history, against "about a minute" for 1,000 histories.
- `connected_at`, `refreshed_at` and `updated_at` come from Postgres `now()`, which a moved clock in Node does not move. `packages` is protected, so S09c cannot repair this. (Inferred from the briefs and the store's SQL.)

> "A network that hangs is answered behind the gate at once with `EgressError('timeout')`, never by waiting. Time passes by taking the same hours off every stored time of a history's rows (channels, connection, `integration_oauth`, notices, waiting jobs), since Postgres's `now()` cannot be moved."

## Your questions, where there is no finding
- **Names and lock order:** S06's lock order fits `lockLeased` and `markRefreshFailed`. `since` is the connection row's `updated_at`, set by the same `now()` as `connected_at` and `refreshed_at` in `storeTokens`, so S06's and S09's comparisons are right in milliseconds.
- **Files and checks:** I found no check that demands an unnamed file, apart from `packages/jobs` in finding 5. The K1 job entry is named, and no test lists the schedules.
- **Another tenant:** no way found. All four work through the tenant's handle, and the job reads what is due from the tenant's own rows.
- **Tokens, vendor text, addresses:** no way found into an answer, log or row. The one weak place is the job's error text (finding 7).
- **A late 401 after a new sign-in, a renewal or a moved channel:** covered by S09. A new sign-in while a question is out is covered by S09d.
