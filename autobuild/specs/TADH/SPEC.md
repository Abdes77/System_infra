# Spec of track TADH: the door

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). Design:
`docs/design/part-41.md`, sections 5 (row and outline TADH), 6 (A2, A3, A11, A14, A16), 7, 8.2, 8.3,
8.5, 10.1, 10.2, 13.3, 14.1 and 14.3. Step ids: `TADHS01` to `TADHS18`. Migrations: `4100` and
`4101`, both in `packages/db/migrations/platform/` (block `4100` to `4104`). Branch:
`claude/final-build-tadh`. Needs: `main`. The chain rules of this track are `autobuild/CHAIN.md`
with the differences of `autobuild/CHAIN_E.md`.

This track builds the one way a request reaches an advertising platform: sign-in, stored
credentials, the check of whose account a request names, pacing, and the call through the gate.
It knows no campaign, no budget and no answer format. It switches nothing on.

**Words**

- **Gate**: `@erp/egress`, the only code that opens outgoing connections.
- **Placeholder**: `{{secret:<name>}}` in a URL path, query or header; the gate fills it in.
- **Connected account**: a tenant's own account, reached with the tenant's own sign-in.
- **Managed account**: an account under our manager account, reached with our credential.
- **Manager credential**: the platform's long-lived credential of our manager account. It can spend
  for every tenant.
- **Dialect**: what one vendor's sign-in does differently from standard OAuth 2.
- **Box**: values sealed with `sealSecrets`; only code holding `TENANT_SECRETS_KEYS` opens it.
- **Client side**: the client API and the worker. **Staff side**: the admin API and its worker.

## Where the track starts

On `main` (`25c73fd5` when this was written):

- Sign-in: `packages/server/src/connectors/oauth/{flow,callback,start,refresh,store}.ts`. PKCE is
  always sent; the code is always called `code`; the token request is always a form.
- Connections: `connectors/store.ts` (`readConnection`, `boxOwner`), `connectors/secret-box.ts`
  (`sealSecrets`, `openSecrets`), `connectors/registry.ts` (its checks: https, fixed hosts,
  environment names `OAUTH_[A-Z0-9_]+`, static `extraParams`).
- The gate: `packages/egress/src/{types,request,check}.ts`. The body limit is the constant
  `MAX_BODY_BYTES` (262,144) in `request.ts`; the file stand-in of
  `packages/server/src/adapters/egress.ts` has its own `MAX_BODY`. Placeholders never work in a
  body.
- Tests to build on: `packages/server/test/connectors/` (`oauth-fake.ts`, `oauth-flow.test.ts`,
  `oauth.test.ts`, `oauth-refresh.test.ts`, `leak.test.ts`), `packages/server/test/isolation/`,
  `createTestEgress` and `startTestServer` of `@erp/egress/testing`.
- Staff side: `packages/api-contract-admin/src/{contract,roles}.ts`,
  `packages/server-admin/src/{audit.ts,procedures/index.ts}`, alert rules in
  `packages/server-admin/src/fleet/`.
- **The admin API refuses to run while `TENANT_SECRETS_KEYS` is set** (`adminKeysProblem`,
  `packages/server-admin/src/auth/secret.ts`). So it cannot seal a box. See Q41.410.

Not on `main`: `packages/server/src/advertising/`, any `ads_*` table, any `advertising.*` key.

**Beside this track**, today: TADK, TADN, TADW, TADY, TADG, TADF, TADB, TADT, TADL. Later: TADS and
TADM build on this one. The track creates or edits nothing in `packages/ads*`,
`packages/server/src/billing/`, or any `advertising/` folder of `packages/server` but `transport/`.

**Never edited:** `packages/server/src/connectors/registry.ts`, `connectors/call.ts`,
`inbox/**`, `routes/inbox-*.ts`, `templates/crm/**`, `tools/checks/no-crm-code.mjs`.

**Existing files the track edits:**

| File | Why | Unmerged work of others there (21 December 2026) |
| --- | --- | --- |
| `packages/server/src/connectors/oauth/flow.ts`, `callback.ts` | Dialects | none; TADH alone |
| `packages/egress/src/types.ts`, `request.ts` | `maxRequestBytes` | none; TADH alone |
| `packages/egress/src/check.ts` | `validatePolicy` lives there and must refuse a bad `maxRequestBytes`; the design does not name this file | none |
| `packages/server/src/adapters/egress.ts` | The stand-in follows the limit | none; TADH alone |
| `packages/server/src/connectors/types/index.ts`, `connectors/index.ts`, `connectors/locales/en.json` | Five connectors, their texts | TINT, TINB2, TSCH2: added lines only |
| `packages/config/src/features.ts` | Seven keys | chains A, B, C; TADY, TADW: added lines only |
| `packages/db/src/platform-api.ts`, `packages/db/src/contract.ts` | Typed methods of the definer functions | T11E, T11F, T12D, T12G and others: added lines only |
| `packages/db/test/client-role.extras.json`, `packages/server/test/isolation-inputs/platform-api.ts` | Grants and inputs of those functions | many: added lines only |
| `packages/server-admin/src/restore/outside.ts` | `RESTORE_OUTSIDE` for two tables | T12G and others: added lines only |
| `packages/api-contract-admin/src/contract.ts`, `roles.ts`, `packages/server-admin/src/procedures/index.ts` | Router `advertisingManagers`, two permissions | TADY today; chains A to C: added lines only |
| `packages/server-admin/src/audit.ts` | One redaction entry; the read-only list | T11E, T12G, TADY: added lines only |
| `packages/server-admin/src/auth/secret.ts` | Refuse the private hand-over key too | none known |
| `packages/server-admin/src/fleet/` (the list of rules) | One alert rule | T11E: one line |
| `packages/server/src/cron.ts` | One platform-wide entry, before `fxFetchJob`, which stays last | several: one line |
| `packages/i18n/locales/en.json`, `ar-XB.json`, `.env.example` | Texts, variables | all: added lines |

