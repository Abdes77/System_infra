# TPO1S05 · Three connectors and their dialects

## Outcome

`meta_social` (Facebook and Instagram in one sign-in), `linkedin_social` and `google_business` can be signed in to with what posting
needs. Without their variables they say so and nothing stops.

## Read

- docs/design/part-58.md 3.1 (row "Permissions") and 7.3; docs/HUMAN_TODO.md items 12.TPO-1, 12.TPO-2, 12.TPO-5
- docs/HOWTO.md: "Add a sign-in dialect", "Add a connector (with OAuth)"; docs/research/advertising-sign-in.md (Meta, LinkedIn, Google)
- docs/research/posts-sign-in.md: it wins over design 3.1 and 7.3 where "Differs from the design" says so
- packages/server/src/connectors/types/{meta,linkedin,google}-ads.ts, types/index.ts; connectors/oauth/{dialects,flow,refresh,store}.ts
- packages/server/test/connectors/oauth-dialects.test.ts lines 1 to 110 and 525 to 650, registry.test.ts lines 1 to 170; .env.example, the parts "OAuth sign-in of connectors (track TOAU)" and "Advertising (track TADH)" down to `OAUTH_LINKEDIN_ADS_SECRET`

## Owns

- packages/server/src/connectors/types/{meta-social,linkedin-social,google-business}.ts, one line each in types/index.ts and connectors/index.ts; the texts of the types (connectors/locales/en.json and where the others have them)
- packages/server/src/connectors/oauth/{dialects,flow,refresh,store}.ts; .env.example (commented lines); the row "Refresh token" of Google in docs/research/posts-sign-in.md
- packages/server/test/connectors/: social-connectors.test.ts, social-golden.json (new); added rows in oauth-dialects.test.ts, registry.test.ts, ads-fake.ts

## Do not change

- `oauth/start.ts` and `oauth/callback.ts` (TPO1S14). `oauth-golden.json` is never written again: no request of an existing connector changes.

## What to build

| Key | Client | Dialect | Permissions |
| --- | --- | --- | --- |
| `meta_social` | `OAUTH_META_ADS_ID`, `OAUTH_META_ADS_SECRET`: the same app at Meta (12.TPO-1) | as `meta_ads`, `config_id` from `POSTS_META_CONFIG_ID`; `onlyAsked` | `scopes: []` as `meta_ads`: the configuration at Meta names them |
| `linkedin_social` | `OAUTH_LINKEDIN_SOCIAL_ID`, `_SECRET`: an app of its own at first (12.TPO-2) | as `linkedin_ads`; `refreshEnd`, `onlyAsked` | the five of design 3.1, final before the first customer: a later change ends every sign-in |
| `google_business` | `OAUTH_GOOGLE_BUSINESS_ID`, `_SECRET` (may hold the values of the advertising project) | `refreshEnd` and `onlyAsked` alone: PKCE stays on, nothing else differs from the standard | `business.manage`; offline access as `google_ads` asks for it, no `include_granted_scopes` |

- Feature of all three: `posts.core`. A network's own feature is asked by the module, not by the connector: a token is still renewed while a network
  is off, so that a post can be taken back. `operations: []`.
- **Hosts of `google_business`, in this order for good** (the first is part of the owner of the secret box): `mybusiness.googleapis.com` (posts), `mybusinessaccountmanagement.googleapis.com` (accounts),
  `mybusinessbusinessinformation.googleapis.com` (places), `oauth2.googleapis.com`, `accounts.google.com`. The other two have the hosts of `meta_ads` and `linkedin_ads`.
- **`revokeUrl`**: `google_business` has `https://oauth2.googleapis.com/revoke`, as `google_ads`; TPO1S08b decides when it is asked. `meta_social` and `linkedin_social` have none, and a comment in each says why: no page of Meta names one for the tokens of Login for Business, LinkedIn documents none (docs/research/posts-sign-in.md).
- Hosts, redirect and scopes are constants. There is no network to the vendors here: what no file of this repository confirms goes into your report
  under `For the live check:` (12.TPO-8).
