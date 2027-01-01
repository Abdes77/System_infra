# Part 41: advertising (paid advertising, done for the tenant)

Design of 21 December 2026. What the owner asked: `docs/REQUIREMENTS.md` section 16, **changed by
the owner's answers of the same day** (section 11, first item). Chain: `autobuild/CHAIN_E.md`.
Numbers: migrations and online steps 4100 to 4199, requirements `Q41.<n>`, measurements
`KAD<n>`, tracks `TAD<letter>`. Research: `docs/research/advertising-*.md`. Map of the code:
`autobuild/specs/part-41/platform-reuse.md`. A spec writer needs only this file, `CLAUDE.md` and
the code. Where a spec and section 14 disagree, section 14 wins.

## Summary in plain language

- **The tenant does almost nothing.** It sets a monthly budget and clicks "advertise". It needs no
  account at Google, Facebook or anywhere, and chooses no platform. It sees results and can stop.
- **We do the rest.** The owner's company holds one manager account per platform and, under it, one
  advertising account per tenant. The automation picks platforms, writes plans and texts, launches,
  watches daily, moves budget, brings leads into the CRM and reports sales back. A tenant that has
  accounts already may connect those instead.
- **Staff steer it** from the admin platform: plans, rules, modes, stops. Nothing waits for an
  approval unless staff say so.
- **Money first, then ads.** The budget plus a fee (a percentage, set by staff) is charged through
  Stripe before any ad runs. Advertising can never cost more than what was received.
- **The spending guard** stands before every change. It adds up the most the platforms could still
  spend under their own rules and refuses what could pass the budget or the money received. It is
  pure arithmetic, proven with generated histories.
- **If our system dies, the ads stop by themselves**: every campaign has an end date, moved forward
  only while there is money for it. A watchdog also reads the spending through the day.
- **The AI writes plans and texts. It never moves money.**
- Ten tracks can start today. Screens are built by tracks of their own (section 12, changed 25 December 2026). Nothing reaches a real platform until the owner's
  company is approved there.

## 1. What this delivers, and what stays out

| Id | Requirement | Track |
| --- | --- | --- |
| Q41.1 | A tenant sets a monthly budget, starts, stops, and reads status and results; nothing more is needed | TADS |
| Q41.2 | **Managed** way (the main one): one advertising account per tenant and platform under our manager account | TADM, bindings |
| Q41.3 | **Connected** way: a tenant connects an account it has, by OAuth, and pays the platform itself | TADH, TADS, bindings |
| Q41.4 | The budget and the fee are collected in advance; unspent money carries over or is refunded | TADY |
| Q41.5 | Spending never passes the monthly budget nor the money received; one stop switch | TADK, TADS |
| Q41.6 | The guard decides every change before it is sent; the watchdog watches between; end dates stop what nobody watches | TADK, TADS |
| Q41.7 | A plan is saved, versioned JSON; the runner applies only the difference to what runs | TADK, TADS |
| Q41.8 | The planner decides platforms, split, campaigns and texts from what we already know of the business | TADA |
| Q41.9 | Every text passes the checker before it is sent | TADW, TADA |
| Q41.10 | Figures are read daily, per account, campaign, ad group, ad and keyword | wires, TADS |
| Q41.11 | Policies (JSON rules over signals) adjust; modes `automatic` (default), `approve`, `suggest` are staff settings per tenant and platform | TADN, TADP |
| Q41.12 | Every change is recorded with reason and figures and can be undone by staff | TADS, TADO |
| Q41.13 | Leads reach the CRM once, with platform, campaign and ad | TADI |
| Q41.14 | Customers won go back to the platform once, with consent respected | TADC |
| Q41.15 | One set of figures over all platforms, down to cost per lead and per customer | TADS, TADC |
| Q41.16 | Two texts are tested against each other; arithmetic decides | TADX |
| Q41.17 | Housing, jobs, credit advertising is declared and restricted; political advertising is refused | TADK, TADW |
| Q41.18 | Staff see platforms, manager accounts, tasks, exposure, version ends; steer and stop, per tenant or for all | TADO |
| Q41.19 | Workflows can react to advertising events; a read-only report in the public API | TADV |
| Q41.20 | The free Google Business Profile is read beside Google Ads as input to plans | TADG2 |

Stays out: making images or video; credit to tenants (everything is prepaid); organic posts; e-mail
marketing; any screen; changing campaigns people made in a connected account (read and counted,
never touched); YouTube campaigns of type Video (read only in Google's API; YouTube is reached
through Performance Max and Demand Gen); uploading a tenant's contacts as audiences; any
pass-through to a platform's API (A2).

## 2. The loop, and who does what

```
 tenant: budget + start ─► collect money (TADY) ─► accounts (TADM or connected, TADS)
                                                        │
 knowledge base, address, CRM ─► planner (TADA) ─► plan ─► difference (TADK) ─► list of Change
                                                                                   │
 figures (wires, TADS) ─► signals (TADN) ─► policies (TADP) ───────────────────────┤
                                                                                   ▼
        guard (TADK) ─► journal (TADS) ─► one request (wire) ─► sent by the transport (TADH)

 lead form ─► receipt ─► CRM record + origin (TADI) ─► "won" ─► result sent back (TADC)
 staff steer every box from the admin platform (TADO and each track's staff procedures)
```

**A part hands over data and nothing else.** Whatever decides makes `Change` objects; whatever
applies takes them. The words used:

- **Account**: one advertising account at one platform. **Managed**: ours, under our manager
  account, paid by us. **Connected**: the tenant's, paid by the tenant.
- **Campaign, ad group, ad**: the common names. Meta's "ad set", Google's "asset group" and
  LinkedIn's "campaign" are the common "ad group".
- **Item**: what holds a daily budget (a campaign; on LinkedIn an ad group).
- **Wire package**: writes one platform's HTTP requests and reads its answers. It opens no
  connection.
- **Transport**: the one server module that sends a wire request, through the gate for outgoing
  calls (`packages/egress`).
- **Binding**: registers one platform with the server: connector, wire, differences.
- **Journal**: the table of changes, each with its state.
- **Marker**: 12 characters made from a change's identity, put into the name and the landing
  address of what we create, so that it can be found again.
- **Funds**: the money received from a tenant for advertising, without fee and tax.

## 3. Platforms

| Platform | Wire | Starts | Why |
| --- | --- | --- | --- |
| Google Ads (Search, Performance Max with Local Services, Demand Gen) | TADG | today | Most used for search |
| Meta (Facebook, Instagram) | TADF | today | Most used overall |
| Microsoft Advertising | TADB | today | Same model as Google, public REST documentation |
| TikTok | TADT | today | Open application; the cleanest managed way |
| LinkedIn | TADL | today | Business customers |
| Amazon Ads | TADZ | when the first five wires are in `main` (C14's written default) | Tool makers may apply (partner network, answer in about 1 business day; read on Amazon's page). Only for tenants that sell on Amazon, and only connected. **Nothing technical stops it today**: if the chain session changes that line of C14 it starts at once |
| Yelp | none | not planned | Contracted partners only |
| Nextdoor | none | not planned | Each application judged "case by case", an agreement per advertiser for conversions, a token pasted by hand each year, no lead forms |
| Pinterest, Snapchat | none | on demand | Open access, but third tier for small firms |
| X, Reddit | none | on demand | Third tier; X's refresh tokens work once, Reddit stopped lead forms |
| Apple Ads | none | on demand | For apps; each advertiser must invite our user by hand |

### 3.1 The managed way, per platform

From `docs/research/advertising-managed-accounts.md` (read on the vendors' own pages on 21 December
2026; **[search]**: seen only in a search extract; **open**: found nowhere).

| | Account by API, and its conditions | Who is billed | The platform's own hard limit |
| --- | --- | --- | --- |
| Google | `CreateCustomerClient`, only for a manager that has spent over 1,000 dollars and is in good standing. Currency and time zone can never change | We are. By API only with **monthly invoicing**: registered one year, and 5,000 dollars of spend in each of three of the last 12 months. Before that, staff attach our payments profile to each account by hand | Account budget, **only with invoicing**; Google reviews it, usually within an hour |
| Meta | Route A: `POST /{business}/adaccount`, **5 accounts by API**, more by hand as payments succeed. Route B, the "2-Tier Business Manager", is made for our case: a child business per customer. It needs a Meta representative, whom one cannot ask for, and a credit line | We are. By API only with a credit line; else staff add a card by hand | `spend_cap`, from the first day. Route B adds each child's share of the credit |
| Microsoft | `SignupCustomer`, needs the **aggregator** role ("a limited set of partners") | We are, by invoice as aggregator. Invoicing in the US: one year, 5,000 dollars a month over 12 months, a credit check. Before that, one card pays for at most 20 accounts | An insertion order's `SpendCapAmount`, **only with invoicing**; it leaves out taxes |
| TikTok | `/bc/advertiser/create/`, one at a time, in our verified Business Center; TikTok reviews each and may reject it | We are, prepaid: money from the Business Center's balance. The Business Center has one currency | **The account's balance, from the first day**: `/bc/transfer/` moves money in. What is not there cannot be spent |
| LinkedIn | `POST /rest/adAccounts`. The Development level cannot create real accounts; Standard has no limit | The person of ours who creates it; staff add the payment method in Campaign Manager for each account (our reading). Invoicing is per account [search] | None on the account. A campaign group's `totalBudget` with an end date can serve |
| Amazon | Only an employee of the advertiser may register, unless the agency has special status: connected way only | the tenant | open |

| | What the tenant must still do, once | Growth caps |
| --- | --- | --- |
| Google | Nothing to start. Later its legal documents, when Google sets a deadline for advertiser verification (we may do the steps for it), and a click to approve a link to its Business Profile | **50 active accounts** until one month reaches 10,000 dollars, then 2,500; **15 accounts a week** set up for billing without invoicing, 1,500 with it; 2,500 new accounts a week |
| Meta | Have a Facebook Page, and accept our request for it (route A) or sign in with Facebook once (route B). We may not make a Page by API, nor charge for one. Instagram then needs nothing more | 5 by API (route A). One account in bad standing or in review blocks new ones for our whole business |
| Microsoft | Nothing to start. If asked: business documents, proof of its web domain, a code sent to its e-mail | 20 accounts per card without invoicing; the number of linked accounts is limited but not published |
| TikTok | **Its TikTok account, linked to us once** (corrected 21 December 2026, section 11 point 13): TikTok's own pages say that advertising accounts made since 15 January 2026 cannot run under a name and picture we set where TikTok itself is a placement. TADT2 still tests it first; the wire supports both kinds | 10,000 accounts per user; daily numbers per Business Center are not published |
| LinkedIn | Have a LinkedIn Page and give a person of ours the right to post sponsored content | none at the Standard level |

Rules that hold for all:

- **One tenant per account, always.** Google, Meta and Microsoft ask for it; an account is never
  handed to another customer. Database keys enforce it (section 7).
- What is missing is a **task**, never a guess: for staff (`staff`) or for the tenant (`tenant`). A
  platform with an open task, or with no free place under its growth cap, is skipped for that
  tenant; the planner spreads the budget over the others and plans again when that changes.
- So a tenant that has nothing at all starts on Google, on Microsoft once we are an aggregator,
  on TikTok when it has linked its TikTok account, and on Meta and LinkedIn when it has given
  access to its Page.
- An account is made only with the tenant's accepted terms (8.1), and only after the trade check
  (A25): it advertises in the tenant's name, and we pay whatever it spends.

## 4. Money safety

This is the heart of the part. The owner chose that nothing waits for an approval, so these are
the only brakes. Six layers; the first four do not depend on each other:

1. **The guard** (pure, TADK) refuses a change that *could* pass a limit.
2. **End dates** (4.5): with our whole system dead, spending stops by itself.
3. **The watchdog** (4.6) catches what the guard cannot know.
4. **The platform's own hard limit**, where 3.1 has one (4.8).
5. **The journal** (4.4) keeps what the guard counted equal to what the platform has.
6. **Ceilings and the breaker** (4.9) stop mistakes that are formally allowed.

### 4.1 Three limits

| Limit | Set by | Applies to |
| --- | --- | --- |
| **Budget**: the tenant's total per calendar month | the tenant | all accounts together |
| **Account limit**: each account's part of it | the planner's split; staff can override | one account |
| **Funds**: money received for advertising, not yet spent | TADY's ledger | all managed accounts together, without regard to months |

- Any of them missing means nothing may spend (`no_limit`, `funds`). Connected accounts need no
  funds.
- "Month" is the calendar month in each account's own time zone. The total for "2027-01" is the sum
  of every account's own January. So no moment belongs to two months.
- Managed accounts are opened in the currency of the tenant's funds, so funds are never converted.
  For connected accounts in other currencies the exchange rate of a month is **frozen** in
  `ads_months` at its first use, and amounts are converted with rounding up.
- A limit covers everything the account spends, also campaigns people made in a connected account.

### 4.2 The most an item can still cost ("worst case")

A daily budget is an average. A platform may spend more on one day and evens it out over a week or
a month:

| Platform | One day, at most | Evened out over | Source (read 21 December 2026 unless marked) |
| --- | --- | --- | --- |
| Google | 2 × the budget | calendar month: 30.4 × the budget; after a change: the new budget × calendar days left | Google Ads Help 10486637. "Pay for conversions" and pay-per-lead goals have **no** day limit: never created |
| Meta | 1.75 × | week, Sunday to Saturday: 7 × | Meta's developer page "Budgets" says 25 % more; Meta's help text, as others quote it, 75 %. The higher is used. Sharing budgets between ad sets adds up to 20 %: always sent as off |
| Microsoft | 2 × | calendar month: spent so far + budget × days left, today included | `budget-bid-strategies.md`; it says "usually" |
| TikTok | 1.25 × | week, Sunday to Saturday: 7 × | TikTok Help, "Dynamic Daily Budget" |
| LinkedIn | 2 × | week, Monday to Sunday: 7 × | LinkedIn Help a422101 says 100 % more, the API page 50 %. The higher is used |
| Amazon | 2 × | calendar month: budget × days in the month | Amazon's launch note, through search; TADZ confirms |

The exact function (TADK; names of 14.5). For one item:

- A day is **settled** when it ended at least `settleHours` before `figuresReadAt`. Settled days
  count at the figure read. Every other day is **open**: past days not settled, today, days to come.
- `B(d)` is the highest budget in force at any time on day `d`; for days to come, the budget after
  the change; for days after the item's end day, 0. A paused item has 0 for days to come and
  today's highest for today. A change in flight counts the higher of before and after. A change
  sent less than `effectMinutes` before local midnight also counts the old budget tomorrow.
- Open days are grouped by the platform's period (its week, or the calendar month). For each group
  `open = max(reported, min(dayFactor × ΣB(d), cap − settled spend in the period))`, never below 0.
- `cap` for a week: 7 × the highest `B` in it.
- `cap` for a month-paced platform, from the last budget change on day `c` of that month:
  `dayFactor × (highest budget on day c before that change) + budget × calendar days left, c
  included`, against the settled spend since `c`. Without a change in that month: the full-month
  figure. Open days before `c` count `dayFactor × B(d)`.
- An item with a lifetime budget costs at most what is left of it.
- An active item whose budget cannot be read has no worst case: every raising change of that
  account is refused (`unknown_budget`).

Checked, each time, with everything in flight counted:

1. Account: settled + open of **this month** ≤ the account limit; the same for **the whole next
   month** at the present budgets, as if no item had an end date.
2. Total: the converted sums ≤ the budget, for both months.
3. Funds: all advertising money ever spent by managed accounts, plus all open days **up to each
   item's end day**, ≤ all money ever received for advertising less refunds.

Check 1's second half is why no job must run at midnight on the first, and why money unspent this
month is not caught up with a daily budget the next month could not pay. Example: 600 dollars on
Google allows at most 600 / 30.4 = 19.73 dollars a day. All arithmetic is on whole numbers (minor
units, factors in thousandths), rounded up.

### 4.3 What the guard answers

Changes are judged in the order given; an allowed raise is counted before the next is judged. A
change that lowers or stops spending is never refused for money. The rules are in 14.5. Staff
approval can lift `needs_approval`. **A `refused` cannot be lifted by anyone, staff included**;
staff can only change the limits, which have their own rules.

### 4.4 Before, during and after sending

Journal states: `proposed`, `waiting`, `ready`, `sending`, `unknown`, `applied`, `failed`,
`refused`, `cancelled`.

1. **Claim** (one transaction). Lock the tenant's `ads_settings` row, then its `ads_months` rows of
   this and next month, always in that order. Read again: stops, mode, limits, funds, live items,
   everything `sending` or `unknown`. Run the guard. Allowed: write `sending`, `attempt + 1`,
   `sent_at` and the guard's figures. Commit. From here the money counts.
2. **Send**, with no transaction open. One change, one request.
3. **Record** (one transaction): `applied` with the platform's id, the mirror and the budget days
   updated; or `failed` when the platform certainly did nothing.
4. **Doubt**: no answer, a 5xx, an unreadable answer, or a row still `sending` two minutes later
   (the job died). State `unknown`. The money still counts.
5. **Read back** before any retry. A create: look for the marker under the parent. A value: read
   the object and compare. There: `applied`. A create must be missing in two reads at least 60
   seconds apart before it is sent again, because lists lag. Then `ready` with the same key; at
   most 5 attempts, then `failed` and a staff task.

What the platforms add: Google and Microsoft refuse a second campaign of the same name; TikTok
requires a `request_id` on Smart+ creates (the change key, shortened). Meta and LinkedIn have
nothing. Moving money at TikTok is safe against repeats only for 30 minutes and only for approved
apps, so it always reads the balance and the transaction list first.

**A lost answer cannot spend.** Creates send the campaign paused, stated explicitly, because
TikTok and others start active by default. Only `set_status active` on a campaign, a higher budget
or a later end day can add spending. All three are values, so sending one twice does no harm.

### 4.5 End dates: the brake that needs nobody

Every campaign the automation runs has an end day at the platform, **at most 35 days ahead**. A
daily job moves it forward when fewer than 21 days are left, through the guard like any raise.
`fundedUntil` (14.5) gives the last day the funds pay for in the worst case; the end day never goes
past it. So: our system down, the database lost, a customer's card refused, or the company gone:
the campaigns end by themselves, and in the managed way within the money received. An end day in the
past is never sent; a campaign with nothing left is paused.

### 4.6 The watchdog

- **How often.** Every 180 minutes while the known spending is under 50 % of each limit and the
  worst case fits; every 60 minutes from 50 %; every 15 minutes from 80 %, or whenever the worst
  case does not fit. (180 for calm accounts, because Google's Basic access gives 15,000 operations
  a day for all tenants together.)
- **"Near".** Blind time = the platform's figure delay + the interval + 30 minutes for the pause to
  work. `could come` = for each local day the blind time touches, `dayFactor × B(d)` less what is
  reported for that day. **Pause when known + could come > any of the three limits.** That pauses
  every managed-by-us active campaign of the account; for the total or the funds, of all accounts.
