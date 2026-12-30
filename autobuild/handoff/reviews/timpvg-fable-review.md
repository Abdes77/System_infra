# TIMPVG at 5535d7696: independent security review (S04 google_sheets, S05 google_contacts)

Reviewed: `git diff 9219d6805..5535d7696` (without autobuild/archive, autobuild/specs), read-only, nothing run
(no tests, no server, no database). Paths are relative to the repository root at 5535d7696.

## What the range is

- The track's own product code is ONE file, `packages/server/src/connectors/types/google.ts` (632 lines): two
  declarative connector entries. It holds no OAuth logic, no SQL, no id, no storage.
- The OAuth flow, token store, refresh, revoke, redirect and state are the existing framework of track TOAU
  (`packages/server/src/connectors/oauth/*`, `registry.ts`, `call.ts`, `store.ts`), unchanged in the range.
  `google_sheets` and `google_contacts` are the FIRST registered connectors with `oauth`
  (`packages/server/test/connectors/registry.test.ts:35-39`, the list was empty before), so the framework meets a
  real vendor here for the first time. I read it for question 1 and report what I found there too.
- The sources (`intake/sources/google_sheets.ts`, `google_contacts.ts`) are NOT in this commit (steps S06 to S08).
  Question 2's "vendor answer used as id, key, file name, SQL" can only be answered for the connector: it uses none.

## Findings

No HIGH finding.

### M1 (MEDIUM, permissions inside a workspace): every `import_*` operation of both entries can be called from a workflow step, with another person's Google sign-in

- `packages/server/src/connectors/types/google.ts:122-151` (`readsOf`) builds operations without any limit on the
  caller; `packages/server/test/intake/sources/google-sheets-connector.test.ts:146-149` even pins it:
  `for (const unset of ['rows', 'raw', 'readError', 'sources']) expect(operation).not.toHaveProperty(unset)`.
- `packages/server/src/workflows/steps/callConnector.ts:130-140` calls any operation of any connection of the
  tenant with `source: 'workflow'` and keeps the whole output in the run (`output`, `vars[saveAs]`).
  `packages/server/src/procedures/connections.ts:99-105` lists the operations to the workflow editor.
- Attack: person A (grant `config.edit.workflows`) signs a connection in with A's Google account. Person B (same
  grant) builds a workflow with a step `google_sheets.import_page { spreadsheet: <id of any sheet A can open>, ... }`
  or `google_contacts.import_page { size: 1000 }` and a second step that mails or posts the output. B reads every
  sheet of A's account whose id B knows (ids stand in every shared link) and A's whole private address book,
  whatever Google's own sharing says. `spreadsheets.readonly` covers ALL sheets of the account, not the linked ones.
- `docs/THREAT_MODEL.md:1051-1054` ("The workflow gap, until TIMPVH") accepts this for Pipedrive with the reason
  "the `http` connector gives that person the same ability today". That reason does not hold here: `http` cannot
  use the OAuth token of A's Google connection. The data is a person's, not the company's CRM.
- Not reachable today: both keys are off and need `connectors.oauth` and `connectors.core` too. It becomes
  reachable the moment a key is granted before TIMPVH (`ConnectorOperation.sources`, design 6.5) is in.
- Smallest repair: (a) a tripwire in the track: a registry test that fails as soon as `ConnectorOperation` has
  `sources` and an operation of these two entries lacks `['import']` (and `check_access` lacks `['test']`), and
  the line in `docs/HUMAN_TODO.md`/`docs/THREAT_MODEL.md`: "never grant `intake.google_*` before TIMPVH"; or
  (b) make TIMPVG wait for TIMPVH and set `sources` in S09. The test line above must flip then.

### M2 (MEDIUM, cross-tenant effect, availability): removing one Google connection revokes the person's grant for every tenant and for both entries

- `google.ts:80` `revokeUrl: 'https://oauth2.googleapis.com/revoke'`; `packages/server/src/connectors/oauth/revoke.ts:34-44`
  sends the refresh token there on `connections.remove` (`procedures/connections.ts:125-131`).
- From what I know of Google (confidence about 85 %): a revoke of any token ends the whole grant of that Google
  account to the OAuth client, so every refresh token of that account for the platform's one Google app dies.
  The file says so itself (`google.ts:22-24`, "in this workspace and in any other") and
  `docs/DECISIONS.md` (TIMPVG plan, TSCH2 line) lists it as a known limit.
