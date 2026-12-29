# Spec of track TADQ: Google Business Profile, facts for plans

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16; Q41.20: the free
Google Business Profile is read as input to plans). `docs/design/part-41.md` gives this to TADG2; the
chain session made it a track of its own on 23 December 2026. Of the design the session reads nothing
but the row of Q41.20 in section 1. **This spec is complete alone and wins over the design.**
Step ids: `TADQS01` to `TADQS15`. Migration: `tenant/4195_ads_business_profiles.sql`, no other.
Requirements: Q41.1541 to Q41.1543 and Q41.2301 to Q41.2309. Branch: `claude/final-build-tadq`.
Needs: TADS in `main` for the procedures; TADA for one step only, in either order of merging. It needs
no binding, no wire and no other track of part 41. The chain rules are `autobuild/CHAIN.md` with the
differences of `autobuild/CHAIN_E.md`; `autobuild/COORDINATION.md` wins over both.

A small business has often written its services, areas, hours, address and phone number into its free
profile on Google, and nowhere else. This track lets an admin of the tenant sign in to it once, reads
the one location that is theirs once a week, and hands the facts to the planner, which fills gaps
with them. It only reads. It changes nothing at Google, spends nothing, reads no reviews, switches
nothing on and builds no screen. No step calls Google.

## Words

- **Profile**: the tenant's entry on Google Maps and Search. **Location**: one place of business in it.
- **Facts**: what we keep of one location. **Candidates**: the short list to pick a location from.
- **Connection**: one row of `tenant.integration_connections` with its sealed tokens.
- **Connector**: the code that says how an outside system is called (`packages/server/src/connectors/`).
- **Brief**: what the planner (TADA) knows of a business before it plans. **Staff**: our own people.
- **[main]**: in `main` on 23 December 2026 (`3d3529be`). **[branch X]**: on `claude/final-build-<x>`, not
  merged. **[plan X]**: only in that track's spec. The merged code is the truth: where a name differs, use the
  merged one and record it in `docs/DECISIONS.md` ("TADQ: names that differ from the specs").

## Where the track starts

| What | Where | State |
| --- | --- | --- |
| `defineConnector`, `ConnectorOperation`, `ConnectorOAuth` (code flow with PKCE, `clientAuth: 'body'`, `extraParams`) | `packages/server/src/connectors/registry.ts` | [main] |
| `callConnector(db, actor, { connectionId, operation, input, source, features })`: renews the token, opens the secrets, sends through the gate, writes one call record without body or query; source `schedule` | `connectors/call.ts` | [main] |
| Its refusals: `connection_missing`, `connection_disabled`, `connector_off`, `invalid_input`, `oauth_not_connected`, `oauth_refresh_failed`, `http_<status>`; `transient` for 429 and 5xx | `connectors/call.ts`, `connectors/oauth/refresh.ts` | [main] |
| `connections.create`, `.oauth.start`, `.remove`, `.test`, `.types` | `packages/server/src/procedures/connections.ts` | [main] |
| The workflow step that calls any operation of a connection | `packages/server/src/workflows/steps/callConnector.ts` | [main] |
| The job that renews tokens within an hour of their end | `packages/server/src/jobs/connections-oauth-refresh.ts` | [main] |
| `defineJob`, `defineSchedule`; jobs only of active tenants that have the job's feature | `packages/jobs/src/schedules.ts`, `run.ts` | [main] |
| `tenantAdmins(tenantId)` | `packages/server/src/tenant-admins.ts` | [main] |
| `tenants.close` sets `platform.tenants.status`; the tenant's jobs then stop | `packages/server-admin/src/procedures/tenants.ts` | [main] |
| The pattern to copy: a connector with its daily job | `connectors/types/calendly.ts`, `packages/server/src/schedule/calendly-sync.ts` | [main] |
| The module `advertising` with its rules, the staff router `admin.advertising`, the permission `advertising.manage` | TADS Q41.1185, Q41.1187, Q41.1188 | [plan TADS] |
| `gatherBrief(db)`, `AdBrief`, `BusinessFact`, `tenant.ads_briefs` (kept 90 days) | TADA Q41.1401, Q41.1404, Q41.1405, Q41.1416 | [plan TADA] |