- Figure delays: Google 3 h, Microsoft 3 h, Meta 1 h, LinkedIn 3 h (its page says "near
  real-time" for these figures), TikTok 24 h and Amazon 24 h (not confirmed, so high).
- No figures for 24 hours: the account's campaigns are paused (`blind`).
- Budgets and statuses are read back every 6 hours, and before a claim that raises money when the
  copy is older than 60 minutes. An unexpected difference in a **managed** account (nobody else may
  change it) pauses the account and makes a staff task.
- A safety pause passes no mode, and is sent before all other work. If it fails it is retried every
  minute, and staff are alarmed.
- Afterwards: cause `limit`, `funds` or `total` ends by itself when the guard allows a start again
  (new month, new money); `blind` ends when figures are back; an unexpected difference, only by
  staff.

### 4.7 The stop switch

Levels: tenant (by the tenant or staff), account, platform for all tenants, everything (staff). On
stop: `ready` and `waiting` changes are cancelled, pauses for all active campaigns are queued on
the `interactive` queue, and the claim refuses everything but lowering. A change already sent is
read back, and answered by a pause if it switched something on. A stop by the tenant can be ended
by the tenant; a stop by staff only by staff.

### 4.8 The platform's own hard limits

They differ much in when they can be had (3.1):

| Platform | Hard limit in a managed account | From when |
| --- | --- | --- |
| TikTok | The account's balance. A true hard limit: money that was not moved in cannot be spent | the first day |
| Meta | `spend_cap`, at most 10 changes a day | the first day |
| Google | Account budget | only with monthly invoicing |
| Microsoft | Insertion order with a spend cap, without taxes | only with invoicing |
| LinkedIn | None on the account; `totalBudget` of a campaign group | when TADL2 adds it (section 11) |

**So at the start, the guard, the end dates and the watchdog are the protection at Google and
Microsoft, and nothing behind them.** That is why they do not depend on a hard limit anywhere, and
why the slow start (TADP) and the exposure ceiling (4.9) are never switched off for these two.

Where a hard limit exists it is always set in **managed** accounts, because only our campaigns are
there, and renewed when funds arrive or the split changes. At Meta it is the account's share of the
funds. At TikTok money is moved in **small steps**: what the running campaigns can cost in the worst
case in the next 7 days, topped up daily, never above the account's share. The reason: money at a
platform can get stuck. TikTok gives it back only after 3 hours without spending, and may keep up to
10 % when it suspends an account; TikTok's "Balance Sharing" is never switched on, because it cannot
be switched off again. We hold no prepaid balance at Meta, where it is normally not refundable. In
**connected** accounts a hard limit is never set, because it would stop the tenant's own campaigns.
It is a second net and never replaces the guard.

### 4.9 Ceilings and the breaker

- **Budget ceiling** per tenant: 5,000 US dollars a month (converted) until staff raise it. A typed
  extra zero must not become an advertisement. Above: refused with `ceiling`, and a staff task.
- **Slow start**: in the first 7 days of an account, budgets are at most half of the plan's.
- **Exposure**: the sum over all tenants of what managed accounts may still spend has a ceiling set
  by staff; no value set, no managed spending. A start that would pass it waits (`exposure`).
- **Breaker**: more than 20 failed or refused changes at one platform in 10 minutes over all
  tenants, or any account over a limit, stops that platform's raising changes for everybody and
  alarms staff.
- At most one budget raise per item in 48 hours and by at most 20 % (A10).

### 4.10 What is proven, and what is not

Proven by KAD1 and KAD2: if each platform keeps its published rule and nobody else changes budgets,
no month passes its budget and no managed spending passes the money received, whatever crashes. Not
provable by anyone: a platform breaking its own rule. Microsoft says "usually", and others may
correct figures later. Then the watchdog bounds the harm, and the difference is **our** loss, not
the tenant's debt: it is written to the ledger as `absorbed` and shown to staff. Texts for tenants
say: "You never pay more than your budget and the fee."

### 4.11 Collecting the money (TADY)

- **What is charged.** `advertising` + `fee` + tax. The fee is a percentage of the advertising part,
  added on top. The percentage is a staff setting: per plan, with an override per tenant, in basis
  points (1,500 = 15 %). **No value set: the module cannot be started** (`fee_not_set`).
- **How.** A Stripe **invoice** on the tenant's existing Stripe customer, two lines, automatic tax,
  charged at once to the saved card. A tenant without a saved card gets the invoice's payment page.
  Money counts only on `invoice.paid`, never when the charge starts.
- **First charge.** The rest of this month by days; with fewer than 10 days left, also the whole
  next month.
- **Renewal.** Five days before the month begins: next month's budget less what is left over
  (carried over). Never charged twice: one row per tenant and month, and a Stripe idempotency key.
- **Failed charge.** Tried again 3 days and 1 day before the month and on its second day, and the
  tenant is told. No money, no longer end dates; campaigns run out at the end of the funds. **No
  debt arises.**
- **Budget raised** during a month: the difference for the days left is charged first; the higher
  budget holds only after payment. **Lowered**: takes effect at once; the rest carries over.
- **Stopped**: renewal ends at once. Unspent money stays for 30 days and is then refunded, or at
  once when the tenant asks, always after spending is settled (7 days). The fee on the unspent part
  is refunded too. Refunds are credit notes on the paid invoices, newest first.
- **Dispute or refund at Stripe** (chargeback): the funds fall at once, and the watchdog pauses if
  they are now too small.
- **Shown apart.** Advertising cost exactly as the platform charged it, and our fee on its own line.
  Google asks third parties to be transparent about costs.
- Each month the platforms' invoices are compared with the ledger; a difference over 1 % is a staff
  task. Corrections by a platform after settling are booked as `corrected`.

**Reused from `main`:** `stripeClient` and the local Stripe stand-in (`billing/stripe.ts`,
`tools/stripe-mock`); `customerOfTenant`, `tenantOfCustomer` (`billing/store.ts`); the verified,
once-only webhook (`billing/webhook.ts`, `onBillingEvent`); the tax settings of `checkoutParams`
(`automatic_tax`, tax id); `createPortalLink` for changing the card; `roundHalfAway`; the plan and
override pattern of staff limits; the notifications. **New:** the invoice, the ledger, the refund.
`onBillingEvent` gets one early branch: an invoice or charge with
`metadata.kind = 'advertising_funds'` goes to TADY and never touches the subscription code.

## 5. Tracks

| Track | Holds (its own folder) | Needs | Steps |
| --- | --- | --- | ---: |
| **TADK** | Kernel: `packages/ads` (`@erp/ads`) | `main` | 16 |
| **TADN** | Signals: `packages/ads-signals` | `main` | 8 |
| **TADW** | Ad text: `packages/ads-text`; AI task `ads.text` in `packages/server/src/ai/ads-text/` | `main` | 11 |
| **TADH** | The door: sign-in dialects, manager credentials, transport, pacing: `packages/server/src/advertising/transport/` | `main` | 14 |
| **TADY** | The money: ledger, charges, renewals, refunds: `packages/server/src/advertising/funds/` | `main` | 14 |
| **TADG** | `packages/ads-wire-google` | `main` | 15 |
| **TADF** | `packages/ads-wire-meta` | `main` | 14 |
| **TADB** | `packages/ads-wire-microsoft` | `main` | 13 |
| **TADT** | `packages/ads-wire-tiktok` | `main` | 13 |
| **TADL** | `packages/ads-wire-linkedin` | `main` | 12 |
| TADS | Server core: `packages/server/src/advertising/{core,accounts,limits,plans,changes,sync,watch,report}/`, first staff procedures | TADK, TADH | 26 |
| TADM | Managed accounts: requests, tasks, identity, platform balances: `…/advertising/managed/` and its staff procedures | TADS | 12 |
| TADP | Policies: `…/advertising/policies/` and staff procedures | TADN, TADS | 11 |
| TADA | Planner: `…/advertising/planner/`, AI task `ads.plan`, staff procedures | TADW, TADS | 14 |
| TADG2, TADF2, TADB2, TADT2, TADL2 | One binding each: `…/advertising/platforms/<platform>/` | TADM and the platform's wire | 9, 9, 8, 8, 8 |
| TADI | Leads in: `…/advertising/leads/`, `templates/crm/ads/` | TADS | 13 |
| TADC | Results out: `…/advertising/results/` | TADI | 10 |
| TADX | Text tests and learning: `…/advertising/tests/` | TADP, TADC | 9 |
| TADO | Staff overview: all tenants, health, exposure, version ends | TADM | 9 |
| TADV | Workflow trigger, read-only public report, meters | TADS | 6 |
| TADZ | `packages/ads-wire-amazon`, later its binding TADZ2 | section 3 | 11 |

About 300 steps. Earlier designs came out at twice their estimates; these are set with that in mind.

**Today: ten sessions**: TADK, TADN, TADW, TADH, TADY, TADG, TADF, TADB, TADT, TADL.
**When TADK and TADH are in `main`:** TADS, the one narrow point, so those two are merged first.
TADS does not wait for TADY: it takes funds through a port (14.8), and without it managed accounts
have no money and refuse. **When TADS is in:** TADM, TADP, TADA, TADI, TADV beside each other.
**When TADM is in:** the five bindings and TADO. **Then** TADC, **then** TADX. TADS's first
milestone, after its step 13, is the smallest useful whole: one plan launched on the simulated
platform inside a budget.

Step outlines (one line per step; a spec writer may split, not drop):

**TADK.** 1 package, lists, ids and model. 2 capability data and its check. 3 `checkPlan`, structure.
4 `checkPlan`, limits and restricted categories. 5 `Change`, keys, markers. 6 `planChanges`,
creates. 7 `planChanges`, updates, replaced ads, removals. 8 calendar arithmetic: local days,
weeks, months, daylight saving. 9 `worstCase` for months. 10 `worstCase` up to an end day; funds.
11 `guardChanges`. 12 `watchSpend`. 13 `largestDaily`, `fundedUntil`. 14 the simulated platform.
15 property tests, KAD1. 16 landing addresses, acceptance.

**TADN.** 1 package, input check. 2 rates. 3 pacing. 4 waste. 5 anomaly, fatigue. 6 comparison.
7 budget split. 8 reference values, determinism, acceptance.

**TADW.** 1 package, types, format check. 2 length rules of five platforms with sources. 3 counting
as each platform counts. 4 claims and style. 5 restricted categories. 6 facts and addresses.
7 `checkAdText` complete. 8 AI task and prompt. 9 write, check, repair. 10 evaluation cases (60
briefs, injection, canary, permission). 11 KAD9, acceptance.

**TADH.** 1 migration 4100, pacing. 2 `dialects.ts`, existing connectors byte for byte the same.
3 TikTok's sign-in. 4 five connector definitions without operations. 5 feature keys, variables.
6 migration 4101 and manager credentials: sealed, set by staff, never read out. 7 refreshing them
under a lease. 8 derived secrets. 9 the gate's larger request body. 10 `sendWire` for connections.
11 `sendWire` for managed accounts, with the account check. 12 pacing. 13 fake, leak and isolation
cases. 14 independent review, acceptance.

**TADY.** 1 migration 4105, tables, ledger rules. 2 `ledgerView` and its proof by generated
histories. 3 fee setting: plan, override, staff procedures. 4 Stripe invoice with two lines
(advertising, fee) and stand-in fixtures. 5 webhook branch, `invoice.paid`. 6 the recorded agreement
to later charges; no card, the bank asks the customer, failure. 7 first charge and raise.
8 renewal job. 9 carry-over. 10 refund by credit note, to the original
payment only; waiting and failed refunds. 11 disputes and outside refunds. 12 booking
spending, corrections, absorbed. 13 comparing with platform invoices, staff ledger. 14 KAD15,
KAD16, K1, K2, review, acceptance.

**Wire tracks**, all alike: 1 package, `wire.ts`, constants, hosts, errors, `accountOf`. 2 accounts
and identities. 3 structure reads with paging. 4 create campaign. 5 create ad group. 6 create ad,
media. 7 keywords or targets, `findTargets`. 8 status, budget, bid, end day, cap. 9 figures.
10 `findByMarker`. 11 lead forms, leads, notification. 12 results with hashing. 13 manager
operations. 14 conformance test, fixture table, acceptance. Differences: **TADG** adds a step for
Performance Max, and does 12 on the Data Manager API. **TADB** has no 11; its 9 is submit, poll,
download, unzip. **TADT** has no keywords and joins 7 into 5; Smart+ paths only (manual creation
ends 1 January 2027); 13 includes balances. **TADL** joins 7 into 5 and 10 into 3. **TADZ** has no
6 texts, 11, 12 or 13.

**TADS.** 1 migrations 4110, 4111. 2 migrations 4112 to 4114. 3 binding registry, simulated platform
behind the fake transport. 4 accounts: rows, routes, connected discovery. 5 budget, split into
account limits, months, rates. 6 funds port. 7 modes, stops, resuming. 8 reading structure into the
mirror. 9 `applyChange`. 10 claim with the guard. 11 send and record. 12 doubt and read-back.
13 plans: save, version, difference, launch. 14 end days job. 15 undo. 16 daily figures.
17 corrections, catching up. 18 watchdog. 19 breaker, exposure, ceiling. 20 tenant procedures and
report. 21 staff core procedures and permissions. 22 notifications, texts. 23 K1, K2, staff matrix.
24 kill tests (KAD2, KAD3). 25 scale (KAD11, KAD12). 26 review fixes, acceptance.

**TADM.** 1 migration 4120. 2 which platforms a tenant can have: trade check, currency, what
is missing, free places under the growth caps (A25). 3 the request and its states, a queue where a
cap is reached. 4 creating once, with marker and read-back; review by the platform. 5 tasks for staff
and for the tenant. 6 Page access. 7 terms, legal name, address, time zone, industry value per
platform (A23). 8 moving platform balances in small steps, and caps where they exist. 9 a customer
leaves (A24). 10 staff
procedures. 11 KAD17, K1. 12 review, acceptance.

**TADP.** 1 migration 4130. 2 policy format, check. 3 defaults for all tenants, overrides. 4 figures
into series. 5 evaluating. 6 change makers. 7 modes. 8 daily decision job. 9 no flapping, slow
start. 10 KAD6, staff procedures, K1. 11 acceptance.

**TADA.** 1 migration 4140. 2 gathering the brief from what we know. 3 what is missing becomes a
task. 4 choosing platforms and split by rule. 5 AI task `ads.plan`. 6 output to `AdPlan`. 7 texts
through `ads.text`. 8 images. 9 check and repair. 10 planning again (new platform, new budget,
monthly). 11 staff procedures. 12 evaluation cases, 20 businesses. 13 KAD7, KAD8, injection, K1.
14 acceptance.

**Bindings.** 1 registration. 2 connected accounts and identities. 3 managed account creation.
4 conformance run: launch, change, read back, figures. 5 the platform's differences. 6 pacing and
errors. 7 leads and results conformance (when TADI, TADC are in; the later merged one runs it).
8 live check command, staff readiness, acceptance. Extra: TADG2 Business Profile and billing; TADF2
Page access and, once TINB2 is in `main`, lead notifications.

**TADI.** 1 migration 4150. 2 binding by keys, `templates/crm/ads/`. 3 lead forms from the plan.
4 polling. 5 receipt, once. 6 record through the record store. 7 origin of a lead. 8 origins from
landing addresses. 9 open route. 10 routing without trust. 11 retention, erasure. 12 KAD4, KAD10,
K1, K2. 13 acceptance.

**TADC.** 1 migration 4160. 2 the "won" rule. 3 consent. 4 outbox. 5 sending in batches. 6 answers
per event. 7 corrections. 8 cost per customer. 9 KAD5, K1. 10 acceptance.

**TADX.** 1 migration 4170. 2 a test's life. 3 starting. 4 deciding with `compareRates`. 5 winner
and next text. 6 what worked, across platforms. 7 hand-over to part 39 if there. 8 K1, staff.
9 acceptance.

**TADO.** 1 migration 4180. 2 overview of tenants. 3 change log across tenants. 4 platform
readiness, quota. 5 version ends. 6 stops for all, exposure ceiling. 7 task list. 8 staff
permission cases. 9 acceptance.

**TADV.** 1 migration 4190. 2 trigger `advertising.event`. 3 public report. 4 meters. 5 K1, K2.
6 acceptance.

## 6. Design decisions

**A1. Desired state, not scripts.** `planChanges` compares the plan with the mirror. Applied twice,
it gives nothing the second time. Rejected: a stored list of steps per launch; a crash makes it
wrong.

**A2. No pass-through, ever.** No tenant, workflow, script, API key, AI model or staff procedure can
name a platform operation, a path, a header or a raw body. There are only the product's own actions.
Reasons: the guard must have no way round it; and Google's policy (read today, answer 6169371)
forbids a "programmatic proxy", a service that "solely replicates, wraps, or re-exposes Google Ads
programmatic capabilities", and "headless programmatic access" for end users. This module is a tool
with its own decisions, records and reports, by which our company runs campaigns in accounts it
manages; tenants get no access to Google through it. So the public API of this part is **read
only**, and no MCP server (a way for AI tools to call it) is offered. The journal is the log that
maps each automated action to one account, which the policy asks for. Owner's line: 8.6.

**A3. The advertising connectors declare no operations.** They exist only for sign-in and refresh.
Every call goes through `sendWire`, not `callConnector`, so the workflow step `callConnector` cannot
reach a platform. Rejected: extending `callConnector`; it drops the error body and `retry-after`,
writes an audited row per call, and TINB2 and TINT are changing its files.

**A4. Common inputs in every wire.** The server has one driver (`applyChange`) and a binding is
small. Rejected: a mapping per platform, written by tracks that must wait.

**A5. Create paused, then switch on.** Children are created active under a paused campaign; one
change starts it, one stops it.

**A6. One budget per campaign**, on LinkedIn on the ad group with exactly one per campaign. No
shared budgets are made. People's shared budgets are read as one item.

**A7. Ads are replaced, not edited.** The old ad is paused after the platform approved the new one.
Editing resets the review and mixes the figures of two texts.

**A8. Own tables, not record types.** Figures are many, and money rules must not depend on a
tenant's configuration. Leads are records.

**A9. Automatic is the default, also for the first launch** (the owner, 21 December 2026). `approve`
and `suggest` are staff settings per tenant or account; then **staff** decide, not the tenant.

**A10. Few changes.** One budget raise per item in 48 hours, at most 20 %; new items not before 7
days. Lowering for safety is free of this. The platforms' hard edit rules are capability data.

**A11. Pacing belongs to the transport.** Some platforms limit our whole app. A counter in the
database gives each call a slot, with a share per tenant.

**A12. One external account belongs to one tenant.** A second use is refused (`account_in_use`).

**A13. Google holds two APIs.** Google Ads, and the Data Manager API for results, which new
integrations must use. **No developer token**: since 9 September 2026 access belongs to our Cloud
project. Only Microsoft has one.

**A14. Meta signs in by Facebook Login for Business** with a `config_id`. The token belongs to the
tenant's business and by default never expires (read today). No token exchange is built.

**A15. Small budgets.** One platform under 1,000 dollars a month, two under 3,000, then three; never
one whose smallest sensible budget does not fit. The order is a staff table; the default is: search
first (Google) for firms people look for when they need them, Meta first for the others, then
Microsoft, TikTok with video, LinkedIn for firms selling to firms. After 28 days leads and
customers in the tenant's CRM decide, once A21 is cleared.

**A16. Manager credentials are ours, sealed, and never beside a tenant's choice.** In the managed
way one credential reaches every tenant's account, so the account id is the isolation. Therefore
`sendWire` takes **our** account id, reads the platform's id from that tenant's row, and compares it
with the one in the finished request (`accountOf`). A mismatch is refused and alarms staff.

**A17. The tenant's wish for one platform is honoured.** "Advertise on Facebook" is `start` with
`only: 'meta'`. It is the one choice a tenant can make, and optional.

**A18. An invoice, not a payment alone.** Tax, the fee line, the receipt, partial refunds and the
webhook exist for invoices in `main` already. Rejected: a second subscription; its amount would
change each month with the carry-over.

**A19. Funds are one more limit in the guard, not a check before it.** So KAD1 proves it together
with month ends and crashes.

**A20. Same words as part 39** for verdicts and "no cap means no spending" (10.5).

**A21. Meta's figures steer Meta only.** Meta's developer policy says: use a customer's campaign data
only for that customer's Meta campaigns, and do not mix it with campaigns on other platforms. Our
reading, and the default:

- **Inside one platform** signals, policies and text tests use that platform's own figures.
- **Between platforms** (`split_accounts`, once a month) only **our own** data counts: what we allotted
  to each account, and leads and customers in the tenant's CRM by recorded origin. No platform's
  clicks, impressions, spending or own lead count enters, for no platform, so the rule is one rule.
  `splitBudget` is called with `spendMinor` = the allotted money and `clicks` = the same in whole
  units of the currency. With too little data the split stays as the staff table set it.
- **Texts:** what a test at Meta showed goes into `earlier` of `ads.text` for Meta only. The same is
  done for the others. "What worked, across platforms" (TADX) compares CRM outcomes only.
- **Never between tenants**, not as an average either, and never as training data.
- **Reports** show each platform apart, as Google also asks. In `advertising.results`, `by: 'day'`
  gives one row per day **and platform** (`key` is `<day>:<platform>`), and `by: 'ad'` the platform
  with the ad. Impressions and clicks are never added over platforms.
- Adding up spending for the budget, the funds and the invoice is bookkeeping, not steering. It
  stays: without it no limit could hold.

This is for Meta or the lawyer to confirm (8.6), in writing, before the Meta binding is switched on.
Until then `move_between_platforms` ships switched off and the split is the staff table's. If the
answer is no, it stays off; nothing else changes. Rejected: comparing cost per lead as each platform
reports it; that is the mixing the rule names.

**A22. The fee is always visible.** Google wants a management fee told in writing before each first
purchase and on every invoice; Meta wants, from 3 February 2027, spending on Meta apart from the fee
and an explanation of the fee when a customer asks. So: `budget.get` gives percentage and amount
before anything is bought; the accepted terms (`termsVersion`) name the percentage, and a higher
percentage needs new acceptance; every invoice has the fee on its own line; `results` shows spending
per platform exactly as charged, and the fee apart. The tenant can always see its account ids at the
platforms (staff give them on request). Most customers will spend under 1,000 dollars a month, so
Google's notice on working with third parties (answer 9457109) is linked on our website and sent with
the first invoice and each renewal.

**A23. The customer's identity, collected early, never ours.** Verification must carry the
customer's legal name and match its documents, and Google's time zone and currency can never be
changed. So before the first account is requested TADM needs: legal name, address, country, time
zone, website, trade. They come from the organisation's settings and the address given to Stripe with
the first payment; only what is missing becomes one `tenant` task (`advertiser_data`). Where a
platform wants **our** address, because we pay as aggregator (Microsoft), TADM passes ours and marks
it. Documents for a verification go straight from the customer to the platform's own link where one
exists; if staff must handle them, they are not kept after the review.

**A24. When a customer leaves.** Always: stop, pause, wait until spending is settled, settle the
funds, close or hand over. The terms say this plainly:

| Platform | What happens to the account |
| --- | --- |
| Google | Can go with the customer, history included: "Change who pays" with invoicing; before that staff help it to put in its own payment (exact steps open) |
| TikTok | The balance is taken back and the account closed (after 3 days without delivery; it is final). Moving it to another Business Center is by hand and not for everyone |
| Meta | Our access to the Page ends. The advertising account stays with us, closed; the customer starts a new one |
| Microsoft | An account made under us can never be unlinked: paused and left. A customer that wants to keep its account should use the connected way |
| LinkedIn | Access to the Page ends; handing over is open: paused and left |

**A25. Order of the first managed customers, and who may start.** Google and TikTok first, as the
research advises: Google needs nothing from the customer, TikTok has the best hard limit. TikTok only
for a tenant that has linked its TikTok account (3.1, corrected) and has a fitting video with a cover
image (TikTok refuses picture-only ads through this interface). Then Meta after its
approvals, then Microsoft with the aggregator role, then LinkedIn. This is the order in which we open
platforms; which open platform suits a tenant is still A15. **Trade check:** one bad customer can
hurt all, because Google may suspend related accounts and Meta stops new accounts for our whole
business. So trades that platforms examine closely (locksmiths, garage doors, finance, health, legal
claims, gambling, alcohol, weapons, adult) are held back by rule with a staff task `trade_check`;
everyone else starts without a person. The list is staff data (`ads_defaults`, key `held_trades`).

## 7. Data

Block: TADH 4100-4104, TADY 4105-4109, TADS 4110-4119, TADM 4120-4129, TADP 4130, TADA 4140, TADI
4150, TADC 4160, TADX 4170, TADO 4180, TADV 4190, each with the nine numbers after it. No online
step: all tables are new; existing tenants' data is not touched. Every `tenant.*` table: primary key
starts with `tenant_id`, `tenant_fn.protect`, an entry in `TENANT_TABLES`, a row factory.
`created_at` and `updated_at timestamptz` are on every table and not repeated. Money is `bigint`
minor units with `currency char(3)`. `day` is a `date` in the account's zone; `month` is `text`
`YYYY-MM`. `platform` is `text`, checked against the six keys.

| Mig. | Table | Key | Columns | Restore |
| --- | --- | --- | --- | --- |
| 4100 | `platform.ads_pace` | `(platform, bucket, window_start)` | `used integer` | no tenant |
| 4100 | `platform.ads_pace_tenants` | `(platform, window_start, tenant_id)` | `used integer` | `RESTORE_OUTSIDE`, not restored |
| 4101 | `platform.ads_managers` | `(platform)` | `external_id text`, `billing_id text`, `box jsonb` (sealed), `expires_at`, `lease_until`, `state text`, `last_error text`, `set_by uuid` | no tenant |
| 4105 | `tenant.ads_funds` | `(tenant_id, id)`; unique `(tenant_id, source_key)` | `kind text` (`received`, `refunded`, `disputed`, `spent`, `corrected`, `absorbed`, `adjusted`), `media_minor` signed, `fee_minor` signed, `tax_minor` signed, `currency`, `account_id`, `day`, `charge_id`, `note`; insert only | keep |
| 4105 | `tenant.ads_charges` | `(tenant_id, id)`; unique `(tenant_id, purpose, period)` | `purpose text` (`first`, `renewal`, `raise`), `period text` (month, or month and raise number), `media_minor`, `fee_minor`, `fee_bp int`, `currency`, `stripe_invoice_id`, `state text` (`draft`, `open`, `paid`, `failed`, `void`), `tries smallint`, `next_at` | keep |
| 4105 | `tenant.ads_funding` | `(tenant_id)` | `budget_minor`, `currency`, `renew boolean`, `refund_after`, `fee_bp_override int` | keep |
| 4105 | `platform.ads_fees` | `(plan_key)` | `fee_bp int`, `set_by uuid` | no tenant |
| 4110 | `tenant.ads_settings` | `(tenant_id)` | `state text` (`off`, `starting`, `on`, `stopping`), `only_platform`, `terms_version text`, `terms_by uuid`, `terms_at`, `mode text` default `automatic`, `stopped_at`, `stopped_by uuid`, `stopped_by_staff boolean`, `stop_reason text`, `ceiling_minor`, `bindings jsonb`, `run_role_id uuid`, `version int` | keep |
| 4110 | `tenant.ads_accounts` | `(tenant_id, id)`; unique `(tenant_id, platform, origin)` where active and managed | `origin text` (`managed`, `connected`), `connection_id uuid` (null when managed), `platform`, `external_id text`, `parent_external_id text`, `identity_id text`, `name`, `currency`, `time_zone text`, `status text` (`requested`, `active`, `closed`, `lost_access`), `mode text` or null, `stopped_at`, `stop_cause text`, `cap_minor`, `structure_read_at`, `figures_read_at`, `figures_through date`, `next_watch_at` | keep |
| 4110 | `platform.ads_routes` | `(platform, kind, external_id)` | `tenant_id`, `account_id`; `kind` `account`, `page`, `form` | `RESTORE_OUTSIDE`, not restored |
| 4110 | `platform.ads_exposure` | `(tenant_id)` | `worst_usd_cents bigint` | `RESTORE_OUTSIDE`, not restored |
| 4111 | `tenant.ads_limits` | `(tenant_id, scope_id)` | `scope_id uuid` (account id, or the tenant id for the budget), `amount_minor`, `currency`, `set_by text` (`tenant`, `planner`, `staff`), `set_at` | keep |
| 4111 | `tenant.ads_months` | `(tenant_id, month)` | `currency`, `rates jsonb` | keep |
| 4112 | `tenant.ads_plans` | `(tenant_id, id)` | `status text` (`draft`, `running`, `ended`), `current_version int` | keep |
| 4112 | `tenant.ads_plan_versions` | `(tenant_id, plan_id, version)` | `plan jsonb`, `hash text`, `source text` (`ai`, `staff`), `problems jsonb`, `by uuid`; insert only | keep |
| 4112 | `tenant.ads_changes` | `(tenant_id, id)`; unique `(tenant_id, change_key)` | `account_id`, `change_key text`, `action jsonb`, `basis jsonb`, `reason jsonb`, `state text`, `attempt smallint`, `sent_at`, `read_back_at`, `missing_reads smallint`, `next_at`, `guard jsonb`, `before jsonb`, `external_id text`, `error jsonb`, `decided_by_staff uuid`, `undo_of uuid`, `plan_id` | keep |
| 4113 | `tenant.ads_objects` | `(tenant_id, id)`; unique `(tenant_id, account_id, kind, external_id)` | `account_id`, `kind`, `external_id`, `parent_id uuid`, `marker text`, `ours boolean`, `plan_id`, `plan_key text`, `status`, `review text`, `review_reasons jsonb`, `daily_minor`, `lifetime_minor`, `end_day date`, `budget_since date`, `budget_previous_max bigint`, `paused_by text`, `data jsonb`, `seen_at` | keep |
| 4113 | `tenant.ads_budget_days` | `(tenant_id, object_id, day)` | `max_minor bigint` | keep |
| 4114 | `tenant.ads_figures` | `(tenant_id, account_id, day, level, external_id)` | `spend_minor`, `impressions bigint`, `clicks bigint`, `platform_leads numeric`, `platform_value_minor`, `read_at` | keep |
| 4114 | `tenant.ads_reads` | `(tenant_id, account_id, kind)` | `cursor jsonb`, `day date`, `lease_until`, `failures int`, `last_error text` | keep |
| 4120 | `tenant.ads_account_requests` | `(tenant_id, platform)` | `account_id`, `marker text`, `state text`, `attempt smallint`, `sent_at`, `missing_reads smallint`, `advertiser jsonb` (legal name, address, website, trade), `error jsonb` | keep |
| 4120 | `platform.ads_tasks` | `(id)` | `tenant_id`, `platform`, `for text` (`staff`, `tenant`), `code text`, `params jsonb` (ids and codes only), `state text`, `done_by uuid`; unique open `(tenant_id, platform, code)` | `RESTORE_OUTSIDE`, not restored |
| 4130 | `platform.ads_defaults` | `(key)` | `value jsonb`, `version int`, `set_by uuid` (default policies, platform order) | no tenant |
| 4130 | `tenant.ads_policies` | `(tenant_id, key)` | `rule jsonb`, `enabled boolean`, `version int`, `set_by uuid` (overrides) | keep |
| 4130 | `tenant.ads_decisions` | `(tenant_id, id)`; unique `(tenant_id, account_id, day, policy_key, subject_id)` | `policy_version int`, `inputs jsonb`, `outcome text`, `change_id uuid`; insert only | keep |
| 4140 | `tenant.ads_briefs` | `(tenant_id, id)` | `brief jsonb`, `status text`, `plan_id`, `error text` | keep |
| 4150 | `tenant.ads_lead_receipts` | `(tenant_id, account_id, external_lead_id)` | `form_id`, `platform_at`, `state text`, `fields_box jsonb` (sealed; emptied once the record exists, or after 60 days), `type_id`, `record_id`, `error text` | keep |
| 4150 | `tenant.ads_origins` | `(tenant_id, type_id, record_id)` | `platform`, `account_id`, `campaign_id`, `ad_group_id`, `ad_id`, `click_ids jsonb`, `utm jsonb`, `landed_at`, `consent text` (`granted`, `denied`, `unknown`) | keep, erased with its record |
| 4160 | `tenant.ads_results` | `(tenant_id, id)`; unique `(tenant_id, event_key)` | `event_key text`, `account_id`, `type_id`, `record_id`, `kind`, `value_minor`, `currency`, `occurred_at`, `state text` (`ready`, `sending`, `sent`, `refused`, `skipped`), `error jsonb` | keep |
| 4170 | `tenant.ads_tests` | `(tenant_id, id)` | `ad_group_id`, `a_ad_id`, `b_ad_id`, `metric`, `started_day`, `state`, `verdict text`, `figures jsonb` | keep |
| 4110 | `platform.ads_platforms` | `(platform)`, with one row `all` | `stopped_at`, `stopped_by`, `reason`, `breaker_until`, `exposure_max_usd_cents bigint` (row `all`) | no tenant |

Nothing here is `restore`: all of it describes money or a platform outside the database, and
rewinding it would make the automation act on an old picture.

Indexes beyond keys: `ads_changes (tenant_id, state, next_at)` and `(tenant_id, account_id,
created_at desc)`; `ads_objects (tenant_id, account_id, parent_id)` and `(tenant_id, account_id,
marker)`; `ads_figures (tenant_id, day)`; `ads_origins (tenant_id, ad_id)`; `ads_results
(tenant_id, state)`; `ads_charges (tenant_id, state, next_at)`; `platform.ads_routes (tenant_id)`;
`platform.ads_tasks (state, for)`. Insert-only tables go to `client-role.extras.json`.

Definer functions in `platform_api` (rules: `docs/HOWTO.md`): `ads_pace_take(platform, bucket,
window_seconds, max, tenant_id, tenant_max, cost)` → wait in ms, 0 = taken; `ads_manager_get`,
`ads_manager_lease`, `ads_manager_store` (4101; return only the sealed box); `ads_route_put`,
`_find`, `_remove`; `ads_due_tenants(kind, limit)`; `ads_platform_state(platform)`;
`ads_exposure_put(tenant_id, usd_cents)` → false when the ceiling would be passed; called **before**
the claim commits, so a crash leaves it too high and never too low; the nightly structure read sets
it right. `ads_task_put`, `ads_task_done`; `ads_fee_of(plan_key)`; `ads_default(key)`.

Kept: figures, changes and origins 25 months; reads and briefs 90 days; ledger and charges as long
as the billing data. Deleting a tenant first stops, pauses, settles and refunds (a hook in the
lifecycle code, TADY), then removes all.

## 8. Server and API

### 8.1 Tenant procedures (all of them)

Module `packages/server/src/procedures/advertising/` and `packages/api-contract/src/advertising/`
(TADS makes both, with `core.ts`; later tracks add a file and one line). Scope `tenant`, grant
`config.edit.workflows`. **admin**: the handler also checks `tenantAdmins(tenantId)`, because it
commits money. No new grant.

| Procedure | Feature | Effect | Input → output |
| --- | --- | --- | --- |
| `advertising.budget.get` | `advertising.core` | read | `{}` → `{ budget: { amountMinor, currency } \| null, feeMinor, feePercent, funds: { leftMinor, nextChargeOn, nextChargeMinor } \| null, ceilingMinor }` |
| `advertising.budget.set` | core | spend, admin | `{ amountMinor, currency }` → `{ ok: true, chargeMinor, paymentUrl: string \| null }` or an error `ceiling`, `below_minimum`, `fee_not_set`, `currency` |
| `advertising.start` | core | spend, admin | `{ termsVersion, only?: AdsPlatform }` → `{ state, paymentUrl: string \| null }` |
| `advertising.stop` | core | change | `{ refundNow?: boolean }` → `{ state, pausing: number }` |
| `advertising.status` | core | read | `{}` → `{ state, platforms: { platform, state: 'running' \| 'preparing' \| 'waiting_for_you' \| 'not_used' \| 'paused' }[], needs: { code, platform }[], pausedBecause: string \| null }` |
| `advertising.results` | core | read | `{ from, to, by: 'platform' \| 'day' \| 'ad' }` (≤ 400 days) → `{ rows: ReportRow[], figuresThrough, leadsFrom: 'crm' \| 'platform' }` |
| `advertising.accounts.connect` | core | change, admin | `{ connectionId, externalId, parentExternalId: string \| null }` → `{ accountId }`; the connection was made with the existing `connections.*` |
| `advertising.accounts.discover` | core | read | `{ connectionId }` → `{ accounts: { externalId, parentExternalId, name, currency, timeZone, usable, inUse }[], identities: { id, name }[] }` |
| `advertising.accounts.identity` | core | change, admin | `{ platform, connectionId, identityId }` → `{ ok }`: the tenant's Page for a managed account |
| `advertising.accounts.disconnect` | core | change | `{ accountId }` → `{ pausing: number }` |
| `advertising.leads.origin` | `advertising.leads` | read | `{ typeId, recordId }` → origin or null, only after the record store let the caller read that record |

`ReportRow { key, label, spendMinor, feeMinor, currency, impressions, clicks, leads, customers,
costPerLeadMinor, costPerCustomerMinor }`. Never added across currencies without a frozen rate.
Spending is shown exactly as the platform charged it.

Public API (TADV, `publicApi`, own file, because such a procedure may have no grant):
`advertising.public.report`, read only, feature `advertising.public`.

### 8.2 Staff procedures (the four staff packages only)

Contract `packages/api-contract-admin/src/advertising/`, handlers
`packages/server-admin/src/procedures/advertising/`, each a thin call of an engine function of
`@erp/server` on `getTenantDb(tenantId)` with the staff actor, as `tenant-config.ts` does. Every
change leaves the tenant's audit row and the staff audit row. New staff permissions (data, by the
recipe of `docs/HOWTO.md`): `advertising.read` (also `support`), `advertising.manage`,
`advertising.money`.

