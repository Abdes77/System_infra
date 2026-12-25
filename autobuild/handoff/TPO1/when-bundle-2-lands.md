# When chain F's bundle 2 is in `main`: what changes for track TPO1

> **Done on 25 December 2026** against `main` 67c333883b: every point below stands in the briefs. TPO1S09f is not needed, its change is in TPO1S09. TPO1-F3's repair came too. One statement below was wrong: when a LinkedIn token runs out by its date, the mark can come up to 24 and a half hours after the end, not within 24, so TPO1S09d has a rule of its own for it. History from here on.

Read on `origin/claude/chain-f-bundle-2` at 9db7de41e (25 December 2026, 10:23 UTC); neither is in `main` 1d977f9e2. It can still change: read it again after the merge. The repair of TPO1-F3 is **not** in it at this commit. No brief is written for this yet. A step already built by then gets its change as a step of its own or in the next step that owns the file.

## What the bundle does to a refused renewal

| The vendor says | Today | With the bundle |
| --- | --- | --- |
| `invalid_grant`, or no refresh token is held | marked, told | the same: `refresh_failed_at`, code `oauth_invalid_grant` or `oauth_no_refresh_token` |
| `invalid_client` and the like, a 401 without a code | marked, told | our fault: `pauseRefresh`, nobody at the customer is told, staff get `oauth_client_refused`. When others of the connector still refresh, after a day marked as `oauth_refresh_refused` |
| a code nobody listed, 403, 404, HTML; **at LinkedIn `invalid_request`, which it also says of a dead token** | marked, told | `pauseRefresh` (1 to 30 minutes); after 24 hours and 10 refusals marked as `oauth_refresh_refused` |
| 408, `temporarily_unavailable`, `server_error` | marked, told | nothing written |

- `pauseRefresh` writes `refresh_retry_at`, `refresh_tries`, `refresh_refused_since`, `refresh_refused_code` and **sets `refresh_failed_at` and `refresh_failed_code` to null**. For the code flow it never clears the mark of a dead token: with one of `DEAD_TOKEN_CODES` the vendor is not asked at all. It only clears marks an older version set for another code. No connection of ours can carry such a mark in production, as long as the bundle is there before our track is.
- So for our connectors **`refresh_failed_at` set still means "only a new sign-in helps"**, and null no longer means "the renewal works".
- `refreshConnection` has two new answers, both `transient`: `oauth_refresh_paused` and `oauth_refresh_unavailable`. `refresh()` in connectors/send/token.ts makes `paced` of each.
- `markRefreshFailed` takes a sixth, optional argument, `vendorCode`; it goes into the row and the audit entry only.

## One gap to close: LinkedIn (KPO11 would be missed)

1. A person takes our app away at LinkedIn. The access token (60 days) is dead, its stored end is weeks away.
2. The check asks and gets a 401. `tokenAfter` renews; LinkedIn answers `invalid_request`; the bundle pauses. The sender answers `paced` in place of the 401.
3. The door sees no `sign_in`, so it is a miss (TPO1S09). The check asks once an hour, and the channel turns only when the day of refusals is over: 24 hours after the first look, which itself comes up to 10 hours (22 with a lost claim) after the death. KPO11 allows 24 in all, and until then calls leave with a dead token.

Today the same answer marks the connection at once. **Decided** (25 December, by the session that leads the track): posting only, after bundle 2 is in `main`, before TPO1S09c. In `tokenAfter`, for a caller that asks for it (an optional member of `Connection`, given by the door of posting only, so that advertising and `moved-golden.json` stay as they are): when the refused token had not reached its stored end and the renewal is `oauth_refresh_paused`, return null, so the 401 is the answer and TPO1S09 turns the channels as for any dead token. Not for `oauth_refresh_unavailable`: that passes by itself.
The other LinkedIn case is close to the limit but holds: when the token runs out by date, the renewals begin up to an hour before the end and the mark comes about 24 hours after the first refusal. The warnings of 30 and 7 days came before. The measure must have both cases.

**How it gets built.** When bundle 2 is merged before TPO1S09 starts, it goes into the brief of TPO1S09 with its case. Later than that it is a small step of its own, **TPO1S09f** (Opus at high, reviewed on Opus at high; it changes when a sign-in counts as dead), after TPO1S09e, and TPO1S09c then depends on it. Its files: the optional member of `Connection` and `tokenAfter` in connectors/send/token.ts, the one place in posts/transport.ts that gives it, the cases below. Its brief is written after the merge, against the merged code. What it must hold:

- without the member nothing changes: advertising's tests and `moved-golden.json` pass unchanged;
- with it: LinkedIn, a 401, the renewal answered `invalid_request`: all active channels of the connection are turned at the first look; the same with the refused token past its stored end, with `oauth_refresh_unavailable`, or with a token that is no longer the stored one: nothing is turned;
- a refusal that is our own fault (`invalid_client`) is a pause too, and with a refused token before its end the 401 alone says that the sign-in is dead: the channels are turned, rightly, since the token is refused whatever the renewal said.

**TPO1S09c waits for it.** Only TPO1S18b depends on TPO1S09c, so everything up to TPO1S17 can be built first. Should bundle 2 still be missing then, today's code holds KPO11 as it is (the refusal marks at once): my proposal is to build TPO1S09c on it, and to build TPO1S09f and read KPO11 again with the merge that brings the bundle.

## Step by step

- **S06** (`answer.ts`, `add`, `test`): the condition "`refresh_failed_at` is null" stays as it is. A paused renewal does not stop a channel from becoming `active`: the token lives and the page is listed. When it is marked later, the hook turns the channel. Tests that refuse a renewal use `invalid_grant`. Lines: `lockLeased` 375, `markRefreshFailed` 394 to 466 in oauth/store.ts; `storedAfter` 165 in oauth/refresh.ts.
- **S08** (`down.ts`): the hook stays in `markRefreshFailed` alone, **never in `pauseRefresh`**; the merge meets there. `why` can be `oauth_refresh_refused`. `vendorCode` goes into no event and no notice. New case: a paused renewal turns nothing and reads no member.
- **S08c**: the notice still goes out only at a turn, so nothing changes in who is told. The sentence that what `markRefreshFailed` takes stays the same then means the new form. Take the bundle's versions of `oauth-job.test.ts` and `oauth-refresh.test.ts`; both changed there. If a mark of an older version is cleared by a pause and set again, that is a second turn and a second notice, which is right.
- **S09**: `storedAfter` moved (above). The change for LinkedIn (above) goes into this brief when the step is not built yet, else into TPO1S09f; its cases stand in `health.test.ts`.
- **S09d**:
  - Channels on a connection with `refresh_failed_at` are turned as written; a paused one is asked like any other.
  - `defineJob` must name `account` (new check `job-account`, `test/jobs/accounts.test.ts`): **`records`** for `posts.channels.check`, as `connections.oauth.refresh` has it. When a network with a price comes (TPO15), the check asks `accountOpen` before it spends.
  - Schedules are now claimed **after** the tenants were read, so a claim is no longer lost when the platform is away. It is still lost when the process dies between claim and sending. The period of 10 hours stays; its reason in DECISIONS gets that sentence.
- **S09e**: `account: 'waits'` for `posts.sign_ins.unused`: nothing is taken from a company that is shut, since paying brings everything back.
- **S09c**: a refused renewal must be answered as each vendor does: `invalid_grant` at Google, `invalid_request` at LinkedIn. One more history: our client is refused for a day and nobody at the customer is told.
- **S18**: cases 5 and 6 with `invalid_grant`; add a pause during a sign-in. Q8 and Q9 name TPO1S09f: does the member reach posting only, and can a living sign-in be turned by it?

## Other places, found on the way

- **The one that turns red at the merge, S03**: every column of a tenant table must be named in `TENANT_COLUMNS` of packages/server-admin/src/lifecycle/export-columns.ts, else `packages/server/test/export/export-secrets.test.ts` fails. Missing: all of `post_channels` (5802) and the column 5803 adds to `integration_oauth`. Whoever merges adds both lines.
- **S05**: the renewal calls `readTokenAnswer(res, now, requested, undefined, { sent, refresh: true })`; our dialect goes in the fourth place, and the fifth stays. The upsert of `storeTokens` was changed too. The three connectors join the lists of `oauth_client_refused` and `oauth_refusal_unlisted` in `fleet/alert-rules.test.ts`.
- **S01b**: `refreshConnection` was rebuilt around the place where the seal is asked. A refusal by the seal must neither pause nor count.
- **S11**: `FLEET_RULES` has two more rules, and the count `units` in `alert-rules.test.ts` is 10 before ours.
- **S12b**: `deletionRunning` stands at line 264 in the bundle.
- **All**: `URL.canParse` is forbidden by a new check (`parseUrl` of `@erp/egress` in its place).
- **S21**: the line on TBUY6 is then built: `records` and `waits` as above.
