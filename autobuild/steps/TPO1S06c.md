# TPO1S06c · Connecting: the sign-in of a channel, and the unfinished ones

## Outcome

A company can start a sign-in for a network or for one channel, never on a connection that belongs to advertising, and broken starts do not pile up.

## Read

- autobuild/SPEC.md Q58.104; docs/design/part-58.md 7.3 (Connecting), section 8 (row `connect`)
- packages/server/src/connectors/oauth/start.ts (`back`; `ConnectionNotFoundError` for a connection that is gone), connectors/store.ts lines 101 to 235 and 670 to 708 (locks, input errors)
- packages/server/src/posts/channels/{answer,store,networks}.ts (TPO1S06, TPO1S07d), posts/fake/ (TPO1S07c)
- autobuild/reports/TPO1.proven.md, S-P5, S-P6, S-P7; their test `oauth-start.test.ts` in autobuild/reports/TPO1.proven-tests.patch

## Owns

- packages/server/src/posts/channels/connect.ts; packages/server/test/posts/connect.test.ts

## Do not change

- packages/server/src/connectors/**; posts/transport.ts; what TPO1S06 decided.

## What to build

With the tenant's handle and an actor, writes by `commitChange`; the procedure is TPO1S13's.

- **`connect({ network })`** refuses a network whose state (networks.ts) is not `ready` with that word, before anything is made. Else it makes a connection of the network's connector and starts the sign-in with `back: 'post_channels'`. It takes the starter's own
  connection that never got a token before it makes a new one. The limit of twenty live states a company stays; `connections.start` of other connectors is not changed. With the pretended networks on, the answer's address goes through the
  function of posts/fake/ that TPO1S07c wrote for it; nothing else here knows of them.
- **At most 5 a network without a channel**, else `unfinished_limit`. **Signed-in ones without a channel count too** (`unfinished`), not only those that never got a token: their tokens live. `createConnection` has a change of its own, so presses at once all pass the first count: **the 5 are counted again under the tenant's lock after the creation**; over the limit this press deletes its own connection in that change and answers `unfinished_limit`. The way out is `remove({ connectionId })` (TPO1S08b).
- **Who takes over a connection first raises its `version`** (`updateConnection` with the expected version and nothing else; on a conflict look again), before `startOAuthFlow`. The audit row cannot show it: `startOAuthFlow` stores the state first and writes `connection.oauth.start` afterwards.
- **When the start fails** (`oauth_state_limit`, `not_configured`) a press deletes only the connection **it made itself**, in a change of its own in connect.ts (`removeConnection` takes no condition): under the row's lock, only while `version` is still the one it was created with, it has no token and no channel names it; else it stays,
  and the limit of 5 holds it. A connection taken over is never deleted by the press that took it over. Proven today: 30 of 30 unfinished connections stay (S-P7), and after twenty starts by one member a colleague is refused and the colleague's connection stays behind (S-P6).
- **`connect({ channelId })`** signs in again on the channel's own connection when that is of our connector. **On a reused advertising connection, with none, or with an id whose connection is gone, it
  makes a connection of our own connector**: a new sign-in on advertising's would put another person under it (DECISIONS line). Own means: `NOT_FOUND` never comes from a dead connection id. The channel is not touched yet. A `removed` channel is refused: its way is `connect({ network })`.
- **`unfinished`**: signed-in connections of our connectors that no channel names, with their id, network and since when.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. **You never run the full verify and never wait for one**, whatever `autobuild/RULES.md` says: the track session runs it for the group (`autobuild/RUN.md`, "One full verify for a group") and puts its line in.
  Run the commands this step's gate has and the tests of every package you touched, and write in the place of that line, alone on its line, `Verify: shared, not run by the builder`.
- A new test file that mocks, stubs, spies, sets an environment variable or changes module state starts and ends with the undo block of `packages/server/test/connectors/social-connectors.test.ts`; `pnpm test tools/test/vitest-projects.test.ts` proves it. The count baseline is the session's.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report, for the session's run. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S06c: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Press twice at every await. Can a start end on a connection another module uses, or delete one a sign-in is on its way to?
- **You do not run the full verify either.** If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S06c.review.md`: `Verify: not run, <the commands you ran>`.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- `connect({ channelId })` on a reused `meta_ads` connection leaves its box, `connected_by` and version as they were; on a channel whose connection was deleted (the id still in the row, and null): an address, never `NOT_FOUND`
- S-P7: 30 broken starts by one person leave 1 connection of a network; by six people 5, and the sixth gets `unfinished_limit`; six people at once: 5 connections; five signed-in ones without a channel: the same refusal
- S-P6: after twenty live states of one member a colleague's `connect` answers `oauth_state_limit` and leaves no connection; another company can start; a network `not_built` or `not_configured`: refused with that word, no connection, no state
- two presses of one person at once with one free state: the one that got the address can finish its sign-in; a gate after press 2 stored its state and before its change, and press 1 is refused there: the connection stays and press 2 gets its address
- `unfinished` lists signed-in connections of our connectors without a channel only: none of advertising, none that never got a token, none of another company

## Out of scope

- Taking an unfinished sign-in away (TPO1S08b), after 7 days by itself (TPO1S09d); the list for people (TPO1S06b).
