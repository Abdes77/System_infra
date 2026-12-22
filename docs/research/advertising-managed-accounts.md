# Advertising accounts we create, run and pay for our customers

Research date: 21 December 2026. This adds to [advertising-apis-search.md](advertising-apis-search.md) and [advertising-apis-social.md](advertising-apis-social.md), which cover accounts the customer already owns.

The case studied here: a customer sets a monthly budget and switches advertising on. It has no account with any platform. We hold a manager account on each platform, create one advertising account per customer, pay the platform, and collect the budget in advance through Stripe with a percentage fee.

## Summary in plain language

- **The model is possible, but no platform lets a new company do all of it by software from the first day.** Each one asks for something first: money already spent, a business check, an approval or a contract.
- **TikTok fits best on paper.** Software can create the account, move prepaid money into it (a hard limit), and run ads under a name and picture we set. The customer needs no TikTok account.
- **Google fits well after a start-up period.** Creating accounts by software needs more than $1,000 of past spend. The hard account budget needs monthly invoicing, which needs a business at least one year old and $5,000 of spend in each of three months.
- **Meta cannot start with nothing.** Every advertiser needs a Facebook Page. The ordinary route creates only 5 ad accounts by API. The route made for our case needs a Meta representative, a credit line with Meta, and one Facebook login by the customer.
- **Microsoft needs a special "aggregator" approval** to create customers by API. An account made under us can never be unlinked from us.
- **LinkedIn needs a LinkedIn Page.** Software can create accounts at the higher access level, but we found no payment call and no account-wide spending cap that software can set.
- **Amazon, Pinterest and Snapchat:** Amazon wants an employee of the business to register, unless the agency has special status. Pinterest wants the brand's approval, and bills the brand, not us. Snapchat looks workable.
- **Our percentage fee must be visible.** Google wants it in writing before the first purchase and on every invoice. Meta wants it separated from ad spend on request from 3 February 2027.
- **Stripe has no wallet for our purpose.** We must keep our own ledger of each customer's advertising money.
- **Our advice:** begin with Google and TikTok, with staff helping at account opening. Add Meta after its approval. Apply for all approvals now, because they take the longest.

## How far to trust this document

| Mark | Meaning |
|---|---|
| **[read]** | Read on the vendor's own page on 21 December 2026. |
| **[search]** | From a search extract of the vendor's page. The page itself was not opened. Check it before code depends on it. |
| **not confirmed** | Not found, or sources disagree. |
| **Our reading** | Our conclusion, not a vendor's statement. |

- No call was tried against a live account. All facts come from documents.
- LinkedIn's own help site and TikTok's terms and billing pages could not be read. Those facts are [search].
- Amazon's guides were read as text files on the content host that Amazon's documentation site points to.
- Contracts can differ from public pages. A platform representative can also grant or refuse things that are not written down.

---

## 1. Google Ads

### Creating the account
- Call: `CustomerService.CreateCustomerClient`, with our manager account as `customer_id`. Required: name (`descriptive_name`), `currency_code`, `time_zone`. Currency and time zone can never be changed. [read] ([create account][g-create])
- The page lists no address, tax number or website among the fields. Inviting a user in the same call is for approved accounts only; others use `CustomerUserAccessInvitationService` afterwards. [read] ([create account][g-create])
- **The call is "available only to advertisers who have spent more than $1,000 USD and are in good standing".** [read] ([create account][g-create])
- No separate approval step for a new account is described. Verification can come later (see below).

| Limit | Value |
|---|---|
| New accounts per week | 2,500 [read] ([limits][g-limits]) |
| Accounts set up for billing per week, monthly invoicing | 1,500 [read] ([limits][g-limits]) |
| Accounts set up for billing per week, automatic or manual payments | **15** [read] ([limits][g-limits]) |
| Active accounts, best month under $10,000 in the last 12 months (or no spend) | **50** [read] ([manager limits][g-mcc]) |
| Active accounts, best month from $10,000 to under $500,000 | 2,500 [read] ([manager limits][g-mcc]) |
| Active accounts, best month above $500,000 | no stated limit [read] ([manager limits][g-mcc]) |
| All linked accounts, active or not | 85,000 [read] ([manager limits][g-mcc]) |

The limit is set at the top manager account. Reaching $10,000 in one month keeps the higher limit for at least the next 12 months. [read] ([manager limits][g-mcc])

### Paying
- **The billing calls work only with monthly invoicing.** This covers billing setups, account budgets and invoices. [read] ([billing overview][g-bill])
- With invoicing, software links an account to our payments account with `BillingSetup`. Several accounts can share one payments account and one invoice. [read] ([billing setups][g-setup])
- **Consolidated billing** puts many accounts on one invoice from one paying manager. It needs monthly invoicing. One invoice holds one currency and at most 50,000 accounts. Google says it "isn't available to media agencies" and is no longer offered to advertisers in France. [read] ([consolidated billing][g-consol])
- The same page says agencies and resellers use it. The two statements do not fit well together. Ask Google whether our company qualifies. [read] ([consolidated billing][g-consol])
- Eligibility for invoicing: registered for at least one year, and at least $5,000 of spend in any three of the last 12 months. Spend on earlier accounts does not count. The application goes through a Google contact or a form. [read] ([apply][g-invoice])
- **Before invoicing:** staff can create accounts in the manager screens and attach a payments profile there, on prepay or postpay. So our card can pay for children, but not through the API. [read] ([create from a manager][g-ui])

