No changes needed.

Verify: not run, `pnpm test packages/server/test/connectors/oauth-return.test.ts packages/server/test/connectors/oauth-golden.test.ts packages/server/test/procedures/connections-oauth.test.ts packages/server/test/isolation/oauth.test.ts` (4 files, 294 tests passed, exit 0). Nothing was changed, so the static checks and the other tests were not run again.

What was checked, by reading the diff, the three source files whole, the callers and the new test file:

- **An address of an attacker's choice.** `Location` is a constant of `OAUTH_BACK_PATHS` or `OAUTH_SETTINGS_PATH`, followed by `oauth` and `code`; the code is held to `[a-z0-9_]{1,60}`. No text of the box, the state row, the query, a header or the host gets into the path.
  - The key counts only as an own member of the opened box and an own member of the table.
  - The box is authenticated for the tenant and the hash of its state, so a copied one does not open.
- **Who can name the key.** `connections.oauth.start` and the calendar procedure build their input member by member. `connectCalendar` spreads its input into `startOAuthFlow`, but its type has no `back` and its one caller passes four named members.
- **The order of the checks.** Compared with the code before the step: session, box, user, workspace, features, grant, take, second box, vendor error, target, code, connection, client, exchange, store. All as they were. `tenant.id` became `row.tenantId`, after the two were found equal.
- **Outcomes that are sent back.** Every `failed(...)` and the `ok` pass through the one place that adds the page; `invalid` and `network` do not get it. A throw ends in the route's catch, on `/settings/connections`, as the brief says.
  - One outcome sent back is in no row of the table: `storeTokens` refusing with a `ConnectionInputError` (`oauth_off`, the connector left the registry during the exchange). It takes the same path, so it is right by reading; no test reaches it.
- **Hop 1.** `oauthForward` is unchanged by the step; its address holds no page and no key.
- **Old states and the old reader.** The code before the step reads `verifier`, `userId` and `host` by name and ignores other members. A box without the key gives the default page, which the suite shows. The builder's crossed run of the old and new release was not repeated.
- **The tests.** They go through both routes and compare the whole `Location`. The undo block is there. No existing test and no path of the `protect` list was changed. The builder's planted faults were not repeated.
- **Copied code**: none, so no `THIRD_PARTY.md` row is due.

Changed frozen files: none.

Open points: the outcome `oauth_off` of `storeTokens` has no case of its own with a `post_channels` flow (low; same code path as the tested ones).
Open points: `/settings/post-channels` does not exist until TPO1S15. No code starts a flow with the key before TPO1S06c, so nobody is sent there yet.
For Fable: `connectCalendar` (`packages/server/src/schedule/calendars/link.ts`) spreads its input into `startOAuthFlow`. It is safe today; look again if a later step lets a caller pass more members.
For Fable: the page comes from the box read at the peek, not at the take. Both are the row of the same state hash and no deployed code rewrites a box, so they cannot differ in use; please confirm.
