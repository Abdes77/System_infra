STATUS: DONE

Verify: exit 0, in parts (3 and 8 shards, run 2, files f9b04f0b6997909a, packages 62711e4912e9ae4a), 6558 s, 150757 tests passed, 89 skipped

Shared: TPO1S14, TPO1S10, TPO1S01b, run on what 9079962e56 holds
Shared files (found on 30 December 2026, order 159 wants steps of one run to own different files): `docs/DECISIONS.md`; one line of `docs/ARCHITECTURE.md` with TPO1S01b. By order 1214 shared lists do not count, and no run of its own is owed.

Built: the step of `autobuild/handoff/TPO1/group-1.patch`, brought onto the code after the merge of main 4117a9995. `StartOAuthFlowInput.back?: 'post_channels'` is sealed in the state's first box, beside `verifier`, `userId` and `host`, and nowhere else. The closed table `OAUTH_BACK_PATHS` is in `oauth/start.ts`. `finishOAuthFlow` (`oauth/callback.ts`) adds the page to every outcome that is sent back and whose box opened, at one place; the route sends the browser there. The caller of the key comes with TPO1S06c, the page with TPO1S15.

How the patch was joined:
- The route and `docs/ARCHITECTURE.md` went in as they were; the three lines of `docs/DECISIONS.md` stand at the end, under `## Final build, track TPO1`.
- `start.ts`: `main`'s code whole, with the second box `connection` and its owner; the patch added the table, the check of the key and the member of the first box.
- `callback.ts`: `finishState` holds `main`'s steps in `main`'s order (`openStateTarget`, `targetFits`, `...signInTarget(connection, def)`, the catch of `OAuthHostChangedError`). `oauthForward` and `servedElsewhere` are unchanged.
- `oauth-return.test.ts`: the undo block, and seven more cases (94 now). The changes are uncommitted on the HEAD the step started at; no `git am` was used.

Commands:
- The gate's test command, `pnpm test packages/server/test/connectors packages/server/test/procedures/connections-oauth.test.ts packages/server/test/isolation/oauth.test.ts packages/server/test/routes`: `Test Files 40 passed (40)`, `Tests 1552 passed (1552)`, exit 0. After it one helper of the new test file (`longHost`) was written more simply; the next run holds the finished file.
- `pnpm test packages/server/test tools/test/vitest-projects.test.ts`, on the finished work, every test of the package touched: `Test Files 1172 passed | 32 skipped (1204)`, `Tests 32161 passed | 67 skipped (32228)`, 56 minutes, none failed. This step skips nothing; the skipped ones were not looked at one by one (the log names live checks without a key among them).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, on the finished work: exit 0 each.

## Done when

- **Every row of the table passes.** `packages/server/test/connectors/oauth-return.test.ts`, 94 cases, through both routes, the whole `Location` compared. Each answer is checked for `cache-control: no-store` and `referrer-policy: no-referrer`; each final address for `oauth` and `code` only, and no state, connection id or authorization code. The new cases:
  - After the take, all to `/settings/post-channels` with `oauth_state_invalid`, the state spent: the connection has another connector; the state was led to another connection; the second box does not open; the second box is another state's (none of these with an exchange); another connector during the exchange (one exchange). All rows of that table now also check that no token was stored.
  - Hop 1 for a tenant of another region (`APP_REGION` set to `na` for that hop, with an `auth_code` so that the region is asked): the whole forward address compared, no page and no key in it.
  - Size: a flow through `startOAuthFlow` with `post_channels`, a workspace host and two account hosts of 253 characters and a connector key of 40 is stored, and stays within the 2,048 bytes with the longest key id added.
  - The second box holds the connection and the connector only.
- **The existing tests pass unedited.** `git status` shows one new file under `packages/server/test` and no changed one; the runs above hold the golden test, both hops and `connections-oauth.test.ts`.
- **A state of the old release finishes, and the old reader ignores the member.** Shown again with the real `start.ts` and `callback.ts` of HEAD beside the new ones, by a scratch test that is removed: old start and new finish gave `{ kind: 'ok' }`; new start with the key and old finish gave `{ kind: 'ok' }`. In the suite: "a state of the release before: its box without a key finishes and fails as it did" (a state with the first box alone).

Do the tests catch a fault? Eleven were planted one at a time, and each made 1 to 49 cases fail: any text of the box as a page, inherited members of the table, refusals without the page, the page from the query, the connector not compared, the second box's code changed, the catch of `OAuthHostChangedError` removed, the key in the second box, the key in the forward address, the start without its check, the other region's tenant read. The source had the same checksum before and after.

Searched for existing code (rule 14): not applicable, the step extends the platform's own sign-in.

Deviations: a key of 2,000 characters cannot be in a stored box: `oauth_states_box_check` holds a box to 2,048 bytes. The test holds that refusal, and that 1,000 characters go to `/settings/connections` (DECISIONS line).
Deviations: `back: 'connections'` is a `TypeError`: the default is left out, never named (DECISIONS line).
Deviations: one sentence in `docs/ARCHITECTURE.md`, "OAuth connections", from the patch.
Deviations: the patch was applied with `git apply` and by hand, not with `git am`, so that no commit was made.
Skipped: none

Open points: the `429` and `503` of hop 1 have no case of their own with a `post_channels` flow. That code is unchanged and its existing tests pass.
Open points: the gate asks for a line that begins `Verify: exit 0, in parts`; the track session writes it in place of the line above.
For Fable: `finishOAuthFlow` is split: `finishState` holds the steps, and the outer function adds the page read from the box opened at the peek, not at the take. Please confirm that no check changed its order.
For Fable: a throw goes to `/settings/connections` even when the box had been opened, as the spec says; somebody who came from the page of the channels then lands on the other page.
For the live check: none
Plan changes needed: none