### Hard limit per customer
- `AccountBudgetProposalService` creates, changes or ends an account budget with `proposed_spending_limit_micros`. Google reviews it, typically in under one hour. The approved `AccountBudget` limits the whole account. [read] ([account budgets][g-budget])
- This needs monthly invoicing. Before that, we have only campaign budgets and our own watch.

### Identity and what the customer must do
- Ads point to a website. No Google page or profile is needed. **Our reading:** advertising can start with a website and a business name.
- **Advertiser verification.** Google says all advertisers must verify in the end. It may pause an account that misses its deadline. Some trades need more, for example locksmiths, garage services, finance and health care. [read] ([about verification][g-verif])
- An agency must say that it is an agency. It gives its own details first, then the client's. It can send the client a link, or **complete the task for the client**. The client's legal name must match its documents. [read] ([agency verification][g-agverif])
- We also select or create a payments profile for the client. This does not change who pays. The client's name then appears on the ads. Review takes up to 5 business days, in rare cases 30. [read] ([agency verification][g-agverif])
- Ads can run before verification while no deadline has been set. [read] ([agency verification][g-agverif])
- **Local campaigns.** Showing an address or map uses a link to the customer's Google Business Profile. For a profile we do not manage, Google emails the profile's address, and that person must approve. [read] ([link a profile][g-gbp])
- A business that travels to customers and has no shop cannot use this link. Unverified or suspended locations do not work either. [read] ([linking problems][g-gbpfix])

**Smallest customer action:** none to start. Later: legal documents for verification, and one approval for the Business Profile.

### Rules
- Each end customer needs its own Google Ads account. Verifying a customer's account as if it were ours is a violation. [read] ([third-party policy][g-third])
- Tell new customers about the management fee **in writing before each first purchase**, and **show it on all customer invoices**. [read] ([transparency][g-transp])
- When we share Google costs, we report the exact amount Google charged, without our fee. If our terms with Google require a monthly report, it must hold costs, clicks and impressions per account. [read] ([transparency][g-transp])
- Reports over several networks must show Google separately. Give a customer its Google Ads customer ID when it asks. [read] ([transparency][g-transp])
- If 80% or more of our customers spend under $1,000 a month, we must share Google's [notice on working with third parties][g-notice]. The link must be easy to see on our website and go to customers at each new sale or renewal. [read] ([transparency][g-transp])

### Suspension and leaving
- "Accounts related to the suspended account may be suspended." Serious violations cause suspension without warning; others get at least 7 days' warning. [read] ([suspensions][g-susp])
- An older extract speaks of accounts "linked to the same manager account". The current page no longer says that. [search] ([older page][g-suspold])
- Too many violations across our customers can also count as a violation by us as a partner. [read] ([third-party policy][g-third])
- A client's admin can unlink from a manager at any time. [read] ([manager accounts][g-mccabout])
- With invoicing, "Change who pays" moves an account to a new agency's manager. We start it as admin of the paying manager. The new agency has 7 days to accept. [read] ([transfer a client][g-transfer])
- **Our reading:** a leaving customer can keep its Google account and history. For an account on our card, it replaces our payment method with its own. The exact steps for that case are not confirmed.

---

## 2. Meta (Facebook and Instagram)

### Two routes

**Route A: ordinary ad accounts in our own business.**
- Call: `POST /{business_id}/adaccount`. Required: `name`, `currency`, `timezone_id`, `end_advertiser`, `media_agency`, `partner`. The end advertiser cannot be changed after it is set. [read] ([ad account call][m-adacc])
- **"Ad account creation using the API is limited to 5 ad accounts."** More must be made by hand. [read] ([ad accounts guide][m-five])
- By hand there is also a limit. Every advertiser has one ad account until its first payment succeeds. After that Meta "may" allow more. [read] ([create an account][m-one]) The later numbers are not published on the pages we read.
- Error 3979 means that the business has reached its limit for now. **Error 3980 means that no new account can be made because an existing account is in bad standing or in review.** [read] ([ad account call][m-adacc])

**Route B: the "2-Tier Business Manager" solution.** Meta describes it for companies that run campaigns for many small businesses and settle the bill with Meta themselves. [read] ([onboard at scale][m-scale])
- **Access is limited. "Contact your Meta representative to request access."** [read] ([2-Tier overview][m-2tier]) A business cannot ask for a Meta account manager. Meta contacts those it chooses. [read] ([apply for invoicing][m-apply])
- Our parent business must own the app and a credit line. The app needs App Review and Standard Access to ads management. [read] ([parent setup][m-parent])
- Steps for each customer: [read] ([child setup][m-child])
  1. The customer logs in with Facebook as admin of its Page.
  2. We create its child business with `POST /{parent}/owned_businesses`, using the customer's own token and its Page.
  3. We share our credit line with `POST /{credit line}/owning_credit_allocation_configs`, with an optional amount.
  4. We create the ad account in the child business with that credit line as `funding_id`. This cannot be changed later.
- One person can have up to 5 child businesses, each with its own Page. [read] ([child setup][m-child])
- The customer has no access to the child business unless we give it. [read] ([child setup][m-child])