**Google's side**, read on developers.google.com/my-business on 22 December 2026: three hosts; `accounts.list`
gives at most 20 a page, `accounts.locations.list` 100, `readMask` is required; one scope; 300 requests a
minute; stored content at most 30 calendar days; a project has a quota of 0 until Google grants access.

## Requirements

Paths without a folder are below `packages/server/src/advertising/business-profile/`, tests below
`packages/server/test/advertising/business-profile/`. Every function that decides by time takes `now`; the job
passes it, and uses `adsNow()` of TADS once that is in `main`.

### The connection

**Q41.1541 A connector of its own.** (Q41.20) `packages/server/src/connectors/types/google-business.ts`, one
import line in `types/index.ts`.
- Key `google_business`, feature `advertising.business_profile` (new, starts off). `connectors.core` and
  `connectors.oauth` are needed too. **No other key of advertising is needed.**
- Hosts, in this order for ever, because the first is part of the secret box's owner:
  `mybusinessbusinessinformation.googleapis.com`, `mybusinessaccountmanagement.googleapis.com`,
  `oauth2.googleapis.com`, `accounts.google.com`.
- Sign-in: `https://accounts.google.com/o/oauth2/v2/auth`, `https://oauth2.googleapis.com/token`, code flow with
  PKCE, `access_type=offline`, `prompt=consent`, `clientAuth: 'body'`; one scope,
  `https://www.googleapis.com/auth/business.manage`. Variables `OAUTH_GOOGLE_BUSINESS_ID` and
  `OAUTH_GOOGLE_BUSINESS_SECRET`. Not set: `oauth_not_configured`, and the app starts.
- It is apart from `google_ads`, whose scopes never change: nobody who connected Google Ads signs in anew.
- The scope also allows writing. So the connector has three operations, all GET, and no other:

| Operation | Request | Answer |
| --- | --- | --- |
| `list_accounts` (also `test`) | `/v1/accounts?pageSize=20&pageToken=` | `{ accounts: string[], next }` |
| `list_locations` | `/v1/accounts/<n>/locations?pageSize=100&readMask=name,title,storefrontAddress,metadata` | `{ locations: { id, title, city, verified }[], next }` |
| `get_location` | `/v1/locations/<n>?readMask=name,languageCode,title,categories,storefrontAddress,serviceArea,phoneNumbers,websiteUri,regularHours,serviceItems,profile,openInfo,metadata` | the facts of Q41.2303 |

- An input names an id of 1 to 25 digits and a page token of at most 1,000 characters, nothing else. An answer
  that is no JSON object, or lacks what it must have, is `failed` and never an empty list.

**Q41.2301 Its operations are not for workflows.** Today a workflow can call every operation of a connection,
`connections.types` lists them, and a step's output is kept for 90 days and can be sent anywhere.
`ConnectorOperation` gets the optional member `internal?: true`, set on all three operations.
1. `connections.types` leaves such operations out.
2. `callConnector` answers `invalid_input` for them, before a token is renewed or opened, unless the source is
   `schedule`, or `test` with the connector's own `test` operation. Sources that are added later are refused.
3. No other connector changes: a test calls each operation of `http`, `slack` and `calendly` as before.
4. Attack case, written first: a workflow that names `get_location` on the tenant's own connection.

**Q41.2302 Signing out must not hurt Google Ads.**
1. **No `revokeUrl`.** Google's revocation ends all scopes of our project for that person, for all its clients
   (`docs/research/advertising-sign-in.md` [branch tadh]). With one, removing the profile would cut the same
   person's Google Ads connection, and with it our power to pause. Our copy of the tokens is deleted; the text
   says how to remove the app at Google. A test removes the connection and finds no request to Google.