Tests that list all connectors, keys, functions or permissions get their added lines too. Step
TADHS01 fetches all remote branches and checks this table again. If another branch now changes a
file of the first four rows, the step stops and reports to the chain session.

## Requirements

This track uses `Q41.401` to `Q41.425` (the chain session's rule: row in the tracks table times
100). Together they build the design's `Q41.3` as far as it is this track's, and the ground for
`Q41.2`.

### Sign-in

- **Q41.401 Existing connectors stay byte for byte the same.** A golden test, written and committed
  **before** any edit of `flow.ts` or `callback.ts`, records for every connector registered on
  `main` with an `oauth` member, and for the fake vendors of `oauth-fake.ts` (code flow with
  `clientAuth` `basic` and `body`, client credentials): the authorize URL as text; the token,
  refresh and revoke requests (method, URL, headers, body bytes, names of the secrets, policy); the
  read token answer; and the result of `readOAuthQuery`, `oauthForward` and `finishOAuthFlow` for
  valid, wrong and repeated parameters. That includes a callback with an extra `auth_code`, which
  is ignored today and stays ignored. File `packages/server/test/connectors/oauth-golden.test.ts`,
  values in `oauth-golden.json`, with fixed clock, state and verifier. The JSON never changes after
  that step. Every later step of this track runs the test.
- **Q41.402 Dialects.** `packages/server/src/connectors/oauth/dialects.ts`, word for word from
  design 8.5:

  ```ts
  export interface OAuthDialect {
    /** Query name of the client id in the authorize URL. Default 'client_id'. */
    clientIdParam?: string;
    /** Query name of the code in the callback. Default 'code'. */
    codeParam?: 'code' | 'auth_code';
    /** 'tiktok': JSON { app_id, secret, auth_code }, answer inside `data`. Default 'form'. */
    token?: 'form' | 'tiktok';
    /** false: no code_challenge and no code_verifier. Default true. */
    pkce?: boolean;
  }
  export const OAUTH_DIALECTS: Readonly<Record<string, OAuthDialect>>;
  ```

  One member is added by this track, after `pkce`, because `extraParams` of the registry are static
  and Meta's value comes from the environment:

  ```ts
  /** Extra query members of the authorize URL whose values are read from the environment. */
  paramsFromEnv?: Readonly<Record<string, string>>;
  ```

  A missing variable makes `oauthClient(def)` answer null, so the start says
  `oauth_not_configured`. `paramsFromEnv` never names a member the flow sets itself
  (`response_type`, the client id's name, `redirect_uri`, `scope`, `state`, `code_challenge`,
  `code_challenge_method`); a test checks the constant. `OAUTH_DIALECTS` is frozen, holds
  advertising connectors only, and is read with `Object.hasOwn`. The entries:

  | Connector | Entry |
  | --- | --- |
  | `google_ads`, `microsoft_ads` | none: standard, PKCE on |
  | `meta_ads` | `{ pkce: false, paramsFromEnv: { config_id: 'ADS_META_CONFIG_ID' } }` |
  | `tiktok_ads` | `{ clientIdParam: 'app_id', codeParam: 'auth_code', token: 'tiktok', pkce: false }` |
  | `linkedin_ads` | `{ pkce: false }` |

  With `pkce: false` the authorize URL has no `code_challenge` and no `code_challenge_method`, and
  the token request has no `code_verifier`. The verifier is still made and kept in the state box,
  so `start.ts` and the state do not change.
- **Q41.403 The callback's code.** `readOAuthQuery` reads `code` and `auth_code`; more than one
  `code` answers as today. TikTok sends **both, with different values**, so "exactly one" of the
  design cannot hold. The rule: hop one forwards `auth_code` only when the peeked state belongs to a
  connector whose dialect has `codeParam: 'auth_code'`, and then forwards no `code`;
  `finishOAuthFlow` uses the dialect's name only. A TikTok callback without `auth_code`, or with
  two, is `oauth_bad_code`. For every other connector `auth_code` is ignored however often it
  occurs, and a callback with only `auth_code` is `oauth_bad_code`. State check, the two hops, the
  session binding and one-time use do not change; the existing tests of them pass unedited.
- **Q41.404 TikTok's token exchange.** With `token: 'tiktok'`: POST to the connector's `tokenUrl`,
  `content-type: application/json`, body exactly `{ "app_id", "secret", "auth_code" }`. The answer
  is `{ code, message, data: { access_token, scope, advertiser_ids }, request_id }`. `code` other
  than 0 is `oauth_vendor_error`, with the numeric code as the vendor's code and never the message.
  `access_token` must be a non-empty string. `scope` is a list of numbers; it is stored as strings.
  No refresh token, `expiresAt: null`. The first 60 of `advertiser_ids` (digits only) are kept
  beside the scopes as `advertiser:<id>`, because the wire cannot list accounts outside a Business
  Center (that call needs the app secret); `signedInAccounts` reads them (Q41.415). No refresh
  request is ever built for this dialect. Revoking: no `revokeUrl` (the vendor's revoke call wants
  the token in the body and in a header); `docs/HUMAN_TODO.md` says how access is ended at the
  vendor. As for `clientAuth: 'body'` today, the app secret is in this one body because the vendor
  takes it nowhere else; it is in no record, log, error or answer (Q41.421).
- **Q41.405 Five connectors.** `packages/server/src/connectors/types/`: `google-ads.ts`,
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
- **Q41.406 Keys and variables.** Feature keys, all off: `advertising.core`, `advertising.google`,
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