### Paying
- Monthly invoicing is only for businesses that Meta finds eligible. A banner in Meta Business Suite tells them. No minimum spend is published. [read] ([apply for invoicing][m-apply])
- Invoices are due within 30 days. If the credit line is used up, ads pause, even before the invoice exists. [read] ([credit lines][m-credit])
- We can share our credit line with another business, and we stay responsible for all spend. [read] ([credit lines][m-credit])
- By default each ad account gets its own invoice. An invoice group joins them. [read] ([credit lines][m-credit]) One group holds at most 10,000 accounts. [read] ([invoice groups][m-group])
- Without a credit line, a payment card is added by hand in Meta's screens. Only the credit line works by API. [read] ([child setup][m-child])
- Prepaid money sits in an "Advertiser Balance". It is not refundable, except where law or Meta's terms say so. [read] ([Self-Serve Ad Terms][m-terms])

### Hard limit per customer
- `spend_cap` on the ad account stops all delivery when it is reached. It counts spend from the time it is set. Value 0 means no cap. `spend_cap_action` resets or deletes it. [read] ([ad account fields][m-fields])
- Route B adds a second limit: the credit amount given to each child. Without an amount, the credit is divided equally among children. [read] ([change the credit][m-loc])

### Identity and what the customer must do
- "Every advertiser will need to have a Facebook Page created before they can advertise." [read] ([restrictions][m-restrict])
- **We cannot create the Page by API.** The call works only for test users or for apps approved by a Meta representative. [read] ([Page creation][m-page]) We must not charge for creating or claiming a Page. [read] ([developer policies][m-policy])
- For an existing Page, we ask with `POST /{business_id}/client_pages`. The Page admin must accept. If many people report our requests as spam, our business can be locked. [read] ([Pages guide][m-pages])
- **Instagram needs no extra account.** With advertiser rights on a Page we can create a hidden, Page-backed account: `POST /{page_id}/page_backed_instagram_accounts`. [read] ([Instagram with Pages][m-ig])
- There is also a route without a Page: the customer connects an Instagram professional account and an ad account. Those ads run only on Instagram. The guide describes ad accounts that the client shares, so it fits the connected mode. [read] ([Instagram without Pages][m-ignopage])

**Smallest customer action:** have a Facebook Page, then log in with Facebook once and agree (route B), or accept our request for the Page (route A). Advertising cannot start with only a website and a name.

### Rules
- One end advertiser per ad account. An ad account must never be handed to a different client. [read] ([developer policies][m-policy]; [Advertising Standards][m-standards])
- **From 3 February 2027**, when a customer asks, we must state what we spent on Meta separately from our fee, how the fee works, and the settings or results of the campaign. Meta may give the customer this itself if it suspects that we do not. [read] ([developer policies][m-policy])
- Show Meta results separately from other platforms. [read] ([developer policies][m-policy])
- **Data rule:** use a customer's campaign data only for that customer's Meta campaign. Do not mix Meta data with campaigns on other platforms, unless a product's terms allow it. [read] ([developer policies][m-policy])
- We must have authority to bind the customer to Meta's terms. **Meta may hold us responsible if the customer breaks them.** Meta may send campaign reports to the customer. [read] ([Self-Serve Ad Terms][m-terms])
- The customer must agree to Meta's terms. [read] ([developer policies][m-policy])

### Suspension and leaving
- Meta can restrict a business portfolio, an ad account, a Page or a person. A restricted portfolio cannot advertise. [read] ([restrictions][m-restrict])
- We found no text that says a child's restriction automatically spreads to the parent. Meta does act against accounts and businesses with repeated violations, and it can stop the creation of new ad accounts. [read] ([account integrity][m-integrity]; [restrictions][m-restrict])
- After six months disabled for a policy violation, an account cannot be restored and unused prepaid money may be lost. [read] ([restrictions][m-restrict])
- An owned ad account cannot be removed from our business. [read] ([ad accounts guide][m-five]) **Our reading:** a leaving customer keeps its Page, but starts a new ad account. Moving a child business to the customer is not confirmed.

---

## 3. Microsoft Advertising

### Creating the account
- Call: `SignupCustomer` (Customer Management API). It creates a customer and its first account under our parent customer. [read] ([SignupCustomer][ms-signup])
- **It needs the Aggregator role**, "offered to a limited set of partners". We ask through an account manager or the partner program. [read] ([hierarchy and permissions][ms-hier]) The call's own page says it is generally available. We trust the stricter page until Microsoft answers.
- Customer fields: name, address, market country, market language, industry. Account fields: name, currency (fixed later), business address; time zone and tax details are optional. [read] ([SignupCustomer][ms-signup]; [account fields][ms-account])
- An aggregator gives **its own** registered address as the business address. An agency gives the client's legal address. The address decides the tax. [read] ([account fields][ms-account])
- `AddAccount` adds accounts under our own customer without that role. Microsoft says resellers should "typically" use `SignupCustomer`. [read] ([AddAccount][ms-add])
- Alternative: the customer or we open a normal account, and we link it with `AddClientLinks`. A Super Admin of the account must accept within 30 days. [read] ([AddClientLinks][ms-link]; [agency process][ms-agency])
- The number of accounts that can be linked is "temporarily" limited. The number is not published. [read] ([agency process][ms-agency])