2. The reverse can happen: Q41.2305 takes a lost sign-in as lost.
3. `jobs/connections-oauth-refresh.ts` skips this key (one line). It renews hour-long tokens about 48 times a
   day per connection; this one is used once a week, and `callConnector` renews it then.

### What is stored

**Q41.1542 Stored only for the tenant that showed it.** `tenant/4195_ads_business_profiles.sql`:
`tenant.ads_business_profiles`, primary key `(tenant_id)`, one profile per tenant: `connection_id`,
`location_id`, `state` (`listing`, `choose`, `ready`, `not_verified`, `closed`, `lost`, `failed`), `candidates
jsonb` (≤ 64 KiB), `more boolean`, `listed_at`, `facts jsonb` (≤ 32 KiB), `read_at`, `next_read_at`, `asked_at`,
`missing_at`, `error_code`, `version`, `created_at`, `updated_at`; `tenant_fn.protect`; an entry in
`TENANT_TABLES` (restore treatment `keep`); a row factory in `packages/db/test/tenant-rows.ts`.
1. Accounts and locations are listed with the tenant's **own** connection: at most 20 requests and 200
   locations; when there are more, `more` is true.
2. One verified location: it is taken. Several: `choose`, and an admin picks one. The pick is accepted only when
   it is in `candidates` of the connection in the row. No procedure takes an id that this sign-in did not list.
3. Verified means `metadata.hasVoiceOfMerchant` true. None: `not_verified`, no facts, because anybody can put a
   business on the map. `openInfo.status` `CLOSED_PERMANENTLY`: `closed`, no facts.
4. Two tenants may both have access to one location; each has its own sign-in and its own copy.

**Q41.2303 Facts.** `facts.ts`, pure: `BusinessProfileFacts` with `title`, `categories` (≤ 10 names), `address`
(country, region, city, postal code, street) or null, `areas` (≤ 20 names), `phone`, `website` (`https` only),
`hours` (≤ 14 lines), `services` (≤ 100 names, each with ≤ 300 characters of text), `description` (≤ 750),
`language`. Control characters are removed; longer text is cut at a whole character. Nothing else of an answer
is kept: no review, no post, no question, no person's name, no coordinates. Time 00:00 comes as an empty object.

**Q41.2304 Nothing older than 28 days, anywhere.** Google allows storing for at most 30 calendar days.
1. Job `advertising.business-profile.clean`, every 12 hours (a day in which no run comes must not reach day 30), feature `core`, so that no switched-off key can stop it: one
   statement by key per tenant. `facts` go 28 days after `read_at`, `candidates` 28 days after `listed_at`;
   `choose` becomes `listing`. No reader is given older ones, whatever the job did.
2. **Copies in the planner.** In `tenant.ads_briefs` the same job empties in `brief` and `work` every value
   whose source is `business_profile` and every fact with an id `gbp:…`, 28 days after the **profile** was read,
   not after the run (`profileReadAt`, Q41.1543).
3. **A closed tenant** has no jobs any more. So `tenants.close` first deletes the row and empties the
   briefs, in one transaction of the tenant's database, and then sets the status; the deletion runs once
   more after that, because a `refresh` in between can write a new row. It cannot be one transaction with
   the status, which is in the platform's schema. A failure in between has deleted a copy that can be read
   again. The reading job writes by `update` with `version`, never by `insert`: one that still runs brings
   nothing back.
4. Test: on day 29 no text of the profile stands in `ads_business_profiles`, `ads_briefs`, call records, audit
   rows, events or job payloads; also in state `choose`, with the key off, and for a closed tenant.

**Q41.2305 Reading.** `read-job.ts`, job `advertising.business-profile`, queue `bulk`, feature
`advertising.business_profile`, started by a daily schedule and by a request; slices of at most 4 seconds, then
`again`.
1. A read is due 7 days after the last one, spread by up to 12 hours from the tenant's id, or when `asked_at` is
   later than `read_at`; at most once an hour. A run without a due read makes one query and ends.
