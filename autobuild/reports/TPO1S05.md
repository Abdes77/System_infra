STATUS: DONE

Verify: exit 0, in parts (3 and 8 shards, run 1, files 903b8cc5288d3ccd, packages 8e46460128e4f7ae), 6673 s, 131292 tests passed, 77 skipped

Full run on the finished work, the first run and the only one, log `.tmp/verify-TPO1S05.log`. After it only this report was written.

Built: the connectors `meta_social`, `linkedin_social` and `google_business` with their dialects (`refreshEnd`, `onlyAsked`), `OAuthTokens.refreshEndsAt`, the writing of `integration_oauth.refresh_ends_at`, the texts in the client catalog, the commented variables in `.env.example`, and the corrected row "Refresh token" of `docs/research/posts-sign-in.md`.

## Done when

The cases are in `packages/server/test/connectors/social-connectors.test.ts` (71 cases, about 20 s) unless another file is named. The command was `pnpm test packages/server/test/connectors packages/server/test/advertising/transport`: 44 files, 2,267 tests passed. One case was added after that run; it is in the full run.

- **Golden files.** `oauth-golden.test.ts` passes, and `git diff` shows no change in it, in `oauth-golden.json`, `oauth/start.ts` or `oauth/callback.ts`. The new `social-golden.json` holds the authorize address, exchange, renewal and revoke of the three, whole: "social-golden.json holds the requests of the three connectors, and is not written over".
- **Each connector on the local vendor**, `describe.each(SOCIAL_KEYS)`: "signs in: the address, the exchange, and what is stored" (PKCE at Google only), "a renewal: one request with the refresh token; Meta gives none", "a refusal, at the sign-in and at a renewal", "without %s: no client, no sign-in, no request" (each variable alone; missing, empty, blank), "the revoke: at Google with the refresh token, at the others none".
- **Hosts and LinkedIn without a refresh token.** "is the row of the design, with the hosts in its order"; "LinkedIn without a refresh token: stored until the access token ends, no end beside it".
- **0, -1, 1.5 and "soon".** "%j counts as not named, and refuses nothing", for both connectors: no failure mark; null at a first sign-in; the stored end unchanged at a renewal; null at a second sign-in over a stored end; one log line each time, without the value.
- **`refresh_ends_at`.** "follows the answers that name an end, and only a new sign-in takes it away" (3 days, then three renewals without the member: the end stays) and "a renewal that names an end stores it; a second sign-in without one clears it", for both. For `google_ads` and `linkedin_ads` the column stays null although the answer holds the member, at the sign-in and at renewals: "%s, whose dialect does not read it". The reader gives no such member for `meta_ads` and `meta_social` either.
- **20 calls at once**, token ending in two minutes: "20 calls at once on a token that ends in two minutes make one request", for both connectors that renew. No second lock was built.
- **Leaks.** The word in `scope` once between blanks and once between commas; then "no token, secret or text of a vendor in an answer, a log line or a row of the workspace". It searches the browser's answers, the console, stdout and stderr, and every row of every tenant table (audit and outbox included) for the tokens, the client secrets and the vendor's texts, in all forms of `needles.ts`. LinkedIn's five joined by commas: five in the row ("a renewal that names more of the scopes asked for than the row holds stores them").

Do the tests catch a fault? I planted nine in `flow.ts`, `refresh.ts`, `store.ts` and `dialects.ts`, one at a time. Eight made 1 to 20 cases fail. One passed unnoticed: a renewal that compares the scopes with the row instead of the connector's list. I added the last case named above for it, but did not plant that fault again.

Changed tests: `oauth-dialects.test.ts` and `registry.test.ts` grew by rows for the three keys, and the pattern of variables is `^(ADS|POSTS)_`. To take the new rows, three cases became tables: "one use" now has a column for PKCE, "not configured" one for the variable, and the case of the encoded `config_id` checks both configurations. Every earlier case still runs. No frozen contract file changed.

Searched for existing code (rule 14): not applicable, the step extends the platform's own sign-in.

Deviations: an end of a refresh token that comes at a sign-in without a refresh token is not stored (null). The brief does not name the case; stored, it would show 365 days for a sign-in that ends after 60.
Deviations: `readTokenAnswer` has a fifth, optional argument, the connector's own scopes. `refresh.ts` gives it, because the row it reads from may hold fewer.
Deviations: `refreshEndsAt` may also be null, "named, but cannot be read". `storeTokens` writes the log line, since `flow.ts` knows no connector.
Deviations: one line added to `docs/HOWTO.md`, "Add a sign-in dialect", for the two new members; the brief does not name that file.
Deviations: the texts are in `packages/i18n/locales/en.json` and the test language `ar-XB.json`, where the other sign-ins have theirs. `connectors/locales/en.json` holds only texts the server sends itself.

Skipped: every live sign-in; there is no network to the vendors here. Entry 12.TPO-8 of `docs/HUMAN_TODO.md`, after 12.TPO-1, 12.TPO-2 and 12.TPO-5.

Open points: a `scope` that is no text, or longer than 4,096 characters, still makes the whole answer unreadable, for the three new connectors too. At a renewal that marks the sign-in as failed. It is the old rule of every connector and I left it.
Open points: the fake vendor in `oauth-fake.ts` cannot name `refresh_token_expires_in`; the new test adds it to the answer at the gate (`gateOf`). A later step that needs it can do the same.
Open points: where `posts.core`, `connectors.core` and `connectors.oauth` are on, the settings page of connections offers the three like any connector, so one can be added there without a channel.
For Fable: `oauth/refresh.ts` now passes the dialect at a renewal. For the connectors of before I read this as no change: `google_ads`, `microsoft_ads` and the calendars have none, `meta_ads` and `linkedin_ads` differ only in the request, and TikTok has no refresh token. Please confirm.
For Fable: the SQL of `storeTokens` in `oauth/store.ts` writes `refresh_ends_at` for every connector: null at each sign-in whose dialect does not read an end, unchanged at a renewal.
For the live check: Meta: may a system-user token of Login for Business ask `/me/permissions` and `/me/accounts`?
For the live check: Meta: does signing in with the posting configuration change the rights or the pages of an advertising sign-in of the same portfolio? Before a customer with advertising connects posting.
For the live check: Meta: does the plain authorize address take `override_default_response_type`, and the token address a POST? Assumed as for `meta_ads` (41-TADH-2).
For the live check: LinkedIn: does the Development tier give refresh tokens?
For the live check: LinkedIn: how does a real answer join `scope`? Blanks and commas are read; joined by a literal `%20` nothing would match and the row would hold no scope (41-TADH-7).
For the live check: Google: what lengths does it offer for access for a time, does a renewal name `refresh_token_expires_in` again, and does a consent screen in "Testing" name its 7 days in the same member?
Plan changes needed: none. I searched the briefs of the later TPO1 steps for the names made here; I did not read them whole.