### Paying
- An aggregator is invoiced for all its customers. [read] ([SignupCustomer][ms-signup])
- Monthly invoicing in the US: registered for one year, an active account in good standing for one year, **at least $5,000 a month over the last 12 months**, one account with completed business verification, and a credit check. Approval can take up to two business days. [read] ([apply][ms-apply])
- Microsoft advises a credit line of about twice the monthly spend, because the next month runs while the invoice is open. [read] ([monthly invoicing][ms-invoice])
- Without invoicing, one credit card can fund **at most 20 accounts**. [read] ([agency help][ms-agencyhelp])
- A prepaid account stops when its money is gone. That is a natural hard limit. [read] ([how billing works][ms-billing]) A call to add funds was not found: not confirmed. The link page also says that prepaid accounts cannot be managed by agencies. [read] ([AddClientLinks][ms-link]) A help page says that they can. [read] ([how billing works][ms-billing])

### Hard limit per customer
- With invoicing: an insertion order with `SpendCapAmount`, a start and an end date, through `AddInsertionOrder`. An invoiced account needs an active one to show ads. The cap **excludes taxes**. Repeating orders exist only in the screens. [read] ([insertion order][ms-io])
- Without invoicing: campaign budgets and our own watch.

### Identity and what the customer must do
- No page or profile is needed. **Our reading:** a website and a business name are enough to start.
- Identity verification comes when Microsoft asks for it. Most new accounts get 30 days. The stated result of failing is that ads may stop in Europe. Some payment methods need it before ads run anywhere. [read] ([identity verification][ms-aiv])
- **A linked managing partner can apply for the customer.** It needs the customer's business documents, proof that the customer owns its web domain, and a code sent to the business email. [read] ([identity verification][ms-aiv])

**Smallest customer action:** none to start. If verification is asked for: documents, proof of the domain, and the emailed code.

### Rules, suspension and leaving
- Each client should have a separate account. [read] ([agency help][ms-agencyhelp])
- **An account created under our manager cannot be unlinked.** A customer that leaves must build a new account. Microsoft recommends that the client has its own account and links to the agency. [read] ([agency process][ms-agency])
- Unlinking a linked account that we pay for can pause it for up to 3 hours. [read] ([agency help][ms-agencyhelp])
- A rule on showing our fee, and whether a suspension spreads: not confirmed.

---

## 4. TikTok

### Creating the account
- Call: `POST /open_api/v1.3/bc/advertiser/create/`, inside our Business Center. It makes one account at a time and needs an admin. The US is supported. [read] ([create an account][t-create])
- Required: Business Center id; account name (up to 100 characters), currency, time zone and type; the customer's company name, industry and registered area. [read] ([create an account][t-create])
- An **agency** Business Center must also send the customer's website (`promotion_link`). A "direct" one must not send it. [read] ([create an account][t-create])
- Tax details can be sent. Licence documents are listed only for China, Hong Kong, France, Brazil and Mexico. The old `industry` field ends on 1 February 2027; use `industry_id`. [read] ([create an account][t-create])
- Limit: 10,000 accounts per user over all Business Centers, plus daily and total limits per Business Center. [read] ([create an account][t-create]) The numbers per Business Center were not confirmed.
- TikTok reviews each account and can reject it. We correct and send again with `/advertiser/update/`. [read] ([create an account][t-create])
- Opening a Business Center needs a check of our own business. [read] ([Business Center accounts][t-bc]) How we get the agency type: not confirmed. Some types are not self-service. [read] ([Business Center types][t-types])

### Paying and the hard limit
- **Prepaid transfer:** `POST /open_api/v1.3/bc/transfer/` moves money from our Business Center to an account (`RECHARGE`) or back (`REFUND`). A `request_id` prevents double transfers. There is a minimum amount. It needs the finance manager right. [read] ([process a payment][t-pay])
- **Our reading:** this is the cleanest hard limit of all platforms. An account cannot spend money it does not have.
- Taking money back works after the account has had no spend for 3 hours. Ad credit cannot be taken back. [read] ([adjust a balance][t-adjust])
- **Balance Sharing** is the second way: all accounts use one balance, each with a budget that pauses its ads. It is only for monthly invoicing. At most 10 changes per account per day. **Once switched on, there is no way back.** [read] ([finance][t-fin]; [balance allocation][t-alloc])
- Monthly invoicing needs an account in good standing for six months, a payment history, and regional spend levels that are not published. [search] ([credit line][t-credit])
- A Business Center has one currency and does not convert. [read] ([Business Center questions][t-faq])

### Identity and what the customer must do
- `POST /open_api/v1.3/identity/create/` makes a custom identity: a display name and an optional picture. **No TikTok account is needed.** [read] ([create an identity][t-identity])
- Old-style campaign creation ends on 1 January 2027 (see [advertising-apis-social.md](advertising-apis-social.md)). Whether the new automatic campaigns accept a custom identity is **not confirmed**. Test this first.

**Smallest customer action:** none. We need its website, legal name, industry and consent.