| Procedures `admin.advertising.*` | Permission | Track |
| --- | --- | --- |
| `tenant.get`; `tenant.setMode { tenantId, accountId?, mode }`; `tenant.stop`, `tenant.start` | read; manage | TADS |
| `limits.set { tenantId, accountId, amountMinor }` (never above the budget); `limits.setCeiling` | money | TADS |
| `plans.list`, `.get`, `.save { tenantId, planId?, plan }`, `.preview`, `.launch`, `.end` | read; manage | TADS |
| `changes.list { tenantId?, platform?, state?, cursor }`, `.decide { ids, decision }`, `.undo` | read; manage | TADS, across tenants TADO |
| `managers.list`, `.setCredential { platform, externalId, billingId, refreshToken }` (write only), `.check` | read; money | TADH |
| `fees.list`, `.setPlan { planKey, feeBp }`, `.setTenant { tenantId, feeBp \| null }`; `funds.get`, `.list`, `.adjust { tenantId, mediaMinor, reason }`, `.refund` | read; money | TADY |
| `accounts.list`, `.request`, `.enter { tenantId, platform, externalId }` (made by hand), `.close`; `tasks.list`, `.done` | read; manage | TADM |
| `policies.get`, `.setDefault`, `.setTenant`, `.preview`; `platforms.setOrder` | read; manage | TADP |
| `planner.run { tenantId }`, `.get`; `brief.save` | read; manage | TADA |
| `leads.list` (states, no values), `.retry`, `.setBinding`; `results.list`, `.setBinding`; `tests.list`, `.start`, `.stop` | read; manage | TADI, TADC, TADX |
| `overview`, `platforms.list`, `platforms.stop`, `platforms.start`, `exposure.set` | read; manage; money | TADO |

`accounts.enter` checks with the platform that the account is under our manager and `account_in_use`.
Staff see no lead's name, address or message.