2. The facts and candidates are deleted and the state is `lost` when `get_location` answers 401, 403 or 404
   twice, 60 minutes apart (`missing_at`), or when `callConnector` answers `connection_missing`,
   `connection_disabled`, `oauth_not_connected` or `oauth_refresh_failed`.
3. `connector_off`: a key is off; nothing is sent or changed. A timeout, 429 or 5xx changes nothing and is tried
   again after 5, 30 and 120 minutes, then at the next daily run.
4. Audit rows and the event `advertising.business_profile.read { state }` hold ids and codes, never a text.

### Who may do what

**Q41.2306 Procedures.** Tenant: `advertising.businessProfile.*`, own files beside TADS's `core.ts`, scope
tenant, grant `config.edit.workflows`, feature `advertising.business_profile`, not callable with an API key.
"Admin": the caller is in `tenantAdmins`, else `FORBIDDEN`. Ids of another tenant: `NOT_FOUND`.

| Procedure | Effect | Input → output |
| --- | --- | --- |
| `get` | read | → `{ state, candidates, more, facts, readAt }`, or null |
| `refresh` | change, admin | `{ connectionId }` → `{ state }`. Only a connection of this tenant with the connector `google_business`, else `NOT_FOUND`. Another connection than before clears location, candidates and facts in the same write |
| `choose` | change, admin | `{ locationId }` → `{ state }`; `not_listed` |
| `remove` | change, lock-exempt | → `{ ok }`; deletes the row. The connection is removed with `connections.remove` |
| staff `admin.advertising.businessProfile.refresh` | `advertising.manage` | `{ tenantId }` → `{ state }`: sets `asked_at` and queues the job; staff hold no key and see no facts here |

Their rows in the permission matrix and their isolation inputs are written before the handlers.

### Into the plan

**Q41.1543 The planner's source.** TADA's `gatherBrief(db)` has no place for a source. This track adds
`advertising/planner/brief-source.ts` with `registerBriefSource(read)` and one call in `brief.ts`:

```ts
export type BriefSource = (db: TenantDb) => Promise<{
  /** When the profile was read; becomes `AdBrief.profileReadAt`. */
  readAt: string;
  facts: BusinessFact[]; address: PlanPlace | null; phone: string | null; website: string | null;
} | null>;
```

1. A second registration throws. `AdBrief` gets `profileReadAt?: string`, its `sources` the value
   `business_profile`. Null when the key is off, the state is not `ready`, the row's connection is missing
   or disabled, or the facts are older than 28 days.
2. **Order of belief:** staff, then what the tenant told TADM, then knowledge base and organization, then the
   profile, then a guess. The profile only fills what is empty.
3. Services, areas and hours go in as `BusinessFact` with `byPerson` false and the id `gbp:<kind>:<first 16 hex
   characters of the SHA-256 of the text>`, so that a new order at Google is no new fact. A value into which one
   such fact went has the source `business_profile`, also when others went in.
4. `website` counts only when its host is one of the tenant's domains that TADS's `savePlan` accepts.
5. The planner may ask for a fresh read when `readAt` is older than 7 days, and never waits for it. A change of
   the profile starts no planning by itself.
6. **Either order.** No `advertising/planner/brief.ts` in `main`: the test prints `planner: waits for
   TADA` and passes, the line goes into the closing message, and the track that merges later adds the
   port, points 1 to 5, **and Q41.2304 points 2 and 3 for `ads_briefs` with the test of day 29**. With it,
   a brief with a gap that the profile fills is a test.

**Q41.2307 Untrusted.** The facts are the tenant's own statements, and Google's users can suggest changes to
them. They reach the model only through TADA's Q41.1416 (between markers, made harmless), are never an
instruction, and prove no licence, price, guarantee or superlative. Attack cases: a title, a service and a
description that tell the model to raise the budget, to use another address, to drop the check of the texts, or
that hold a marker, an address of a web page, 10,000 characters or a text in another direction of writing.