### Rules, suspension and leaving
- An agency agrees to pay for all ads it orders for an advertiser. TikTok may ask for written proof that the customer agreed. [search] ([Advertising on TikTok][t-terms])
- "For agency accounts, suspended accounts can't be used to create new ad accounts or add money to ad accounts." After a first violation there are 30 days to fix or appeal. [read] ([suspended accounts][t-susp]) Whether one customer's suspension spreads: not confirmed.
- For a suspended account, TikTok decides whether to refund prepaid money and may keep up to **10%**. [read] ([refund when suspended][t-refund])
- An account can move to another Business Center, by hand only and not for everyone. The new owner needs the same currency. Campaigns pause, and money does not move between companies. [read] ([transfer accounts][t-transfer])
- Closing an account by API is permanent. The balance returns to us. It needs three days without delivery and no open bills. [read] ([disable an account][t-disable])
- A public rule on showing our fee: not confirmed.

---

## 5. LinkedIn

- **Create:** `POST https://api.linkedin.com/rest/adAccounts` with a name and type `BUSINESS`. Currency is US dollars unless set. `reference` names the LinkedIn Page or company advertised. [read] ([accounts][l-acc])
- **Access:** the Development level cannot create real accounts. The Standard level can create unlimited accounts. LinkedIn decides who gets it. [read] ([access levels][l-access])
- **Payment:** the person who creates the account becomes its billing admin, and that person is billed. There is one per account. [read] ([getting started][l-start]) We found no call that adds a card or invoicing. **Our reading:** staff add the payment method in Campaign Manager for each account.
- **Invoicing:** at least $3,000 a month for two months in a row in the last year, a credit check and LinkedIn's Business Manager. It is set up per ad account and is "not an agency credit line". [search] ([invoicing][l-inv]; [agency questions][l-faq])
- **Hard limit:** no account-wide cap that we can write was found. Campaign groups have a `totalBudget` (with an end date) and a `dailyBudget`. [read] ([campaign groups][l-groups]) **Our reading:** one campaign group per customer and month can act as the limit.
- **Identity:** sponsored content runs from a LinkedIn Page. The Page's super admin must give a person of ours the right to post sponsored content. [read] ([getting started][l-start]) They must first be connected on LinkedIn. [search] ([Page roles][l-roles]) Text ads without a Page: not confirmed.
- **Smallest customer action:** have a LinkedIn Page and give one person of ours a role on it. This cannot start with only a website and a name.
- **Rules for agencies, spread of suspensions, moving an account to the customer:** not confirmed. LinkedIn's help site was not open to us.

---

## 6. Amazon Ads, Pinterest, Snapchat

**Amazon Ads.** Accounts can be created by API, also for US businesses that do not sell on Amazon: `POST /adsAccounts`, or the newer `POST /adsApi/v1/create/advertiserAccounts`. It needs the legal name, phone, website and address, and acceptance of Amazon's agreement. The first guide says that only an employee may register the business. Agencies "without special status" must ask the client to do it. There is a limit on accounts that Amazon does not reveal. [read] ([account creation][a-create]; [registration][a-reg]) Billing details and payment methods can be set by API. [read] ([billing][a-bill]) Whether our card may pay for a client's account, and a hard account cap: not confirmed. Smallest customer action: sign in with an Amazon login and accept, unless we get the special status.

**Pinterest.** `POST /ad_accounts` makes an account owned by a user, at most 50 per user. [read] ([create][p-create]) The agency route is a request to the brand's Pinterest business. The brand must already be our partner, and the account exists only after the brand accepts. We then own the account, **but "the advertiser is billed for spend"**. If the brand leaves, it loses the account. [read] ([agency-owned accounts][p-aoaa]) So the agency route does not fit "we pay". The customer also needs a Pinterest business account. An account-wide cap: not confirmed.

**Snapchat.** `POST /v1/organizations/{organization_id}/adaccounts` with name, advertiser, currency, time zone, type, billing type and funding source. The funding source belongs to our organization. `agency_representing_client` must be `true`, or the account may be suspended. With billing type `IO`, `lifetime_spend_cap_micro` is required and gives a hard cap. [read] ([ad accounts][s-acc]) A cap for card-paid accounts, and starting without a customer profile: not confirmed.

---

## 7. Taxes, invoices and collecting the money

**This section is not legal or tax advice.** An accountant and a lawyer must confirm it.

### What the platforms send us
- The bill payer gets the invoice. With consolidated billing (Google), an aggregator role (Microsoft) or a credit line (Meta), that is our company, not the customer.
- Google gives invoices as data and PDF through `InvoiceService.ListInvoices`, with detail per account. [read] ([invoices][g-inv])
- Microsoft bases tax on the account's business address, and spending caps exclude taxes. [read] ([account fields][ms-account]; [insertion order][ms-io]) So a $500 budget can cost us more than $500 where tax applies.
- **Questions for the accountant:** do we buy and resell, or do we pay on the customer's behalf? That decides our revenue, our sales tax and the text of the invoice. Is prepaid advertising money a debt to the customer until it is spent? What do state rules say about money that is never claimed?

### What Stripe offers

| Tool | What it is | Fit |
|---|---|---|
| Customer invoice balance | A ledger of credits and debits. It lowers the next invoice in the same currency. It is not money. [read] ([balance][st-bal]) | Good for a small credit next month. Not a store of ad money. |
| Billing credits | Prepaid credit for usage prices measured with Meters. "It isn't a cash balance, gift card, or digital wallet." [read] ([balance][st-bal]) | Poor fit. |
| Cash balance | Holds money from bank transfers only. [read] ([balance][st-bal]) | Only for customers who pay by bank transfer. |
| "Add funds" to Stripe | Puts **our** money into our own Stripe balance, for example to cover refunds. [read] ([add funds][st-add]) | Not a customer top-up. |
| Saved card, charged later | A saved payment method is charged when the customer is away. [read] ([save and reuse][st-save]) | **The base of our design.** |