### Data

Both migrations also hold what they need beyond the design's tables, so that the numbers `4100` and
`4101` stay the only ones. All functions follow `docs/HOWTO.md`, "How to add a definer function":
fixed `search_path`, qualified names, grants by name, a line in `client-role.extras.json`, a typed
method in `PlatformApi`, an input in `isolation-inputs/platform-api.ts`. The frozen
`client-role.allow.json` is not touched. No table has a grant to the client role.

- **Q41.407 Pacing tables, migration `4100_ads_pace.sql`.** `platform.ads_pace (platform text,
  bucket text, window_start timestamptz, used integer)`, key the first three;
  `platform.ads_pace_tenants (platform, window_start, tenant_id uuid, used integer)`, key the first
  three; `platform.ads_holds (platform, account text, until timestamptz, safety_until timestamptz,
  streak smallint)`, key `(platform, account)`. `ads_holds` is an addition to design 7: a `rate`
  stop must hold over all processes. `created_at` and `updated_at` everywhere. Functions:
  `platform_api.ads_pace_take(p_platform, p_bucket, p_window_seconds, p_max, p_tenant_id,
  p_tenant_max, p_cost)` returns the wait in milliseconds, 0 when taken. It takes all or nothing and
  locks the bucket row first, then the tenant row, so it cannot deadlock. A null tenant skips the
  tenant's share. The database's clock decides. It deletes windows older than one hour in small
  batches. `platform_api.ads_hold_get(p_platform, p_account)` returns the milliseconds left, normal
  and safety; `ads_hold_put(p_platform, p_account, p_retry_after_ms)` writes a stop;
  `ads_hold_clear(p_platform, p_account)` resets the streak after an answer that is no `rate`.
  `platform.ads_pace_tenants` goes to `RESTORE_OUTSIDE`, not restored.
- **Q41.408 Manager table, migration `4101_ads_managers.sql`.** `platform.ads_managers (platform
  text primary key, external_id text, billing_id text, box jsonb, inbox text, expires_at,
  lease_until, state text, last_error text, set_by uuid, verified_at, check_requested_at)`, plus
  `created_at`, `updated_at`. `inbox`, `verified_at` and `check_requested_at` are additions
  (Q41.410, Q41.411). `state` is `received`, `ready` or `failed`. `last_error` holds a code of a
  closed list. Functions, client role only: `ads_manager_get(p_platform)` returns the row with the
  sealed `box` and the encrypted `inbox`, never a plain value;
  `ads_manager_lease(p_platform, p_seconds)` returns the new `lease_until`, or null while another
  holds it;
  `ads_manager_store(p_platform, p_lease_until, p_box, p_expires_at, p_state, p_last_error)` writes
  only while `lease_until` is still the given one, empties `inbox` and ends the lease. Setting a new
  credential ends any lease, so a refresh of the old one can never overwrite the new one.
- **Q41.409 The staff alarm.** In `4100`: `platform.ads_alarms (platform, tenant_id uuid, day date,
  code text, count integer)`, key the first four; `platform_api.ads_alarm_note(p_platform,
  p_tenant_id, p_code)` adds one; `p_code` is of a closed list (`wrong_account`).
  `RESTORE_OUTSIDE`, not restored. The alert rule `ads_wrong_account` (critical, tenant, every
  300 s, `defineAlertRule`) opens when a count of today or yesterday (UTC) is above 0; its params
  are the tenant id, the platform and the count, never a platform's account id.

### Manager credentials

- **Q41.410 Staff put a credential in and nobody gets it out.** Contract
  `packages/api-contract-admin/src/advertising/managers.ts`, handlers
  `packages/server-admin/src/procedures/advertising/managers.ts`, router `advertisingManagers`:
  - `list` (`advertising.read`): per platform `platform`, `externalId`, `billingId`,
    `credentialSet: boolean`, `state`, `lastError`, `expiresAt`, `verifiedAt`, `setBy`, `setAt`.
    Never `box`, `inbox` or a part of them.
  - `setCredential { platform, externalId, billingId, refreshToken }` (`advertising.money`):
    `billingId` may be null. `refreshToken` is the platform's long-lived credential: a refresh token
    for Google, Microsoft and LinkedIn; the token without an end for Meta and TikTok; 1 to 8,192
    characters. Answer: `{ ok: true }`.
  - `check { platform }` (`advertising.money`): Q41.411.

  The staff side cannot seal (see "Where the track starts") and that rule stays. So
  `setCredential` encrypts the value for a public key: JWE compact form of `jose` (MIT, in the
  catalog), `ECDH-ES+A256KW` with `A256GCM`, key `ADS_MANAGER_PUBLIC_KEY` (a P-256 JWK in
  base64url), with the platform and the external id in the protected header. It writes `inbox`, sets
  `state` `received`, clears `box`, `expires_at`, `lease_until` and `last_error`. Without the key it
  answers `not_configured` and writes nothing. The private key lives on the client side only;
  `adminKeysProblem` also refuses to run while `ADS_MANAGER_PRIVATE_KEY` is set.
  `node tools/ads/manager-key.mjs` prints a new pair, once, and writes no file.
  `REDACTED_INPUT['advertisingManagers.setCredential'] = ['refreshToken']`; without it the audit row
  would keep the first 200 characters. Validation errors name the field and never its value.
