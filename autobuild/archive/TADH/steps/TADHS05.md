# TADHS05 · Five connectors, seven keys, the variables

## Outcome

Google, Meta, Microsoft, TikTok and LinkedIn are connectors a tenant can sign in to once the keys are on
and the variables set; everything is off, and without the variables the app starts as before. The wire
types and `platformAvailable` exist for the later steps.

## Read

- docs/research/advertising-sign-in.md (all; "Differs from the spec" wins over the table below)
- docs/HOWTO.md: "Add a feature key", "Add a connector", "Add a connector with OAuth"
- packages/server/src/connectors/types/slack.ts, types/index.ts, index.ts, registry.ts lines 47 to 300
- packages/server/test/connectors/registry.test.ts (all), ads-fake.ts, oauth-dialects.test.ts
- packages/config/src/features.ts (the entries `connectors.oauth` and the last three); .env.example lines 420 to 432
- autobuild/specs/part-41/wire.ts.txt lines 1 to 86; autobuild/CHAIN_E.md difference 9

## Owns

- packages/server/src/connectors/types/{google-ads,meta-ads,microsoft-ads,tiktok-ads,linkedin-ads}.ts (new);
  one line each in types/index.ts and connectors/index.ts
- packages/server/src/advertising/transport/wire-types.ts, platforms.ts (new)
- packages/config/src/features.ts, .env.example, packages/i18n/locales/en.json, ar-XB.json,
  packages/server/src/connectors/locales/en.json (only when the server itself needs a text): added lines only
- packages/server/test/connectors/ads-connectors.test.ts, packages/server/test/advertising/transport/platforms.test.ts,
  wire-types.test.ts (new); ads-fake.ts; registry.test.ts and other tests that list connectors or keys
- docs/DECISIONS.md: one line per choice, `- TADHS05: <choice and why>`, at the very end under `## Final build, track TADH`
  (add the heading if missing); older lines are not touched

## Do not change

- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".
- `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts` and `billing/` of packages/server/src,
  `templates/crm/**`, `tools/checks/no-crm-code.mjs`, `packages/ads*` (other tracks work there).

## The contract (autobuild/SPEC.md, word for word)

**Q41.405 Five connectors.** `packages/server/src/connectors/types/`: `google-ads.ts`,
`meta-ads.ts`, `microsoft-ads.ts`, `tiktok-ads.ts`, `linkedin-ads.ts`, keys `google_ads`,
`meta_ads`, `microsoft_ads`, `tiktok_ads`, `linkedin_ads`, features `advertising.<platform>`,
`operations: []`, `clientAuth: 'body'`. The API host stands first in `hosts.fixed` and the order
never changes (it is part of the box owner):

| Connector | `hosts.fixed` | Authorize; token | Scopes; `extraParams` |
| --- | --- | --- | --- |
| `google_ads` | `googleads.googleapis.com`, `datamanager.googleapis.com`, `oauth2.googleapis.com`, `accounts.google.com` | `https://accounts.google.com/o/oauth2/v2/auth`; `https://oauth2.googleapis.com/token`; revoke `https://oauth2.googleapis.com/revoke` | `https://www.googleapis.com/auth/adwords`, `https://www.googleapis.com/auth/datamanager`; `access_type=offline`, `prompt=consent` |
| `meta_ads` | `graph.facebook.com`, `www.facebook.com` | `https://www.facebook.com/v27.0/dialog/oauth`; `https://graph.facebook.com/v27.0/oauth/access_token` | none (the configuration names them); `override_default_response_type=true` |
| `microsoft_ads` | `campaign.api.bingads.microsoft.com`, `reporting.api.bingads.microsoft.com`, `clientcenter.api.bingads.microsoft.com`, `login.microsoftonline.com` | `https://login.microsoftonline.com/common/oauth2/v2.0/authorize`; `…/common/oauth2/v2.0/token` | `https://ads.microsoft.com/msads.manage`, `offline_access`; none |
| `tiktok_ads` | `business-api.tiktok.com` | `https://business-api.tiktok.com/portal/auth`; `https://business-api.tiktok.com/open_api/v1.3/oauth2/access_token/` | none; none |
| `linkedin_ads` | `api.linkedin.com`, `www.linkedin.com` | `https://www.linkedin.com/oauth/v2/authorization`; `https://www.linkedin.com/oauth/v2/accessToken` | `rw_ads`, `r_ads_reporting`, `rw_conversions`, and those lead forms and Pages need (TADHS01 confirms the names); none |

Read on 21 December 2026: Google's OpenID configuration (URLs, `client_secret_post`, S256);
Microsoft "Get access and refresh tokens" (URLs, scope, secret in the body, PKCE); LinkedIn
"Authorization Code Flow" (URLs, secret in the form; PKCE exists only at another address, for
native apps, after LinkedIn enables it); Meta "Facebook Login for Business" (`config_id` in place
of `scope`, code exchange at `/oauth/access_token`, a business system user's token that never
expires by default); TikTok "Authorization" and "Obtain a long-term access token" (both codes, one
hour, one use, JSON body, the token does not expire). Microsoft asks the person signing in for a
second factor; that happens on its page and needs nothing here, and the text of the connector says
it. **Not confirmed**: TikTok's authorize address (from memory; the vendor shows it in "My Apps");
Meta's token endpoint by POST (its page shows GET, but a secret in a URL is not acceptable, so
POST stays and the live check decides). TADHS01 looks once more; what stays open goes to
`docs/HUMAN_TODO.md` with its live check.

