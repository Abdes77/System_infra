# TPO1S05 · Three connectors and their dialects

## Outcome

`meta_social` (Facebook and Instagram in one sign-in), `linkedin_social` and `google_business` can be signed in to with what posting
needs. Without their variables they say so and nothing stops.

## Read

- docs/design/part-58.md 3.1 (row "Permissions") and 7.3; docs/HUMAN_TODO.md items 12.TPO-1, 12.TPO-2, 12.TPO-5
- docs/HOWTO.md: "Add a sign-in dialect", "Add a connector (with OAuth)"; docs/research/advertising-sign-in.md (Meta, LinkedIn, Google)
- packages/server/src/connectors/types/{meta,linkedin,google}-ads.ts, types/index.ts; connectors/oauth/{dialects,flow,refresh,store}.ts
- packages/server/test/connectors/oauth-dialects.test.ts lines 1 to 110 and 525 to 650, registry.test.ts lines 1 to 170; .env.example lines 535 to 580

## Owns

- packages/server/src/connectors/types/{meta-social,linkedin-social,google-business}.ts, one line each in types/index.ts and connectors/index.ts; the texts of the types (connectors/locales/en.json and where the others have them)
- packages/server/src/connectors/oauth/{dialects,flow,refresh,store}.ts; .env.example (commented lines)
- packages/server/test/connectors/: social-connectors.test.ts, social-golden.json (new); added rows in oauth-dialects.test.ts, registry.test.ts, ads-fake.ts

## Do not change

- `oauth/start.ts` and `oauth/callback.ts` (TPO1S14). `oauth-golden.json` is never written again: no request of an existing connector changes.

## What to build

| Key | Client | Dialect | Permissions |
| --- | --- | --- | --- |
| `meta_social` | `OAUTH_META_ADS_ID`, `OAUTH_META_ADS_SECRET`: the same app at Meta (12.TPO-1) | as `meta_ads`, `config_id` from `POSTS_META_CONFIG_ID` | `scopes: []` as `meta_ads`: the configuration at Meta names them |
| `linkedin_social` | `OAUTH_LINKEDIN_SOCIAL_ID`, `_SECRET`: an app of its own at first (12.TPO-2) | as `linkedin_ads`, and the end of the refresh token | the five of design 3.1 |
| `google_business` | `OAUTH_GOOGLE_BUSINESS_ID`, `_SECRET` (may hold the values of the advertising project) | none: PKCE stays on | `business.manage`; offline access as `google_ads` asks for it |

- Feature of all three: `posts.core`. A network's own feature is asked by the module, not by the connector: a token is still renewed while a network
  is off, so that a post can be taken back. `operations: []`.
- Hosts, redirect and scopes are constants. There is no network to the vendors here: what no file of this repository confirms goes into your report
  under `For the live check:` (12.TPO-8).
- A missing or blank variable: `oauthClient` answers null, a start answers `oauth_not_configured`, every process starts.
- **The end of a refresh token**: `OAuthTokens.refreshEndsAt?`, read from `refresh_token_expires_in` only where the dialect says so (`refreshEnd`), within the bounds of
  `lifetimeOf`; `storeTokens` writes 5803's column. `refresh.ts` calls `readTokenAnswer` **without the dialect today**: pass it. A renewal that names no end keeps the
  stored one; a new sign-in replaces it, also with null.
- `integration_oauth.scopes` proves nothing about what was granted (it holds what was asked for when the vendor names none; Meta's is empty). Write
  that into the comment of the connectors: TPO1S06 and TPO1S08b ask the network instead.

**Two tests hold closed lists that grow on purpose**: `oauth-dialects.test.ts` (entries, and the pattern `^ADS_` of variables, which becomes `^(ADS|POSTS)_`) and
`registry.test.ts` (keys). Only rows are added, no rule goes; the three keys also join the parametrised lists for binding, one use, PKCE and "not configured".
Say it in DECISIONS.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. A full `pnpm verify` takes **20 to 35 minutes here**, not the four that `autobuild/RULES.md` names, so the gate does not run it (`autobuild/CHAIN_C.md`,
  difference 8). You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 3,600,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S05.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S05.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S05.md`.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S05: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Read the diff of `flow.ts`, `refresh.ts` and `store.ts` as an attacker: does an existing connector behave differently for an answer that holds `refresh_token_expires_in`? Is any rule of the two changed tests weaker than before?
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 20 to 35 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S05.review.md`: `Verify: exit 0` after a full run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- `oauth-golden.test.ts` passes with its file unchanged; the three connectors have a golden file of their own
- each connector: authorize address, exchange, renewal, refusal and "not configured" (one variable missing at a time) on the local vendor
- `refresh_ends_at` after a sign-in, after renewals with and without the member, after a second sign-in without it, and untouched for connectors whose dialect does not read it
- 20 calls at once on one connection whose token ends in two minutes: one `/token` request (the lease holds; no second lock is built)
- no token, secret or vendor text in an answer, audit row, event or error (the needles of `leak-support.ts`)

## Out of scope

- The way back (TPO1S14); wires (TPO10 to TPO12); connectors of TikTok, X, YouTube.