### 8.3 Feature keys (all start off; needs `connectors.core`, `connectors.oauth`)

TADH: `advertising.core`, `advertising.google`, `.meta`, `.microsoft`, `.tiktok`, `.linkedin`. TADY:
`advertising.funds`. TADW: `advertising.text`. TADM: `advertising.managed`. Later: `.policies`,
`.planner`, `.leads`, `.results`, `.tests`, `.workflows`, `.public`. Staff procedures carry
`admin.core`, as all do.

### 8.4 Jobs (drained once a minute, 12 s; one run ≤ 20 s, in slices of 4 s)

| Job | Queue | Started by | Does |
| --- | --- | --- | --- |
| `advertising.pause` | interactive | stop, watchdog | Safety pauses, first |
| `advertising.apply` | automation | plan, policy, itself | Claims and sends one tenant's `ready` changes; reads back `unknown` ones |
| `advertising.watch` | automation | sweep every 60 s of `next_watch_at` | 4.6 |
| `advertising.end-days` | automation | daily, and when funds arrive | 4.5 |
| `advertising.read-structure` | bulk | every 6 h; before a raise | Mirror |
| `advertising.read-figures` | bulk | sweep every 15 min | From 03:00 account time: yesterday, the last 3 days again, once a week the last 28; one job per tenant, its accounts in parallel |
| `advertising.accounts` | automation | start, retry | TADM: creates accounts |
| `advertising.funds` | automation | sweep every 15 min | TADY: charges, renewals, refunds, booking of settled spending |
| `advertising.plan` | automation | start, new platform, monthly | TADA |
| `advertising.decide` | automation | once a day after figures | TADP |
| `advertising.read-leads` | automation | sweep every 5 min | TADI |
| `advertising.lead` | automation | receipt | TADI |
| `advertising.send-results` | automation | sweep every 15 min | TADC |
| `advertising.decide-tests` | automation | after figures | TADX |

Scale: 1,000 tenants, one figures job each between 03:00 and 08:00, is about 3 a minute. With the
watchdog the cron carries an estimated 500 tenants; above that the worker app must run (line in
8.6). KAD11 measures both.

Domain events (ids and codes only): `advertising.started`, `.stopped`, `.change.applied`,
`.limit.near`, `.funds.received`, `.funds.failed`, `.lead.received`, `.test.decided`.
Notifications to `tenantAdmins`: payment failed, something needed from you, stopped and why,
monthly summary. To staff: tasks and alarms.

### 8.5 Transport and sign-in (TADH)

`sendWire` (14.3) is the only function that calls a platform. **Connected**: `readConnection`,
`openSecrets` for `boxOwner` of that row, `refreshConnection` when the token ends within 5 minutes
or once after a `401`. **Managed**: the platform's row of `ads_managers`, refreshed under its lease.
Both: read the account row, compare `accountOf`, take a pacing slot, call `egress().request` with
the binding's `hosts`, clean secrets from the answer with `redactSecrets`. It returns status, headers
and bytes, and writes no row per call; callers write one summary per run and the journal.

Manager credentials are sealed with `sealSecrets('platform', 'ads_manager:<platform>', …)`. Staff put
the refresh token in through `managers.setCredential`; `node tools/ads/manager-sign-in.mjs
<platform>` runs the sign-in on the staff member's own machine and calls that procedure, so nobody
copies a token by hand. No procedure ever gives one back.

Environment variables (missing: that platform is `not_available`; the app always starts):
`OAUTH_GOOGLE_ADS_ID`, `_SECRET`; `OAUTH_META_ADS_ID`, `_SECRET`, `ADS_META_CONFIG_ID`;
`OAUTH_MICROSOFT_ADS_ID`, `_SECRET`, `ADS_MICROSOFT_DEVELOPER_TOKEN`; `OAUTH_TIKTOK_ADS_ID`,
`_SECRET`; `OAUTH_LINKEDIN_ADS_ID`, `_SECRET`. Connector keys: `google_ads`, `meta_ads`,
`microsoft_ads`, `tiktok_ads`, `linkedin_ads`.

`packages/server/src/connectors/oauth/dialects.ts` maps a connector key to what its sign-in does
differently; no entry means today's behaviour, byte for byte:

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

`readOAuthQuery` accepts exactly one of `code` and `auth_code`; `finishOAuthFlow` refuses the name
that is not the dialect's. The state check, the two hops, the session binding and one-time use do
not change. A TikTok token has no end: `expiresAt: null` is already a legal answer.

**The gate.** `EgressPolicy` gets `maxRequestBytes?: number` (default 262,144, at most 6,291,456).
Only `sendWire` sets it, only for media, because Google and Microsoft take images only inside the
request. The fake gate follows. Every existing caller keeps today's limit.

**Pacing** (requests a second for our whole app; one tenant at most a fifth): TikTok 8 (creating ads
4), Google 8, Microsoft 5, LinkedIn 5, Meta 20 (its limits are per account; one edit per object in
30 seconds; `X-Business-Use-Case-Usage` above 80 % slows that account). A `rate` error stops that
platform and account for `retryAfterMs`, else 60 s, doubling to 30 min.

### 8.6 Stand-ins, and lines for `docs/HUMAN_TODO.md`

Until a platform approves the company its feature stays off and all tests use the simulated platform
and fixtures. **Builders can now read the vendors' pages from this environment, and must, before
writing a request shape** (WebFetch or `curl`): developers.google.com, support.google.com,
learn.microsoft.com, developers.facebook.com, business-api.tiktok.com, ads.tiktok.com,
advertising.amazon.com, docs.stripe.com. Two hints: a TikTok API page is empty without a browser,
but `https://business-api.tiktok.com/gateway/api/doc/client/node/get/?doc_id=<id of the page>`
gives its text; Amazon's pages are listed in `https://d3a0d0y2hgofx6.cloudfront.net/llms.txt`. What
still cannot be confirmed is marked in `WIRE_NOTES` and gets a line. Times are estimates.

