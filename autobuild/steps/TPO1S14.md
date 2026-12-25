# TPO1S14 · Where a sign-in comes back to

## Outcome

A sign-in started on the page of the channels ends there, whatever happened on the way, and nobody can choose another place.

## Read

- autobuild/SPEC.md Q58.112; docs/design/part-58.md 7.3 "Way back"
- packages/server/src/connectors/oauth/{start,callback,state}.ts; packages/server/src/routes/oauth-callback.ts, all
- packages/server/test/connectors/oauth-golden.test.ts lines 140 to 160 and 640 to 690; packages/server/test/procedures/connections-oauth.test.ts lines 280 to 305; packages/server/test/isolation/oauth.test.ts (the attacks already pinned)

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

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole took 111 minutes here with two test workers (6,673 s), and a background command lasts 120 at most, so **expect it to be cut off once**; that is no failure.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S14 >> .tmp/verify-TPO1S14.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S14.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes: `timeout 590 sh -c 'while pgrep -f "[t]po1-verify.mjs TPO1S14" >/dev/null; do sleep 10; done'; tail -3 .tmp/verify-TPO1S14.log`.
  **Only a run that was cut off goes on** (time limit, restart, signal): nothing runs any more and the log does not end with an `exit` line, or ends with `exit 143`. Start the same command again: it goes on with the missing parts, and repeats nothing that is green. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S14.md`, alone on its line.
- **When your prompt says that the full verify is shared** (with TPO1S10 and TPO1S01b; `autobuild/RUN.md`, "One full verify for a group"), do not run it. Run the commands this step's gate has, and the tests of every package you touched, and write in the place of its line `Verify: shared, not run by the builder`. The track session runs it once on the commit that holds the whole group, after the reviews, and puts the line in. The reviewer then starts none either. Without that sentence in your prompt you run it yourself, as above.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S14: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. This changes the sign-in. Try to make the finish go to an address of your choice, through the state, the box, the host and the query. Look for an outcome that is sent back and is not in the table.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes about 111 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S14.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S14.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- every row of the table passes
- the existing tests of the two hops, the golden test and `connections-oauth.test.ts` pass unedited
- a state made by the old release finishes, and the old reader of the box ignores the new member

## Out of scope

- The page (TPO1S15) and the caller of the key (TPO1S06c).