- Failure: a bookkeeper or agency person signs the same Google account into tenant 1 and tenant 2. Anyone with
  `config.edit.workflows` in tenant 1 removes the connection; tenant 2's imports (and later TSCH2's calendar sync,
  which shares `OAUTH_GOOGLE_CLIENT_ID`) stop with `signed_out`/`oauth_refresh_failed`, with no trace in tenant 2
  of why. One tenant's action changes another tenant's state through the shared client.
- Smallest repair: take `revokeUrl` out of `signInFor` (the tokens are deleted with the row; the access token
  ends within the hour; the grant stays visible to the person at Google), and say on the later screen where the
  person can withdraw the grant. If the owner prefers the revoke, it needs the sentence in the removal dialog
  and in the threat model as an accepted cross-tenant effect. This is an owner decision; it must be taken before
  a key is granted, not before the merge.

### M3 (MEDIUM, function, fails closed): the token pattern of Contacts probably refuses Google's real tokens

- `google.ts:488` `const TOKEN = /^[A-Za-z0-9+/=_.~:-]{1,16384}$/;` and `google.ts:514-517` `givenToken`: a token of
  another shape makes the WHOLE page `bad_answer`.
- From memory (confidence about 65 %), the People API's `nextPageToken` and `nextSyncToken` start with a caret
  (`^MisA...`, `^CAAQ...`). `^` is not in the class. Every read asks `requestSyncToken=true`, so the last page of
  every address book carries a sync token: with a caret, no read of Contacts ever ends well. The fake's tokens are
  base64url of JSON (`fakes/google-contacts.ts:388-389`), so no test can show it. The file names the doubt
  (`google.ts:51-53`), and the failure is a code, never a wrong request.
- Smallest repair: since a token only ever goes through `URLSearchParams` as a value (`google.ts:499-504`), allow
  printable ASCII without `{`, `}` and space: `/^[\x21-\x7a\x7c\x7e]{1,16384}$/`. The refusal cases `'a%'`,
  `'a&pageSize=1'`, `'a?'`, `'a#'` in `google-contacts-connector.test.ts:473-488` then become "sent encoded as one
  value", which the test at :290-299 already proves for an address.

### L1 (LOW, least privilege): the scope Google granted is never compared with the scope asked

- `packages/server/src/connectors/oauth/flow.ts:278-283` takes `answer.scope` as it comes;
  `oauth/callback.ts:275` and `oauth/store.ts:195` store it. Nothing refuses a grant that is wider or another one.
- A person can change `scope=` in the authorize address in their own browser (state and challenge stay valid) and
  consent to, say, `https://www.googleapis.com/auth/contacts` (writing) or a Drive scope for a `google_sheets`
  connection. The token is then sealed with more rights than "never writing" (`packages/config/src/features.ts:359-368`).
  Our operations stay fixed GETs, so nothing uses the extra right today; it widens what a later bug or a leaked
  token can do. The reverse (the asked scope missing) "connects" a connection whose every call is 403.
- Smallest repair (framework, one place): in `finishOAuthFlow` after `readTokenAnswer`, fail with
  `oauth_scope_mismatch` unless the granted set equals `def.oauth.scopes`; the same in the refresh.

### L2 (LOW, privacy): nobody can see which Google account a `google_sheets` connection holds

- `google.ts:463-470`: the test asks for a sheet that does not exist; the plan gives `account` nulls for Sheets.
  `connections.oauth.status` shows scopes and times only. In a browser with two Google sessions a person can
  attach the private account instead of the work one and never see it; with M1 its sheets are then readable.
- Repair is a design choice (ask `openid email` too and show the address, or say it on the screen); note it for
  TIMPVW. Also to weigh there: `drive.file` with Google's picker would grant single files instead of all sheets.

### L3 (LOW, fairness between tenants): one Google project means one quota for all tenants

- `google.ts:36-37`: "60 reads a minute for a person and 300 for our app". The 300 a minute are for the platform's
  project, shared by every tenant and by both entries (People API: per project too). Five tenants importing at
  once exhaust it; all others get 429 (`rate_limited`). No operation gives a `waitMs`, and no pacing across
  tenants exists. Raise the quota at Google before a key is granted, or add a platform-wide pace in S09.

### N1 (NOTE): a mutable constant shared between calls

- `google.ts:591` and `:604` `readingOr({ rows: [], empty: true }, ...)` with `google.ts:388` `return { ...empty }`:
  the same `rows` array object is returned to every caller of every tenant. It is safe only because
  `call.ts:656` (`cleanJson`) copies arrays. Repair: `readingOr(() => ({ rows: [], empty: true }), ...)`.

### N2 (NOTE): `hosts.fixed` gives every operation call a policy with the two sign-in hosts

