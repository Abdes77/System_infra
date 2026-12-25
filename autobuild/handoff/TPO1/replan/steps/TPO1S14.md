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
- To `/settings/connections`: no key, an unknown key, a box that does not open, a thrown error. `400`, `403`, `429`, `503` stay as they are.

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

- First `pg_ctlcluster 16 main start`. A full `pnpm verify` takes **35 to 65 minutes here**, not the four that `autobuild/RULES.md` names, so the gate does not run it (`autobuild/CHAIN_C.md`,
  difference 8). You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 7,200,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S14.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S14.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S14.md`.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S14: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Fable, because this changes the sign-in. Try to make the finish go to an address of your choice, through the state, the box, the host and the query. Look for an outcome that is sent back and is not in the table.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 35 to 65 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S14.review.md`: `Verify: exit 0` after a full run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.
- When Fable stands above 70 % of its use, this review runs on Opus at high and `autobuild/FABLE_OWED.md` gets a line with TPO1S14 and its commits.

## Done when

- every row of the table passes
- the existing tests of the two hops, the golden test and `connections-oauth.test.ts` pass unedited
- a state made by the old release finishes, and the old reader of the box ignores the new member

## Out of scope

- The page (TPO1S15) and the caller of the key (TPO1S06c).