- **Q41.411 The client side opens, seals, refreshes, checks.**
  `packages/server/src/advertising/transport/managers.ts`. Under the lease it decrypts `inbox`
  (the protected header must name the row's platform and external id, else state `failed`,
  `last_error` `inbox_mismatch`), seals with
  `sealSecrets('platform', 'ads_manager:<platform>', …)` and empties `inbox`. For Google, Microsoft
  and LinkedIn it gets an access token at the connector's token endpoint, with `tokenRequest`
  and `readTokenAnswer` of the existing flow; a rotated refresh token is stored in the same write.
  It refreshes when the token ends within 5 minutes or once after a `401`. One process refreshes at
  a time; a second waits for the stored result at most 5 seconds, then `paced`. A definite refusal
  (`invalid_grant`) sets `failed`, `sign_in_again`; a temporary failure keeps the state.
  `check` on the staff side only sets `check_requested_at` and returns the row as `list` does. The
  platform-wide cron entry `adsManagersJob` does the work: open waiting inboxes, run asked checks,
  refresh each refreshable credential once a week (Google drops one unused for six months), seal
  again when the box's `kid` is no longer the first key. For Meta and TikTok a check opens the box
  and looks at its shape; `verified_at` is set by the first accepted request. With no row it does
  nothing. `managerOf(platform)` returns `externalId` and `billingId` only when `state` is `ready`.
- **Q41.412 The sign-in tool.** `node tools/ads/manager-sign-in.mjs <platform> --external-id <id>
  [--billing-id <id>] --admin <https URL>`. It runs on the staff member's own machine. It signs the
  staff member in to the admin API as a browser does (e-mail code, then authenticator code), keeps
  that session in memory, and signs out at the end. It prints the vendor's address, waits on
  `http://127.0.0.1:<port>/callback` for one callback with the right `state`, exchanges the code
  with the app's id and secret from the machine's environment, and calls
  `advertisingManagers.setCredential`. It prints "stored" and nothing of the credential. It writes
  no file and never takes a credential as an argument (arguments show in the process list).
  `--paste` reads the redirected address, or for Meta's system user the token, from a prompt without
  echo, for vendors that refuse a loopback address. It reads `dialects.ts` and the connector
  definitions, so nothing is written twice. `--dry-run` prints the steps. Tests run it against the
  fake vendor and the admin test app; this track never runs it against a vendor.
