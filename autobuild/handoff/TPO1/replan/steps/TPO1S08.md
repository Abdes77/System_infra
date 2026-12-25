# TPO1S08 · A sign-in or a channel goes down

## Outcome

When a sign-in goes, every channel on it stops in the same change, in every process, and everybody who builds on channels can hang something into that change.

## Read

- docs/design/part-58.md 7.3 (Token, Removing an advertising connection), section 8 "Events"; autobuild/SPEC.md Q58.105, second sentence
- packages/server/src/connectors/store.ts lines 490 to 680; connectors/oauth/store.ts lines 390 to 444 (`markRefreshFailed`)
- packages/server/src/jobs/index.ts from line 70, packages/server/src/app.ts around line 203, packages/server/test/request-path/one-reporter.test.ts lines 205 to 262
- packages/server/src/posts/channels/{store,set}.ts, posts/seams.ts

## Owns

- packages/server/src/connectors/down.ts (new) and its calls in connectors/store.ts and connectors/oauth/store.ts
- packages/server/src/posts/channels/down.ts, `pause` in channels/set.ts, packages/server/src/posts/register.ts (new) and its calls in jobs/index.ts and app.ts; packages/server/src/posts/seams.ts (one point)
- packages/server/test/connectors/connection-down.test.ts, packages/server/test/posts/down.test.ts; one case in one-reporter.test.ts

## Do not change

- Existing tests of connections, OAuth and advertising. `connectors/` imports nothing of `posts/`.

## What to build

- **`connectors/down.ts`**: a list `onConnectionDown(fn(tx, { connectionId, why }))`, called **inside the change** that removes a connection, disables it or marks its renewal as refused, after the
  connection's own rows (lock order: connection, `integration_oauth`, channel). A hook that throws fails the change.
- **`channelsDown(tx, { connectionId } | { channelId }, to, reason)`** in `channels/down.ts` is the one way out of `active`. **A sign-in is one for all its channels**: Facebook and
  Instagram share one, so whatever says that it is dead turns every active channel on it in one change; only `pause`, `remove` and a missing account (TPO1S09) turn a single one. It does
  `update … where status = 'active' returning`; only who turned a channel goes on: the list `onChannelDown` (TPO6 puts the route of the comments there), the audit row, and for `sign_in_again` the
  event `posts.channel.lost { channelId, connectionId, reason }` of design section 8, ids and our code only.
- Posting hangs `channelsDown(tx, { connectionId }, 'sign_in_again', why)` into `onConnectionDown`.
- **`registerPosts()`** in `posts/register.ts` does that hanging, once, however often it is called. `registerServerJobs()` and `createApp` both call it: a process that renews or removes a connection
  without having loaded posting would skip the turn silently. `down.ts` says in one log line when a connection of a posting connector goes down and nobody listens.
- `pause` goes through `channelsDown`; going on again through the question of TPO1S06b.
- Seam `renewalHook` in `postSeams`: the hanging for a refused renewal, for the planted fault of TPO1S09c.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. A full `pnpm verify` takes **20 to 35 minutes here**, not the four that `autobuild/RULES.md` names, so the gate does not run it (`autobuild/CHAIN_C.md`,
  difference 8). You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 3,600,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S08.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S08.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S08.md`.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S08: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Look for a way in which a connection dies and a channel on it stays `active`: another writer of those rows, a script, the staff side, a tenant's restore.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 20 to 35 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S08.review.md`: `Verify: exit 0` after a full run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- each way a connection goes (removed, disabled, renewal refused by the job and by a call): one change, both its channels (Facebook and Instagram) `sign_in_again`, `onChannelDown` and the event once each, B untouched
- with a hook that throws, the connection is still there and the channels are `active`
- both real entries (the worker's and the app's start) have the hook; without it the log line appears
- two processes turn the same connection at once: one event a channel
- the event and the audit row hold no name, address or text of a network
- advertising's and the connectors' suites pass unedited

## Out of scope

- Reuse, removing, revoking (TPO1S08b); notices, the check, the signal of a call through the door (TPO1S09).