| Line (owner work, in the company's name) | Usual time |
| --- | --- |
| **Google, first:** read the whole Google Ads API policy (support.google.com/adspolicy/answer/6169371) and the third-party policy (answer 6086450), and ask Google's API compliance team **in writing**, before the Google binding is switched on, whether this module is allowed: our company runs campaigns in client accounts under its own manager account; customers set a budget and see results; some connect their own account; no customer gets access to the API. Keep the answer | 1 to 4 weeks |
| Google: one Cloud project; switch on Google Ads API, Data Manager API, Business Profile API; consent screen and verification; Basic access, Standard before 500 accounts | 2 to 6 weeks |
| **Google, managed way:** open the manager account and verify it as an agency; spend the first 1,000 dollars on accounts made by hand; attach our payments profile to each new account by hand (at most 15 a week, 50 active accounts at first); after one year and three months of 5,000 dollars apply for **monthly invoicing**, which brings the hard limit. Ask whether we count as a "media agency", which would shut us out of consolidated billing | first 1,000 dollars: weeks; invoicing: a year or more |
| **Meta:** business app, Business Verification, Tech Provider, App Review (`ads_management`, `ads_read`, `business_management`, `leads_retrieval`, `pages_show_list`, `pages_manage_ads`, `pages_manage_metadata`), full access tier; Login for Business configuration | 2 to 8 weeks |
| **Meta, managed way:** take every chance to get a Meta representative and ask for the **2-Tier Business Manager** solution and a **credit line**. Until then: 5 accounts by API, more by hand, our card added by hand to each | open; Meta decides |
| **Meta's data rule (A21), before the Meta binding is switched on:** have Meta or a lawyer confirm in writing: (1) each platform's figures steer only that platform; (2) money is moved between platforms only by what we allotted and by sales in the customer's CRM; (3) spending is added up for the budget and the invoice; (4) for part 44: our own figures of one customer (leads and customers in its CRM, money allotted) may help to choose how another customer's advertising is run | 1 to 4 weeks |
| **Microsoft:** app registration, developer token; ask an account manager or the partner program for the **aggregator** role; apply for invoicing when we qualify (one year, 5,000 dollars a month). Until then one card for at most 20 accounts | token: days; role: weeks, may be refused |
| **TikTok:** developer app with ads, reporting, leads, events and Business Center permissions; open a Business Center, have the company verified, get the **agency** type; a person with the finance manager right; put money in; ask for repeat protection on transfers to accounts; ask a TikTok sales representative for the approval to manage the new automatic ("Upgraded Smart+") campaigns through the interface, without which nothing can be launched there | 1 to 3 weeks |
| **LinkedIn:** app tied to the company page; Advertising API at the **Standard** level (Development cannot create accounts), Lead Sync, Conversions; refresh tokens; a payment method added by hand in Campaign Manager to each account; a person of ours who gets the role on customers' Pages | 2 to 8 weeks per product |
| **Set the fee** (percentage per plan) and the ceiling for the sum of all managed spending; without both nothing starts | 10 minutes |
| Have the **terms** checked by a lawyer: we advertise in the customer's name, prepayment, carry-over, refund with fee, our right to refuse, what happens to accounts when a customer leaves (A24), the agreement to later card charges, written proof that the customer ordered the advertising, our right to accept the platforms' terms for it. Accountant: do we resell or pay on the customer's behalf; tax on the advertising and on the fee, and the Stripe tax code of each line; tax the platforms charge us on top; prepaid and never claimed money | 1 to 3 weeks |
| Keep money ready: Stripe pays out some days after the charge, a card refund fails if our Stripe balance stays too low for 45 days, Stripe keeps its own fee on refunds, a disputed payment is our loss, and with invoicing a credit line of about twice the monthly spending is needed | ongoing |
| Put Google's notice on working with third parties on the website, easy to see (A22) | 10 minutes |
| Run each platform's live check once: `node tools/ads/live-<platform>.mjs`. It creates a paused campaign, reads it back, removes it, and spends nothing | 30 min each |
| Run the worker app before about 500 tenants use advertising | with hosting |

## 9. Tests and measurements

| KPI | Measures | Target | Owner | Command |
| --- | --- | --- | --- | --- |
| KAD1 | Months over a budget or account limit, **and moments with managed spending above money received**, in generated histories: changes, retries, crashes at every point, our system dead for days, payments failing, refunds, month ends, daylight saving, currencies, late figures | 0 in 100,000 histories | TADK | `node tools/kpi/ads-kernel.mjs` |
| KAD2 | The same with the real pipeline, database and killed jobs | 0 in 1,000 | TADS | `node tools/kpi/ads-server.mjs --only KAD2` |
| KAD3 | Campaigns, ad groups, ads created twice; changes applied twice or lost | 0 in 1,000 killed runs | TADS | `… --only KAD3` |
| KAD4 | Leads lost or duplicated, with repeats and kills | 0 of 10,000 | TADI | `node tools/kpi/ads-leads.mjs --only KAD4` |
| KAD5 | Results sent twice or lost | 0 of 10,000 | TADC | `node tools/kpi/ads-results.mjs` |
| KAD6 | Same figures and rules, different decisions | 0 of 10,000 | TADP (signals: TADN) | `node tools/kpi/ads-policies.mjs` |
| KAD7 | Businesses that get a complete valid plan with no person, from the knowledge base alone | ≥ 19 of 20 | TADA | `node tools/kpi/ads-planner.mjs --only KAD7` |
| KAD8 | Rule-breaking or limit-breaking plans that reach the simulated platform (200 fed in) | 0 | TADA | `… --only KAD8` |
| KAD9 | Texts inside the length limits after the loop; passing all rules at the first try; failing texts sent | 100 %; ≥ 95 %; 0 | TADW | `node tools/kpi/ads-text.mjs` |
| KAD10 | From the platform's event to the CRM: notified; polled | ≤ 5 min; ≤ 15 min | TADI | `node tools/kpi/ads-leads.mjs --only KAD10` |
| KAD11 | Accounts whose yesterday is in by 08:00 local: 1,000 tenants × 5, zones worldwide, cron and worker | 100 % with the worker; the cron's largest number recorded | TADS | `node tools/kpi/ads-server.mjs --only KAD11` |
| KAD12 | p95 of `records.list` and the home page while those accounts sync, against none | ≤ 1.05 × | TADS | `… --only KAD12` |
| KAD13 | Leaks: K1, K2, job isolation, another tenant's token or account | 0 | every server track | `pnpm verify` |
| KAD14 | Per wire: operations with a build, an answer and an error fixture, each naming page and date | 100 % | each wire | `pnpm test packages/ads-wire-<platform>` |
| KAD15 | Tenants charged twice for one period, or credited without a paid invoice, with repeated and reordered webhooks and kills | 0 of 10,000 | TADY | `node tools/kpi/ads-funds.mjs --only KAD15` |
| KAD16 | Ledger against Stripe's stand-in after generated histories: difference | 0 minor units | TADY | `… --only KAD16` |
| KAD17 | Accounts created twice, or one account for two tenants | 0 of 1,000 killed runs | TADM | `node tools/kpi/ads-managed.mjs` |

Seeds are fixed and printed; a failing history is kept as a named case. Property tests use
`fast-check`. In `pnpm verify` the AI tasks use the repository's model stand-in; the real run is
`pnpm ai:eval --task ads.text` and `ads.plan`.

**The simulated platform** (`@erp/ads/simulate`) is the adversary: it spends as much as the rule
allows as early as it can, delivers figures as late as `figureDelayMinutes` says, loses answers after
applying, lets lists lag, and applies changes at the end of the effect time.

Step gates: the track's own checks and `node tools/verify.mjs --only typecheck`, `lint`, `check`
(chain C's difference 8); one full `pnpm verify` at the end. Each plan's "Deploy:" line says:
"nothing new runs until a feature key is on and the platform's variables are set".

## 10. Isolation, sign-in, permissions; other parts

### 10.1 Attack cases and what the independent reviewer examines

K1 (`packages/server/test/isolation-inputs/advertising-<track>.ts`): every procedure with another
tenant's connection, account, plan, change, receipt and record id answers "not found".
`isolation-jobs/advertising-<track>.ts`: every job of 8.4 with tenant A and an id of tenant B does
nothing. K2: each procedure without the grant, and the admin ones as a non-admin. Staff matrix: each
staff procedure without its permission.

| Track | The reviewer examines |
| --- | --- |
| TADH | **The managed door**: that no input chooses the platform's account id, that `accountOf` catches a swapped id on every platform, what happens for requests that name only an object id; sign-in state, session and one-time rules unchanged; `auth_code` for no other connector; no token in an error, log or answer; hosts from code only; the larger body out of reach of connectors |
| TADK | The proof: the reviewer writes own histories without seeing the builder's generator |
| TADS | Lock order, the claim, that nothing sends outside `applyChange`; routes cannot be taken over; admin checks; object ids sent always come from rows of that account |
| TADY | Money only on `invoice.paid`; tenant found from the Stripe customer, never from metadata alone; repeats; that subscription code is untouched; refunds never above receipts |
| TADM | One tenant per account; a hand-entered account; Page access of another tenant |
| TADI | The open route; sealed fields; the lead is written as the bound role; origin only after the record check |
| TADC | Consent; nothing beyond hashed identifiers and click ids leaves |
| TADA, TADW | Website text and CRM data as untrusted input; no tool that writes |
| TADO and all staff procedures | Staff code in staff packages only; permissions; no lead values |
| TADV | No way to spend or name a platform operation |

**Requests that name only an object** (Meta's `/<campaign id>`): `accountOf` returns null, and
`sendWire` demands `objectIds`, which it looks up in `ads_objects` of that tenant and account. A
create or an unknown object without an account in the request is a bug and is refused.

**Notifications from platforms** (TADI): `POST /api/advertising/hooks/:platform`, listed in
`OPEN_ROUTE_LIMITS`. Size limit; signature over the raw bytes (`leadHook.verify`); then the page,
account or form id is looked up in `ads_routes`; no row: `200` and nothing stored. The lead itself is
never believed from the body: the job fetches it with that account's own access. For Google, whose
notification carries a key per form, the key's hash is compared in constant time and the leads are
read by polling. No tenant id is in any address.

**Writing leads** uses `principalOf(db, { kind: 'role', roleId: settings.run_role_id, … })`, not
`systemPolicy()`, whose importers are frozen. `start` sets the role to the template's lead-handling
role; without one, leads wait as receipts and staff get a task.

### 10.2 Frozen contracts changed

`EgressPolicy.maxRequestBytes` (TADH). Lists that grow: tenant tables, client-role grants, feature
keys, procedures, staff permissions. Recorded in `docs/DECISIONS.md`, reviewed independently. No
builder grant, no system importer, no change to the machinery of K1 and K2.

### 10.3 What people notice

Nothing until staff switch the keys on. Then the procedures and notifications exist; no page changes.

### 10.4 Leads and results in the CRM

`templates/crm/ads/leads.json` binds by keys: type `lead`; `name`, `email`, `phone`, optional
`source`, `owner`, `status`. `templates/crm/ads/results.json`: type `deal`, field `stage`, option
`won`, value field `amount`; how a deal finds its lead: a reference field, or the same contact
e-mail. In `main` a lead has no source field and a deal no lead field; both rules are optional and
the origin lives in `ads_origins`, so no template object changes. TINB4 and part 39 each plan a
`status` on `lead`; this part adds none and binds to it when it exists.

For a lead from the tenant's website, whoever makes the record calls `recordOrigin(tx, { typeId,
recordId, landingUrl, consent })` (TADI). Until a channel's own track does so, only lead forms have
origins. The receipt is unique by the platform's lead id. The same person with two forms gives two
receipts and one record when the bound type has an indexed e-mail or phone already there; only empty
fields are filled.

A result is sent only when consent is not `denied`, and for a person in the European Economic Area,
the United Kingdom or Switzerland only when it is `granted`. An unknown country counts as the
account's country. Skipped results say why.

### 10.5 Part 39 (lead finding, pull request 50, not in `main`)

Neither needs the other. They meet when the other's function exists at start:

1. **Results.** TADX also calls `recordOutcome` with `channel: 'advertising'`, `sourceKey:
   <event_key>`, `lead: { recordTypeId, recordId }` and its kinds (`replied`, `meeting`,
   `proposal`, `won`, `lost`).
2. **Words.** The verdicts `insufficient_data`, `a_better`, `b_better`, `no_difference`,
   `inconclusive`, and "no cap means no spending".
3. **Money.** Its ledger counts what finding leads costs; ours, what advertising costs. A report may
   show both beside each other and never adds them.

### 10.6 Others may rely on

`sendWire` (inside this part), `OAUTH_DIALECTS`, `recordOrigin`, the events of 8.4,
`advertising.results`, `EgressPolicy.maxRequestBytes`. Everything else is private.

## 11. Corrections

1. **`docs/REQUIREMENTS.md` section 16 and C11 to C13 are overtaken** by the owner's answers of 21
   December 2026: our company pays the platforms for managed accounts; prepaid through Stripe;
   percentage of the budget on top; fully automatic, also the first launch; steered only from the
   admin platform; the tenant sets a budget and starts. This design follows the answers. The chain
   session must change those texts, and section 1, 5 and 9 of `NOTES.md` where they say otherwise.
2. **"The connector files wait; gaps belong to TADS."** They need not wait: an own transport closes
   every gap without touching `registry.ts` or `call.ts`, and no unmerged branch changes
   `connectors/oauth/`. So TADH starts today and takes the riskiest review out of TADS.
3. The inventory says TINT changes `registry.ts`. It does not; TINB2 does. TINT changes `call.ts`.
4. **No Google developer token** (A13), and **no Meta token exchange** (A14).
5. **Wire answers are bytes**, not "JSON or text": Microsoft's report is a zip file.
6. Bindings are small, because wire inputs are common (A4). TADI does not wait for them.
7. "Where a platform has a hard limit the plan sets it too": in managed accounts yes, in connected
   ones no (4.8).
8. "0 times exceeded" holds under the platforms' published rules; 4.10 says what remains.
9. The vendors' own pages differ on daily overspending for Meta and LinkedIn, and the research said
   20 % for TikTok where its page says 25 %. The highest is used.
10. The gate's body limit would have stopped image uploads to Google above about 190 KB; TADH adds
    one opt-in member.
11. `no-crm-code` reads code files, not JSON. A wire keeps vendor words such as LinkedIn's `COMPANY`
    in `packages/ads-wire-<platform>/src/vendor/words.json` and imports them. Vendor vocabulary is
    data, not our object names; the check is not changed.
12. **Meta's limit of 5 accounts by API** and **Google's 1,000-dollar rule** mean the first managed
    customers need staff work. The task list (TADM) is therefore part of the core and no extra.

13. **At Google and Microsoft the platform's hard limit arrives only with monthly invoicing**, after
    a year and thousands of dollars a month. 4.8 no longer counts on it.
14. The first text of section 3.1 let every new customer start on Microsoft. That holds only with the
    aggregator role; Google and TikTok come first.

**Notes for tracks: what section 14 does not hold.** Section 14 stays as it is, because several tracks
copy it. What the managed research adds goes into **separate files** beside `wire.ts`, written after
the wire track is merged, by the track named. Each exports its own operations in the shape
`WireOperation`, never through `AdsWire`, so no copy changes:

| File | Operations | Track |
| --- | --- | --- |
| `packages/ads-wire-google/src/billing.ts` | Link an account to our payments account (`BillingSetup`); only with invoicing | TADG2 |
| `packages/ads-wire-meta/src/two-tier.ts` | Create a child business, share the credit line, create the account in the child with its funding, change a child's credit. The first uses the **customer's** token, so it goes through its connection | TADF2, only when Meta grants the route |
| `packages/ads-wire-meta/src/instagram.ts` | Page-backed Instagram account | TADF2 |
| `packages/ads-wire-microsoft/src/insertion-order.ts` | Add, read and end an insertion order with its cap | TADB2, only with invoicing |
| `packages/ads-wire-tiktok/src/identity.ts` | Create a name-and-picture identity | TADT2, first step |
| `packages/ads-wire-linkedin/src/group-budget.ts` | Set `totalBudget` of a campaign group | TADL2 |

How to read what section 14 has, without changing it:

- `CreateAccountInput.advertiser.trade` carries the **platform's own** industry value (TikTok's
  `industry_id`, Microsoft's industry); TADM keeps the table from our trades to it. The wire passes
  it on. `advertiser`'s address is the one to send; whose it is, TADM decides (A23).
- `manager.createAccount` at **Meta** is route A. `end_advertiser` must be a Business id and cannot
  be changed once set. So the wire sends Meta's value for "not known" (from memory `UNFOUND`; the
  builder confirms it on Meta's page), never the Page in `identityId`. The vendor's code 3979 (limit
  reached) is class `quota`; 3980 (an account in bad standing blocks new ones) is class
  `permission`, and TADM alarms staff on it.
- At **TikTok** a new account may still be in review or rejected: `WireAccount.usable` is false until
  it is approved. `promotion_link` is `advertiser.websiteUrl` (agency type).
- `billingId` is null wherever billing is attached by hand; the wire then leaves the field out and
  `WireAccount.payable` tells whether the account can pay. TADM waits for it.
- `Capability.managed.hardLimit` is what the platform **can** have. Google's `cap` is used only once
  staff have marked invoicing as granted. Microsoft stays null in the table; TADB2 may raise it.
- `earlier` of `AdsTextInput` holds texts of the same platform only (A21).
- Managed accounts have the Business Center's currency at TikTok: a tenant with funds in another
  currency does not get TikTok in the managed way.

**Still open, and what was chosen.** Smart+ with a custom identity: test first, TikTok waits.
Meta's data rule: A21, moving between platforms off until cleared. Tax that platforms add to our
invoices: our cost until the accountant answers; it never lowers a customer's funds by itself. The
fee on unspent money is refunded too, though Stripe keeps its own fee. The budget ceiling is 5,000
dollars; unspent money is refunded after 30 days. Each is one setting or one line to change.

**Found by the spec writers on the vendors' own pages (21 December 2026).** The detail is in each
track's spec and in `autobuild/specs/part-41/NOTES.md` section 8, which the writers of the later
specs read.

13. **TikTok needs the tenant's TikTok account.** Accounts made since 15 January 2026 cannot use a
    name-and-picture identity where TikTok itself is a placement. 3.1, A25 and the capability table
    of 14.4 are corrected: `needsIdentity` is yes for TikTok. Managing the new automatic campaigns
    through the interface also needs an approval through a TikTok sales representative (owner line).
    Picture-only ads are refused: every TikTok ad needs a video and a cover image.
14. **One contract file.** The formatter changes the two blocks of 14.1 and 14.2, so "byte for byte
    with the design" cannot hold. `autobuild/specs/part-41/wire.ts.txt` is the two blocks, one empty
    line between them, formatted once (SHA-256
    `c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3`). Every wire package's
    `src/wire.ts` and TADS's copy are that file byte for byte, and the tests compare with it.
15. **Meta's image upload takes bytes**, not a link (video goes by link). Its lead-form operations
    need the Page's token: the wire exports `PAGE_TOKEN_OPERATIONS`, and TADH and TADF2 supply it.
    One ad carries one headline, one text and one image or video: one ad per variant.
16. **Microsoft takes a campaign's places in a second request**; without it a campaign advertises
    worldwide. `applyChange` and `AdsBinding` need a place for follow-up requests (TADS, TADB2), and
    no Microsoft campaign goes active before its places are read back.
17. **A change is not always one request.** Meta and TikTok set an end day per ad set or ad group,
    one per call; the bindings loop. TADS plans for several requests per change.
18. **LinkedIn:** the version pinned is `202611` (ends 16 November 2027; the first with hashed
    phone numbers), not `202610`. `maxResults` is 250: 5,000 do not fit the gate's body limit.
    LinkedIn has no manager account: for `manager.*` the account id is our signed-in member's id,
    so `managerOf('linkedin').externalId` holds it (TADH, TADM). A campaign group is created
    `DRAFT` and read as paused. Leads are polled; no operation subscribes to notifications.
19. **Google:** version `v26` and Data Manager `v1`; `maxResults` is 300. Campaign ids are opaque
    (`<campaign>~<budget>~<kind>`), because a budget change needs Google's budget id. A Performance
    Max asset group and its ad are one request. Local Services inside Performance Max is pay per
    lead, which 4.2 forbids, so it is refused and section 3's "inside Performance Max" does not
    hold today. `setAccountCap` and `closeAccount` refuse; the cap works through invoicing only.
    A page of figures can reach 8 MiB, not 1 MiB.
20. **The money rules of 4.2, 4.3 and 4.6 let limits be passed, and the kernel's spec wins where
    they differ** (`autobuild/specs/TADK/SPEC.md`, Q41.110 to Q41.125 and "Decisions taken by
    default" 1 to 6). The spec's writer ran a day-by-day model of one item against a greedy
    platform: with this design's text 34 to 44 % of histories passed the worst case at Google,
    Microsoft, Amazon and LinkedIn; with the spec's rules none did. What changes: a **lowered**
    budget at Google or Microsoft starts the month's allowance anew, so it is judged like a raise
    when the worst case grows (a pause always passes); `since` follows budget changes only, never
    status changes; LinkedIn has no weekly limit once a campaign has an end day, so it counts
    twice its budget every day and its daily budgets are about half of the others'; Amazon after
    a budget change has the day rule only; a pause works after `effectMinutes` (up to 60), not 30;
    the funds share that sets the watchdog's interval is this month's. Three exports are added to
    14.5 without changing a shape: `itemAfter`, `largestBudget`, `planVersionProblems`. The model
    was a sketch of one item; KAD1 is the proof.
21. **A change of contract 14.5, decided by the chain session on 22 December 2026** (asked by
    TADK before its step 9): `GuardItem.since` gains the optional member `endDayMoved?: true`,
    "the end day was moved and the budget was not changed". Nothing was built on the old shape.
    The reason, read by TADK's second step and its independent review on the vendors' pages:
    **Google starts the month's allowance anew when an end day is moved**, nearer or later
    (support.google.com/google-ads/answer/10487143); **Meta and TikTok start the rest of the week
    anew at a budget change**, and Meta allows 7.25 times the budget in a week with an end day.
    In a model the earlier rules were passed in 11,157 (Meta) and 6,452 (TikTok) of 20,000
    histories, the corrected ones in none. Sections 4.2 and 4.6 are overtaken by the kernel's spec
    here too (point 20). What follows for the server (TADS, TADP): Google's budgets are planned
    below `largestDaily` (about 89 % when the month's spending was even, about 62 % after early spending; the kernel exports `largestMovableDaily({ ..., moveBy })`, the largest budget whose end day can still be moved up to that day of the month whatever was spent before, and the server plans with it), because the routine move of the end day
    of 4.5 is otherwise refused; end days are moved as rarely as possible, best on the 1st of the
    month; and `since` is written only with the kernel's `itemAfter`.
    At Google the guard can also refuse a **nearer** end day of a new plan version, because the
    move starts the month anew: the server then pauses the campaign on the plan's last day.
22. **A second change of the kernel's contract, decided by the chain session on 22 December 2026**
    (asked by TADK at its step 7): `LiveObject` gains `platform: AdsPlatform`. Without it, a plan
    version that drops the last campaign of an account leaves `planChanges` unable to plan the
    pause (it could only answer `account_unknown`), and the campaign would spend until its end
    day unless the caller remembered to pause it. With it the kernel plans the pause itself. The
    server (TADS) fills the member from the account's row when it builds the live state. The type
    is not part of the wires' contract file, so no wire changes.

## 12. Screens for later

**Changed 25 December 2026.** This section was written under the rule that no screen is built. Since the owner's words of 22 and 23 December (`docs/REQUIREMENTS.md` section 23, builder rule 16) the screens are built now, by five tracks of their own that are the one home of every advertising screen: TADU1 (the customer's), TADU2 (the staff's), TADU3 (the customer's, second part), TADU4 (staff: rules and planner) and TADU5 (staff: leads, results, tests); their specs are `autobuild/specs/TADU1` to `TADU5`. No track writes a row to `autobuild/UI_DEFERRED.md`; the server tracks build no screen and keep the procedures below complete for one. The table is the starting list; the specs name the procedures exactly.

| Screen | Must do | Procedures |
| --- | --- | --- |
| **Tenant: Advertise** | One amount, what it costs with fee and tax, the terms, one button; "only on Facebook" as a small choice; stop | `budget.get`, `.set`, `start`, `stop` |
| **Tenant: Results** | Spending, fee, leads, customers, cost of each; where it runs; why it is paused; how fresh | `status`, `results` |
| **Tenant: We need something** | One thing at a time: give access to your Page; pay; or connect an account you have | `status`, `accounts.*`, `connections.*` |
| Staff: Overview | All tenants: state, budget, funds, spending, exposure, alarms; stop one, a platform, all | `overview`, `platforms.*`, `exposure.set`, `tenant.*` |
| Staff: One tenant | Accounts, limits, modes, plan as text and as difference, texts as they look, launch, end | `tenant.get`, `plans.*`, `limits.*`, `planner.run`, `brief.save` |
| Staff: Changes | Over all tenants, with reason, figures, guard's sums; approve, reject, undo | `changes.*` |
| Staff: Rules | Defaults and overrides, what they would have done; order of platforms | `policies.*`, `platforms.setOrder` |
| Staff: Tasks | Accounts to make, billing to attach, verifications | `tasks.*`, `accounts.*` |
| Staff: Manager accounts | Health, credential set or not, quota, version ends | `managers.*`, `platforms.list` |
| Staff: Money | Fees, ledger, charges, refunds, comparison with platform invoices | `fees.*`, `funds.*` |
| Staff: Leads, results, tests | States, retry, the bindings | `leads.*`, `results.*`, `tests.*` |

## 13. Nothing twice, nothing rewritten, nobody disturbed

### 13.1 What the codebase has, and this part does not write

| Need | Use |
| --- | --- |
| Outgoing calls | `@erp/egress`, adapter `egress()` |
| Sign-in, sealed tokens, refresh under a lease | `connectors/oauth/**`, `connectors/store.ts`, `secret-box.ts` |
| Tenant data, audit, outbox, ids | `getTenantDb`, `commitChange`, `newId` |
| Records | the record store, `binding/by-keys.ts`, `workflows/principal.ts` |
| Jobs, events, notifications | `defineJob`, `defineSchedule`, `onEvent`, `notify`, `tenantAdmins` |
| Locked counters | the pattern of `workflows/usage.ts` |
| Money, rates, local days | `@erp/money`, `platform_api.fx_rates_on` |
| Stable JSON for hashing | `canonicalJson` of `@erp/workflow/canonical` |
| Payments, tax, webhook, stand-in | `packages/server/src/billing/**` (list in 4.11) |
| Staff procedures, permissions, audit | `adminProcedure`, `STAFF_PERMISSIONS`, the pattern of `tenant-config.ts` |
| AI | `askModel`, `AI_TASK_SETTINGS`, `pnpm ai:eval`, the AI allowance |
| What we know of the business | `@erp/knowledge` items by category, `knowledge.search`, the organisation's settings |
| Images | the file store with `signDownload` links (Meta and TikTok fetch by link) |

The owner's customer-support repository has no advertising code; nothing to port (rule 15).

### 13.2 Open-source code used

| Package | Licence | For | State |
| --- | --- | --- | --- |
| `@noble/hashes` | MIT | Keys, markers, hashed e-mail and phone, signatures | in the catalog |
| `libphonenumber-js` | MIT | Phone numbers in international form | in the catalog |
| `fflate` | MIT | Microsoft's zipped report | in the catalog |
| `zod` | MIT | Shapes of plans, policies, AI output | in the catalog |
| `stripe` | MIT | Collection | in the catalog |
| `csv-parse` 7 (`csv-parse/sync`) | MIT | Microsoft's report file | new, TADB |
| `fast-check` 5 | MIT | Property tests | new, development only: TADK adds it; TADY uses it too |
| `simple-statistics` 8 | ISC | Reference values in tests | new, development only, TADN |

**Vendor SDKs are not used**: each opens its own connections, and every call must pass the gate.
Meta's and LinkedIn's also have licences outside our list; copy nothing from them. For shapes and
names may be read: Google's protocol files (Apache-2.0), `google-ads-api` (MIT),
`@google-ads/datamanager` (Apache-2.0), `tiktok-business-api-sdk-official` (Unlicense), the
documentation pages, Amazon's published Postman files (MIT-0). A copied file goes to
`THIRD_PARTY.md`. (The Stripe SDK is used as `main` uses it.)

### 13.3 Shared files, and whose they are

Two tracks of this part never write the same file, except one added line or entry each in:

| File | Tracks of this part | Others with unmerged work there |
| --- | --- | --- |
| `tools/checks/layout.mjs` (`expected.packages`), `.dependency-cruiser.cjs` (`folders`, `allowed`), `pnpm-lock.yaml` | TADK, TADN, TADW, every wire | part 40 (TIMPK, TIMPR) |
| `.dependency-cruiser.cjs`, line `packages/server` | TADW (`ads-text`), TADS (`ads`), TADP (`ads-signals`), each binding (its wire) | part 40 |
| `pnpm-workspace.yaml` (catalog) | TADK, TADN, TADB, TADY (`fast-check`, the same line as TADK; the later merged keeps one) | part 40 |
| `packages/config/src/features.ts` | TADH, TADY, TADW, then each later track | chains A, B, C, part 39 |
| `packages/server/src/ai/tasks.ts` | TADW, TADA | T13E, T13F, part 40 |
| the list of connectors in `packages/server/src/connectors/` | TADH | TINT |
| `packages/server/src/jobs/index.ts` | TADY one line, TADS one line for `advertising/jobs.ts`; later tracks add lines in that file | TINT |
| `packages/server/src/procedures/index.ts`, `packages/api-contract/src/index.ts` | TADS, once | many |
| `packages/api-contract-admin/src/{contract,roles}.ts`, `packages/server-admin/src/procedures/index.ts` | **TADH and TADY** both start today: each adds its own router (`advertisingManagers`, `advertisingFunds`) and the permissions it uses; TADS then makes `admin.advertising` and mounts both there | part 39, chains A to C |
| `packages/server/src/billing/events.ts` | TADY: one branch and the added event names | chain B; TADY checks at its first step |
| `packages/server/src/routes/index.ts`, `middleware/route-limiter.ts` | TADI | TINB2 |
| the list of workflow triggers | TADV | T13F |
| `packages/db/src/tenant-tables.ts`, `packages/db/test/tenant-rows.ts`, `RESTORE_OUTSIDE`, `client-role.*.json` | each track with a migration | many |
| `.env.example`, `docs/HUMAN_TODO.md`, `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`, `docs/KPI_LOG.md`, `autobuild/UI_DEFERRED.md` | every track, added lines | all |

**Not edited at all:** `connectors/registry.ts`, `connectors/call.ts` (TINB2, TINT), `inbox/**`,
`routes/inbox-*.ts`, `templates/crm/objects/**` (TINB2, TINB4, part 39),
`tools/checks/no-crm-code.mjs` (TINT), T09F's import code.
**Edited by TADH alone:** `connectors/oauth/flow.ts`, `connectors/oauth/callback.ts`,
`packages/egress/src/{types,request}.ts`, `adapters/egress.ts`. No unmerged branch changed them on
21 December 2026; TADH checks again first.

Dependency rules: `packages/ads`: `[T('money'), T('workflow', { subs: ['canonical'] })]`; the other
new packages `[]`. All are free of Node built-ins; a test that reads fixture files marks itself
`// @vitest-environment node`.

## 14. Contracts

TypeScript here is normative: names, members and meanings. Every wire package holds 14.1 and 14.2
**word for word** in `src/wire.ts` (as formatted by the repository's formatter: the one file to copy
is `autobuild/specs/part-41/wire.ts.txt`, section 11 point 14) and imports no other package of this part. TADS holds the same
file in `packages/server/src/advertising/wire.ts`, and a test of TADS compares all copies byte for
byte. A track that finds a mistake here stops that step and reports it; it does not change its copy.

### 14.1 Wire types (`src/wire.ts`, first part)

```ts
export type AdsPlatform = 'google' | 'meta' | 'microsoft' | 'tiktok' | 'linkedin' | 'amazon';

/** A credential the server adds at the gate. Written in a URL path, query or header as {{secret:<name>}}. */
export type WireSecretName = 'oauthAccessToken' | 'developerToken' | 'clientId' | 'appSecretProof';

/** The members of the gate's EgressRequest, with the secrets by name only. */
export interface WireRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Absolute https URL on one of the package's `hosts`. */
  url: string;
  headers: Readonly<Record<string, string>>;
  /** At most 262 144 bytes, or `maxRequestBytes`. */
  body?: string | Uint8Array;
  /** Exactly the placeholders used in url and headers. */
  secrets: readonly WireSecretName[];
  /** Only `uploadImage` sets it. At most 6 291 456. */
  maxRequestBytes?: number;
  /** Default 1 048 576, at most 8 388 608. */
  maxResponseBytes?: number;
}

export interface WireResponse {
  status: number;
  /** Lower-case names. */
  headers: Readonly<Record<string, string>>;
  body: Uint8Array;
}