- **Q41.413 Staff permissions.** `advertising.read` and `advertising.money` in `STAFF_PERMISSIONS`,
  at the end, in this order. `owner` has all; `support` gets `advertising.read`, idempotently, in
  `4101`, as `1205_fleet_staff_permissions.sql` does. TADY adds the same two, with the same labels
  and the same grant (its `4106`); the later merged keeps one line each, and both grants may run.
  Labels, unless TADY is merged first (then TADY's stand): `advertising.read` "Read advertising",
  "See manager accounts, advertising funds and fees."; `advertising.money` "Manage advertising
  money", "Set manager credentials, fees and refunds." `advertising.manage` is not added: no
  procedure of this track names it, so TADS adds it.

### The gate

- **Q41.414 A larger request body, for `sendWire` only.** `EgressPolicy` gets, exactly:

  ```ts
  /** Default 262 144, at most 6 291 456. */
  maxRequestBytes?: number;
  ```

  `validatePolicy` refuses a value that is not an integer from 1 to 6,291,456. The size is checked
  in bytes, before any lookup or connection, and on every hop. The file stand-in follows the same
  policy. Without the member everything is as today, proven by a test written first: 262,144 bytes
  pass, 262,145 are `body_too_large`, for the gate, the stand-in, a connector call, a workflow
  request and an OAuth request. A test reads the sources and fails when `maxRequestBytes` is named
  in a file of `packages/server/src` outside `advertising/` and `adapters/egress.ts`.

### Transport

- **Q41.415 The contract.** `packages/server/src/advertising/transport/wire-types.ts` holds the
  first part of the wire types (design 14.1) byte for byte as the start of
  `autobuild/specs/part-41/wire.ts.txt` has it (`autobuild/CHAIN_E.md`, difference 9).
  `transport/index.ts` holds, word for word from design 14.3:

  ```ts
  /** Who an account is reached through. The row is TADS's `ads_accounts`; TADH takes it as a value. */
  export interface AccountRef {
    id: string; platform: AdsPlatform; origin: 'managed' | 'connected';
    externalId: string; parentExternalId: string | null; connectionId: string | null;
  }
  export interface SendInput {
    /** Fixes the tenant. */
    db: TenantDb;
    actor: Actor;
    /** Reads the account of this tenant by our id; null when it is not the tenant's. */
    account: { id: string; load(db: TenantDb, id: string): Promise<AccountRef | null> };
    hosts: readonly string[];
    request: WireRequest;
    accountOf(request: WireRequest): string | null;
    /** When the request names no account: the platform ids it names, and the check that they are this account's. */
    objects?: { ids: readonly string[]; owned(db: TenantDb, accountId: string, ids: readonly string[]): Promise<boolean> };
    /** Requests this call costs in the platform's pacing; default 1. */
    cost?: number;
    /** 'safety' skips the tenant's share, never the platform's limit. */
    priority?: 'normal' | 'safety';
  }
  export type SendAnswer =
    | { kind: 'answered'; response: WireResponse }
    /** Nothing was sent. */
    | { kind: 'not_sent'; reason: 'not_available' | 'feature_off' | 'no_account' | 'wrong_account' | 'sign_in_again' | 'paced' | 'platform_stopped'; retryAfterMs: number | null }
    /** It may have arrived. */
    | { kind: 'lost'; code: string };
  export function sendWire(input: SendInput): Promise<SendAnswer>;
  /** Before an account row exists: discovery with a tenant's own connection. Reads only. */
  export function sendDiscovery(input: { db: TenantDb; actor: Actor; connectionId: string; platform: AdsPlatform; hosts: readonly string[]; request: WireRequest }): Promise<SendAnswer>;
  /** Operations of `AdsWire.manager`, called by TADM and staff code only. */
  export function sendManager(input: { platform: AdsPlatform; tenantId: string; hosts: readonly string[]; request: WireRequest; accountOf(request: WireRequest): string | null }): Promise<SendAnswer>;

  export function platformAvailable(platform: AdsPlatform): { ok: true } | { ok: false; reason: string };
  export function managerOf(platform: AdsPlatform): Promise<{ externalId: string; billingId: string | null } | null>;
  /** Tests: answers per request; may lose an answer after running it. */
  export function setFakeWire(fake: ((platform: AdsPlatform, request: WireRequest) => Promise<SendAnswer>) | null): void;
  ```

  Four exports are added, because the design or a wire's spec needs them and names no function:

  ```ts
  /** A wire's `parse` found class 'rate' in the body of an answer: stop that account. */
  export function noteRate(input: { platform: AdsPlatform; accountId: string | null; retryAfterMs: number | null }): Promise<void>;
  /** TADS registers the check of its stop switch. Unregistered: nothing is stopped. */
  export function registerPlatformStop(check: ((platform: AdsPlatform) => Promise<boolean>) | null): void;
  /** Meta only: the request is sent with the Page's own token (TADF's PAGE_TOKEN_OPERATIONS). */
  export function sendWireAsPage(input: SendInput & { pageId: string }): Promise<SendAnswer>;
  /** TikTok only: the account ids the tenant's sign-in named; empty for another platform. */
  export function signedInAccounts(input: { db: TenantDb; connectionId: string }): Promise<string[]>;
  ```

  `accountId` of `noteRate` is the platform's id, as in the request; null stops the whole platform.
- **Q41.416 `sendWire`, in this order.** Nothing is sent when a line fails.
  1. Load the account with `account.load(db, account.id)`. Null, or a row with another `id`:
     `no_account`.
  2. Features of the tenant (`runtimeReader()`, the tenant of `db`): `advertising.core`,
     `advertising.<platform>`, and `advertising.managed` (managed) or `connectors.core` and
     `connectors.oauth` (connected). Else `feature_off`.
  3. `platformAvailable`; else `not_available`. The registered stop; else `platform_stopped`.
  4. The request (Q41.418) and the account (Q41.417).
  5. The credential: Q41.419 or Q41.420.
  6. Holds, then pacing (Q41.422).
  7. `egress().request`: 15 seconds, no redirect, `maxRequestBytes` and `maxResponseBytes` from the
     request, at most 6,291,456 and 8,388,608 (Google's pages of figures need the latter), `hosts`
     from the caller within TADH's own table.
  8. A `401`, once: read the credential again. When another process stored a newer one, use it; else
     refresh by force. Then steps 6 and 7 once more. A refresh refused for good: `sign_in_again`.
     A second `401`, or one for a credential without an end, is `answered`: the wire's `parse`
     decides, because LinkedIn also says `401` for a missing right.
  9. Clean the answer with `redactSecrets` for every value used and every value it was derived from;
     drop `set-cookie`. Return status, headers and bytes. No row is written.

  Callers never call `sendWire` inside a database transaction; the file's comment says so and why.
- **Q41.417 Whose account.** Compared as exact text: `accountOf(request)` with the row's
  `externalId`. When it is null, `objects` must be given, its `ids` must not be empty, and
  `owned(db, account.id, ids)` must be true. One exception: an empty list is allowed for a GET of
  Meta's `/v27.0/search` and `/v27.0/me`, a fixed list, because they name no object at all. Meta's
  Pages, forms, leads and datasets are ids like the others, so `owned` must know them (TADS, TADF2).
  When `objects` is given beside a named account, `owned`
  must be true as well: Microsoft names the account only in a header for ad groups, ads and
  keywords, and may not notice an object of another account of the same customer (TADB's spec).
  Anything else, and an `accountOf` or `owned` that throws, is `wrong_account`, notes an alarm
  (Q41.409) and writes one log line with our ids only.

  The caller's `accountOf` is not trusted alone. `transport/accounts.ts` looks a second time, by
  itself, at every place where a platform's request can name an account: Google
  `/customers/<id>` and `login-customer-id`; Meta `act_<id>`; Microsoft `CustomerAccountId`,
  `CustomerId`; TikTok `advertiser_id`, `advertiser_ids`, `bc_id` in query and JSON body; LinkedIn
  `sponsoredAccount` in path, query and JSON body, plain and percent-encoded. Each one found must be
  the row's `externalId`, or, for a manager field, the row's `parentExternalId`. When no account is
  named, every id in the path (five digits or more) must be in `objects.ids`. TADHS12 runs it over
  the request shapes the five wire specs name.
- **Q41.418 The request itself.** The URL is https, on a host of `input.hosts`, which must be a
  subset of TADH's own table: the hosts of design 14.2 for that platform. No secret ever goes to
  `*.blob.core.windows.net` or another download host; to `www.linkedin.com` one goes only below
  `/dms-uploads/`. `request.secrets` must be exactly the placeholders used in URL and headers, and
  each must be one the platform has (all: `oauthAccessToken`; Microsoft also `developerToken`; Meta
  also `appSecretProof`; TikTok also `clientId`). A body with `{{secret:` in it, or with the bytes
  of any credential value of this call, is refused. These are mistakes of our own code: they are
  thrown as `TypeError` with a fixed text, no value and no URL.
- **Q41.419 Connected accounts and discovery.** The connection is read by the row's
  `connectionId` with the tenant's `db`; its connector must be the platform's; its box is opened for
  `boxOwner` of that row; `refreshConnection` runs when the token ends within 5 minutes.
  `sendDiscovery` does the same with a connection id. It accepts GET, and POST only on a fixed list
  of paths that read (Google's search, Microsoft's queries). It needs the features of a connected
  account. `connection_missing`, `oauth_not_connected` and a definite `oauth_refresh_failed` become
  `sign_in_again`; `connector_off` becomes `feature_off`; `secrets_unavailable` and
  `oauth_not_configured` become `not_available`; `oauth_refresh_busy` and a temporary failure become
  `paced`.
- **Q41.420 Managed accounts and `sendManager`.** The token comes from the platform's row of
  `ads_managers` and from nowhere else; a managed row with a `connectionId`, or a connected row
  without one, is `wrong_account`. The row's `parentExternalId`, when set, must be the manager's
  external id. `sendManager` compares `accountOf(request)` with the manager's own id and runs the
  same second look; an id of another account in the request (moving a balance, closing an account)
  is allowed only when the request's path is in a fixed list of manager calls. For those the caller
  (TADM) checks that the named account is this tenant's: the contract has no place for it. LinkedIn
  has no manager account, so its row's `externalId` is our signed-in member's id. `sendManager`
  needs `advertising.managed` of the given tenant and takes that tenant's share. The staff side
  holds no key, so there `sendManager` answers `not_available`: staff procedures leave it to a job
  of the client side. A test reads the imports: `sendWire`, `sendWireAsPage` and `sendDiscovery`
  only from `packages/server/src/advertising/**`, `sendManager` only from TADM's folder
  `advertising/managed/`; none from workflows, scripts or the public API (A2).
- **Q41.421 Nothing leaks.** Derived secrets are made in `transport/secrets.ts`: `appSecretProof` is
  the hex HMAC-SHA256 of the access token with the app secret; `developerToken` and `clientId` come
  from the environment. The app secret and the refresh token are never given to `sendWire`'s
  gate call. No credential value, plain, base64 or percent-encoded, appears in: a log line, an error
  (message, stack, cause), an answer of a procedure, a `SendAnswer`, the gate's call record, the
  stand-in's files, an audit row, an outbox row, a queue row, or a request body other than the
  vendor's own token request. Proven with marked values over every path of this spec, including
  failing ones and answers in which the vendor sends the token back.
- **Q41.422 Pacing and stops.** `transport/pacing.ts`. Requests a second for our whole app: TikTok
  8, Google 8, Microsoft 5, LinkedIn 5, Meta 20. One tenant: a fifth, rounded down, at least 1.
  Windows are one second. `cost` is an integer from 1 to the platform's maximum. A tenant with
  nothing used in the window may take a cost above its share, so TikTok's ad creation is `cost: 2`
  (4 a second) and still possible. `priority: 'safety'` skips the tenant's share only. Meta: a
  change of one object also takes the bucket `object:<id>`, 1 in 30 seconds. `sendWire` waits for a
  slot up to 2 seconds in all, then answers `paced` with `retryAfterMs`. Stops, per platform and
  account: HTTP `429`, or `noteRate`; for `retryAfterMs` (`retry-after` in seconds or as a date),
  else 60 seconds, doubled each time to 30 minutes. For `safety` our own doubling counts at most 60
  seconds; a wait the platform named is kept. Meta's `X-Business-Use-Case-Usage` above 80 % holds
  that account for 60 seconds, or for the time the header names. A stopped account never stops
  another one.
- **Q41.423 Sent or not.** `answered` for every HTTP answer. `lost`, with the gate's code:
  `timeout`, `connect_failed`, `response_too_large`. `not_sent`: `dns_failed` and `tls` are `paced`
  with 60,000 ms; `host_blocked`, `address_not_public`, `self_host` are `not_available`. The other
  codes are bugs and are thrown without the URL. The transport repeats a request by itself only
  after a `401`.
- **Q41.424 The fake.** `setFakeWire` works only while `APP_ENV=test`, else it throws. It replaces
  the credential, pacing and the gate call, and nothing before them: features, account and request
  checks still run. While it is set, `platformAvailable` is ok for the five platforms and
  `managerOf` returns `{ externalId: 'fake-manager-<platform>', billingId: null }` when no row is
  `ready`. A fake that runs the request and then throws makes `lost`. TADS builds its simulated
  platform on it.
- **Q41.425 The token of a Facebook Page.** TADF's operations in `PAGE_TOKEN_OPERATIONS` need the
  Page's token under the name `oauthAccessToken`, and the proof made from it. `sendWireAsPage` runs
  the same checks as `sendWire`; `pageId` must be digits, in `objects.ids`, and so `owned`. It then
  reads the Page's token with the account's own token (`GET /v27.0/<pageId>?fields=access_token`,
  paced as a request), uses it for this one request, and keeps it nowhere: no row, no cache, no log,
  and both answers cleaned of it. No right to the Page: `not_sent`, `no_account`. For another
  platform it throws.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD13 leaks: K1, K2, job isolation, another tenant's token or account | 0 | `pnpm verify`; the cases are `packages/server/test/advertising/transport/` (`accounts.test.ts`, `leak.test.ts`) and `packages/server/test/isolation/advertising-transport.test.ts` |
| Existing connectors unchanged | 0 differences | `pnpm test packages/server/test/connectors/oauth-golden.test.ts` |
| K1, K2 (tables, functions, procedures added) | pass, not worse | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K4 (migrations added) | not worse | `pnpm kpi:k4 --gate` |
| K6 (bundle) | not worse; no app imports this code in a browser | `pnpm kpi:k6` |

## What changes for people using the app

Nothing. All keys are off. Without the variables no platform is available and the app starts as
before. Each plan's "Deploy:" line: "nothing new runs until a feature key is on and the platform's
variables are set".

## Frozen clauses changed

| Place | Clause | New wording | Why |
| --- | --- | --- | --- |
| `packages/egress/src/types.ts`, `EgressPolicy` | A request body has at most 262,144 bytes | `maxRequestBytes?: number`, "Default 262 144, at most 6 291 456." | Google, Microsoft and Meta take images only inside the request; LinkedIn takes the bytes at its upload address |

No file in `tools/contract-frozen.json` holds this clause, so no hash changes. The change is still
recorded in `docs/DECISIONS.md` (clause and reason) and reviewed independently, as design 10.2
says. If a step finds that a file under `packages/*/test/contract/` or `docs/contracts/` must
change, it records the clause the same way, runs `pnpm contract:record`, and is reviewed.

## Out of scope

Reading a platform's answer, campaigns, figures, the guard, `ads_accounts` and the other tables of
TADS; creating accounts and moving money (TADM); lead notifications; `platforms.*`; Amazon; tenant
procedures and screens; any real sign-in, account or call.

## Decisions taken by default

1. **The staff side cannot seal a box.** The design lets `setCredential` seal, but the admin API
   refuses to run with the sealing key. Chosen: encrypt for a public key, seal on the client side
   (Q41.410). Rejected: giving the admin API the key, which could then open every tenant's box.
2. **`check` asks, the client side checks** (Q41.411), for the same reason.
3. **TikTok sends `code` and `auth_code` together.** The dialect decides, not "exactly one"
   (Q41.403).
4. **`paramsFromEnv`** is added to `OAuthDialect` for Meta's `config_id` (Q41.402).
5. **`packages/egress/src/check.ts`** is edited too: `validatePolicy` is there.
6. **`advertising.managed`** is added here, not by TADM.
7. **Additions to design 7**: `platform.ads_holds`, `platform.ads_alarms`, three columns of
   `ads_managers`, and their functions.
8. **Additions to design 14.3**: `noteRate` (the transport cannot read a `rate` error in a body),
   `registerPlatformStop` (the stop switch is TADS's table), `sendWireAsPage` (Q41.425) and
   `signedInAccounts` (TikTok).
9. **Reasons.** `SendAnswer` has no reason for a failed name lookup or a busy refresh; `paced` with
   a time is used, so callers try again (Q41.419, Q41.423).
10. **A second look at the account** (Q41.417). A mistake in one binding's `accountOf` would
    otherwise be enough to spend for another tenant.
11. **Creating ads at TikTok** costs 2 instead of having a second limit.
12. **PKCE is off for Meta and LinkedIn.** LinkedIn has it only for native apps at another address;
    Meta's page for this login does not mention it. The secret, the state and the session binding
    still protect the exchange.
13. **The two staff routers** share no index file: TADH writes `managers.ts` and mounts
    `advertisingManagers`, TADY its own file and `advertisingFunds`. The two permissions are the
    same lines in both (Q41.413).
14. **What the contract of 14.3 cannot carry**, left to others: that the target account of a TikTok
    transfer is the tenant's (TADM, before `sendManager`); that Meta's Pages, forms, leads and
    datasets are known to `owned` (TADS, TADF2); that every Microsoft request passes `objects`
    (TADS). TikTok's account ids are kept among the connection's scopes, so that no table and no
    other file changes; a tenant with more than 60 uses a Business Center.
15. **Eighteen steps; the design estimates fourteen.** The vendor facts, the golden test, the staff
    procedures, the sign-in tool and the documents each need their own step. Folding them into a
    reviewed step would pass 770 lines and blur what the reviewer looks at.

## Screens for later

One row, copied to `autobuild/UI_DEFERRED.md`:

| Screen | Must do | Procedures |
| --- | --- | --- |
| Staff: Manager accounts | Health, credential set or not, quota, version ends | `managers.*`, `platforms.list` |

Until TADS mounts `admin.advertising`, `managers.*` is `advertisingManagers.*`. "Quota" and "version
ends" come from TADS.

## Step outline

"Review I" is an independent review: `opus`, high, by an agent that did not see the work, marked
"Fable owed". Every step also passes `node tools/verify.mjs --only typecheck`, `--only lint`,
`--only check`, and from TADHS02 on the golden test. TADHS17 and the closing run a full
`pnpm verify` and report `Verify: exit 0`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADHS01 | Vendor facts and reuse | docs | `docs/research/advertising-sign-in.md` (per platform: addresses, members, answers, errors, token life, page and date, what is not confirmed); the shared-file table checked against all branches; for each need the code or package used. Proven by `node tools/verify.mjs --only check` | opus, medium | none | Q41.405 |
| TADHS02 | Golden tests, before any change | test | `oauth-golden.test.ts`, `oauth-golden.json`; the 262,144-byte tests of all callers; both green on unchanged code. Proven by `pnpm test packages/server/test/connectors packages/egress` | opus, high | opus, high | Q41.401, Q41.414 |
| TADHS03 | Dialects | build | `oauth/dialects.ts`, edits of `flow.ts` and `callback.ts` (client id name, PKCE, `paramsFromEnv`, the code's name), `oauth-dialects.test.ts` with attacks on state, session, repeats and `auth_code` for other connectors. Proven by `pnpm test packages/server/test/connectors` | opus, high | Review I (sign-in) | Q41.402, Q41.403 |
| TADHS04 | TikTok's token exchange | build | Answer fixtures first, then the branch in `flow.ts`, a TikTok vendor in `oauth-fake.ts`, a whole sign-in through both hops. Proven by the same command | opus, high | Review I (sign-in, credentials) | Q41.404 |
| TADHS05 | Five connectors, keys, variables | build | `connectors/types/*-ads.ts`, texts, seven feature keys, `.env.example`, `transport/platforms.ts` with `platformAvailable`; a sign-in per connector against the fake vendor. Proven by `pnpm test packages/server/test/connectors packages/server-admin/test/connector-types packages/config` | opus, high | opus, high | Q41.405, Q41.406 |
| TADHS06 | Pacing and alarm tables | build | `4100_ads_pace.sql`, typed methods, grants, inputs, `RESTORE_OUTSIDE`; `packages/db/test/ads-pace.test.ts` with 50 parallel takers. Proven by `pnpm db:migrate`, `pnpm test packages/db`, `pnpm kpi:k1 --gate` | opus, high | Review I (definer functions) | Q41.407, Q41.409 |
| TADHS07 | Manager table and its functions | build | `4101_ads_managers.sql` (with the grant to `support`), typed methods, grants, inputs; tests of lease, lost lease and a new credential during a refresh. Proven by `pnpm db:migrate`, `pnpm test packages/db`, `pnpm kpi:k1 --gate` | opus, high | Review I (credentials) | Q41.408 |
| TADHS08 | Staff procedures and permissions | build | Contract, handlers, permissions and labels, redaction, `adminKeysProblem`, `tools/ads/manager-key.mjs`, matrix rows, `packages/server-admin/test/advertising/managers.test.ts`. Proven by `pnpm test packages/server-admin packages/api-contract-admin`, `pnpm kpi:k2 --gate` | opus, high | Review I (permissions, credentials) | Q41.410, Q41.413 |
| TADHS09 | Open, seal, refresh, check | build | `transport/managers.ts`, `adsManagersJob`, tests with two processes, rotation, refusal, a swapped inbox. Proven by `pnpm test packages/server/test/advertising/transport` | opus, high | Review I (credentials) | Q41.411 |
| TADHS10 | The sign-in tool | build | `tools/ads/manager-sign-in.mjs`, `tools/test/ads-manager-sign-in.test.ts` against the fake vendor and the admin test app; its output searched for marked values. Proven by the test | opus, high | Review I (credentials) | Q41.412 |
| TADHS11 | The gate's larger body | build | `packages/egress/src/{types,check,request}.ts`, `adapters/egress.ts`, the source test, the record in `docs/DECISIONS.md`. Proven by `pnpm test packages/egress packages/server/test/adapters` | opus, high | Review I (the gate) | Q41.414 |
| TADHS12 | Request, account and secret checks | build | Sample requests per platform and their swapped forms first; then `wire-types.ts`, `accounts.ts`, `request.ts`, `secrets.ts` (all pure), the byte comparison of `wire-types.ts` with the contract file. Proven by `pnpm test packages/server/test/advertising/transport` | opus, high | Review I (isolation, credentials) | Q41.417, Q41.418, Q41.421 |
| TADHS13 | Pacing and stops | build | `transport/pacing.ts`, `noteRate`, tests with a fixed clock. Proven by the same command | opus, high | opus, high | Q41.422 |
| TADHS14 | `sendWire` for connections, discovery, the fake | build | `transport/index.ts`, `connected.ts`, `fake.ts`; tests with a real local server: another tenant's connection and account, refresh, `401`, lost answers, each gate code. Proven by the same command | opus, high | Review I (isolation, credentials) | Q41.415, Q41.416, Q41.419, Q41.423, Q41.424 |
| TADHS15 | Managed accounts, `sendManager`, Page tokens, the alarm | build | `transport/managed.ts`, `page.ts`, the import test, alert rule `ads_wrong_account`; tests with two tenants under one manager on every platform. Proven by the same command and `pnpm test packages/server-admin/test/fleet` | opus, high | Review I (isolation: the managed door) | Q41.409, Q41.420, Q41.425 |
| TADHS16 | Attack | harden | An agent that did not see the work: `leak.test.ts`, `isolation/advertising-transport.test.ts`, `isolation-inputs/advertising-tadh.ts`, swapped ids on every platform, odd encodings, two processes; defects fixed at the cause. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, the tests | opus, high | Review I of the whole track, with the list of design 10.1 | Q41.401, Q41.416 to Q41.421, Q41.425 |
| TADHS17 | Licences and acceptance | accept | `THIRD_PARTY.md` when anything was copied; `jose` as a dependency where it runs, `pnpm check:licences`; `pnpm accept:run --only verify,check:selftest --strict`; K1, K2, K4, K6 against the start | sonnet, medium | none | all |
| TADHS18 | Documents | docs | Added lines: `docs/ARCHITECTURE.md` (the door), `docs/HOWTO.md` (add a dialect; add a platform to the door; renew a manager credential), `docs/BUILD_REPORT.md`, `autobuild/UI_DEFERRED.md`, `docs/HUMAN_TODO.md` lines `41-TADH-1` and on: redirect addresses to register (`https://app.<APP_DOMAIN>/api/connections/oauth/callback` and the tool's), the key pair, the variables per host, the sign-in per platform (Microsoft: with a second factor), how to end a TikTok token, the live check of each unconfirmed fact. Proven by `node tools/verify.mjs --only check` | sonnet, medium | none | Q41.404, Q41.405, Q41.412 |

**Order.** TADHS01, then TADHS02 before every other change. TADHS03 to TADHS05 follow in turn.
TADHS06 needs only TADHS01 and may run beside TADHS03. TADHS07 needs TADHS06; TADHS08 needs
TADHS07; TADHS09 needs TADHS05 and TADHS08; TADHS10 needs TADHS05 and TADHS08. TADHS11 needs
TADHS02 only. TADHS12 needs TADHS05. TADHS13 needs TADHS06. TADHS14 needs TADHS11 to TADHS13;
TADHS15 needs TADHS09 and TADHS14. TADHS16 to TADHS18 come last, in this order. At most two agents
at a time (`autobuild/CHAIN_E.md`, difference 8). A review finding is fixed before the next step
that builds on it starts.