- A missing or blank variable: `oauthClient` answers null, a start answers `oauth_not_configured`, every process starts.
- **The end of a refresh token**: `OAuthTokens.refreshEndsAt?`, read from `refresh_token_expires_in` only where the dialect says so (`refreshEnd`), within the bounds of
  `lifetimeOf`. **A value outside them (0, negative, broken, a text) counts as not named**: the tokens are stored, one log line without the value. It never refuses an answer: LinkedIn names the seconds that remain, so the last ones can
  be 0, and a refused renewal is marked as failed and never asked again; `storeTokens` writes 5803's column. **`linkedin_social` and `google_business` say so**: LinkedIn names the seconds that remain, at the sign-in and at each
  renewal. **Google names them when the person grants access for a time** (its page: "This value is only set when the user grants time-based access"; when that time is over the renewal gets `invalid_grant`); in every other answer the member is missing and the column stays null. Whether a renewal names it again is not said: without it the stored end stays. Correct the row "Refresh token" of docs/research/posts-sign-in.md, which says "No fixed end" and leaves the time-based access out (docs/research/advertising-sign-in.md has it). `google_ads` and `google_calendar` stay without a dialect. Meta names none. LinkedIn does not promise us a refresh token: without one the sign-in ends with the access token (60 days), column null. Build no lower bound on its page's sample numbers, they are wrong. `refresh.ts` calls `readTokenAnswer` **without the dialect today**: pass it. **Only a renewal that names no end keeps the
  stored one. A new sign-in always replaces it**: with null when the answer names none or one that counts as not named, since the old end belongs to another grant.
- **`onlyAsked`**: of the `scope` an answer names, only what the connector asks for is kept (LinkedIn may join them by commas: split there too); the rest is dropped before `storeTokens`, so neither the row nor the audit entry holds a text of the vendor. Today any well-formed word up to 4,096 characters is stored and audited; the other connectors stay so.
- `integration_oauth.scopes`: **at Meta it proves nothing** (it is empty: the configuration names the permissions), so TPO1S06 and TPO1S08b ask Meta. At LinkedIn a person consents to all or nothing, and Google shows no
  checkbox for a single scope: there the scopes asked for are what was given. Write that into the comments of the connectors, and at `meta_social` what its configuration must hold: the permissions of design 3.1
  **and `business_management`**, token kind "System-user access token", expiry "never".
- `For the live check:` lines of this step: whether a system-user token of Login for Business may ask `/me/permissions` and `/me/accounts`; whether signing in with the posting configuration changes the rights or
  the pages of an advertising sign-in of the same portfolio (**before a customer with advertising connects posting**); whether LinkedIn's Development tier gives refresh tokens; what lengths Google offers for access for a time, and whether a consent screen in "Testing" names its 7 days in the same member.

The head comment of dialects.ts says that the table holds advertising connectors only: correct it. **Two tests hold closed lists that grow on purpose**: `oauth-dialects.test.ts` (entries, and the pattern `^ADS_` of variables, which becomes `^(ADS|POSTS)_`) and
`registry.test.ts` (keys). Only rows are added, no rule goes; the three keys also join the parametrised lists for binding, one use, PKCE and "not configured".
Say it in DECISIONS.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole takes 80 to 120 minutes here with two test workers (an estimate), and a background command lasts 120 at most.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S05 >> .tmp/verify-TPO1S05.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S05.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes until the last line starts with `exit`.
  **Only a run that was cut off goes on** (time limit, restart, signal): start the same command again. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S05.md`, alone on its line.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S05: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Read the diff of `flow.ts`, `refresh.ts` and `store.ts` as an attacker: does an existing connector (`google_ads` and `google_calendar` above all) behave differently for an answer that holds `refresh_token_expires_in`, or a `scope` nobody asked for? Is any rule of the two changed tests weaker than before?
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 80 to 120 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S05.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S05.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- `oauth-golden.test.ts` passes with its file unchanged; the three connectors have a golden file of their own
- each connector: authorize address (`google_business` with its PKCE challenge), exchange, renewal, refusal and "not configured" (one variable missing at a time) on the local vendor; the revoke of `google_business`, and no `revokeUrl` at the two others
- the hosts of `google_business` stand in exactly the order above; a LinkedIn answer without a refresh token is stored, with the access token's end and `refresh_ends_at` null
- `refresh_token_expires_in` of 0, -1, 1.5 and `"soon"`: the tokens are stored, no failure mark; at a renewal the stored end is unchanged, at a first sign-in **and at a second one over a stored end** it is null
- `refresh_ends_at` after a sign-in, after renewals with and without the member, after a second sign-in without it, for `linkedin_social` and `google_business` (an exchange with 3 days, then renewals without the member: the end stays), and untouched for `google_ads` and every other connector whose dialect does not read it
- 20 calls at once on one connection whose token ends in two minutes: one `/token` request (the lease holds; no second lock is built)
- no token, secret or vendor text in an answer, audit row, event or error (the needles of `leak-support.ts`, one of them a word in `scope`, once between blanks and once between commas); LinkedIn's five joined by commas: five in the row

## Out of scope

- The way back (TPO1S14); wires (TPO10 to TPO12); connectors of TikTok, X, YouTube.
