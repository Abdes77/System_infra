# TPO1S08 · A sign-in or a channel goes down

## Outcome

When a sign-in goes, every channel on it stops in the same change, in every process, and everybody who builds on channels can hang something into that change.

## Read

- docs/design/part-58.md 7.3 (Token, Removing an advertising connection), section 8 "Events"; autobuild/SPEC.md Q58.105, second sentence
- packages/server/src/connectors/store.ts lines 490 to 680; connectors/oauth/store.ts lines 414 to 542 (`markRefreshFailed`, `pauseRefresh`)
- packages/server/src/jobs/index.ts from line 70, packages/server/src/app.ts around line 205, packages/server/test/request-path/one-reporter.test.ts lines 205 to 262
- packages/server/src/posts/channels/{answer,store,set}.ts, posts/seams.ts; packages/server/src/tenant-admins.ts and packages/db/src/tenant-db.ts lines 67 to 83 (why nothing else is read inside the change)

## Owns

- packages/server/src/connectors/down.ts (new) and its calls in connectors/store.ts and connectors/oauth/store.ts
- packages/server/src/posts/channels/down.ts, `pause` in channels/set.ts, packages/server/src/posts/register.ts (new) and its calls in jobs/index.ts and app.ts; packages/server/src/posts/seams.ts (one point)
- packages/server/test/connectors/connection-down.test.ts, packages/server/test/posts/down.test.ts; one case in one-reporter.test.ts

## Do not change

- Existing tests of connections, OAuth and advertising. `connectors/` imports nothing of `posts/`.

## What to build

- **`connectors/down.ts`**: a list `onConnectionDown({ before(db, { connectionId }), apply(tx, { connectionId, why, actor, prepared }) })`. **`before` runs before the change, with no transaction open**, and reads what `apply` needs (TPO1S08c: whom to tell); it looks first whether a channel names the connection, and reads no member when none does. `apply` runs **inside the change** that removes a connection,
  disables it or marks its renewal as refused, after the connection's own rows (lock order: connection, `integration_oauth`, channels in the order of their ids), and **opens no second connection to the company's database**: reading the admins takes one transaction a member, the change may last 5 s, and
  a database of its own has a pool of 3. What `apply` answers goes back to the caller (`{ told }`, TPO1S08c). **It stands in `markRefreshFailed` alone, never in `pauseRefresh`**: a paused renewal is no loss (our client was refused, or a code nobody listed), and the customer is told nothing. `why` can be `oauth_refresh_refused` too (a day of such refusals); the vendor's own code (`vendorCode`) goes into the row and the audit entry as today, into no event and no notice. A hook that throws fails the change. When `apply` turns a channel for which `before` prepared nothing (it was added in between), the change is given up and started once more from `before`.
- **`channelsDown(tx, { target, to, reason, actor, tell })`** in `channels/down.ts` is the one way down and answers the channels it turned. `target` is `{ connectionId }` or `{ channelId }`; `actor` is for the audit row (`TenantWriteTx` carries none); `tell` is what was read before the change (TPO1S08c),
  null for `paused` and `removed`, where nobody is told. **A sign-in is one for all its channels**: Facebook and
  Instagram share one, so whatever says that it is dead turns every active channel on it in one change; only `pause`, `remove` and a missing account (TPO1S09) turn a single one. **One table of moves**:
  to `sign_in_again` from `active` only; to `paused` from `active` and `sign_in_again`; to `removed` from every other status, and `removed` clears `connection_id`. So a pause while the sign-in is lost holds: nobody's sign-in and no check undoes it. It does
  `update … where status = any(<from>) returning`, and each move raises `version` (as answer.ts does on the way back to `active`, TPO1S06); only who turned a channel goes on: the list `onChannelDown` (TPO6 puts the route of the comments there), the audit row, and for `sign_in_again` the
  event `posts.channel.lost { channelId, connectionId, reason }` of design section 8, ids and our code only.
- Posting hangs `channelsDown` with the connection, `sign_in_again` and `why` into `onConnectionDown`. **When the connection is deleted, `connection_id` becomes null in every channel that names it, whatever its status**: else *Sign in again* asks for a connection that is gone.
- **`registerPosts()`** in `posts/register.ts` does that hanging, once, however often it is called. `registerServerJobs()` and `createApp` both call it: a process that renews or removes a connection
  without having loaded posting would skip the turn silently. `down.ts` says in one log line when a connection of a posting connector goes down and nobody listens; it knows one by the feature `posts.core` of its definition, since connectors/ imports nothing of posts/.
- `pause` goes through `channelsDown`; going on again through answer.ts, as TPO1S06b wrote it. A loss that comes from an answer (TPO1S09) passes the comparison of answer.ts first, under its locks.
- Seam `renewalHook` in `postSeams`: the hanging for a refused renewal, for the planted fault of TPO1S09b.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole took 111 minutes here with two test workers (6,673 s), and a background command lasts 120 at most, so **expect it to be cut off once**; that is no failure.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S08 >> .tmp/verify-TPO1S08.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S08.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes: `timeout 590 sh -c 'while pgrep -f "[t]po1-verify.mjs TPO1S08" >/dev/null; do sleep 10; done'; tail -3 .tmp/verify-TPO1S08.log`.
  **Only a run that was cut off goes on** (time limit, restart, signal): nothing runs any more and the log does not end with an `exit` line, or ends with `exit 143`. Start the same command again: it goes on with the missing parts, and repeats nothing that is green. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S08.md`, alone on its line.
- **When your prompt says that the full verify is shared** (with TPO1S12b; `autobuild/RUN.md`, "One full verify for a group"), do not run it. Run the commands this step's gate has, and the tests of every package you touched, and write in the place of its line `Verify: shared, not run by the builder`. The track session runs it once on the commit that holds the whole group, after the reviews, and puts the line in. The reviewer then starts none either. Without that sentence in your prompt you run it yourself, as above.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S08: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Look for a way in which a connection dies and a channel on it stays `active`: another writer of those rows, a script, the staff side, a tenant's restore.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes about 111 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S08.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S08.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- each way a connection goes (removed, disabled, renewal refused by the job and by a call): one change, both its channels (Facebook and Instagram) `sign_in_again`, `onChannelDown` and the event once each, B untouched; **a renewal that is paused (`invalid_client`; an unlisted code): nothing turned, no hook called, no member read**; marked after a day as `oauth_refresh_refused`: turned, with that word
- the table of moves, each pair of statuses, with the audit row, `onChannelDown` and `version`; lost, paused, then a sign-in that lists the page and `test`: stays `paused`
- a dead connection removed while its channel is `sign_in_again` or `paused`: `connection_id` is null, and `connect({ channelId })` answers an address
- a connection no channel names: no member is read; the audit row of a turn names the actor of the change; the company's pool has one connection: removed, disabled and a refused renewal each pass, `before` was called with no transaction open; a channel added between `before` and the change is turned too
- with a hook that throws, the connection is still there and the channels are `active`
- both real entries (the worker's and the app's start) have the hook; without it the log line appears
- two processes turn the same connection at once: one event a channel
- the event and the audit row hold no name, address or text of a network
- advertising's and the connectors' suites pass unedited

## Out of scope

- Reuse, removing, revoking (TPO1S08b); notices (TPO1S08c); the check, the signal of a call through the door (TPO1S09).