export type WireErrorClass =
  | 'auth' // the token is not valid: sign in again
  | 'permission' // signed in, but not allowed here (also: our app lacks access)
  | 'rate' // too many calls: wait and repeat
  | 'quota' // the day's or account's quota is used up
  | 'policy' // the platform's advertising rules
  | 'billing' // no way to pay, or the account is held for payment
  | 'invalid' // our input is wrong
  | 'notFound'
  | 'conflict' // it exists already, or changed meanwhile
  | 'transient' // the platform's fault: may work later
  | 'unknown';

export interface WireError {
  class: WireErrorClass;
  /** The vendor's code as text, at most 100 characters. */
  code: string;
  /** The vendor's message, at most 1 000 characters, control characters removed. */
  message: string;
  retryAfterMs: number | null;
  /** The field or object it names, or null. */
  field: string | null;
  /** 'not_applied' only when the platform certainly did nothing; else 'unknown'. */
  outcome: 'not_applied' | 'unknown';
}

export type WireAnswer<T> = { ok: true; value: T } | { ok: false; error: WireError };

export interface WireContext {
  /** The platform's account id. For manager operations: our manager account's id. */
  accountId: string;
  /** Google's login customer, Microsoft's customer id, TikTok's Business Center; else null. */
  managerId: string | null;
  /** ISO 4217. */
  currency: string;
  currencyDigits: number;
  timeZone: string;
  /** Facebook page, TikTok identity, LinkedIn organisation; null where none. */
  identityId: string | null;
  /** UTC instant, ISO text. A wire never reads the clock. */
  now: string;
}

export interface WireOperation<I, O> {
  effect: 'read' | 'change';
  /** Pure. Throws TypeError only for an input that breaks this contract. */
  build(ctx: WireContext, input: I): WireRequest;
  /** Pure. Never throws: an unreadable answer is an error of class 'unknown'. */
  parse(ctx: WireContext, input: I, response: WireResponse): WireAnswer<O>;
}

export interface Page { cursor: string | null }
export interface Paged<T> { items: T[]; nextCursor: string | null }
```

### 14.2 Wire operations (`src/wire.ts`, second part)

```ts
export type WireObjectKind = 'campaign' | 'ad_group' | 'ad' | 'keyword';
export type WireStatus = 'active' | 'paused' | 'removed';
export type WireReview = 'pending' | 'approved' | 'limited' | 'rejected' | 'unknown';
export type WireGoal = 'leads' | 'calls' | 'sales' | 'visits';
export type WireCampaignKind = 'search' | 'performance_max' | 'demand_gen' | 'feed' | 'product';
export type WireCategory = 'housing' | 'employment' | 'credit' | 'political';

export interface WireAccount {
  accountId: string; managerId: string | null; name: string; currency: string; timeZone: string;
  /** false: closed, suspended, or no right to change. */
  usable: boolean;
  /** false: known to have no way to pay; null: the platform does not say. */
  payable: boolean | null;
  /** The platform's own account cap and what counts against it, or null. */
  cap: { amountMinor: number; spentMinor: number } | null;
}
export interface WireIdentity { id: string; name: string; kind: 'page' | 'identity' | 'organization' }

export interface WireObject {
  kind: WireObjectKind;
  id: string;
  parentId: string | null;
  name: string;
  status: WireStatus;
  review: WireReview;
  reviewReasons: string[];
  /** null: no daily budget here, or it could not be read. */
  dailyMinor: number | null;
  lifetimeMinor: number | null;
  /** Set when several campaigns share one budget. */
  sharedBudgetId: string | null;
  /** Last day, in the account's zone, or null. */
  endDay: string | null;
  finalUrl: string | null;
}

export type WirePlace =
  | { kind: 'platform'; id: string; label: string }
  | { kind: 'radius'; latitude: number; longitude: number; km: number };
export interface WireTarget {
  facet: 'interest' | 'industry' | 'job_function' | 'seniority' | 'firm_size' | 'audience';
  id: string; label: string;
}
export interface WireTargeting {
  places: WirePlace[]; excludedPlaces: WirePlace[];
  /** BCP 47. */
  languages: string[];
  /** null: no limit. */
  ageMin: number | null; ageMax: number | null;
  gender: 'all' | 'female' | 'male';
  targets: WireTarget[];
}
export interface WireBid {
  strategy: 'max_clicks' | 'max_conversions' | 'target_cost';
  targetMinor: number | null;
  /** The most for one click, or null. */
  maxClickMinor: number | null;
}

export interface CreateCampaignInput {
  /** Ends with ' [<marker>]'. */
  name: string; marker: string;
  kind: WireCampaignKind; goal: WireGoal;
  /** Always 'paused' (design A5). The wire sends it explicitly. */
  status: 'paused';
  /** null when the platform keeps the budget on the ad group. */
  dailyMinor: number | null;
  startDay: string;
  /** Always set (design 4.5). Where the platform keeps it on the ad group, the wire leaves it there. */
  endDay: string;
  bid: WireBid; targeting: WireTargeting; categories: WireCategory[];
  negativeKeywords: string[];
  /** Google Performance Max only. */
  localServices: boolean;
  /** 32 characters; the platform's own field against repeats, where it has one. */
  requestId: string;
}
export interface CreateAdGroupInput {
  campaignId: string; name: string; marker: string; status: 'active' | 'paused';
  campaignKind: WireCampaignKind; goal: WireGoal;
  dailyMinor: number | null; startDay: string; endDay: string;
  bid: WireBid; targeting: WireTargeting; categories: WireCategory[];
  requestId: string;
}
export interface WireMedia { platformId: string; ratio: '1:1' | '1.91:1' | '4:5' | '9:16' | '16:9' }
export interface CreateAdInput {
  campaignId: string; adGroupId: string; name: string; marker: string; status: 'active' | 'paused';
  campaignKind: WireCampaignKind;
  /** With the marker already in it (`landingUrl`, 14.5). */
  finalUrl: string;
  businessName: string;
  headlines: string[]; longHeadlines: string[]; descriptions: string[]; primaryTexts: string[];
  /** Up to two parts of the shown address, search only. */
  paths: string[];
  callToAction: 'learn_more' | 'contact_us' | 'get_quote' | 'book_now' | 'call_now' | 'shop_now' | 'sign_up';
  images: WireMedia[]; logos: WireMedia[]; videos: WireMedia[];
  leadFormId: string | null;
  /** E.164, for a call goal, or null. */
  phone: string | null;
  /** Amazon only: the products advertised. */
  productIds: string[];
  requestId: string;
}
export interface WireKeyword { text: string; match: 'exact' | 'phrase' | 'broad' }

export interface WireFigure {
  day: string; level: 'account' | 'campaign' | 'ad_group' | 'ad' | 'keyword';
  id: string; spendMinor: number; impressions: number; clicks: number;
  /** The platform's own count and value. */
  leads: number; valueMinor: number;
}
export interface FiguresInput extends Page { level: WireFigure['level']; from: string; to: string }

export interface WireLeadForm { id: string; name: string; active: boolean }
export interface CreateLeadFormInput {
  name: string; marker: string; headline: string; description: string;
  privacyUrl: string; thankYouUrl: string;
  fields: ('full_name' | 'email' | 'phone' | 'postal_code' | 'city' | 'message')[];
  /** Google only: where and with which key the platform notifies; else null. */
  notify: { url: string; key: string } | null;
}
export interface WireLead {
  id: string; formId: string; at: string;
  campaignId: string | null; adGroupId: string | null; adId: string | null;
  fields: { name: string; value: string }[];
  clickId: string | null; test: boolean;
}

export interface WireResult {
  /** Our event key; goes into the platform's own field against duplicates. */
  key: string;
  kind: 'qualified' | 'won' | 'lost';
  at: string; valueMinor: number | null; currency: string | null;
  clickIds: Partial<Record<'gclid' | 'gbraid' | 'wbraid' | 'fbclid' | 'msclkid' | 'ttclid' | 'li_fat_id', string>>;
  platformLeadId: string | null;
  /** Plain. The wire normalises and hashes them as its platform asks; plain text never leaves. */
  email: string | null; phone: string | null;
  consent: 'granted' | 'unknown';
}
export interface SendResultsInput { conversionId: string; results: WireResult[] }
/** One entry per input result, same order. */
export type SendResultsOutput = { key: string; error: WireError | null }[];

export interface WireOperations {
  listAccounts: WireOperation<Page, Paged<WireAccount>>;
  getAccount: WireOperation<Record<string, never>, WireAccount>;
  listIdentities?: WireOperation<Page, Paged<WireIdentity>>;
  listObjects: WireOperation<Page & { kind: WireObjectKind; parentId: string | null }, Paged<WireObject>>;
  getObject: WireOperation<{ kind: WireObjectKind; id: string; parentId: string | null }, WireObject | null>;
  /** All objects of that kind under the parent whose name or landing address holds the marker. */
  findByMarker: WireOperation<Page & { kind: 'campaign' | 'ad_group' | 'ad'; parentId: string | null; marker: string }, Paged<WireObject>>;
  findTargets: WireOperation<{ query: string; kind: 'place' | WireTarget['facet']; country: string | null }, { id: string; label: string }[]>;
  readFigures?: WireOperation<FiguresInput, Paged<WireFigure>>;
  submitReport?: WireOperation<Omit<FiguresInput, 'cursor'>, { reportId: string }>;
  pollReport?: WireOperation<{ reportId: string }, { state: 'running' | 'done' | 'failed'; downloadUrl: string | null }>;
  downloadReport?: WireOperation<Omit<FiguresInput, 'cursor'> & { downloadUrl: string }, WireFigure[]>;
  /** The words people typed; Google only. */
  readSearchTerms?: WireOperation<Page & { from: string; to: string }, Paged<{ term: string; campaignId: string; adGroupId: string; spendMinor: number; clicks: number; leads: number }>>;
  createCampaign: WireOperation<CreateCampaignInput, { id: string }>;
  createAdGroup: WireOperation<CreateAdGroupInput, { id: string }>;
  createAd: WireOperation<CreateAdInput, { id: string }>;
  createKeywords?: WireOperation<{ campaignId: string; adGroupId: string; keywords: WireKeyword[] }, { text: string; id: string | null; error: WireError | null }[]>;
  addNegativeKeywords?: WireOperation<{ campaignId: string; texts: string[] }, { text: string; error: WireError | null }[]>;
  setStatus: WireOperation<{ kind: WireObjectKind; id: string; parentId: string | null; status: WireStatus }, { id: string }>;
  setBudget: WireOperation<{ kind: 'campaign' | 'ad_group'; id: string; dailyMinor: number }, { id: string }>;
  /** For a whole campaign. `adGroupIds`: all its ad groups, for platforms that keep the end there. */
  setEndDay: WireOperation<{ campaignId: string; adGroupIds: string[]; endDay: string }, { id: string }>;
  setBid: WireOperation<{ kind: 'campaign' | 'ad_group'; id: string; bid: WireBid }, { id: string }>;
  /** The account may cost `moreMinor` from now on; `spentMinor` is what `getAccount` just said. */
  setAccountCap?: WireOperation<{ moreMinor: number; spentMinor: number }, { ok: true }>;
  /** By bytes, by a link the platform fetches, or to an address it handed out: see `mediaBy`. */
  uploadImage: WireOperation<{ name: string; mime: 'image/jpeg' | 'image/png'; bytes: Uint8Array | null; url: string | null; uploadUrl: string | null }, { id: string }>;
  /** Platforms that first hand out an address (LinkedIn). */
  startImageUpload?: WireOperation<{ name: string }, { id: string; uploadUrl: string }>;
  uploadVideo?: WireOperation<{ name: string; url: string }, { id: string }>;
  videoState?: WireOperation<{ id: string }, { state: 'running' | 'ready' | 'failed' }>;
  listLeadForms?: WireOperation<Page, Paged<WireLeadForm>>;
  createLeadForm?: WireOperation<CreateLeadFormInput, { id: string }>;
  subscribeLeads?: WireOperation<{ identityId: string }, { ok: true }>;
  listLeads?: WireOperation<Page & { formId: string | null; from: string }, Paged<WireLead>>;
  getLead?: WireOperation<{ id: string }, WireLead | null>;
  listConversions?: WireOperation<Page, Paged<{ id: string; name: string }>>;
  createConversion?: WireOperation<{ name: string; kind: 'qualified' | 'won' }, { id: string }>;
  sendResults?: WireOperation<SendResultsInput, SendResultsOutput>;
}

export interface CreateAccountInput {
  /** Ends with ' [<marker>]'. */
  name: string; marker: string;
  currency: string; timeZone: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  advertiser: {
    legalName: string; websiteUrl: string; trade: string;
    street: string; city: string; region: string; postalCode: string; phone: string | null;
  };
  identityId: string | null;
  /** Our payment profile, credit line or invoice account at the platform, or null. */
  billingId: string | null;
}
/** Operations of our manager account. `ctx.accountId` is the manager's id. */
export interface WireManager {
  createAccount?: WireOperation<CreateAccountInput, { accountId: string }>;
  findAccounts: WireOperation<Page & { marker: string | null }, Paged<WireAccount>>;
  /** Asks the owner of a page for our right to advertise as it. */
  requestIdentity?: WireOperation<{ identityId: string }, { ok: true }>;
  identityState?: WireOperation<{ identityId: string }, { state: 'granted' | 'pending' | 'none' }>;
  /** Money at the platform: TikTok only. A negative amount takes back. */
  readBalance?: WireOperation<{ accountId: string }, { balanceMinor: number }>;
  moveBalance?: WireOperation<{ accountId: string; deltaMinor: number; requestId: string }, { ok: true }>;
  closeAccount?: WireOperation<{ accountId: string }, { ok: true }>;
}

export interface WireLeadHook {
  /** Constant-time. `secret` is our app secret, or the form's key. Body: the raw bytes. */
  verify(headers: Readonly<Record<string, string>>, body: Uint8Array, secret: string): boolean;
  /** Which page, account or form, and which leads; null when it is not a lead notification. */
  read(body: Uint8Array): { routeKind: 'account' | 'page' | 'form'; routeId: string; leadIds: string[] }[] | null;
}

export interface AdsWire {
  platform: AdsPlatform;
  apiVersion: string;
  /** Day the version ends (YYYY-MM-DD), or null when the vendor names none. */
  apiVersionSunset: string | null;
  /** For the gate's policy; '*.example.com' is allowed for download hosts. */
  hosts: readonly string[];
  mediaBy: 'bytes' | 'url' | 'uploadUrl';
  /** The most results in one `sendResults`; 0 where it does not exist. */
  maxResults: number;
  operations: WireOperations;
  /** null: no managed way (Amazon). */
  manager: WireManager | null;
  leadHook: WireLeadHook | null;
  /**
   * The account a finished request acts on, read back from its URL, headers and body, never from
   * the input. null: the request names no account, only an object. Two different ids: throws.
   */
  accountOf(request: WireRequest): string | null;
}
```

`src/index.ts` exports `wire: AdsWire`, all of `wire.ts`, and `WIRE_NOTES`: for each operation
`{ page: string; read: string; confirmed: boolean; note: string }`.

Rules. One operation is one HTTP request. Amounts cross in minor units; the wire turns them into the
platform's unit (Google: millionths; Meta: its own list of currencies without decimals). Lists ask
for few enough rows to stay under 1 MiB. `createKeywords` and `addNegativeKeywords` take at most
100. An answer `200` that holds an error (TikTok) is an error. A missing required field is class
`unknown`, outcome `unknown`. A status the wire does not know is reported as `active`, a review as
`unknown`, a budget as null: the readings that make the guard careful.

**Which operations exist** (●: required; –: absent). `listAccounts`, `getAccount`, `listObjects`,
`getObject`, `findByMarker`, `findTargets`, the three creates, `setStatus`, `setBudget`,
`setEndDay`, `setBid`, `uploadImage`: all platforms (Amazon's `uploadImage` answers `invalid`,
`not_supported`).

| Operation | Google | Meta | Microsoft | TikTok | LinkedIn | Amazon |
| --- | --- | --- | --- | --- | --- | --- |
| `listIdentities` | – | ● | – | ● | ● | – |
| `readFigures` | ● | ● | – | ● | ● | – |
| `submitReport`, `pollReport`, `downloadReport` | – | – | ● | – | – | ● |
| `readSearchTerms` | ● | – | – | – | – | – |
| `createKeywords`, `addNegativeKeywords` | ● | – | ● | – | – | ● |
| `setAccountCap` | ● (with invoicing) | ● | – | – | – | – |
| `startImageUpload` | – | – | – | – | ● | – |
| `uploadVideo`, `videoState` | – | ● | – | ● | – | – |
| `listLeadForms`, `listLeads` | ● | ● | – | ● | ● | – |
| `createLeadForm` | ● | ● | – | – | ● | – |
| `subscribeLeads`, `getLead` | – | ● | – | – | – | – |
| `leadHook` | ● | ● | null | ● | ● | null |
| `listConversions`, `createConversion`, `sendResults` | ● | ● | ● | ● | ● | – |
| `maxResults` | 300 (2,000 do not fit the gate's body limit) | 1,000 | 1,000 | 1,000 | 250 (5,000 does not fit the gate's body limit) | 0 |
| `mediaBy` | bytes | bytes (images; video by link) | bytes | url | uploadUrl | bytes |
| `manager.createAccount`, `findAccounts` | ● | ● | ● | ● | ● | null |
| `requestIdentity`, `identityState` | – | ● | – | – | ● | null |
| `readBalance`, `moveBalance` | – | – | – | ● | – | null |
| `closeAccount` | ● | – | – | – | ● | null |

Per platform, fixed by this design (the builder checks each against the vendor's page):

- **Google**: `v26`; hosts `googleads.googleapis.com`, `datamanager.googleapis.com`; header
  `login-customer-id` from `managerId`. `createCampaign` is one atomic `googleAds:mutate` (own
  budget, campaign, targeting, negatives). Ads have no name: marker in `final_url_suffix`. Results
  go to `events:ingest`; clicks over 90 days old are refused by the wire (`invalid`, `too_old`).
  `createAccount` is `customers/{manager}:createCustomerClient`. Lead form key: `google_key`.
- **Meta**: `v27.0`; host `graph.facebook.com`; bearer header, `appSecretProof` in the query.
  `special_ad_categories`, `advantage_audience` off and `is_adset_budget_sharing_enabled=0` always
  sent; attribution windows named in each figures request. The end is `end_time` on the ad sets.
  Results over 7 days old (store events 62) are refused by the wire, because one old event spoils
  the whole request. Hook: `x-hub-signature-256`, HMAC-SHA256. `setAccountCap`: `spend_cap` =
  spent + more. `createAccount`: `/{business}/adaccount`; the limit of 5 is class `quota`, code
  `account_limit`.
- **Microsoft**: `v13`, REST; hosts `campaign.api.bingads.microsoft.com`,
  `reporting.api.bingads.microsoft.com`, `clientcenter.api.bingads.microsoft.com`,
  `*.blob.core.windows.net` (download only, sent without secrets); secrets `oauthAccessToken`,
  `developerToken`; headers `CustomerId`, `CustomerAccountId`. The report link works 5 minutes. No
  consent field: only `granted` results are sent. `createAccount` is `SignupCustomer`.
- **TikTok**: `v1.3`; host `business-api.tiktok.com`; header `Access-Token`; `operation_status`
  always sent; campaigns through the Smart+ paths, whose `request_id` is required;
  `special_industries` from `categories`; the end is on the ad group. `createAccount` one at a time.
- **LinkedIn**: `202610`, ends 2027-10-15; hosts `api.linkedin.com`, `www.linkedin.com` (upload);
  headers `LinkedIn-Version`, `X-Restli-Protocol-Version`. A common campaign is a campaign group; a
  common ad group is a LinkedIn campaign with the daily budget and a `runSchedule.end`.
  `politicalIntent` always sent. Hook: `x-li-signature`.
- **Amazon**: `v1`; host `advertising-api.amazon.com` and the report's download host; secrets
  `oauthAccessToken`, `clientId`; kind `product` only.

**Errors.** First the HTTP status, then the vendor's code:

| Class | Google | Meta | Microsoft | TikTok (`code` in the body) | LinkedIn |
| --- | --- | --- | --- | --- | --- |
| `auth` | 401; `OAUTH_TOKEN_EXPIRED`, `OAUTH_TOKEN_REVOKED` | 190 | 401; 105, 109 | 40105 | 401 |
| `permission` | `USER_PERMISSION_DENIED`, `CUSTOMER_NOT_ENABLED`, `CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION` | 10, 200 to 299 | 106 | 40001 | 403 |
| `rate` | `RESOURCE_TEMPORARILY_EXHAUSTED` | 4, 17, 613, 80000 to 80014 | 117 (60 s) | 40100 | 429 |
| `quota` | `RESOURCE_EXHAUSTED` | account limit | – | 40016 | 429 naming a daily limit |
| `policy` | `PolicyFindingError`, `PolicyViolationError` | 368, policy subcodes | editorial errors | review rejection | – |
| `billing` | billing setup errors | payment subcodes | payment errors | balance errors | `BILLING_HOLD` |
| `invalid` | other 400 | 100; 1885650, 1487506 | other batch errors; 4912 | 40002 | 400, 422 |
| `notFound` | `RESOURCE_NOT_FOUND` | 803 | invalid id errors | 40044 | 404 |
| `conflict` | `DUPLICATE_NAME`, `CONCURRENT_MODIFICATION` | – | duplicate name | 40042 | 409 |
| `transient` | 500, 503 | 1, 2, `is_transient` | 0, 5xx | 50000, 5xx | 5xx |

The codes come from the research files and memory; the builder confirms each and notes corrections
in `WIRE_NOTES`. `outcome` is `unknown` for `transient` and `unknown`, else `not_applied`.

### 14.3 Transport (TADH, `packages/server/src/advertising/transport/index.ts`)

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

`sendWire` compares `accountOf(request)` with the row's `externalId`; null needs `objects` with
`owned` true. Anything else is `wrong_account` and a staff alarm. A gate error before the request
left is thrown as a bug or returned as `not_sent`; a timeout or a broken connection is `lost`. A
managed account needs the feature `advertising.managed`, a connected one its connection. TADH holds
14.1 word for word in `transport/wire-types.ts`; TADS replaces that file by its `wire.ts`.

### 14.4 Kernel: model, plan, capability (`@erp/ads`)

```ts
export type AdsPlatform = 'google' | 'meta' | 'microsoft' | 'tiktok' | 'linkedin' | 'amazon';
export type AccountOrigin = 'managed' | 'connected';
export type CampaignKind = 'search' | 'performance_max' | 'demand_gen' | 'feed' | 'product';
export type Goal = 'leads' | 'calls' | 'sales' | 'visits';
export type Category = 'housing' | 'employment' | 'credit' | 'political';

