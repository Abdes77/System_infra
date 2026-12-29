# TPO1S14 · Where a sign-in comes back to

## Outcome

A sign-in started on the page of the channels ends there, whatever happened on the way, and nobody can choose another place.

## Read

- autobuild/SPEC.md Q58.112; docs/design/part-58.md 7.3 "Way back"
- packages/server/src/connectors/oauth/{start,callback,state}.ts; packages/server/src/routes/oauth-callback.ts, all
- packages/server/test/connectors/oauth-golden.test.ts lines 148 to 168 and 648 to 698; packages/server/test/procedures/connections-oauth.test.ts lines 294 to 319; packages/server/test/isolation/oauth.test.ts (the attacks already pinned)

## Owns

- packages/server/src/connectors/oauth/{start,callback}.ts; packages/server/src/routes/oauth-callback.ts; packages/server/test/connectors/oauth-return.test.ts

## Do not change

- The other files of `oauth/` (TPO1S05); the contract: no procedure takes the key; the checks of state, session, tenant, host and one-time use; any existing test.

## What to build

- `StartOAuthFlowInput.back?: 'post_channels'`; a value outside the closed table is a `TypeError`. The way back `connections` is the **default and is not written
  anywhere**: neither in the box nor in the outcome. The spec would seal it too, but two unchanged tests compare exactly (`connections-oauth.test.ts`: the box holds
  `host`, `userId`, `verifier`; `oauth-golden.json`: the outcomes), and a state from before this change then has the form of a default one (DECISIONS line).
- With `post_channels` the key is a member of the sealed box and of nothing else: not of the vendor's address, the forward address, the audit row or an event.
- `callback.ts` maps the key to a constant with `Object.hasOwn`: `/settings/post-channels`. Every `FinishOutcome` that is sent back **and whose box was
  opened** carries it, the refusals of `finisherOf` before the take included.
- To `/settings/connections`: no key, an unknown key, a box that does not open, a thrown error. `400`, `403`, `429`, `503` stay as they are (the `429` is hop 1's, by `busySeconds` of middleware/busy.ts; a save held up by a restore in hop 2 is a thrown error like any other).

The table to test, all flows started with `post_channels` unless said, the whole `Location` compared:

| Input | Expected |
| --- | --- |
| ok | `/settings/post-channels?oauth=ok` |
| before the take: no session, another member, no grant, `connectors.oauth` off, workspace locked, connector off | the same page, `failed&code=…`, the state still there |
| after it: vendor error, bad code, connection gone or disabled, not configured, token refused, each gate code, the connection's box does not open | the same page, the state spent |
| a second finish at the same moment, the take answers null | the same page, one exchange |
| `400` cases, `403 NETWORK_NOT_ALLOWED` | unchanged, no `Location` |
| a throw inside `finishOAuthFlow` | `/settings/connections?oauth=failed&code=oauth_error` |
| a box sealed with `__proto__`, `constructor`, `toString`, `POST_CHANNELS`, `/evil`, `//evil.example`, an empty text, 2,000 characters | `/settings/connections` |
| a box without the key; one that does not open; one copied from another state or tenant | `/settings/connections`, or `400` as today |
| `back`, `return`, `redirect_uri` in the query of both hops; `X-Forwarded-Host`, `Referer` | no effect; the address holds `oauth` and `code` only |
| `connections.oauth.start` with an extra member `back` | refused or ignored; the box has today's three members |
| calendars (`schedule/calendars/link.ts`), advertising | as today |

Every row also has `cache-control: no-store`, `referrer-policy: no-referrer`, and no `state`, `connectionId` or authorization code in the final address.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. **You never run the full verify and never wait for one**, whatever `autobuild/RULES.md` says: the track session runs it for the group (`autobuild/RUN.md`, "One full verify for a group") and puts its line in.
  Run the commands this step's gate has and the tests of every package you touched, and write in the place of that line, alone on its line, `Verify: shared, not run by the builder`.
- A new test file that mocks, stubs, spies, sets an environment variable or changes module state starts and ends with the undo block of `packages/server/test/connectors/social-connectors.test.ts`; `pnpm test tools/test/vitest-projects.test.ts` proves it. The count baseline is the session's.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report, for the session's run. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S14: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. This changes the sign-in. Try to make the finish go to an address of your choice, through the state, the box, the host and the query. Look for an outcome that is sent back and is not in the table.
- **You do not run the full verify either.** If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S14.review.md`: `Verify: not run, <the commands you ran>`.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- every row of the table passes
- the existing tests of the two hops, the golden test and `connections-oauth.test.ts` pass unedited
- a state made by the old release finishes, and the old reader of the box ignores the new member

## After the merge of main 4117a9995

The step is built: `autobuild/handoff/TPO1/group-1.patch`, by `git am --3way --keep-cr`. The route and docs/ARCHITECTURE.md go in as they are; three files conflict. `main`'s code stands whole, the patch goes into it:

- **docs/DECISIONS.md**: `main`'s lines stay; the patch's three go to the end, under `## Final build, track TPO1`.
- **start.ts**: a state has a second sealed box now, the member `connection` with an owner of its own (connection, connector, hosts). `back` goes into the first one, beside `verifier`, `userId` and `host`, and into nothing else.
- **callback.ts**: `finishState` takes `main`'s steps in their order, `openStateTarget`, `targetFits`, `...signInTarget(connection, def)` and the catch of `OAuthHostChangedError` included; the outer function adds the page alone. `oauthForward` stays `main`'s: it reads nothing of a tenant that another region serves.
- **oauth-return.test.ts**: the undo block, and more rows of "after it", all to the same page with `oauth_state_invalid`, the state spent: the connection has another connector by now; the second box does not open or is another state's (both without an exchange); the connection becomes another one during the exchange (one exchange, no token stored). And one of hop 1: for a tenant of another region the forward address holds no page and no key.
- The report's commands and counts are read again. `oauth_states_box_check` still holds the whole box to 2,048 bytes: `post_channels` beside both boxes fits, which a flow through `startOAuthFlow` shows.

## Out of scope

- The page (TPO1S15) and the caller of the key (TPO1S06c).