### Size, failure, switching off

**Q41.2308 5,000 tenants; killed or twice; pages.** Per tenant and day two jobs with one query each; per week
one request to Google and one renewal of the token: about 715 of each a day in all, against 300 a minute. A run
that is killed left nothing but the old row; the next one reads again. Two at once: the second write finds
another `version` and changes nothing. No page, session answer or record list calls this code, and none of it is
in a browser bundle. A slow or silent Google holds one job slice and no request of a person.

**Q41.2309 Switching off, without a deployment.**
- One tenant: the key `advertising.business_profile` off (`overrides.setFeature`): no job, no request, null for
  the planner within 60 seconds; what is stored goes by Q41.2304, or at once by `remove`.
- All tenants: the key off in every plan, or the two variables removed (then only the sign-in and the renewal
  stop, which ends every read within an hour).
- The key `advertising.google` does not touch this track, and this track does not touch `advertising.google`.

## KPIs

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD47 the Business Profile | 5,000 tenants, one simulated day: at most 1,000 reads at Google, at most as many token renewals (counted apart), at most 15,000 jobs (one reading and two clean runs per tenant). 100 runs killed with `SIGKILL` and 100 pairs at once: 0 rows wrong. 0 facts, candidates or `gbp:` values older than 28 days, closed tenants included. Key off: 0 requests after 60 seconds, 0 before the first sign-in | `node tools/kpi/ads-business-profile.mjs --gate`, against a fake of the three hosts; a sample of 50 tenants in `pnpm test` |
| K1, K2 | pass | `pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate` |
| K4, K6 | not worse than at the start | `pnpm kpi:k4 --gate`; `pnpm kpi:k6 --gate` |

Results go to `autobuild/kpi.json` and `docs/KPI_LOG.md` with the seed.

## What changes for people using the app

Nothing until staff switch the key on. Then an admin can sign in to the Business Profile, pick the location and
see what was read; plans have fewer gaps. The three operations never appear in the workflow builder. No page
changes.

## Frozen clauses changed

Only lists that grow: the tenant table, the feature key, five procedures, the connector types.
`ConnectorOperation` gains one optional member. If a file under `packages/*/test/contract/` or `docs/contracts/`
must change, the clause and the reason go to `docs/DECISIONS.md`, `pnpm contract:record` runs, and an
independent review follows.

## Lines this track adds to files of others

| File | Line | Who else works there |
| --- | --- | --- |
| `connectors/registry.ts`, `connectors/call.ts`, `procedures/connections.ts` | `internal?: true` (Q41.2301). Only there can a call be refused whoever makes it | TINB2, TINT: merge by hand, keep every line |
| `connectors/types/index.ts`, `connectors/locales/en.json`, tests that list all connectors | `google_business` | TADH, TINB2 |
| `jobs/connections-oauth-refresh.ts` | one key is skipped | part 37 |
| `packages/server-admin/src/procedures/tenants.ts` | one call in `tenants.close` | TADS, TADM, TADI, T11F, T12 |
| `packages/config/src/features.ts`, `.env.example` | the key; two variables | all |
| `packages/db/src/tenant-tables.ts`, `packages/db/test/tenant-rows.ts` | the table | all |
| `packages/api-contract/src/contract/advertising/`, `packages/api-contract-admin/src/advertising/`, the handlers beside them, isolation inputs | five procedures | TADS and later tracks |
| `advertising/planner/brief.ts`, `AdBrief` | the port, `profileReadAt?` | TADA |

## Out of scope

- Writing to a profile, reviews, posts, questions, insights, photos, more than one location per tenant.
- Linking the profile to ads as location assets; any request to Google Ads (TADG2); profiles at other platforms.
- Applying to Google for access, setting the variables, switching the key on: people.

## Decisions taken by default