export interface AdPlan {
  version: 1;
  goal: Goal;
  /** BCP 47, the language of the texts. */
  language: string;
  /** 1 to 20. */
  campaigns: PlanCampaign[];
  /** 0 to 10. */
  leadForms: PlanLeadForm[];
}
export interface PlanCampaign {
  /** ^[a-z][a-z0-9_]{0,39}$, unique in the plan. Same key = same campaign in the next version. */
  key: string;
  /** Our account id. */
  accountId: string;
  platform: AdsPlatform;
  kind: CampaignKind;
  /** 1 to 80 characters; the marker is added by the kernel. */
  name: string;
  dailyMinor: number;
  startDay: string;
  /** The plan's own last day, or null: until the plan ends. The platform's end day is the runner's (4.5). */
  endDay: string | null;
  bid: { strategy: 'max_clicks' | 'max_conversions' | 'target_cost'; targetMinor: number | null; maxClickMinor: number | null };
  targeting: PlanTargeting;
  categories: Category[];
  localServices: boolean;
  /** ≤ 200, each 1 to 80 characters. */
  negativeKeywords: string[];
  /** 1 to 20. */
  adGroups: PlanAdGroup[];
}
export interface PlanPlace {
  /** ISO 3166-1 alpha-2. */
  country: string;
  region: string | null; city: string | null; postalCode: string | null;
  /** Only with latitude and longitude. 1 to 80. */
  radiusKm: number | null; latitude: number | null; longitude: number | null;
}
export interface PlanTargeting {
  /** 1 to 100. */
  places: PlanPlace[]; excludedPlaces: PlanPlace[];
  languages: string[];
  ageMin: number | null; ageMax: number | null; gender: 'all' | 'female' | 'male';
  /** ≤ 50. By words; the server resolves them with `findTargets`. */
  targets: { facet: 'interest' | 'industry' | 'job_function' | 'seniority' | 'firm_size'; words: string }[];
}
export interface PlanAdGroup {
  key: string; name: string;
  /** Search: 1 to 100, else empty. */
  keywords: { text: string; match: 'exact' | 'phrase' | 'broad' }[];
  /** 1 to 6; exactly 1 for performance_max. */
  ads: PlanAd[];
}
export interface PlanAd {
  key: string;
  /** https, on a domain of the tenant. */
  finalUrl: string;
  businessName: string;
  headlines: string[]; longHeadlines: string[]; descriptions: string[]; primaryTexts: string[]; paths: string[];
  callToAction: 'learn_more' | 'contact_us' | 'get_quote' | 'book_now' | 'call_now' | 'shop_now' | 'sign_up';
  images: PlanMedia[]; logos: PlanMedia[]; videos: PlanMedia[];
  leadFormKey: string | null; phone: string | null; productIds: string[];
}
/** A file of the tenant's own file store. */
export interface PlanMedia { fileId: string; ratio: '1:1' | '1.91:1' | '4:5' | '9:16' | '16:9' }
export interface PlanLeadForm {
  key: string; accountId: string; name: string; headline: string; description: string;
  privacyUrl: string; thankYouUrl: string;
  fields: ('full_name' | 'email' | 'phone' | 'postal_code' | 'city' | 'message')[];
}

export type PlanProblemCode =
  | 'shape' | 'key_duplicate' | 'account_unknown' | 'account_platform' | 'kind_not_supported' | 'goal_not_supported'
  | 'budget_below_minimum' | 'dates' | 'bid_not_supported' | 'place_missing' | 'place_radius'
  | 'targeting_restricted' | 'political_not_allowed' | 'facet_not_supported'
  | 'keywords_missing' | 'keywords_not_supported' | 'keyword_text' | 'ads_count' | 'text_count' | 'text_length'
  | 'media_missing' | 'media_ratio' | 'url' | 'url_domain' | 'lead_form_unknown' | 'phone_missing' | 'too_large'
  | 'changed_in_place' | 'gone_at_platform';
export interface PlanProblem {
  code: PlanProblemCode;
  /** JSON pointer. */
  path: string;
  severity: 'error' | 'warning';
  params: Readonly<Record<string, string | number>>;
}
export interface PlanContext {
  accounts: { id: string; platform: AdsPlatform; currency: string; timeZone: string; today: string }[];
  /** The tenant's own domains. */
  domains: string[];
  /** US cents to each account currency, decimal text, for the smallest budgets. */
  usdRates: Readonly<Record<string, string>>;
}
/** Never throws. A plan with an 'error' is never applied. */
export function checkPlan(value: unknown, ctx: PlanContext): { plan: AdPlan | null; problems: PlanProblem[] };
export function planHash(plan: AdPlan): string;
```

A plan has at most 256 KiB as canonical JSON. `checkPlan` checks shape, counts and lengths; the
advertising rules of texts are TADW's, and the server runs both before a launch. Restricted
categories (`housing`, `employment`, `credit`): no age or gender limits, no postal code, radius at
least 25 km, no `targets` except `job_function` on LinkedIn for employment. `political` is always an
error; the wires declare "not political".

```ts
export interface Capability {
  platform: AdsPlatform;
  kinds: readonly CampaignKind[];
  goals: readonly Goal[];
  bids: readonly ('max_clicks' | 'max_conversions' | 'target_cost')[];
  budgetOn: 'campaign' | 'ad_group';
  maxAdGroups: number;
  /** Smallest daily budget in US cents; other currencies: converted, rounded up. */
  minDailyUsdCents: Readonly<Partial<Record<CampaignKind, number>>>;
  spend: SpendRule;
  edits: EditRule;
  figureDelayMinutes: number;
  leadForms: boolean; results: boolean;
  /** The most days between click and result. */
  resultMaxAgeDays: number;
  facets: readonly string[];
  managed: {
    possible: boolean;
    /** The tenant must give access to its Page. */
    needsIdentity: boolean;
    /** The platform's own hard limit for the account. */
    hardLimit: 'cap' | 'balance' | null;
  };
  texts: Readonly<Partial<Record<CampaignKind, Partial<Record<TextField, { min: number; max: number; chars: number }>>>>>;
  media: Readonly<Partial<Record<CampaignKind, { minImages: number; minVideos: number; ratios: readonly string[] }>>>;
  sources: { page: string; read: string; confirmed: boolean }[];
}
export type TextField = 'headlines' | 'longHeadlines' | 'descriptions' | 'primaryTexts' | 'paths' | 'businessName';
export interface SpendRule {
  /** Thousandths: 2000 = twice the budget on one day. */
  dayPerMille: number;
  period:
    /** startsOn: 0 Sunday, 1 Monday. */
    | { kind: 'week'; startsOn: 0 | 1 }
    /** Thousandths of a day; null: the month's own days. */
    | { kind: 'month'; fullMonthMilliDays: number | null };
  settleHours: number;
  /** Until a budget, status or end-day change works. */
  effectMinutes: number;
}
/** The platform's own hard rule, per item; `gapSeconds` between two edits of one object. */
export interface EditRule { maxBudgetEdits: number; perMinutes: number; gapSeconds: number }
export const CAPABILITIES: Readonly<Record<AdsPlatform, Capability>>;
```

| | Google | Meta | Microsoft | TikTok | LinkedIn | Amazon |
| --- | --- | --- | --- | --- | --- | --- |
| kinds | search, performance_max, demand_gen | feed | search | feed | feed | product |
| goals | all | all | visits, sales, leads, calls | leads, visits, sales | leads, visits | sales |
| budgetOn, maxAdGroups | campaign, 20 | campaign, 20 | campaign, 20 | campaign, 1 | ad_group, 1 | campaign, 20 |
| minDailyUsdCents | 100; demand_gen 500 | 500 | 100 | 5000 | 1000 | 100 |
| dayPerMille | 2000 | 1750 | 2000 | 1250 | 2000 | 2000 |
| period | month 30400 | week 0 | month null | week 0 | week 1 | month null |
| settleHours, effectMinutes | 24, 30 | 48, 30 | 24, 60 | 48, 60 | 48, 60 | 72, 60 |
| maxBudgetEdits / perMinutes / gapSeconds | 10 / 1440 / 0 | 4 / 60 / 30 | 10 / 1440 / 0 | 1 / 1440 / 0 | 10 / 1440 / 0 | 10 / 1440 / 0 |
| figureDelayMinutes | 180 | 60 | 180 | 1440 | 180 | 1440 |
| leadForms, results, resultMaxAgeDays | yes, yes, 90 | yes, yes, 7 | no, yes, 90 | yes, yes, 28 | yes, yes, 90 | no, no, 0 |
| managed: possible, needsIdentity, hardLimit | yes, no, cap | yes, yes, cap | yes, no, null | yes, yes, balance | yes, yes, null | no, no, null |

Values not read on a vendor's page carry `confirmed: false`; the four edit rules with 1440 are our own
caution. Microsoft's Performance Max is left out of the first version.

### 14.5 Kernel: changes, guard, watchdog, landing addresses

```ts
export interface LiveObject {
  id: string; accountId: string; platform: AdsPlatform; kind: 'campaign' | 'ad_group' | 'ad' | 'keyword' | 'lead_form';
  externalId: string; parentId: string | null;
  /** Made by the automation. */
  ours: boolean; marker: string | null;
  planId: string | null; planKey: string | null;
  status: 'active' | 'paused' | 'removed'; review: 'pending' | 'approved' | 'limited' | 'rejected' | 'unknown';
  /** Who paused it last; null when it never was. */
  pausedBy: 'plan' | 'policy' | 'staff' | 'safety' | 'platform' | null;
  dailyMinor: number | null; endDay: string | null;
}

export type ChangeAction =
  | { kind: 'create_campaign'; planKey: string; marker: string; endDay: string; campaign: Omit<PlanCampaign, 'adGroups'> }
  | { kind: 'create_ad_group'; planKey: string; marker: string; parentKey: string; endDay: string; group: Omit<PlanAdGroup, 'keywords' | 'ads'> }
  | { kind: 'create_ad'; planKey: string; marker: string; parentKey: string; ad: PlanAd }
  | { kind: 'create_lead_form'; planKey: string; marker: string; form: PlanLeadForm }
  | { kind: 'create_keywords'; parentKey: string; keywords: PlanAdGroup['keywords'] }
  | { kind: 'add_negative_keywords'; objectId: string; texts: string[] }
  /** `objectId` null: the object is created by an earlier change of the same list, named by `planKey`. */
  | { kind: 'set_status'; objectId: string | null; planKey: string | null; status: 'active' | 'paused' | 'removed' }
  | { kind: 'set_budget'; objectId: string; fromMinor: number; toMinor: number }
  | { kind: 'set_end_day'; objectId: string; fromDay: string | null; toDay: string }
  | { kind: 'set_bid'; objectId: string; bid: PlanCampaign['bid'] }
  | { kind: 'set_account_cap'; moreMinor: number };

export type ChangeBasis =
  | { kind: 'plan'; planId: string; version: number }
  | { kind: 'policy'; policyKey: string; policyVersion: number; day: string }
  | { kind: 'staff'; requestId: string }
  | { kind: 'undo'; changeId: string }
  | { kind: 'test'; testId: string }
  /** The runner's own daily work: end days, caps, resuming. */
  | { kind: 'runner'; day: string }
  /** The stop switch and the watchdog. Only lowering actions. */
  | { kind: 'safety'; cause: 'stopped' | 'limit' | 'total' | 'funds' | 'blind' | 'changed_outside'; at: string };

export interface Change {
  /** changeKey(accountId, basis, action). */
  key: string;
  accountId: string; platform: AdsPlatform;
  action: ChangeAction; basis: ChangeBasis;
  /** A text code and the figures behind it. */
  reason: { code: string; figures: Readonly<Record<string, string | number>> };
}

/** 64 hex characters: SHA-256 of canonicalJson([1, accountId, basisId, action]). */
export function changeKey(accountId: string, basis: ChangeBasis, action: ChangeAction): string;
/** 12 characters of a-z2-7: SHA-256 of canonicalJson([1, accountId, planId, path, contentHash]). */
export function objectMarker(accountId: string, planId: string, path: string, contentHash: string | null): string;
```

For creates the key is made of `['plan', planId]`, **without the version**, and of the action's
kind, `planKey`, `parentKey` and `marker` only, so that a new version or a repeat cannot create the
same thing again. For keywords also the keywords. For everything else it is the whole basis and
action. `path` is the plan keys joined by `/`. `contentHash` is null for campaigns, ad groups and
lead forms, and for ads the hash of the whole `PlanAd`: a new text is a new ad (A7). `requestId` of
the wire inputs is the first 32 characters of the change key.

```ts
export interface PlanDiff { changes: Change[]; problems: PlanProblem[] }
export function planChanges(input: {
  planId: string; version: number; plan: AdPlan; live: LiveObject[];
  /** Per account: the end day new campaigns get (`fundedUntil`, or 35 days ahead). */
  endDays: Readonly<Record<string, string>>;
}): PlanDiff;
```

Order of `changes`: lead forms; then per campaign in plan order: campaign, ad groups, keywords, ads;
then new budgets of existing campaigns, lowering first; then pauses of what the plan no longer has;
then pauses of replaced ads whose successor is `approved`; **last** `set_status active`, one per
campaign. Only `ours` objects of this plan are touched. An object the journal applied but the
platform no longer has is not created again: `gone_at_platform`. A changed `platform`, `kind` or
`accountId` under one key is `changed_in_place`. A paused campaign is switched on only when
`pausedBy` is `plan` or null.

```ts
export interface GuardItem {
  id: string; ours: boolean;
  status: 'active' | 'paused' | 'removed';
  /** null on an active item: unknown. */
  dailyMinor: number | null; lifetimeLeftMinor: number | null; endDay: string | null;
  /** Highest budget in force on each local day since `from`, today included; missing = 0. */
  days: { day: string; maxMinor: number }[];
  /** Last budget or status change this month; null: none. */
  since: { day: string; previousMaxMinor: number; endDayMoved?: true } | null;
  /** Budget edits in the last 24 hours (UTC instants). */
  edits: string[];
}
export interface GuardAccount {
  id: string; platform: AdsPlatform; origin: AccountOrigin; currency: string; timeZone: string;
  mode: 'suggest' | 'approve' | 'automatic';
  stopped: boolean;
  limitMinor: number | null;
  figuresReadAt: string | null;
  /** The earlier of the first of this month and the first day not settled. Rows below start here. */
  from: string;
  spend: { itemId: string; day: string; minor: number }[];
  /** Everything the account spent before `from`, since it exists. */
  spentBeforeMinor: number;
  items: GuardItem[];
}
export interface GuardInput {
  now: string;
  /** Any stop: tenant, platform, everything, breaker. */
  stopped: boolean;
  /** The tenant's budget. Rates: account currency to `currency`, decimal text. */
  total: { limitMinor: number | null; currency: string; rates: Readonly<Record<string, string>> };
  /** Advertising money ever received, with what we absorbed, less refunds and disputes. null: none. */
  funds: { receivedMinor: number; currency: string } | null;
  /** All managed accounts the tenant ever had, closed ones too (their spending counts against the funds), and the connected ones in use. */
  accounts: GuardAccount[];
  /** Changes sent whose outcome is not known. */
  inFlight: Change[];
  changes: Change[];
  /** Keys lifted by a staff approval. */
  approved: readonly string[];
}
export type GuardReason =
  | 'stopped' | 'no_limit' | 'no_rate' | 'not_ours' | 'unknown_budget' | 'below_minimum' | 'edit_rate'
  | 'no_end_day' | 'no_figures' | 'month_cap' | 'next_month_cap' | 'total_cap' | 'next_total_cap' | 'funds'
  | 'not_lowering' | 'suggest_only' | 'mode_approve';
