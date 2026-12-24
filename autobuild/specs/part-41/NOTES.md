# Part 41, advertising: notes of the chain session for the designer and the spec writers

Written 21 December 2026 by chain E's chain session (`autobuild/CHAIN_E.md`). These notes are the
decisions the design starts from. The designer checks each against the code and the research and
may correct one, with the reason written in the design's section 11 ("Corrections").

Inputs: `docs/REQUIREMENTS.md` section 16 (what the owner asked and the defaults);
`docs/research/advertising-market.md` (which platforms), `docs/research/advertising-apis-search.md`
and `docs/research/advertising-apis-social.md` (what each platform's API allows);
`autobuild/specs/part-41/platform-reuse.md` (what the codebase already has).

## 1. The shape: a loop of independent parts

Connect, read, decide, act, measure, learn. Each part does one job and hands over through a
written interface, so that parts are built at the same time by different tracks and a platform is
added without touching the rest.

| Part | Job | Knows nothing about |
| --- | --- | --- |
| Kernel (`@erp/ads`) | The common model of advertising, the plan format, the difference between a plan and what runs (a list of changes), the spending guard | Any platform's API, the database, the AI |
| Signals (`@erp/ads-signals`) | Arithmetic over dated figures: rates, pacing of a month's budget, waste and anomaly detection, comparing two ad texts, splitting a budget | Campaigns, platforms, the database |
| Ad text (`@erp/ads-text`) | The rules an ad text must meet (lengths per placement, forbidden claims, restricted categories) as data and one pure checker; the AI task that writes texts, with its evaluation set | Campaign structure, platforms' APIs |
| Wire, one package per platform (`@erp/ads-wire-<platform>`) | Building the HTTP requests of one platform's API and reading its answers and errors. No connection is opened: a function returns a request or parses an answer | The common model, the database, other platforms |
| Server core | Tables, connections (OAuth), the copy of what runs, daily figures, the change log and its apply pipeline, limits, jobs, procedures, feature keys. Built against a fake platform | Any real platform |
| Policies | Rules as JSON that turn signals into proposed changes; modes (suggest, approve, automatic) | Platforms |
| Planner | The AI task that writes a plan from a description of the business | Platforms' APIs |
| Bindings, one per platform | Maps the common changes to that platform's wire requests and its answers back; registered with the server core | Other platforms |
| Leads in | Lead forms and calls into the CRM through the record store, with where the lead came from | |
| Results out | Customers won, sent back to the platform as offline conversions; click ids kept per record | |

Rules that hold everywhere:

- **The AI never moves money.** It writes plans, policies and texts. Budgets and bids move only by
  the arithmetic of signals and the policies, and every change passes the spending guard of the
  kernel before it is sent. (Part 39 has the same split: the AI writes rules and never judges a
  single lead.)
- **One format of change.** Whatever decides (a plan, a policy, a person), the output is a list of
  the kernel's `Change`. Whatever applies (a binding), the input is that list. Each change has an
  idempotency key made from its content, so that a retry or a resumed job never applies it twice
  and never creates a second campaign.
- **Desired state, not scripts.** A plan says what should run. The kernel compares it with the
  copy of what runs and gives the changes. Applying the same plan twice gives no change.
- **The spending guard is pure and proven.** Given the limits, what is already spent this month
  (from the platform's own figures), the budgets that are live and a list of changes, it answers
  for each change: allowed, needs approval, or refused, with the reason. Worst case counts: a
  daily budget may be overspent by the platform itself on one day (Google up to twice the daily
  budget, within the monthly charging limit of 30.4 times; the research files have each
  platform's rule), and the guard budgets for that. Where the platform has a hard limit of its own
  (an account spending limit, a campaign spending cap, a lifetime budget), the plan sets it too.
- **No call leaves except through the gate for outgoing calls** (`platform-reuse.md`, section 1).
  That is why wire packages build requests and never send them, and why vendor SDKs that open
  their own connections are not used. Types published under an allowed licence may be used.
- **Tokens stay in the connector's OAuth store** (TOAU). Wire requests carry no credentials: the
  server adds them at the gate.
- **Time and money.** Platform figures are per day in the advertising account's time zone and
  currency. They are stored with the account's date, zone and currency code, money in minor
  units; nothing is converted when stored. Instants are UTC.
- **Nothing CRM-specific in `packages/`.** Which record type a lead becomes, and which stage change
  counts as "customer won", is a binding kept in `templates/crm/ads/`.
- **No screen** (builder rule 16). Screens are described in each spec's "Screens for later".
- **A missing variable never stops the app from starting.** Without a platform's app credentials
  that platform is "not available" and says so.

## 2. Tracks, and what can start today

Tracks that need nothing unmerged start at once, each in its own session. They share no file
except one line each in the lists a new package must be in (`platform-reuse.md`, section 15).

Start today (need `main` only):

| Track | Package | Holds |
| --- | --- | --- |
| TADK | `packages/ads` (`@erp/ads`) | Common model, capability data per platform, plan format and its checks, plan-to-changes difference, spending guard, landing-address parsing (click ids, UTM) |
| TADN | `packages/ads-signals` (`@erp/ads-signals`) | Rates, month pacing, waste and anomaly signals, comparison of two variants, budget split |
| TADW | `packages/ads-text` (`@erp/ads-text`) | Text rules as data, the checker, the AI task `ads.text` with its evaluation set |
| TADG | `packages/ads-wire-google` | Google Ads API wire |
| TADF | `packages/ads-wire-meta` | Meta Marketing API wire (Facebook, Instagram), Lead Ads, Conversions API |
| TADB | `packages/ads-wire-microsoft` | Microsoft Advertising API wire |
| TADT | `packages/ads-wire-tiktok` | TikTok API for Business wire |
| TADL | `packages/ads-wire-linkedin` | LinkedIn Marketing API wire |
| more wire tracks | one per platform of the research's second tier whose API a company can apply for | the same shape |

Start when their needs are in `main`:

| Track | Holds | Needs |
| --- | --- | --- |
| TADS | Server core against the fake platform: migrations `4100` and up, connections, copy of what runs, daily figures, change log and apply pipeline, limits and guard wiring, jobs, procedures, feature keys, isolation and permission cases | TADK |
| TADP | Policies: rules as JSON over signals, proposals, modes, the daily decision job | TADK, TADN, TADS |
| TADA | Planner: AI task `ads.plan`, its evaluation set of 20 business descriptions, the launch approval | TADK, TADW, TADS |
| TADG2, TADF2, TADB2, TADT2, TADL2, … | Binding of one platform: common changes to wire and back, registration, conformance run against the fake transport, the live check listed in `docs/HUMAN_TODO.md` | TADS and that platform's wire track |
| TADI | Leads in: webhooks and polling, the lead store, into the CRM through the record store, bindings in `templates/crm/ads/` | TADS, and the bindings of platforms with lead forms |
| TADC | Results out: click ids per record, the conversions outbox, sending, deduplication | TADS, TADI |
| TADX | Experiments and learning: text tests run to a decision, results across platforms, the interface to part 39's learning when it exists | TADP, TADC |
| TADO | Staff side (staff packages only): platform app credentials and their health, API version sunset watch, quota use per platform | TADS |
| TADV | Workflow trigger and actions; public API exposure; usage meters | TADS |

The designer may cut or join, by note 1 and note 7 of `autobuild/kit/designer-prompt.md`: as
many tracks as can truly run at the same time, each need a true need.

## 3. The contract every wire package keeps (so that they can be built before the kernel is merged)

Every wire package declares these types itself, word for word as the design's section 14 gives
them; none imports another package of part 41. TypeScript compares shapes, so the server passes
values between them without a copy.

- `WireRequest`: method, absolute `https` URL on a host from the package's exported `hosts` list,
  headers without credentials, an optional JSON or form body, and which credential the server
  must add (`{ kind: "oauth" }`, plus named platform-level values such as a developer token, by
  name only).
- `WireResponse`: status, headers, body as parsed JSON or text.
- `WireError`: one class of `auth`, `permission`, `rate`, `quota`, `policy`, `invalid`,
  `notFound`, `conflict`, `transient`, `unknown`; the vendor's code and message; `retryAfterMs`
  when the platform gives one; the field or object it names.
- For every operation a pair: `build<Operation>(input): WireRequest` and
  `parse<Operation>(response): Result | WireError`. A multi-step operation (a report that is
  asked for, polled and downloaded; an upload session) is several pairs; the server drives the
  steps. Paging is a cursor in the input and in the result.
- The operations, with the same names in every package where the platform has them: accounts the
  signed-in person can manage; read structure (campaigns, ad groups or ad sets, ads, keywords,
  audiences, budgets) with paging; read daily figures for a date range at each level; create,
  change, pause, resume and remove each object the API allows; set a platform spending limit
  where one exists; lead forms (list, read leads, verify and parse a notification); upload
  conversions with the platform's own normalisation and hashing of e-mail and phone
  (`@noble/hashes`); read the policy state of an ad (approved, limited, rejected, why).
- `apiVersion` and `apiVersionSunset` (a date or null) as constants, so that the staff side can
  warn before a version is retired.
- Fixtures are written from the vendor's documentation, each with the URL and the date read. No
  test calls a platform. A live check per platform is a command listed in `docs/HUMAN_TODO.md`.
- A builder reads the vendor's documentation before writing a request shape (WebFetch); the
  research files are a start, not the truth. What cannot be confirmed is marked in the code's
  fixture notes and listed in the step report.

## 4. Measures

Section 16 of the requirements gives the targets. The design turns each into a KPI with a
command (`KAD1` and up): the guard's property tests (TADK), never lose or repeat (TADS), plans
unattended (TADA), ad texts (TADW), lead delay (TADI), freshness and scale (TADS), isolation
(K1) and permissions (K2) for every table, procedure and job.

## 5. What stays out

Making images or video. Buying advertising in the owner's name (C11). Organic posting. E-mail
marketing (the separate module section 15 of the requirements names). Any screen. Marketplaces
of leads without an advertising API. Automation of a platform's website.

## 6. Added after the inventory (`platform-reuse.md`) and the market research

- **Names.** Packages are `@erp/ads`, `@erp/ads-signals`, `@erp/ads-text`,
  `@erp/ads-wire-<platform>`. Everything a browser or an address can carry is spelled out:
  procedures `advertising.*`, feature keys `advertising.*`, routes under `/advertising/`, job and
  event keys `advertising.*`. Browser extensions that block advertising refuse addresses and
  sometimes file names that hold `/ads/` or `ads.`; a customer's app must not lose a page to one.
- **The wire request is the gate's request.** `WireRequest` has the members of `EgressRequest`
  (`packages/egress`): method, url, headers, body, secrets, with a credential written as the
  gate's placeholder `{{secret:<name>}}`, which works in the path, the query and the headers and
  never in the body. The limits of the gate bind the wire: a body of at most 262,144 bytes, an
  answer of at most 1 MiB, 15 s. So a report is read in pages or by days, an upload of
  conversions is cut into batches, and a platform that wants a credential in the body is named in
  the design as a gap of the gate for TADS to close.
- **The connector files wait.** `packages/server/src/connectors/registry.ts` and `call.ts` are
  not edited until TINB2 and TINT are in `main` (part 40's rule, its section 13.3). The tracks
  that start today do not need them. The gaps of the gate and the connectors (the error body and
  `retry-after` of a failed call, a platform secret such as a developer token, Meta's token
  exchange, TikTok's token answer, pacing) belong to TADS or a small track before it; the design
  says which, and what it waits for.
- **The workflow step `callConnector` must not be a way round the spending limit.** No
  operation that changes a budget, a bid or a status is offered as a connector operation to
  workflows; changes go through the change log and the guard only.
- **The check `no-crm-code`** refuses some words in strings (`company` among them). A wire
  package needs vendor words such as LinkedIn's `COMPANY`. The design reads
  `tools/checks` and says exactly how a wire package holds such a word (the check's own
  allowance if it has one), never by weakening the check.
- **Platforms, from the market research:** Google Ads and Meta first; then TikTok, Microsoft
  Advertising, LinkedIn; then Amazon Ads, Yelp, Nextdoor as far as access is granted. Local
  Services Ads is part of the Google connection (Google is moving it into Performance Max), not
  a platform of its own. Budgets are small (most very small businesses spend under 1,000 dollars
  a month on all marketing): the planner starts a tenant on one or two platforms and adds a
  third only when the figures support it.
- **No worker is deployed.** Jobs run from the once-a-minute cron today. Sync and apply jobs are
  cut into short, resumable pieces.
- **Lead notifications from Meta** share one app address with TINB2's channels (not in `main`).
  Leads are read on a schedule first; the notification is added when TINB2 is in `main`.

## 7. The owner's answers of 21 December 2026 (they replace what sections 1 to 6 say otherwise)

`docs/REQUIREMENTS.md` section 16 holds them in full. For the design:

- **Managed is the main way.** The owner's company holds a manager account with each platform.
  The module opens and runs one advertising account per tenant per platform under it. The
  tenant has no account anywhere. Connecting an account the tenant already has stays possible.
  `docs/research/advertising-managed-accounts.md` says per platform what can be done through
  the API (opening an account, paying for it, a hard limit per account) and what the tenant
  must still give once (for Meta, access to its Facebook Page).
- **The tenant's side is a budget and a switch.** Set a monthly budget, switch advertising on or
  off, read status and results. The planner picks the platforms and everything else from what
  the platform knows about the business.
- **Staff manage the automation**, from the admin app only: plans, rules, platforms, overrides,
  the record of changes across tenants, the manager accounts. Staff-only code stays in the four
  staff packages.
- **Fully automatic.** No approval, the first launch included. "Propose only" and "wait for
  staff" are staff settings per tenant. The guard and the stop switch are the only brakes.
- **Money.** The budget is collected in advance through Stripe; spending never passes what was
  received ("funded balance" is a hard limit of the guard). The owner's fee is a percentage of
  the budget, a staff setting. Unspent money carries over or is paid back. A failed charge stops
  advertising when the funded balance runs out; it is never a debt.
- **Vendor documentation is reachable** from chain E's environment
  (`system-infra-advertising`): builders read the vendor's own pages before writing a shape.

## 8. What the first specs found, for the specs of the later tracks

Written by the chain session as each spec writer reported (21 December 2026). The writer of a later track's spec (TADS, TADM, TADP, TADA, the bindings) reads this section; each point names the spec that holds the detail.

### From TADW (ad text)

- Requirement ids per track: the row of the track in the tracks table of design section 5 times 100 (TADK 101, TADN 201, TADW 301, TADH 401, TADY 501, TADG 601, TADF 701, TADB 801, TADT 901, TADL 1001; later tracks go on in the table's order).
- Performance Max's short description is a second `length` rule for a field. Whoever compares `CAPABILITIES.texts` with the ad-text rules (TADS, TADK) takes the first rule per field.
- Only English and Spanish are checked; another language is the error `not_supported`. TADA writes in one of the two.
- `writeAdTexts` throws `ModelUnavailableError('provider')` on a provider failure or a time-out and has 17 seconds in all, because a job run has 20. TADA uses one job slice per call and may ask for fewer variants.
- TADW edits `packages/server/test/ai/tasks.test.ts` and one branch in `packages/server/test/ai-eval/cli.ts`, where chain B's T13E and T13F work too: expect a merge by hand there.

### From TADB (Microsoft wire)

- Microsoft takes a campaign's places only in a second request after the campaign exists, and a campaign switched on without them advertises worldwide. The wire exports `microsoftTargeting` beside `AdsWire`. `applyChange` (one request per change) and `AdsBinding` have no place for follow-up requests: TADS and TADB2 need one, and no Microsoft campaign goes active before `readTargets` shows the plan's places and `PeopleIn`.
- A search campaign's own end date is not honoured by Microsoft; it sits on the ad groups. TADS reads it there, and `set_end_day` names all ad groups.
- For the kernel and the planner: at least one place; no `maxClickMinor` (refused, 611274); no age or gender limit and no audience facets (they only change bids).
- `findTargets` answers `not_supported`: place ids come from a downloaded file. The goal `calls` needs two extra requests (`microsoftCall`).
- Ad group, ad and keyword requests name the account only in a header: TADS checks that the object belongs to the account before it sends.
- `listAccounts` can return an empty first page with a cursor; callers follow it. An empty report link after success means no rows.
- A goal's `id` is its name. A wire that must refuse every result sends an empty list instead of throwing.
- Insertion orders (the hard limit) are TADB2's, as design section 11 says. The report download host is `*.blob.core.windows.net`; another host fails as `unexpected_host`.
- For TADH: scopes `https://ads.microsoft.com/msads.manage offline_access`, tenant `common`, a second sign-in factor is required.

### From TADN (signals)

- Both sides of a threshold are rounded to 6 decimals before a decision.
- `splitBudget` applies limits in this order: total, locked, min/max, `maxShift`, shares. Too little money for all minimums gives the weakest items 0 (pause). Locked items that alone pass the total are a `TypeError`: TADP checks that sum before it calls.
- A month limit of 0: the state is `on_course` or `over`, never `under`.
- `compareRates` stays `insufficient_data` after `maxDays` when tries are too few: TADX ends such tests itself.
- With a median absolute deviation of 0, one lead after 14 days of none reads `high`: TADP's `notify_anomaly` filters this for leads.
- `p` must be a complete set and unknown members throw: TADP merges a policy's `params` over `DEFAULTS` first.
- TADN uses the repository's own seeded generator, not `fast-check`. TADP adds the `packages/server` dependency line for `@erp/ads-signals` and owns `tools/kpi/ads-policies.mjs`.

### From TADY (the money)

- Migration 4105 is the tenant one and 4106 the platform one (one number per file). TADY adds the table `tenant.ads_refunds` and columns for the wanted budget, the agreement and `source_key`.
- A Stripe refund, charge or dispute carries no invoice `metadata.kind`: TADY traces them through invoice payments, and its branch in `billing/events.ts` stands before `billing_event_once` and relies on the ledger's own keys.
- Months are UTC. A higher fee waits for a new agreement. Overspending is booked as `absorbed` and never recovered from a later payment. A dispute stops renewal.
- TADS: calls `setBudget` only after the terms are accepted, with a person as actor (no agreement throws `agreement_missing`); books days with 0 spending too; subtracts reported but unbooked spending from `leftMinor`; reads `budgetInForce(tx)` after `advertising.funds.received`; reacts to `advertising.funds.lowered`; locks `ads_settings`, `ads_months`, then `ads_funding`, in that order.
- Permissions `advertising.read` and `advertising.money`, the same labels, and an idempotent grant to `support` are added by both TADY and TADH; whichever merges second keeps one line. TADY's staff router is `advertisingFunds`. `advertising.manage` is not TADY's.
- TADM: connects its task list with `setFundsAlarm`, and feeds platform invoices to the staff procedure `funds.compare` per account and month.
- `packages/server-admin/src/credits/compute.ts` counted every paid invoice as the subscription fee; TADY makes it skip advertising invoices. `delete.ts` is shared with chain B's T20E: expect a merge by hand.

### The one contract file

`autobuild/specs/part-41/wire.ts.txt` is design 14.1 and 14.2, one empty line between them, formatted once with the repository's formatter (SHA-256 `c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3`). Every wire package's `src/wire.ts`, and TADS's copy, is that file byte for byte; the copy tests compare with it, not with the design's text. Where a spec says "byte for byte with the design", this is what it means (`autobuild/CHAIN_E.md`, difference 9).

### From TADF (Meta wire)

- Meta's image upload takes bytes only (`mediaBy` is `'bytes'`); video goes by link. TADF2 hands over bytes, and TADH's larger request body serves Meta too.
- `listLeadForms`, `createLeadForm` and `subscribeLeads` need the Page's token: the wire exports `PAGE_TOKEN_OPERATIONS`; TADH and TADF2 supply the Page's token and its proof as `oauthAccessToken` and `appSecretProof`.
- `spend_cap`: read in cents, sent in whole units, 0 means no limit so the wire never sends 0. Whether `amount_spent` restarts after a change is unclear: TADF2 reads back and sets the cap again if it fell.
- `setEndDay` takes one ad set per call and `listLeads` one form per call: TADF2 and TADS loop.
- One headline, one text, at most one description and one image or video per ad. TADF2, TADA and TADX make one ad per variant.
- `sales` runs as traffic (no dataset in the input). `removed` is archived, so figures stay readable.
- `createAccount`: `UNFOUND` for `end_advertiser` and `media_agency` is confirmed on Meta's page; Meta has no trade field. `billingId` null leaves billing out, `group:<digits>` names an invoice group, other text sends `invoice=true` only.
- `accountOf` is null for `/search`, `/me`, Pages, forms, leads and datasets: the ownership check of TADH and TADS knows those ids and accepts an empty list for `/search`.

### From TADT (TikTok wire)

- Accounts made since 15 January 2026 cannot use a custom identity where TikTok itself is a placement: each tenant needs a linked TikTok account (design 3.1, A25 and 14.4's table corrected). Identity id text is `<type>:<id>[:<bc_id>]` (TADM, TADT2). TADT2 still tests first.
- Managing Upgraded Smart+ campaigns through the interface needs an approval through a TikTok sales representative (owner line TADT-1).
- Smart+ has no traffic objective and the input has no pixel: `visits` and `sales` both aim at page views. TADK and TADA know that `sales` is not really optimised at TikTok.
- Every ad needs a video and a cover image; picture-only ads are refused (`video_missing`). Radius and excluded places are refused.
- TikTok's account list needs the app secret, which `WireSecretName` lacks: the wire goes through the Business Centers, and TADH keeps `advertiser_ids` from the sign-in answer for accounts outside one.
- `listLeads`, `listAccounts`, `listObjects`, `listIdentities` and `listConversions` have cursor stages: an empty page with a `nextCursor` is not the end, and the same cursor back means wait 5 seconds or more (TADI, TADS). Lead forms are made by hand.
- TADM: design 4.4 needs the transaction list before a transfer and no operation reads it: add a file such as `transactions.ts`. Creating an account or an ad has no repeat key. For transfers `accountOf` returns the Business Center: TADH and TADM check the target account themselves.
- `trade` is TikTok's numeric industry id. `setEndDay` takes one ad group per call.
- A refusal is a `TypeError` with a `WireError` as `cause`; TADS reads `cause`. Error 40016 is `rate`. A failed pause answers `code` 0 with `error_list`, read as an error.
- With consent `unknown` this wire sends only the lead id while Meta's sends hashed data: TADC sets one rule.
- `tools/ads/live-tiktok.mjs` belongs to TADT2 (each live check to its binding).

### From TADL (LinkedIn wire)

- Version `202611` (ends 16 November 2027). `maxResults` is 250: the design's 5,000 does not fit the gate's 262,144-byte body. The writers of TADG2, TADF2, TADB2 and TADT2 check their wire's number against the body limit too.
- A campaign group can be created only `ACTIVE` or `DRAFT`: the wire creates `DRAFT` and reads it as paused. TADL2's live check confirms that an active campaign may sit under it.
- Contract gaps, `wire.ts` unchanged: `setEndDay` lacks the start day; `setBid` lacks the goal (a wrong guess is refused with nothing changed); no operation ties later campaigns to a conversion rule (at most 200, those existing at creation); none subscribes to lead notifications, so leads are polled (TADI). LinkedIn's challenge request is out of scope.
- LinkedIn has no manager account: for `manager.*`, `ctx.accountId` is our signed-in member's id, so `managerOf('linkedin').externalId` holds it (TADH, TADM). The account's zone always reads `UTC`. No payment call and no account cap; `group-budget.ts` is TADL2's.
- For the kernel's capability data: no radius places, no keywords, no video, kind `feed` only, names at most 200 bytes, landing address at most 500 characters. The goals calls, sales and visits optimise for clicks.
- Vendor words stand only in `src/vendor/words.json`; a test proves the check would refuse each entry; `no-crm-code.mjs` is untouched.
- LinkedIn has no consent field for results: TADC decides. 401 at the lead endpoints can mean "no right" and is read as `permission`.
- LinkedIn wants two texts shown to advertisers ("not political advertising", non-discrimination): in the terms and on the screens for later.

### From TADG (Google wire)

- Google Ads API `v26` (ends November 2027, tentative) and Data Manager `v1`. TADH also requests the scope `https://www.googleapis.com/auth/datamanager`.
- `setBudget` needs Google's budget id, which the contract lacks: campaign ids are opaque, `<campaign>~<budget>~<kind>`. The id changes if a person swaps the budget; the number before the first `~` stays (TADS, TADG2).
- A Performance Max asset group and its ad are made in one request: side operations `createAssetGroup` and `linkCampaignAssets`; plain `createAdGroup` and `createAd` refuse there. TADS's driver lets TADG2 join the two changes.
- `setAccountCap` refuses (it lacks the billing setup or budget id): `accountCapFor(ids)` and `readAccountBudget` do the work, with invoicing only. `closeAccount` refuses, because the account's status is read-only: TADM needs a staff task. `billing.ts` is TADG2's.
- `maxResults` is 300, not 2,000 (the gate's body limit; TADC). One bad event fails the whole request and the others come back as `not_processed`, to be sent again.
- Local Services inside Performance Max is pay per lead, which design 4.2 forbids: refused. TADA plans `localServices: false`.
- For the kernel and TADA: no language on search campaigns (refused from January 2027); radius only on search; ages only on Google's steps; at least one place, else ads run worldwide.
- `CreateLeadFormInput` lacks the business name and the call line: taken from `name` (TADI names forms `<business name> [<marker>]`) and `headline`; `message` is refused.
- Unsupported input gives `invalid` after one harmless read; the Microsoft and TikTok wires throw a `TypeError` with a `WireError` as `cause` instead. TADS's driver handles both.
- `listAccounts` starts with an empty page: callers follow `nextCursor`. Pages are fixed at 10,000 rows, so figures, keywords, search terms and leads may reach 8 MiB, not the design's 1 MiB (TADH's `maxResponseBytes`).

### From TADH (the door)

- The staff side cannot seal a secret box (the admin API refuses to run with the sealing key), so `setCredential` encrypts for a public key (`ADS_MANAGER_PUBLIC_KEY`) and only the client side opens and seals. `check` only asks; the cron entry `adsManagersJob` does the work. The staff side answers `not_available` to `sendManager`: staff procedures of TADM hand the call to a job of the client side.
- Exports beside the contract of 14.3: `noteRate`, `registerPlatformStop`, `sendWireAsPage` (Meta's Page token), `signedInAccounts` (TikTok, at most 60 ids). Tables beside design 7: `platform.ads_holds`, `platform.ads_alarms`, three more columns in `ads_managers`.
- TADS: calls `noteRate` on the error class `rate`; registers its stop switch with `registerPlatformStop`; passes `objects` for every Microsoft request; its `owned` knows Meta's Pages, forms, leads and datasets (an empty `ids` list passes only for Meta's `/search` and `/me`); adds the permission `advertising.manage`.
- TADM: the feature key `advertising.managed` is TADH's, not TADM's. TADM itself checks that the target account of a TikTok transfer is the tenant's, before `sendManager`. `sendManager` is imported only from `advertising/managed/`.
- TADF2: Meta's lead-form operations go through `sendWireAsPage`. TADT2: creating an ad at TikTok costs 2 in the pacing.
- A second `401` comes back as `answered`: the wire's `parse` decides. TikTok sends `code` and `auth_code` together; the dialect decides. PKCE is off for Meta and LinkedIn.
- The two staff permissions and the grant to `support` are the same lines in TADH (migration 4101) and TADY (4106); the labels of whichever merges first stand.

### From TADK (the kernel and the spending guard)

- **The kernel's spec wins over design 4.2, 4.3 and 4.6 where they differ** (design section 11 point 20): a lowered budget at Google or Microsoft is judged like a raise when the worst case grows; `since` follows budget changes only; LinkedIn counts twice its budget every day once a campaign has an end day; Amazon after a budget change has the day rule only; a pause works after `effectMinutes`; the watchdog's funds share is per month.
- Exports added to 14.5, no shape changed: `itemAfter`, `largestBudget`, `planVersionProblems`.
- TADS, state: `GuardItem.id` is the campaign's id, also at LinkedIn; `days` and `since` are kept with `itemAfter` only; `days` include changes in flight from the day they were sent; `from` starts no later than the week that holds the 1st of the month; LinkedIn accounts use the zone `UTC`.
- TADS, calls: sets `figuresReadAt` only after a complete read; passes the higher of this and next month's rate; lists ads, ad groups and keywords being switched on as costless items; fills `objectId` before the claim; uses `largestBudget` when a cut or an end day is refused; lowers a budget to `largestBudget` when `next_month_cap` stops it from fitting.
- `GuardInput` has no US dollar rate and no campaign kind: `below_minimum` is checked only where it can be; `checkPlan` does the rest.
- Bindings: `set_end_day` is one change per campaign, looped over ad groups where needed; partly applied counts as in flight. Google joins the Performance Max ad group and ad. Microsoft's places are read back before any start.
- `checkPlan` agrees with the refusals of the five wire specs; `sales` at Meta and TikTok gives a warning. TADY counts months in UTC, the guard in each account's zone.
- Shared catalog lines, identical in every track: `fast-check` 5.0.1, `get-east-asian-width` 1.7.0.

### From TADS (the server core), for the specs of the tracks after it

- Migrations: 4110 to 4114 tenant, 4115 platform, 4116 the grant of `advertising.manage` to `owner`; 4117 to 4119 are free. Tables beside design 7: `ads_assets`, `platform.ads_due`, `platform.ads_failures`. One additive edit in `packages/jobs`: a schedule may name its due tenants with `due`.
- TADS refuses `tenants.close` while advertisements may run (jobs of closed tenants are skipped), and advertising stops from read-only billing on. `start` answers `terms_not_ready` in production until `ADVERTISING_TERMS_READY=1`; the app starts without that variable.
- `registerPlatformStop` of TADH blocks every request, pauses too: TADS uses it only for "sealed" (send nothing); the normal stop switch is in the claim.
- Bindings: `AdsBinding` gains optional `nextStep` (pure: the next request from those done), `joins` (Google Performance Max), `checksBeforeStart` (Microsoft's places), `sameId` (Google's ids), `namesAlways`, `figureDays`, `capAvailable`. The raising request is always last. `applyChange` can also answer `again`.
- Sending: `applyChange` is not exported. Later tracks use `readWire`, or `callWire` for `sendResults`, `createConversion` and `subscribeLeads` only. `noteAsset` makes Meta's datasets and leads known to `owned` (TADF2, TADI).
- TADM: managed rows only through `registerManagedAccount`; its task list connects with `setAdsAlarm` and `registerNeeds`; `requestIdentity` and balances stay on `sendManager`; it reacts to `advertising.started`. A new account's limit is 0 until the budget is split.
- TADP: changes only through `proposeChanges` (at most 200, keys checked again); limits through `setAccountLimits` (never over the budget). TADP owns the slow start and the 48-hour rule for raises. After refused cuts the runner itself lowers to `largestBudget` or pauses.
- TADA: `savePlan` (with `facts` for the text check), `previewPlan`, `launchPlan`, `setAccountLimits`. An unclear place fails the campaign and is never dropped. No launch without `@erp/ads-text`; ad domains come from custom domains, knowledge sources and `ads_settings.domains`.
- TADI: `ads_settings.bindings` and `run_role_id` exist for it; the routes `page` and `form` are claimed by TADS. TADI and TADC feed the report through `registerOutcomeFigures`.
- TADV: uses `adsReport`, `figuresOf` and the events `advertising.started`, `.stopped`, `.change.applied`, `.limit.near` (ids and codes only).
- TADO: the procedures for exposure, breaker, seal and platform stop are TADO's; until then `tools/ads/platform-switch.mjs` (made by TADS). No exposure ceiling set means no managed spending.
- TADY: TADS calls `setBudget` only for the managed part, by a person, after the terms; funds are locked third, after `ads_settings` and `ads_months`.

### From the running tracks (added as they report)

- TADT, 22 December 2026, from TikTok's own pages (`docs/research/advertising-wire-tiktok.md` on `claude/final-build-tadt`): (1) ads run only under a linked TikTok account, and with one TikTok requires `call_to_action_id`, which `CreateAdInput` cannot carry; the wire sends `call_to_action_list` and marks it unconfirmed, and `createAd` may be refused until the contract carries the id: TADT2's first step settles it with the live check and, if needed, proposes the contract change to the chain session before any other wire is touched. (2) TikTok approves the management of Smart+ campaigns per advertising account, so every new managed account needs its own approval: a task of TADM's list per account, and an owner line. (3) Any payment portfolio, not only a shared one, makes the balance reading doubtful: TADM and TADT2 treat TikTok's balance as a hard limit only for accounts without one.
- TADK, 22 December 2026, a change of contract 14.5 (design section 11 point 21): `GuardItem.since` is `{ day; previousMaxMinor; endDayMoved?: true } | null`. Google starts the month's allowance anew when an end day is moved; Meta and TikTok start the rest of the week anew at a budget change; Meta allows 7.25 times the budget in a week with an end day. For TADS and TADP: `since` is written only with `itemAfter`; Google's budgets are planned below `largestDaily` (about 89 % with even spending) so that the routine move of the end day is allowed; end days are moved as rarely as possible, best on the 1st of the month. The spec of TADS was written before this: its first step reads this section and follows it where the spec says otherwise.
- TADT, 22 December 2026 (hand-over at step 5), for TADT2 and TADS: if TikTok's answer leaves out `budget_auto_adjust_strategy`, the wire reads the budget as unknown and the guard then refuses every raise in that account; the first live check of TADT2 settles which it is. Promote campaigns and TopView ads are not in `listObjects`: seeing them needs a third stage of requests, so the watchdog of TADS cannot count their spend from the object list and takes it from the account's spend report.
- TADK, 22 December 2026, a second change of the kernel's contract (design section 11 point 22): `LiveObject` has `platform: AdsPlatform`, so that `planChanges` plans the pause of a campaign whose account the new plan version no longer names. TADS fills it from the account's row (`tenant.ads_accounts.platform`) when it builds the live state; it does not store it a second time in `tenant.ads_objects`.
- TADK, 22 December 2026, corrections to the two lines above, for TADS and TADP: the "about 89 %" holds only when the month's spending was even; after early spending it is about 62 %. Plan Google's budgets with the kernel's `largestMovableDaily({ ..., moveBy })` (built in TADKS14): the largest budget whose end day can still be moved up to that day of the month, whatever was spent before (worked examples of TADK's plan for a 60,000 limit: 1,818 for the 1st, 1,714 up to the 3rd, 1,276 up to the 15th; `largestDaily` gives 1,973). At Google the guard can refuse a nearer end day of a new plan version, because the move starts the month anew: the server then pauses the campaign on the plan's last day and does not move the end day.
- TADF, 22 December 2026 (at its closing; `wire.ts` unchanged; details in `docs/ARCHITECTURE.md`, "Wire: Meta", on `claude/final-build-tadf` and in `main` after pull request 114), for TADS, TADM and TADF2: (1) `getAccount` gives `cap: null` for an account without a cap, and what was spent is reported only beside a cap, so the first `setAccountCap` takes `spentMinor` from the figures TADS holds, never from `getAccount`; (2) a lead form's open question has no text in the contract, its label is the constant `Message`; (3) there is no instant for when an `fbclid` was first seen, so a bare click id gets the time of the result; (4) there is no secret name for a Page's token; (5) TADF2 sets both European defaults (payor, beneficiary) before the first European ad set. Meta was never called: 26 of 31 operations have a point its pages do not confirm, money first (whether `bid_amount` counts one click or 1,000 impressions, how the account's cap counts, the smallest cap); nothing managed is spent at Meta before `docs/HUMAN_TODO.md` TADF-1 is answered by a live check.
- TADL, 22 December 2026 (at its closing; details in `docs/ARCHITECTURE.md` and `docs/DECISIONS.md` on `claude/final-build-tadl`, in `main` after pull request 116): (1) for TADI: LinkedIn reuses a lead id, so a receipt key of (tenant, account, lead id) drops a second submission; the key needs the submission's own instant or id as well; (2) for TADL2 and TADK: days times the daily budget is not a spending limit at LinkedIn, the guard never takes it as one; (3) TADL2 keeps redirects off for `uploadImage`; (4) for TADH and every binding that uploads: `packages/egress` caps a body at 262,144 bytes and ignores `maxRequestBytes`, so a larger image cannot be sent until the door or the egress package carries the limit; (5) a campaign that starts today may be refused (`DATE_TOO_EARLY`), and `identityState` does not compare the member in a row with ours. Nothing was sent to LinkedIn: 11 of 29 operation notes are unconfirmed, live check `docs/HUMAN_TODO.md` 41-TADL-1.
- TADT, 22 December 2026 (at its closing; the full list is `autobuild/archive/TADT/reports/TADTS15.md`, "For the chain session", on `claude/final-build-tadt` and in `main` after pull request 117): (1) for TADT2: with a linked TikTok account the guides require `call_to_action_id`, and `CreateAdInput` has no member for it, so `createAd` may be refused until TADT2 adds the portfolio operations; (2) for TADM: `accountOf` of `moveBalance` answers our Business Center, so the caller compares the credited account with the tenant before it sends; (3) for TADS and TADT2: `setBudget` on an ad group always needs a read-back, and a stop answered `unknown` is sent again; (4) for TADI: the next `from` of `listLeads` is no later than the start of the previous read, and after an error the read starts again with `cursor: null`, else leads are lost; (5) for TADP and TADO: the wire cannot see spending of Promote and Branded Mission below account level, nor GMV Max on any level. Nothing was sent to TikTok: live checks are the TADT-5 lines of `docs/HUMAN_TODO.md`, first of all `budget_auto_adjust_strategy`.
- TADH, 22 December 2026 (independent review of TADHS13, `autobuild/reports/TADHS13.review.md` on `claude/final-build-tadh`), **a safety point for TADS and TADF2**: `packages/ads-wire-meta/src/errors.ts` (in `main`) classes Meta's 613/1487632 (the budget of one ad set changed too often) as `rate` with a wait of one hour, and 613/4841018 with 30 seconds. Passed to the door's `noteRate`, either stops the whole account for that time, the safety calls included (pausing an ad, lowering a budget). TADS never passes these two to `noteRate`: it treats them as a limit of that one object and keeps the account's pause and lowering calls free; TADF2 marks them so in its binding. For TADT2: TikTok's code 40100 names no `retryAfterMs` in `@erp/ads-wire-tiktok` (TikTok's pages say about 5 minutes, and say "rate" only in the body), so the door cannot lengthen its stops there; TADT2 gives the wait.
- TADK, 22 December 2026 (review of TADKS13, repaired in TADKS13A; no contract change), for TADS and TADP: the tenant's total is summed by calendar month. While a tenant's accounts stand in two different months (accounts in different time zones around a month end, at most 26 hours), a raise that can still cost something in the older month is refused with `total_cap`; pauses always pass, and nobody is paused because a month turns. The refusal is temporary: TADS tries the raise again after the last account's midnight and shows it as "waits for the month to turn", not as a failure. Second point, planned in TADK after TADKS14: for a connected campaign without an end day (Microsoft, Amazon) the guard counts the month after as one of 31 days, so a raise allowed in January cannot put March over the limit; stricter, no contract change.
- Part 44 (automations that improve themselves; design `docs/design/part-44.md` section 8.2 on `claude/design-part-44`, 22 December 2026), for the spec writers of TADP and TADA: two cheap things make these tracks fit under the improver (TSI6) without a rebuild. TADP keeps the slow start, "once in 48 hours" and "at most 20 %" as constants outside the parameters of a rule set, so that no version of the rules can change them; its rule sets stay numbered versions. TADA keeps the planner's instruction as one constant passed in, so that a version is the instruction and nothing else. TADX uses the test engine of part 43 (needs TAB2), not one of its own; TADO also shows versions, tests and returns (the owner's plan of 22 December 2026).
- TADG (closed 22 December 2026, pull request 124), for TADG2, TADS and TADP: refusal codes beyond the spec are `gender_not_supported`, `keyword_not_supported`, `currency_not_valid`, `lead_form_not_supported` and `phone_not_supported`; interest targets on Demand Gen are refused until OP6 of `docs/research/advertising-wire-google.md` is confirmed; `maxResults` was measured at 450; callers read the package's `WIRE_NOTES`. Nothing was ever sent to Google: the shapes not confirmed are section 7 of that research file, the live checks TADG-1 to TADG-3 of `docs/HUMAN_TODO.md`.
- From the specs of TADP and TADA (written 22 December 2026, `autobuild/specs/TADP/SPEC.md`, `autobuild/specs/TADA/SPEC.md`), for TADS, whose steps are not built yet: (1) `savePlan` passes over `checkPlan`'s `dates` error for a campaign that goes on (same key and start day as in the version before), or every later version of a plan fails from the next day; (2) migration 4115 can carry the `ads_due` kinds `decide` and `plan` and the alarm codes `rule_note`, `rule_last_ad`, `brief_incomplete`, `plan_invalid`, `plan_waiting`, otherwise 4132 and 4142 add them; (3) TADP and TADA later edit files of TADS by a call or a line (claim, record, journal, figures, plan launch and preview, budget, account life), and TADP adapts KAD2's histories and the test of Q41.1198 because pace then stands in the claim. For TADM: the held trades are a table of its own and do not wait for TADP's `ads_defaults`. Two files are in both specs word for word (`pace.ts`, `refresh-port.ts`); the second of the two tracks to merge takes them from `main`.
- Decided in those specs by default, kept by the chain session: pace (slow start, once in 48 hours, at most 20 %) is constants enforced in the claim after the kernel's guard, and can only refuse; a new campaign in an account older than 7 days is judged by the guard alone (the design's pace rule is per item), so a plan that swaps a campaign for a larger one is not held to 20 %, only to the spending limits; the planner never changes the budget of a running campaign; until TADI is in `main` and staff name photos, automatic plans are search campaigns at Google and Microsoft only; `advertising.planner` is switched on for no real tenant before TADP is in `main`.
- From the specs of TADI and TADV (written 22 December 2026, `autobuild/specs/TADI/SPEC.md` 20 steps, migrations 4150 to 4152; `autobuild/specs/TADV/SPEC.md` 10 steps, migrations 4190 to 4192). For TADS: `ReportRow` gets a member `platform` (TADV adds it if TADS did not); TADI later makes small edits in TADS's merged files (send, steps, claim, journal, read-back, account closing) and adds `dueLimit` to `packages/jobs`, agreed by the chain session under difference 3. For TADC: its binding stays in a table of its own (`bindByKeys` replaces the whole column), and it needs another way to its record type's words than reading `templates/` at run time. For TADM: `accounts/` is shared with TADI; a track that extends the alarm codes keeps the others' codes. For TADT2: at 8 requests a second about 400 TikTok forms can be read every 15 minutes for all tenants together; beyond that TikTok's notification is needed. For TINB4 (chain A): the inbox does not know leads that came by a form, so a later message can create a second lead. For T09A (chain B): if it merges after TADV, it opens the report's branch for API keys. For parts 39 and 45: they call `recordOrigin` (origins are in `tenant.record_origins`, every source, the source is data); the recipe goes into `docs/HOWTO.md` in step TADIS05. The track of TADI and TADV that merges second adds the meter `advertising.leads`.
- From the spec of TADM (written 22 December 2026, `autobuild/specs/TADM/SPEC.md`, 33 steps, migrations 4120 to 4122). For TADS: migration 4115 also carries the `ads_due` kinds `accounts` and `deposits` (4132 and 4142 rewrite the full list and would remove them); `registerManagedAccount` takes our own account id (the Page's route is claimed before the row exists); TADM adds small ports in TADS's files (identity, platform states, sweep, and `registerHeldFunds` in `limits/guard-input.ts`, which lowers the funds the guard sees, so KAD2 runs again). For TADA (Q41.1409): whichever of TADM and TADA merges second connects `registerWantedPlatforms`; TADA can read website, country and address from TADM's `advertiserDetails`. For TADT2: it registers TikTok's `ManagedExtras` and builds the live check of one smallest transfer in and back before staff set `deposits.on`. Decided there by default: money to TikTok is counted from our own deposits, not from the balance; a transfer without an answer is never sent again; nothing opens and no money moves until staff set `opening` and `deposits`; `tenants.close` refuses while money lies at TikTok.
- Pace, corrected in the specs of TADP and TADA on the chain session's question (22 December 2026, head `b0d0dc6a`): the first spec held only each single campaign to the pace, so a plan could pause one campaign and start a larger one under a new key and double the daily spending in a minute, repeatably, with the guard and the monthly limit as the only brakes. Now (TADP Q41.1302 to Q41.1306, TADA Q41.1411, Q41.1412): at most 20 % in 48 hours for each campaign and for the sum of the daily budgets of the account's running campaigns, whoever makes the change; in the first 7 days the sum is at most half; the sum of 48 hours ago is recorded per account (`pace_sums`) and after a gap the smaller of the half and 1.2 times the last sum applies; moving a past end day so that a campaign runs again is judged like a start; `launchPlan` answers `pace_too_large` and writes nothing when a launch does not fit. The last round of those corrections (past end days; an account frozen by a start that can never fit) was checked by the spec's writer only: the Fable review of step TADPS05 looks at Q41.1304 and Q41.1306 first. For TADS: TADP adds one call in `sync/structure.ts` and changes `launchPlan` (all or nothing on pace); whether KAD2's gates of 80 % and 50 % still hold with the adapted histories is not verified.
- TADI's spec after its safety check (22 December 2026, head `768475a3`; the chain session had asked whether a lead can reach the wrong tenant). Found and corrected in the spec: a route could change hands between the check and the platform's answer, so one tenant could store a lead sent in another's time (the hold is now checked after each answer and before anything is stored); a Page or account that serves several clients would have had every form read (now only the plan's own forms by themselves, any other form after an admin of the tenant or staff confirmed it); routes record since when they are held, by our own clock, and another tenant takes a route only 2 minutes after its release; the clean-up compares routes with accounts in both directions; a tenant that lost its Page and never disconnects no longer blocks the owner (alarm `scope_lost`, staff procedure `leads.releaseScope`); the writing role must read and create every record of the type without a condition, checked before every write. Not reviewed in turn: the Fable review of step TADIS10 covers them. For TADS: build `held_since`, `released_at` and the time argument of `ads_route_put`, `ads_route_find`, `ads_route_remove` from the start (TADI Q41.1604), or 4152 replaces the three functions. For TADM: it proves again that a managed tenant still controls its Page, because our manager's token may keep access after the tenant has left. Agreed by the chain session under difference 3: TADI edits `advertising/accounts/` where an account is connected, and adds one call to `tenants.close` in `packages/server-admin/src/procedures/tenants.ts`. Three new procedures: `advertising.leads.forms`, `advertising.leads.setForm` (tenant) and `leads.releaseScope` (staff).
- TADM's spec after its second check (22 December 2026, head `d1aae41f`; the chain session had asked whether more money can leave for TikTok than the tenant paid in, or lie there without a record of ours). For the first version the answer was yes on both counts: a refused transfer followed by one of the same amount was matched to the wrong row (200 paid, 280 out), and money could lie at TikTok after a deletion or a forced closing. Corrected: "put in" is the highest of three counts (our own rows, known spending, what the last balance shows); a transfer nobody can find stays counted until it is found or staff say it failed; a write-off is reversed when the money reappears; the last look at the money belongs to the account (`tenant.ads_balances`); deletion, closing and force leave `left_minor` and a staff task `money_left`. The corrections of the last six points were re-read by nobody: they fall under the Fable reviews TADMS17 (isolation) and TADMS22 (money) and under KAD22. New Q41.1234: a Page of a managed account is proved by the tenant's own sign-in, daily and after every change, or by staff for 180 days. For TADI: `acceptLead` asks TADM's `pageProof(db, { platform, identityId })` for a Page of a managed account, after each answer and before storing, and a lead counts only when its own time lies in the proof's span; `matchRoutes` counts TADM's `pageHolders(db)` as in use; whichever of the two tracks merges second connects both. For TADA: the list TADM opens from is TADA's `use`, called with every possible platform given as ready, not `use` plus `wanted`.
- TADI's spec with the proof of a Page (22 December 2026, head `9b3c3811`; new Q41.1615, changed Q41.1604, 1613, 1614). Its check found that `from` to `until` is not proved time: a Page that is sold and comes back while only staff vouched for it, or after 40 days without a sign-in, would have had the time in between counted as the tenant's by a later sign-in. Now only an unbroken chain of sign-in proofs counts (a gap is more than 48 hours); outside it a lead is taken only from the tenant's own form with the tenant's own ad; the same holds for connected accounts. One function, `giveUpPage`, ends the hold, gives the form routes back and clears the Page in every account of the tenant. The cost: after more than 48 hours without a sign-in proof, leads of forms that are not our own stay at the platform for that time; staff see how many in `leads.forms`. Not covered, and said in the spec: a Page sold and back within 48 hours with no list read in between; an advertising account (not a Page) that changed owner outside and came back. Four small repairs after the second look were read by nobody; TADI's four Fable reviews cover them. For TADM (Q41.1234): `pageProof` also returns `signedFrom` (the start of the unbroken chain) and accepts the optional input `after`; "lost" calls TADI's `giveUpPage` instead of `ads_route_remove` alone; leads from a time when only staff vouched for the Page are never taken, unless from an own form with an own ad.
- TADM's Page proof made one text with TADI's Q41.1615 (22 December 2026, `claude/specs-tadm` head `c6fdc36f`): Q41.1234 rewritten; Q41.1201: `ads_account_requests` has `identity_proved_from`, `identity_signed_from`, `identity_signed_at`, `identity_staff_at`, `identity_missing_at`, `identity_changed_at`, and `identity_proved_at` is gone (migration 4120); Q41.1231: the answer `refuse` gives the Page up as in "Lost"; one line each in Q41.1267, Q41.1284, "Out of scope" and default 22. Its check found no way for a lead to reach the wrong tenant apart from the window both specs accept (a Page sold and returned between two good sign-in proofs at most 48 hours apart); five "should" findings taken in and re-read by nobody: the Fable review TADMS17 covers them. From it, one sentence sharpened in TADI's Q41.1615 by the chain session: a Page is given up only when every working connection of the tenant gave a complete list without it, twice, 60 minutes apart.