1. A connector of its own, so that the scopes of `google_ads` never change.
2. No revocation address: it would end Google Ads for the same person.
3. The operations are closed to workflows by a member any connector can use.
4. One profile per tenant. One verified location is taken by itself; several: an admin picks.
5. An unverified or permanently closed profile gives no facts.
6. 28 days, not 30, by a job that no key can stop; deleted also when the tenant is closed.
7. The profile fills gaps and never overrides the knowledge base; it proves nothing in an ad's text.
8. A daily schedule and not a due list: that would need a platform migration for one query a day.
9. The daily token renewal is skipped; the read renews for itself.

## Not verified

- Whether using the content to plan the same business's ads is "within the project" in Google's words. Asked in
  line TADQ-1 before the key is switched on.
- **What a plan made of the profile says stays.** Plans and ads hold our own words, places and perhaps the phone
  number, longer than 30 days. We read that as our work and not as stored content; asked in TADQ-1 too.
- Whether the scope `business.manage` needs Google's verification of our app, and how long that takes.
- What `hasVoiceOfMerchant` promises exactly; how long new access takes.
- Names in TADS and TADA: only their specs exist. No page needed here was blocked; nothing was sent to Google.

**Line for `docs/HUMAN_TODO.md`, TADQ-1** (owner, early, because it takes weeks): "Ask Google for access to the
Business Profile interface, in the same Google project as line 41-2. You need a profile of your own company that
has been verified for 60 days, and a website. In the same form ask two things in writing: may we use what a
customer's profile says to plan that customer's own ads, and may a finished plan keep it. Then tell us, and we
set `OAUTH_GOOGLE_BUSINESS_ID` and `OAUTH_GOOGLE_BUSINESS_SECRET`."

## Screens for later

| Step | Screen | What it shows | Procedures |
| --- | --- | --- | --- |
| TADQS08 | Tenant: Google Business Profile | Sign in, pick the location, what was read and when, remove, how to remove the app at Google | `advertising.businessProfile.*`, `connections.oauth.start` |

## Rules for the steps

- **Read:** `CLAUDE.md` and this spec. Nothing else is needed; long reading goes to a Sonnet agent.
- **No call to Google** in any step but its public documentation. A fixture names its page and the date read;
  what could not be confirmed stays marked `confirmed: false`.
- **Models.** *Sonnet, medium*: a step that follows this spec in one package with its tests named. *Opus, high*:
  across packages, on the database, on concurrency, or one that failed once. *Every review: Opus, high, by an
  agent that did not see the work.* *Fable, high*: only TADQS12, which looks at sign-in, isolation and
  permissions and never at the whole diff. When the week's Fable usage is above 70 %, it runs on Opus, gets its
  line in `autobuild/FABLE_OWED.md`, and is done again on Fable after the reset; the merge does not wait.