export interface WorstCase {
  accountMinor: number; accountNextMinor: number;
  totalMinor: number; totalNextMinor: number;
  /** All managed accounts, ever: spent and still possible. null without managed accounts. */
  fundsNeededMinor: number | null;
}
export interface GuardVerdict {
  key: string;
  verdict: 'allowed' | 'needs_approval' | 'refused' | 'suggested';
  reasons: GuardReason[];
  /** As if this change were applied; null when it cannot be computed. */
  worstCase: WorstCase | null;
}
export function guardChanges(input: GuardInput): GuardVerdict[];
/** Per account id; null: cannot be computed. `untilEndMinor`: all open days up to the end days. */
export function worstCase(input: Omit<GuardInput, 'changes' | 'approved'>): Record<string, { minor: number; nextMinor: number; untilEndMinor: number } | null>;
/** The largest whole daily budget whose worst case fits this and next month, starting on `startDay`; 0: none. */
export function largestDaily(input: { platform: AdsPlatform; limitMinor: number; spentThisMonthMinor: number; startDay: string }): number;
/** The last day, at most 35 days after today, whose worst case the funds pay for all managed items together; null: not even today. */
export function fundedUntil(input: Omit<GuardInput, 'changes' | 'approved'>): string | null;
```

Rules, in this order, for each change:

1. Basis `safety`: allowed if it only lowers (`set_status` paused or removed, `set_budget` down,
   `set_end_day` earlier); else refused `not_lowering`. No other rule applies.
2. `stopped` at any level: refused, unless it only lowers.
3. The target is not ours: refused `not_ours`. `set_account_cap` is refused on connected accounts
   for the same reason.
4. A `set_budget` up beyond the platform's edit rule: refused `edit_rate`. (A lowering one beyond
   it is sent as a pause by the server.)
5. Changes that cannot spend (creates of paused campaigns and what is under them, keywords,
   negatives, lowering, caps): no money check. An ad or keyword in a running campaign cannot raise
   its budget.
6. Changes that can (`set_status active`, `set_budget` up, `set_end_day` later): `no_limit`;
   `no_rate`; `below_minimum`; `unknown_budget` of any active item in the account; `no_end_day` when
   the item has none, or one more than 35 days ahead; `no_figures` when figures are older than 24 h
   and the account had active items; then the four caps and the funds of 4.2, with `inFlight` and
   the changes already allowed counted.
7. Mode: `suggest` → `suggested`; `approve` → `needs_approval` unless approved; `automatic` →
   allowed. Basis `staff` and `runner` need no approval.

All reasons that apply in step 6 are given, in that order. The function is pure: no clock, no
randomness; equal inputs give equal output bytes; the order of accounts, items and rows does not
matter. A stop, a lower budget or a dispute can make the present state worse than a limit; then every
raise is refused and `watchSpend` says what to pause.

```ts
export interface WatchVerdict {
  accountId: string;
  verdict: 'ok' | 'near' | 'pause';
  cause: 'limit' | 'total' | 'funds' | 'blind' | null;
  knownMinor: number; couldComeMinor: number;
  nextCheckMinutes: 15 | 60 | 180;
}
/** Section 4.6. Accounts in order of id. */
export function watchSpend(input: Omit<GuardInput, 'changes' | 'approved'>): WatchVerdict[];

export type ClickIdName = 'gclid' | 'gbraid' | 'wbraid' | 'fbclid' | 'msclkid' | 'ttclid' | 'li_fat_id';
export interface Landing {
  clickIds: Partial<Record<ClickIdName, string>>;
  utm: Partial<Record<'source' | 'medium' | 'campaign' | 'term' | 'content', string>>;
  platform: AdsPlatform | null;
  /** From utm_content, when it has the shape of a marker. */
  marker: string | null;
}
/** Never throws; at most 8 KiB of address; each value at most 500 characters. */
export function parseLanding(url: string): Landing;
/** Adds utm_source=<platform>, utm_medium=paid, utm_campaign=<campaign marker>, utm_content=<ad marker>; keeps the rest. */
export function landingUrl(url: string, input: { platform: AdsPlatform; campaignMarker: string; adMarker: string }): string;
```

`@erp/ads/simulate` (for tests only):

```ts
export interface SimPlatform {
  /** Runs a change at an instant; 'lost' applies it and returns nothing. */
  act(at: string, change: Change, fate: 'answer' | 'lost' | 'refused'): { externalId: string } | null;
  /** What a reader sees at that instant, with the lag of lists and figures. */
  live(at: string): LiveObject[];
  figures(at: string): { accountId: string; itemId: string; day: string; minor: number }[];
  /** The truth up to that instant; `month` null: ever. */
  spent(at: string, accountId: string, month: string | null): number;
}
export function createSimPlatform(input: {
  seed: number; greed: 'max' | 'random';
  accounts: { id: string; platform: AdsPlatform; origin: AccountOrigin; currency: string; timeZone: string }[];
}): SimPlatform;
```

### 14.6 Signals (`@erp/ads-signals`)

Pure functions over dated figures. `today` is an input. Every threshold is a parameter with a default
in `DEFAULTS`. Results are rounded to 6 decimals, half away from zero, so that bytes are equal on
every machine. Arrays may come in any order; ties are broken by `id`. Bad input (a negative figure, a
day not `YYYY-MM-DD`, two rows of one day) throws `TypeError`.

```ts
export interface DayPoint { day: string; spendMinor: number; impressions: number; clicks: number; leads: number; customers: number; valueMinor: number }
export interface Series { id: string; days: DayPoint[] }
export interface Totals extends Omit<DayPoint, 'day'> { days: number }

export function totals(series: Series, from: string, to: string): Totals;
export interface Rates { clickRate: number | null; leadRate: number | null; customerRate: number | null; costPerClick: number | null; costPerLead: number | null; costPerCustomer: number | null; returnOnSpend: number | null }
export function rates(t: Totals): Rates;
/** (hits + weight × priorRate) / (tries + weight). */
export function smoothedRate(hits: number, tries: number, priorRate: number, weight: number): number;

export interface PacingInput { limitMinor: number; spentMinor: number; dayOfMonth: number; daysInMonth: number; currentDailyMinor: number }
export interface Pacing { expectedMinor: number; ratio: number; projectedMinor: number; dailyToFinishMinor: number; state: 'under' | 'on_course' | 'over' }
export function pacing(input: PacingInput, p?: { under: number; over: number }): Pacing;

export interface WasteInput { spendMinor: number; leads: number; targetCostMinor: number }
export function waste(input: WasteInput, p?: { alpha: number; tolerance: number; minSpendMinor: number }): { wasteful: boolean; probability: number; expected: number };

export type Metric = 'spend' | 'clicks' | 'leads' | 'costPerClick' | 'clickRate';
export function anomaly(series: Series, metric: Metric, day: string, p?: { window: number; minPoints: number; threshold: number }): { state: 'normal' | 'high' | 'low' | 'insufficient_data'; score: number | null; median: number | null };
export function fatigue(series: Series, today: string, p?: { recent: number; before: number; drop: number; minImpressions: number; z: number }): { tired: boolean; recentRate: number | null; beforeRate: number | null };

export type Verdict = 'insufficient_data' | 'a_better' | 'b_better' | 'no_difference' | 'inconclusive';
export interface Trial { tries: number; hits: number }
export function compareRates(a: Trial, b: Trial, days: number, p?: { minTries: number; minHits: number; minDays: number; maxDays: number; z: number; sameWithin: number }): { verdict: Verdict; z: number | null; difference: number | null };

export interface SplitItem { id: string; dailyMinor: number; minMinor: number; maxMinor: number; locked: boolean; clicks: number; leads: number; customers: number; spendMinor: number }
export function splitBudget(items: SplitItem[], totalMinor: number, p?: { maxShift: number; customerWeight: number; weight: number; floor: number }): { id: string; dailyMinor: number }[];
export const DEFAULTS: Readonly<Record<string, Readonly<Record<string, number>>>>;
```

| Function | Formula | Defaults |
| --- | --- | --- |
| `rates` | clicks/impressions; leads/clicks; customers/leads; spend/clicks, /leads, /customers; value/spend; null when the divisor is 0 | |
| `pacing` | expected = limit × day / days; ratio = spent / expected; projected = spent + current daily × days left; daily to finish = floor((limit − spent) / days left), at least 0, today not counted as left | under 0.85, over 1.1 |
| `waste` | λ = spend / (target × tolerance); probability = P(Poisson(λ) ≤ leads) = Σ e^−λ λ^k / k!; wasteful when below alpha. With no lead, that is a spend of 3 × target × tolerance | alpha 0.05, tolerance 1.5, minSpendMinor 2000 |
| `anomaly` | on the `window` days before `day`, days without a row left out: score = 0.6745 × (x − median) / MAD (median absolute deviation); MAD 0: score is ±threshold when x differs from the median by more than half of it, else 0 | window 28, minPoints 14, threshold 3.5 |
| `fatigue` | click rate of the last `recent` days ≤ (1 − drop) × that of the `before` days before, and the two-share z ≤ −z | 7, 21, 0.3, 2000, 2.33 |
| `compareRates` | pooled share p̂; z = (b − a) / √(p̂(1 − p̂)(1/n_a + 1/n_b)). Too few tries each, hits together, or days: `insufficient_data`. \|z\| ≥ z: the better one. At `maxDays`: `no_difference` when the relative difference is under `sameWithin`, else `inconclusive`; before that `insufficient_data`. The high z pays for looking every day | 200, 20, 7, 28, 2.81, 0.1 |
| `splitBudget` | score = smoothed (leads + customerWeight × customers) per click × clicks per money unit; the average for items without figures; share = score / Σ, at least `floor`; each item moves at most `maxShift` from today's budget, inside min and max; locked items stay; whole minor units by largest remainder; the sum never exceeds `totalMinor` | 0.2, 5, 50, 0.05 |

**Policies (TADP)** are JSON over these: `PolicyRule { version: 1; signal: 'waste' | 'anomaly' |
'fatigue' | 'pacing' | 'split'; level: 'account' | 'campaign' | 'ad_group' | 'ad' | 'keyword' |
'search_term'; params: Record<string, number>; when: Filter; then: { do: 'pause' |
'negative_keyword' | 'set_budget' | 'split_accounts' | 'refresh_text' | 'notify_staff' } }`; `when`
is the filter JSON of `@erp/records` over the signal's result. Defaults: `stop_waste`,
`block_wasteful_terms`, `keep_course`, `move_budget`, `move_between_platforms`,
`refresh_tired_ad`, `notify_anomaly`. `split_accounts` changes account limits, once a month and
inside the budget. A policy never pauses the last running ad of a campaign; it makes a staff task.

### 14.7 Ad text (`@erp/ads-text`)

```ts
export type AdsPlatform = 'google' | 'meta' | 'microsoft' | 'tiktok' | 'linkedin' | 'amazon';
export type TextKind = 'search' | 'performance_max' | 'demand_gen' | 'feed';
export type TextField = 'headlines' | 'longHeadlines' | 'descriptions' | 'primaryTexts' | 'paths' | 'businessName';
export type Category = 'housing' | 'employment' | 'credit' | 'political';
export interface AdText { headlines: string[]; longHeadlines: string[]; descriptions: string[]; primaryTexts: string[]; paths: string[]; businessName: string }

export interface RuleSource { page: string; read: string; confirmed: boolean }
/** One entry of src/rules/<name>.json. Data only: words are matched by the checker's own matcher. */
export type TextRule =
  | { id: string; kind: 'length'; platform: AdsPlatform; textKind: TextKind; field: TextField; min: number; max: number; chars: number; advisedChars: number | null; count: 'characters' | 'double_width'; source: RuleSource }
  | { id: string; kind: 'words'; platforms: AdsPlatform[] | 'all'; languages: string[]; categories: Category[] | 'all'; words: string[]; match: 'word' | 'phrase' | 'start'; unlessProven: boolean; code: TextIssueCode; severity: 'error' | 'warning'; source: RuleSource }
  | { id: string; kind: 'style'; platforms: AdsPlatform[] | 'all'; check: 'exclamation' | 'capitals' | 'repeated_punctuation' | 'symbols' | 'phone_in_text' | 'url_in_text' | 'emoji' | 'duplicate'; max: number; severity: 'error' | 'warning'; source: RuleSource };

export type TextIssueCode =
  | 'too_long' | 'too_long_advised' | 'too_few' | 'too_many' | 'empty' | 'not_supported'
  | 'exclamation' | 'capitals' | 'repeated_punctuation' | 'symbols' | 'phone_in_text' | 'url_in_text' | 'emoji' | 'duplicate'
  | 'superlative_unproven' | 'guarantee' | 'price_unproven' | 'number_unproven' | 'health_claim' | 'money_claim'
  | 'personal_attribute' | 'discrimination' | 'credit_terms_missing' | 'political' | 'forbidden_product' | 'other_brand' | 'platform_name' | 'shocking'
  | 'control_character';
export interface TextIssue {
  code: TextIssueCode; severity: 'error' | 'warning';
  field: TextField; index: number;
  /** UTF-16 offsets. */
  from: number; to: number;
  ruleId: string; params: Readonly<Record<string, string | number>>;
}
export interface TextFacts {
  /** Claims found word for word in the knowledge base or confirmed by staff: "since 1998", "from $49". */
  proven: string[];
  /** Own names and the brands the tenant sells. */
  brands: string[];
  /** Brands that must not be named. */
  otherBrands: string[];
}
export function checkAdText(input: { platform: AdsPlatform; textKind: TextKind; language: string; categories: Category[]; text: AdText; facts: TextFacts }): TextIssue[];
/** As the platform counts. */
export function textLength(text: string, count: 'characters' | 'double_width'): number;
export function lengthRules(platform: AdsPlatform, textKind: TextKind): Extract<TextRule, { kind: 'length' }>[];
```

Issues are ordered by field, index, `from`, code. **A text with an `error` is never sent**; with no
person approving, this checker and `url_domain` are the only gate, so doubt is an error. A number,
price or superlative ("best", "#1") must be in `facts.proven`. `personal_attribute` is text that says
what the reader is ("Are you in debt?"), which Meta forbids.

Length data to start from (`min`–`max` × characters; the builder confirms):

| Platform, kind | headlines | longHeadlines | descriptions | primaryTexts | paths | businessName |
| --- | --- | --- | --- | --- | --- | --- |
| Google search | 3–15 × 30 | – | 2–4 × 90 | – | 0–2 × 15 | 1 × 25 |
| Google performance_max | 3–15 × 30 | 1–5 × 90 | 2–5 × 90, one ≤ 60 | – | 0–2 × 15 | 1 × 25 |
| Google demand_gen | 1–5 × 40 | – | 1–5 × 90 | – | – | 1 × 25 |
| Microsoft search | 3–15 × 30 | – | 2–4 × 90 | – | 0–2 × 15 | 1 × 25 |
| Meta feed | 1–5 × 255 (advised 40) | – | 0–5 × 255 (advised 30) | 1–5 × 1,024 (advised 125) | – | 1 × 75 |
| TikTok feed | – | – | – | 1–5 × 100, no emoji | – | 1 × 40 |
| LinkedIn feed | 1 × 200 (advised 70) | – | 0–1 × 300 (advised 100) | 1 × 3,000 (advised 150) | – | 1 × 100 |

Google and Microsoft count a wide character (Chinese, Japanese, Korean) as two (`double_width`).
`CAPABILITIES.texts` has the same numbers; TADS tests that both agree.

**AI task `ads.text`** (`packages/server/src/ai/ads-text/`), through `askModel`, with no tool:

```ts
export interface AdsTextInput {
  platform: AdsPlatform; textKind: TextKind; language: string; categories: Category[];
  goal: 'leads' | 'calls' | 'sales' | 'visits';
  business: { name: string; what: string; where: string; tone: string | null };
  offer: string | null; audience: string;
  /** Search only. */
  keywords: string[];
  facts: TextFacts;
  /** Texts not to repeat, with what tests said. */
  earlier: { text: AdText; verdict: 'better' | 'worse' | 'unknown' }[];
  /** 1 to 3. */
  variants: number;
}
export type AdsTextOutput =
  | { ok: true; texts: { text: AdText; tries: number; warnings: TextIssue[] }[] }
  | { ok: false; reason: 'ai_off' | 'allowance' | 'refused' | 'not_valid'; issues: TextIssue[] };
export function writeAdTexts(db: TenantDb, actor: Actor, input: AdsTextInput): Promise<AdsTextOutput>;
```

The model answers `{ texts: AdText[] }`. The checker runs; issues go back with code, field and
length; at most 2 repairs; then failing single lines are dropped if enough remain, else `not_valid`.
All input strings are given as data between markers and called untrusted.

### 14.8 Ports between server tracks

```ts
/** TADY gives it, TADS takes it: packages/server/src/advertising/funds-port.ts, word for word in both; the later merged keeps one. */
export interface FundsPort {
  /** Inside the claim's transaction. received: 'received' + 'adjusted' + 'absorbed' less 'refunded' and 'disputed', without fee and tax. */
  view(tx: TenantWriteTx): Promise<{ receivedMinor: number; currency: string } | null>;
  /** Starts or changes the monthly collection. The higher budget holds only when `paid`. */
  setBudget(db: TenantDb, actor: Actor, input: { budgetMinor: number; currency: string }): Promise<
    | { ok: true; paid: boolean; chargeMinor: number; paymentUrl: string | null }
    | { ok: false; reason: 'fee_not_set' | 'no_customer' | 'currency' }>;
  summary(db: TenantDb): Promise<{ leftMinor: number; feeMinor: number; feeBp: number; nextChargeOn: string | null; nextChargeMinor: number } | null>;
  stop(db: TenantDb, actor: Actor, input: { refundNow: boolean }): Promise<void>;
  /** Settled spending of a managed account's day; the same day again books only the difference. */
  bookSpend(tx: TenantWriteTx, input: { accountId: string; day: string; spendMinor: number; currency: string }): Promise<void>;
}
export function registerFundsPort(port: FundsPort): void;
export function fundsPort(): FundsPort | null;

/** TADS: packages/server/src/advertising/binding.ts */
export interface AdsBinding {
  platform: AdsPlatform;
  connectorKey: string;
  /** 'advertising.google' and so on. */
  feature: string;
  wire: AdsWire;
  /** Settings the platform wants that the plan does not name. */
  prepare?(ctx: WireContext, action: ChangeAction): ChangeAction;
  leads: { pollMinutes: number } | null;
  results: { waitMinutesAfterClick: number } | null;
}
export function registerAdsBinding(binding: AdsBinding): void;
export function applyChange(env: ApplyEnv, change: Change): Promise<
  | { outcome: 'applied'; externalId: string | null }
  | { outcome: 'failed' | 'unknown'; error: WireError }>;
```

`TenantWriteTx` is the type of `@erp/db` (`contract.ts`). The charged amount: `fee =
roundHalfAway(media × feeBp / 10,000)`. What is left for advertising: received less all spending
booked and reported. `applyChange` is the only caller of operations with `effect: 'change'` outside
`WireManager`, and only the job calls it, after a claim. Results wait 6 hours after the click on
Google, and 2 hours after a new conversion on Microsoft. Leads are polled every 5 minutes, on LinkedIn
every 10.

### 14.9 Planner (TADA)

```ts
export interface AdBrief {
  what: string; where: PlanPlace[]; customers: string; goal: Goal;
  language: string; websiteUrl: string;
  offer: string | null; phone: string | null; proven: string[]; brands: string[]; otherBrands: string[];
  categories: Category[]; fileIds: string[];
  /** Where each value came from, for staff. */
  sources: Readonly<Record<string, 'knowledge' | 'organization' | 'crm' | 'staff' | 'guess'>>;
}
```

`gatherBrief(db)` fills it without asking anybody: knowledge items by category (`services`,
`service_area`, `hours`, `licenses`, `differentiators`, `pricing`, `brands`, `reviews`), the
organisation's name, address, language and domains, and counts from the CRM (never people). `goal`
is `leads` unless the site sells directly. A missing website, place or service is a staff task
`brief_incomplete`; nothing starts on guesses about these three. Categories are found by rule from
the trade and the services, and in doubt the restricted one is taken.

The task `ads.plan` answers only what needs language and judgement: for each account a rule chose,
the campaign ideas (kind, themes, keywords with match, negatives, facets, the message per ad group).
Code does the rest: platforms (A15 and the staff table), account limits, `largestDaily` for budgets,
dates, bids (`max_conversions` when a conversion exists, else `max_clicks`), keys, texts through
`writeAdTexts`, media by the files' ratios. Then `checkPlan`, `checkAdText` and the guard on the
difference; problems go back at most twice. Without fitting images it leaves out the kinds that need
them. A valid plan launches by itself in mode `automatic`; one that stays invalid is a staff task.