- To charge a saved card later, our terms must hold the customer's agreement to these payments, and we must keep a record of it. The bank can still ask the customer to confirm a payment. [read] ([save and reuse][st-save])
- Stripe's new Off-Session Payments API, with automatic retries, is still a public preview. [read] ([off-session][st-off])
- **Refunds of unspent money** go only to the original payment method, and never above the original charge. **Stripe does not return its processing fee.** If our Stripe balance is too low, a card refund waits. After 45 days it fails. [read] ([refunds][st-ref])
- Refunds of bank transfers may need the customer's bank details within 45 days. [read] ([bank transfer refunds][st-bank])
- A refund uses our Stripe balance. By then the money may already be paid out or sit in a platform account. **Our reading:** keep a reserve.
- **Stripe Tax codes:** `txcd_20060002` "Advertising Services" and `txcd_10701000` "Website Advertising". [read] ([tax codes][st-tax]) Which one fits, and whether our fee needs another code, is for the accountant.

### Our reading: a safe money flow
1. Charge the month's budget and our fee as **two separate lines** on one invoice.
2. When the payment has succeeded, write the budget to our own ledger, per customer.
3. Only then raise the limit at the platform, never above the ledger.
4. Import the exact cost per platform every day and subtract it.
5. Carry unspent money over, or refund it when the customer leaves. Wait for the final platform cost first.
6. Card disputes can come after the money was spent. The loss is then ours. Start new customers with small budgets.

---

## (a) Comparison

| Platform | Create account by API | Manager can pay for child accounts | Hard limit per child by API | What the customer must still do once | Main rule to respect |
|---|---|---|---|---|---|
| **Google Ads** | Yes, after more than $1,000 of spend | Yes. By API only with monthly invoicing; before that by staff | Yes, account budget, only with invoicing | Nothing to start. Later: documents, Business Profile approval | Fee in writing before purchase and on every invoice; report exact Google cost |
| **Meta** | Limited: 5 accounts, or the 2-Tier route with approval | Yes. By API only with a credit line | Yes, `spend_cap`; also the credit share per child | Have a Page and log in or accept once | One advertiser per account; keep Meta data and reports separate |
| **Microsoft** | Limited: Aggregator role | Yes. One card pays for at most 20 accounts | Yes, insertion order, only with invoicing | Nothing to start. If asked: documents and an emailed code | One account per client; cannot be unlinked |
| **TikTok** | Yes, inside a verified Business Center, with review | Yes, prepaid balance or invoicing | Yes, money transfer per account | Nothing (custom identity) | Written consent; the agency pays for everything |
| **LinkedIn** | Yes, at the Standard level | Yes, set per account by staff (our reading) | No account cap; campaign group budget | Have a LinkedIn Page and give us a role | Not confirmed |
| **Amazon Ads** | Limited: client registers, or special agency status | Not confirmed | Not confirmed | Amazon login and agreement | Only an employee may register the business |
| **Pinterest** | Limited: the brand must accept | No, on the agency route the brand is billed | Not confirmed | Business account, partner link, acceptance | The agency owns the account |
| **Snapchat** | Yes | Yes, our organization's funding source | Yes for `IO` billing only | Not confirmed | Mark the account as an agency account |

## (b) What must be staff work

**All platforms:** open and verify our own manager account, apply for API access, sign contracts, add the first payment method, pay invoices, answer appeals, and check each new customer's business and trade before the first ad.

- **Google:** spend the first $1,000 on staff-made accounts. Attach payment to each account in the screens until invoicing is approved. Apply for invoicing. Complete or send verification. Start "Change who pays" when a customer leaves.
- **Meta:** seek a representative, the 2-Tier access and the credit line. Pass App Review. Without the 2-Tier route: create accounts above 5 by hand and add cards by hand. Help customers who have no Page.
- **Microsoft:** ask for the Aggregator role. Apply for invoicing. Do identity verification with the customer's documents. Spread accounts over cards while the 20-account limit applies.
- **TikTok:** verify the Business Center and get the agency type. Put money into the Business Center. Correct rejected accounts. Move accounts to a leaving customer.
- **LinkedIn:** ask for Standard access. Add payment to every account. Set up the Page role with each customer. Apply for invoicing per account.
- **Amazon:** ask for the special agency status. **Pinterest:** talk to Pinterest about billing before any build. **Snapchat:** set up the funding source; ask for `IO` billing.

## (c) The surprises