**Q41.406 Keys and variables.** Feature keys, all off: `advertising.core`, `advertising.google`,
`.meta`, `.microsoft`, `.tiktok`, `.linkedin` (all need `connectors.core` and
`connectors.oauth`), and `advertising.managed` (needs `advertising.core`). The last is TADM's in
the design, but `sendWire` reads it, so it is added here; TADM does not add it again. Variables,
each with an empty line and one sentence in `.env.example`: `OAUTH_GOOGLE_ADS_ID`,
`OAUTH_GOOGLE_ADS_SECRET`, `OAUTH_META_ADS_ID`, `OAUTH_META_ADS_SECRET`, `ADS_META_CONFIG_ID`,
`OAUTH_MICROSOFT_ADS_ID`, `OAUTH_MICROSOFT_ADS_SECRET`, `ADS_MICROSOFT_DEVELOPER_TOKEN`,
`OAUTH_TIKTOK_ADS_ID`, `OAUTH_TIKTOK_ADS_SECRET`, `OAUTH_LINKEDIN_ADS_ID`,
`OAUTH_LINKEDIN_ADS_SECRET`, `ADS_MANAGER_PUBLIC_KEY` (staff side), `ADS_MANAGER_PRIVATE_KEY`
(client side). None is needed to start any app. `platformAvailable(platform)` answers
`{ ok: false, reason }` with the **names** of the missing variables; `amazon` is always
`{ ok: false, reason: 'not_built' }`.

Settled here:

- `registry.test.ts` says today that the registry holds exactly `http`, `slack`, `calendly` (three places)
  and that "the built-in connectors have no oauth". The lists get the five keys at the end. The second
  test keeps its rule for the three old connectors by key and gets a new half: each new one has `oauth`, is
  unusable without `connectors.oauth`, and no `operations`. Say why in the report (builder rule 4).
- `nameKey` is `connectors:<key>.name`; the text for Microsoft also says that Microsoft asks for a second
  sign-in factor (a second key beside the name). Texts go into `packages/i18n/locales/en.json`, then
  `pnpm i18n:test-language` writes `ar-XB.json`.
- `wire-types.ts` is lines 1 to 86 of `autobuild/specs/part-41/wire.ts.txt`, byte for byte (up to the end of
  `Paged<T>`, one final newline). `wire-types.test.ts` compares the bytes with that file. It moved here from
  TADHS12 because `platforms.ts` needs `AdsPlatform`.
- `platforms.ts` holds, as frozen data: platform to connector key and feature key; the environment names
  each platform needs; TADH's own table of hosts (design 14.2: Google `googleads.googleapis.com`,
  `datamanager.googleapis.com`; Meta `graph.facebook.com`; Microsoft `campaign.`, `reporting.`,
  `clientcenter.api.bingads.microsoft.com` and `*.blob.core.windows.net`; TikTok
  `business-api.tiktok.com`; LinkedIn `api.linkedin.com`, `www.linkedin.com`); and
  `platformAvailable(platform)`. `reason` lists names only, joined by a comma and a space; the variables
  are read at each call. Meta needs `ADS_META_CONFIG_ID` too, Microsoft `ADS_MICROSOFT_DEVELOPER_TOKEN`.

Tests: per connector a sign-in through both hops against the fake vendor (address, query, token request,
stored state, `hosts.fixed` order); each missing variable gives `oauth_not_configured` at the start and its
name, never a value, in `platformAvailable`; `connections.types` shows the five with `enabled: false`; no
key of the seven is in any plan; `callConnector` on such a connection finds no operation.

**The reviewer also** opens the vendor's page for every authorize, token and revoke address, host and scope and
compares it with `types/*-ads.ts` and with docs/research/advertising-sign-in.md (no one has reviewed that document,
and a wrong token address receives an app secret); page and date per platform go into the review.

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS05.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS05.log`.
Wait with foreground commands under ten minutes until the log's last line starts with `exit`. Only when it
is `exit 0`, write the line `Verify: exit 0` (alone on its line) into your report; the gate reads both.
A failing test this step can have caused is repaired in the code. One in a file this step cannot
touch, which passes when run alone, is named in the report and the full run is repeated.
Known cause: `packages/server/test/limits/import-start.test.ts` fails on a fresh `erp_test` (the plan row
`records.csv` is missing). After a rebuild run `pnpm test tools/seed/platform.test.ts` once before any other test; when that file fails
for this reason, seed and repeat the run. No limit raised, no test loosened, no skip, no retry. Leave no
process of yours running.

**For the reviewer** (independent review: you must not have seen the work; this review was owed to Fable and runs on Opus at high). Read the step's diff against this brief. If you changed something, run
every command of "Done when" and `pnpm test` for the packages you touched, and write
`Verify: not run, <the commands you ran>` into `autobuild/reports/TADHS05.review.md`. **If you changed
`packages/egress`, `packages/db` or `packages/config`**, or `.tmp/verify-TADHS05.log` does not end with
`exit 0` (a replaced machine), run the full `pnpm verify` as above into the same log and write
`Verify: exit 0`. If you changed nothing: `Verify: not run, nothing changed`. The golden JSON never changes.
List each changed file under `packages/*/test/contract/` or `docs/contracts/` by full path.

## Done when

- `pnpm test packages/server/test/connectors packages/server/test/advertising/transport packages/server-admin/test/connector-types packages/config` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0 (it reads `.env.example` and
  the feature keys); `Verify: exit 0` in the report

## Out of scope

- `sendWire` (TADHS14a); any screen; the manager credential's variables beyond their lines in `.env.example`.