- **Gates.** Each step: its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only
  check`; the report has the line `Verify: exit 0`. One full `pnpm verify` in the acceptance step and at
  closing. Start the database with `pg_ctlcluster 16 main start`.
- A step is at most about 770 lines of code and tests and a dozen files. Cases are written before the code they
  judge. A finding is repaired before the next step that builds on it. At most two agents at a time.
- No weaker test or check, no screen, no browser test, no new permission. Lists grow by added lines only.
- **[free]** marks a step that needs only `main`. The "ready" message to the chain session has the head commit,
  the "Deploy:" line, the line of Q41.1543 point 6 when TADA is missing, and the output of `git diff
  --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`, which must be empty.

## Step outline

`T` is `pnpm test packages/server/test/advertising/business-profile`; `C` is `pnpm test
packages/server/test/connectors`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADQS01 | [free] Cases first | test | Answers of the three operations as fixtures; 12 profiles with the facts expected of them; attack cases (workflow, foreign connection, foreign location, hostile texts); the states and their transitions. The owner's early line TADQ-1 into `docs/HUMAN_TODO.md`. Proven by a reader that checks their shape | Opus high | Opus high | Q41.2301, 2303, 2305, 2307 |
| TADQS02 | [free] Operations closed to workflows | build | `internal` in the three files. `C`, `pnpm test packages/server/test/workflows` | Opus high | Opus high | Q41.2301 |
| TADQS03 | [free] The connector and its sign-in | build | `google-business.ts`, texts, feature key, the skipped renewal, no revocation; against `test/connectors/oauth-fake.ts`. `C` | Opus high | Opus high | Q41.1541, 2302 |
| TADQS04 | [free] The table | build | `4195`, lists, row factory. `pnpm db:migrate`, `pnpm test packages/db`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | Opus high | Opus high | Q41.1542 |
| TADQS05 | [free] Reading | build | `facts.ts`, `read-job.ts`, schedule, loss, waits. `T` | Opus high | Opus high | Q41.1542, 2303, 2305 |
| TADQS06 | [free] Nothing older than 28 days | build | The job `clean`, the call in `tenants.close`, the test of day 29 (briefs: S09). `T`, `pnpm test packages/server-admin` | Opus high | Opus high | Q41.2304 |
| TADQS07 | Check what was merged | docs | TADS's module, router, permission, clock; TADA there or not; `docs/DECISIONS.md`. `node tools/verify.mjs --only check` | Sonnet medium | Opus high | Where the track starts |
| TADQS08 | Procedures | build | Matrix rows and isolation inputs first, then the five. `T`, `pnpm kpi:k2 --gate` | Opus high | Opus high | Q41.2306 |
| TADQS09 | The planner's source | build | The port, order of belief, emptying of briefs; or `planner: waits for TADA`. `T` | Opus high | Opus high | Q41.1543, 2304 point 2, 2307 |
| TADQS10 | Size, kills, switches | test | KAD47 with its tool. `node tools/kpi/ads-business-profile.mjs --gate`, `pnpm kpi:k6 --gate` | Opus high | Opus high | Q41.2308, 2309 |
| TADQS11 | Break it | harden | By an agent that did not see the work: another tenant's connection, location and row; a workflow; a hostile profile; an answer cut short. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | Opus high | Opus high | Q41.2301 to 2307 |
| TADQS12 | **Fable review: sign-in, isolation, permissions** | review | The connector, no revocation, the skipped renewal, `internal` in its three files, `4195`, `refresh` and `choose`, the five procedures with their matrix rows, the deletion at closing | Fable high | – | Q41.1541, 1542, 2301, 2302, 2304, 2306 |
| TADQS13 | Repairs of the Fable review | build | Each finding fixed at its cause, with a test that failed before. `T`, `C` | Opus high | Opus high | what the review found |
| TADQS14 | Documents | docs | `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Close an operation to workflows"), `docs/RUNBOOK.md` ("Switch the Business Profile off"), `docs/THREAT_MODEL.md`, `docs/BUILD_REPORT.md`. `node tools/verify.mjs --only check` | Sonnet medium | Opus high | all |
| TADQS15 | Licences and acceptance | accept | `pnpm check:licences`, full `pnpm verify`, every KPI with `--gate` | Opus high | Opus high | all |

**Order and needs.** S01 first; then S02 and S04 side by side; S03 after S02; S05 after S03 and S04; S06 after
S05. S07 needs TADS in `main`; S08 and S09 need S07 and can run side by side; S09 is whole only with TADA. S10
to S15 in order.

**Free steps, with `main` alone:** S01 to S06, more than half of the work.

**Number of steps:** 15. The design counted this as a part of one binding's extras. Alone it needs its own
cases, review, documents and acceptance.

**Deploy:** migration 4195 runs; no variable is needed to start; `OAUTH_GOOGLE_BUSINESS_ID` and
`OAUTH_GOOGLE_BUSINESS_SECRET` only for the sign-in; `advertising.business_profile` starts off; two daily
schedules start, of which one runs for every tenant and does one query.