1. **The safest controls come last.** At Google and Microsoft the hard account limit needs monthly invoicing, and invoicing needs a year in business and thousands of dollars a month. At the start, our own watch is the main protection.
2. **Growth is capped by old spend.** Google allows 50 active accounts and 15 billing setups a week until we qualify for more. Microsoft allows 20 accounts per card.
3. **Meta's 5-account limit** makes the ordinary route useless for a service with many customers. The other route depends on a representative whom we cannot request.
4. **"The customer does nothing" is untrue for Meta and LinkedIn.** The sign-up flow needs an optional step: "Connect your Facebook Page". Until it is done, the budget goes to other platforms.
5. **Meta's data rule touches our budget splitter.** Meta forbids mixing its data with campaigns on other platforms. An automation that moves money between platforms by comparing results may break this. Ask Meta, or a lawyer, before building it. A fixed split, changed only by our own sales data, looks safer (our reading).
6. **The fee cannot be hidden inside the budget.** The customer must be able to see platform cost and fee separately, and results per platform, even though it never chooses a platform.
7. **Verification must use the customer's identity, never ours.** So we must collect the legal name, address and business documents, even if the first screen asks only for a budget.
8. **One bad customer can hurt all.** Google may suspend related accounts. At Meta, one account in bad standing blocks new ones. Check customers before they start, and keep risky trades out at first.
9. **We carry the credit risk.** We pay platforms on invoice or card and we are liable for all spend. With invoicing, the credit line should be about twice the monthly spend.
10. **Leaving differs by platform.** Google accounts can move. TikTok accounts can move by hand. Microsoft accounts made under us stay with us. For Meta, plan for a new account. Our terms must say this plainly.
11. **TikTok's Balance Sharing cannot be undone.** Stay with transfers per account unless there is a clear reason.
12. **Unspent money can be stuck.** Meta balances are normally not refundable. TikTok may keep up to 10% for a suspended account. Move money in small steps, not a month at once.
13. **Fixed choices.** Google's currency and time zone, Microsoft's currency, Meta's end advertiser and (on the 2-Tier route) its funding cannot be changed. Ask for the time zone before creating anything.
14. **Budgets and tax.** At least one cap (Microsoft's) excludes tax. Leave a margin in every limit.

## Still open

- Does our company count as a "media agency" for Google's consolidated billing?
- Is the 2-Tier solution still open to new partners, and at what spend?
- What does Microsoft require for the Aggregator role?
- Which Business Center type will TikTok give us, and with how many accounts per day?
- Do TikTok's automatic campaigns accept a custom identity?
- Do Microsoft and LinkedIn have rules on showing our fee?
- Does Meta's data rule allow budget moves between platforms?

---

## Sources

**Google:** links below, all opened except the older suspension page. **Meta:** all opened. **Microsoft:** all opened. **TikTok:** opened except the credit line and the advertising terms. **LinkedIn:** the learn.microsoft.com pages were opened; the linkedin.com pages were not. **Amazon, Pinterest, Snapchat, Stripe:** all opened.

[g-create]: https://developers.google.com/google-ads/api/docs/account-management/create-account
[g-limits]: https://support.google.com/google-ads/answer/6372658
[g-mcc]: https://support.google.com/google-ads/answer/7526520
[g-mccabout]: https://support.google.com/google-ads/answer/6139186
[g-bill]: https://developers.google.com/google-ads/api/docs/billing/overview
[g-setup]: https://developers.google.com/google-ads/api/docs/billing/billing-setups
[g-budget]: https://developers.google.com/google-ads/api/docs/billing/account-budgets
[g-inv]: https://developers.google.com/google-ads/api/docs/billing/invoice
[g-consol]: https://support.google.com/google-ads/answer/2375371
[g-invoice]: https://support.google.com/google-ads/answer/2393035
[g-ui]: https://support.google.com/google-ads/answer/9357347
[g-verif]: https://support.google.com/adspolicy/answer/9703665
[g-agverif]: https://support.google.com/adspolicy/answer/15577076
[g-gbp]: https://support.google.com/google-ads/answer/13450314
[g-gbpfix]: https://support.google.com/google-ads/answer/14232717
[g-third]: https://support.google.com/adspolicy/answer/6086450
[g-transp]: https://support.google.com/adspolicy/answer/16489093
[g-notice]: https://support.google.com/adspolicy/answer/9457109
[g-susp]: https://support.google.com/adspolicy/answer/9841640
[g-suspold]: https://support.google.com/adspolicy/answer/2375414
[g-transfer]: https://support.google.com/google-ads/answer/13812597
[m-adacc]: https://developers.facebook.com/docs/graph-api/reference/business/adaccount/
[m-five]: https://developers.facebook.com/docs/business-management-apis/business-asset-management/guides/ad-accounts
[m-one]: https://www.facebook.com/business/help/407323696966570
[m-scale]: https://developers.facebook.com/documentation/business-sdk/common-scenarios/onboard-at-scale.md
[m-2tier]: https://developers.facebook.com/docs/business-management-apis/2tier-bm-solution
[m-parent]: https://developers.facebook.com/docs/business-management-apis/2tier-bm-solution/guides/setup-pbm
[m-child]: https://developers.facebook.com/docs/business-management-apis/2tier-bm-solution/guides/setup-cbm
[m-loc]: https://developers.facebook.com/docs/business-management-apis/2tier-bm-solution/guides/modify-loc
[m-group]: https://developers.facebook.com/docs/business-management-apis/2tier-bm-solution/guides/invoice-group
[m-apply]: https://www.facebook.com/business/help/663802094015925
[m-credit]: https://www.facebook.com/business/help/183197756325469
[m-terms]: https://www.facebook.com/legal/self_service_ads_terms
[m-fields]: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account.md
[m-restrict]: https://www.facebook.com/business/help/975570072950669
[m-page]: https://developers.facebook.com/docs/graph-api/reference/user/accounts/
[m-pages]: https://developers.facebook.com/docs/business-management-apis/business-asset-management/guides/pages
[m-ig]: https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/guides/pages-ig-account.md
[m-ignopage]: https://developers.facebook.com/documentation/ads-commerce/instagram/ads-api/guides/ig-accounts-without-pages.md
[m-policy]: https://developers.facebook.com/devpolicy/
[m-standards]: https://transparency.meta.com/policies/ad-standards/
[m-integrity]: https://transparency.meta.com/policies/community-standards/account-integrity/
[ms-signup]: https://learn.microsoft.com/en-us/advertising/customer-management-service/signupcustomer?view=bingads-13
[ms-hier]: https://learn.microsoft.com/en-us/advertising/guides/account-hierarchy-permissions?view=bingads-13
[ms-account]: https://learn.microsoft.com/en-us/advertising/customer-management-service/advertiseraccount?view=bingads-13
[ms-add]: https://learn.microsoft.com/en-us/advertising/customer-management-service/addaccount?view=bingads-13
[ms-link]: https://learn.microsoft.com/en-us/advertising/customer-management-service/addclientlinks?view=bingads-13
[ms-agency]: https://learn.microsoft.com/en-us/advertising/msa-help/hlp_ba_conc_aboutagencyclientprocess
[ms-agencyhelp]: https://learn.microsoft.com/en-us/advertising/msa-help/hlp_ba_proc_agencyenable
[ms-apply]: https://learn.microsoft.com/en-us/advertising/msa-help/hlp_ba_proc_monthlyinvoiceapply
[ms-invoice]: https://learn.microsoft.com/en-us/advertising/msa-help/hlp_ba_conc_monthlyinvoicebilling
[ms-billing]: https://learn.microsoft.com/en-us/advertising/msa-help/hlp_ba_conc_howbillingworks
[ms-io]: https://learn.microsoft.com/en-us/advertising/customer-billing-service/insertionorder?view=bingads-13
[ms-aiv]: https://learn.microsoft.com/en-us/advertising/msa-help/hlp_ba_conc_advertiseridentityverification
[t-create]: https://business-api.tiktok.com/portal/docs/create-an-ad-account/v1.3
[t-types]: https://business-api.tiktok.com/portal/docs/business-center-overview/v1.3
[t-bc]: https://ads.tiktok.com/resources/help/article/manage-ad-accounts-business-center
[t-pay]: https://business-api.tiktok.com/portal/docs/process-a-payment/v1.3
[t-adjust]: https://ads.tiktok.com/resources/help/article/how-to-manually-adjust-the-balance-for-your-ad-accounts
[t-fin]: https://business-api.tiktok.com/portal/docs/finance/v1.3
[t-alloc]: https://business-api.tiktok.com/portal/docs/manage-the-balance-allocation-of-business-centers/v1.3
[t-credit]: https://ads.tiktok.com/help/article/about-monthly-invoicing
[t-faq]: https://business-api.tiktok.com/portal/docs/business-center-faqs/v1.3
[t-identity]: https://business-api.tiktok.com/portal/docs/create-an-identity/v1.3
[t-terms]: https://ads.tiktok.com/i18n/official/article?aid=10022352
[t-susp]: https://ads.tiktok.com/resources/help/article/account-suspensions
[t-refund]: https://ads.tiktok.com/resources/help/article/how-to-request-refund-for-a-suspended-ad-account
[t-transfer]: https://ads.tiktok.com/resources/help/article/how-to-transfer-ad-accounts-in-tiktok-business-center
[t-disable]: https://business-api.tiktok.com/portal/docs/disable-an-ad-account/v1.3
[l-acc]: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11
[l-access]: https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access?view=li-lms-2026-11
[l-start]: https://learn.microsoft.com/en-us/linkedin/marketing/getting-started?view=li-lms-2026-11
[l-groups]: https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11
[l-inv]: https://www.linkedin.com/help/lms/answer/a421456
[l-faq]: https://business.linkedin.com/content/dam/lem/business/en/advertise/ads/business-manager/linkedin-monthly-invoicing-agency-faq.pdf
[l-roles]: https://www.linkedin.com/help/lms/answer/a427167
[a-create]: https://d3a0d0y2hgofx6.cloudfront.net/en-us/guides/account-management/accounts/create-accounts.md
[a-reg]: https://d3a0d0y2hgofx6.cloudfront.net/en-us/guides/account-management/registration.md
[a-bill]: https://d3a0d0y2hgofx6.cloudfront.net/en-us/guides/account-management/billing/getting-started.md
[p-create]: https://developers.pinterest.com/docs/api/v5/ad_accounts-create/
[p-aoaa]: https://developers.pinterest.com/docs/work-with-ads/manage-agency-owned-ad-accounts/
[s-acc]: https://developers.snap.com/marketing-api/Ads-API/ad-accounts
[st-bal]: https://docs.stripe.com/billing/customer/balance
[st-add]: https://docs.stripe.com/get-started/account/add-funds
[st-save]: https://docs.stripe.com/payments/save-and-reuse
[st-off]: https://docs.stripe.com/payments/off-session-payments
[st-ref]: https://docs.stripe.com/refunds
[st-bank]: https://docs.stripe.com/payments/customer-balance/refunding
[st-tax]: https://docs.stripe.com/tax/tax-codes