- `google.ts:422`, `:572` with `registry.ts:343-346` (`policyFor`): a call of an operation may reach
  `accounts.google.com` and `oauth2.googleapis.com` as well. No operation builds such an address
  (`google.ts:145` uses the constant host only) and the gate follows no redirect (`packages/egress/src/request.ts:593`,
  default 0), so the bearer token goes to the API host only. It is how the framework wants OAuth URLs declared
  (`registry.ts:259-276`), not a fault of the track.

### N3 (NOTE, process): what the gates and the two reviews prove

- `autobuild/plan.json`, TIMPVGS04 and S05: `"skip_verify": true`; the last check reads
  `.tmp/google-verify-<step>.json` and the line `Verify: exit 0 in <s> s` of the builder's own report. Both are
  written by the builder and are not tied to a commit. `autobuild/ab.mjs` is unchanged; this is the plan's own
  choice (`docs/DECISIONS.md`, "no limit is raised for the full pnpm verify").
- The four commits 6b4b00425, bdd71d941, 71029821e, 5535d7696 carry the same `Claude-Session` trailer and
  "Opus 5.6" (S05's build was planned on sonnet). Each review commit comes 3 minutes after its build commit;
  the S04 review ran nothing ("Nothing was run again"). From git I cannot tell that the reviewer did not see the work.

## Answers to the questions

### 1. OAuth flow (framework of TOAU, used unchanged by both entries)

- State: 32 random bytes, only its SHA-256 stored (`oauth/state.ts`), in `platform.oauth_states` with tenant and
  connection; the user id, the PKCE verifier and the start host are sealed in a box bound to tenant and
  `oauth_state:<hash>` (`oauth/start.ts:83-92`). Single use: `oauth_state_take` deletes in one statement
  (`packages/db/migrations/platform/3741_oauth_states.sql`). Expiry 10 minutes; 20 live states per tenant.
- Bound to tenant AND user AND session: the finish runs only on the tenant's own host, the state's tenant must be
  the host's (`oauth/callback.ts:232`), the session user must be the starter (`:191`), still with the grant
  (`:215`), workspace active, features on. A session id is not stored; the user id is.
- PKCE S256, verifier never leaves the server. Redirect URI from the environment only (`oauth/redirect.ts`), one
  for the platform; the forward goes only to a host that resolves to the state's tenant (`callback.ts:111-117`).
- Login CSRF / fixation: I found no path. An attacker's code fails Google's PKCE check against the victim's
  verifier; an attacker's state fails the user and tenant checks; a victim who consents on an attacker's address
  lands on the attacker's tenant host without the attacker's session, state untouched, code in the victim's
  browser only (`no-referrer`, `no-store`).
- Scopes: one each, read-only (`google.ts:425`, `:575`); `access_type=offline`, `prompt=consent`; no
  `include_granted_scopes`. Not enforced on the way back: L1.
- Tokens: only in the connection's secret box (AES-GCM, key per tenant, bound to id, connector, host, settings);
  `integration_oauth` holds expiry and scopes. Audit rows hold flow, scopes, expiry (`oauth/store.ts:264-268`);
  events hold the connection id. The connector hands the gate `Bearer {{secret:oauthAccessToken}}` only
  (`google.ts:146`); the refresh token is never given to the gate or the connector (`call.ts:492-499`).
  With `clientAuth: 'body'` the client secret travels in the form body to `oauth2.googleapis.com` only.
- Refresh: lease per connection, old refresh token kept when Google sends none (`oauth/store.ts:224-225`).
- Revoke and disconnect: `connections.remove` revokes, then deletes both rows; there is no other disconnect. M2.
- Who: every `connections.*` procedure needs `connectors.core` and `config.edit.workflows`, `oauth.*` also
  `connectors.oauth` (`packages/api-contract/src/contract/connections.ts:14,92-94`); the connector's own key is
  checked at create, start, finish, refresh and call. Both keys are new and off. Use by others: M1.

### 2. Tenant isolation

- `google.ts` touches no database. Every row of the flow goes through `getTenantDb` and `commitChange` in the
  framework; `platform.oauth_states` is reached only through the three definer functions.
- No address from Google is followed: Sheets has none; the two People tokens are checked by pattern and only ever
  appended as a parameter value (`google.ts:499-504`; test `google-contacts-connector.test.ts:290-299`). Host and
  path are constants (`:145`, `:217`, `:477`, `:597`, `:609`); the spreadsheet id is the only input in a path,
  after `^[A-Za-z0-9_-]{20,128}$`. No redirect is followed. Nothing of an answer is used as id, key, file name
  or SQL in this commit (the sources are not built yet).

### 3. Checks and frozen things

`git diff 9219d6805..5535d7696 -- tools/checks .github vitest.config.ts tools/contract-frozen.json test/contract
packages/*/test/contract autobuild/ab.mjs .dependency-cruiser.cjs` is EMPTY: no line changed. Also unchanged: all
of `tools/`, `THIRD_PARTY.md`, every `package.json`, `pnpm-lock.yaml`. No allow-list of hosts exists outside the
connector: the four hosts (`sheets.googleapis.com`, `people.googleapis.com`, `accounts.google.com`,
`oauth2.googleapis.com`) are exact names, no wildcard, declared in `google.ts` only.

### 4. Tests

- Tested against the fake, through `callConnector` and the real gate: feature off refuses every operation with
  nothing handed to the gate; every bad input refused before a request and without a call record; only GET, only
  the one host; token and refresh token absent from outputs, codes, call records and audit rows, also when the
  vendor echoes them; a placeholder in a tab name is not filled; answers of other shapes are `bad_answer`.
- NOT tested with these two entries: the sign-in itself. The kit skips `startOAuthFlow` and `finishOAuthFlow`
  and posts to its own `/token` (`packages/server/test/intake/sources/kit.ts:667-701`). State reuse, wrong tenant,
  wrong user, expiry, refresh and revoke are proved only for the made-up connector of
  `packages/server/test/connectors/oauth.test.ts` (which does cover them). Google's `/revoke` form, a refresh
  with `clientAuth: 'body'`, and a call with `source: 'workflow'` have no test for these entries.
- Existing test files changed, both by added lines only:
  - `packages/api-contract/test/contract.test.ts`: the two keys added to the expected list and to the title.
  - `packages/server/test/connectors/registry.test.ts`: the two keys added to `KEYS` and `KEYS_WITH_OAUTH`.
- No test removed, no `.skip`, `.only`, `.todo`, no suppression comment, no raised timeout or limit in the range.

### 5. Works against the fake only; licence

| Point | Where | Confidence that the real API differs |
| --- | --- | --- |
| People tokens start with `^` and fail the pattern (M3) | `google.ts:488` | about 65 % |
| A revoke ends the whole grant (M2) | `google.ts:80` | about 85 % |
| `people/me` with `contacts.readonly` alone may be 403 | `google.ts:606-611` | unsure; the file says so |
| 404 for the made-up sheet id | `google.ts:466-470` | I expect 404 (about 85 %) |
| Quota refusals of the People API as 403 read as `not_allowed` | `google.ts:58` | happens for some quota classes |
| The fake takes any valid token on any path; Google checks the scope per call | `fakes/google.ts:33-37` | certain, harmless |
| A sync token ends after 7 days; a first full read has a fixed extra quota | not modelled | about 80 % |
| Testing-mode app: refresh token ends after 7 days; both scopes are "sensitive" and need verification | SPEC Q40.252 | about 90 % |
| At most 100 live refresh tokens per Google account and client; `prompt=consent` issues a new one each time | not modelled | about 80 % |
| Google's callback adds `scope`, `authuser`, `prompt`; a code holds `/` | handled (`callback.ts:64-82`) | no difference expected |

Licence: no file copied from an outside project that I could recognise; the header says the types of
`@googleapis/sheets` and `@googleapis/people` (Apache-2.0) were read, nothing copied; field names and masks are
facts of the API. No new dependency in any `package.json`. `THIRD_PARTY.md` unchanged, rightly.

## Verdict

**May go on after repairs.** The build can continue with S06 onwards now; before the track is merged:

1. M3: widen the token pattern (or it is dead on arrival, about 65 %).
2. M1: the tripwire test and the written rule "no grant of `intake.google_*` before TIMPVH", or wait for TIMPVH.
3. N1: the shared `rows` array (one line).

Before either key is granted to a tenant (owner's decisions, not blocking the merge): M2 (revoke or not), L1
(scope check in the framework), L2, L3.

## Not checked

- Nothing was run: no test, no `pnpm verify`, no check; the builder's figures are taken from its reports.
- Nothing live at Google; every statement about Google is from memory, with the confidence given.
- The fakes (`fakes/google-sheets.ts`, `fakes/google-contacts.ts`, 2,044 lines) and the two `*-fake.test.ts`
  were only skimmed for sign-in and token shape; steps S01 to S03 were not reviewed.
- The framework of TOAU was read for the flow, not line by line: the job `connections.oauth.refresh`, request
  logging of the callback's query, the secret box's key handling, `packages/db` RLS were taken as reviewed.
- `ar-XB.json` (made by the house command) and the autobuild files other than S04/S05's plan entries and reports.
- Anything after 5535d7696 (the branch head has moved to 0940530e8).
