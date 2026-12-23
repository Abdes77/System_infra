# Open questions for the owner

First written 5 December 2026; rewritten 7 December 2026 after the owner answered the brief's assumptions, the launch-checklist decisions and every question of sections B, C and D.

## Summary in plain language

This file lists only what is **not** decided yet, each with a default that applies until it is. Answered questions have moved out: product answers into `docs/REQUIREMENTS.md` (section 14 lists each answered number and where its answer is), launch-checklist answers into the `OWNER:` lines of `docs/DECISIONS.md`. Numbers are never reused, so other documents can still cite an answered question by its number.

Three kinds of numbers appear in the documents: questions are a letter from B to E and a number (B1, D6); work groups of `docs/plan/ROADMAP.md` are S, F, L, M or V and a number (S7, F18, L1); items of the launch checklist `docs/HUMAN_TODO.md` are two numbers (item 4.1).

**Forty-two owner questions are open**: C10, D10 and D12 below, C14 about advertising (part 41), and at the end of this file C18 (C15 to C17 were answered on 22 December 2026), C44.1 to C44.6 (part 44), C19 to C24 (part 39) and C45-1 to C45-6 (part 45), all added 22 December 2026, and C49-1 to C49-6 (part 49), C53-1 to C53-5 (part 53), C55-1 to C55-4 (part 55), C57-1 to C57-4 (part 57), added 23 December 2026. C11 to C13, also about advertising, were opened and answered on 21 December 2026 (`docs/REQUIREMENTS.md` section 16). Every other owner question is answered, including B7 and D11, which the audit that prepared `docs/plan/BUILD_ORDER.md` opened on 7 December 2026 and the owner answered the same day (`docs/REQUIREMENTS.md` section 14). The rest are checks with vendors, done by Claude before the work that depends on them.

---

## Questions for the owner

| # | Question | Why it matters | Default until answered | Before |
| --- | --- | --- | --- | --- |
| C10 | **The launch price in figures.** C1 was answered (one paid plan, priced per seat; since 22 December 2026 several plans, section 17), but no amount is written anywhere for the first (Standard) plan, so `docs/plan/COSTS.md` cannot compare cost with revenue. What is the price per seat and month, and in which currency? | The Stripe price (checklist item 5.3) and the cost model need it. | The owner types the amount into Stripe at checklist item 5.3, and Claude writes it into `docs/plan/COSTS.md` afterwards. | Checklist item 5.3 |
| D10 | **Where the standby copy of the databases lives.** The owner decided on 7 December 2026 that the standby in a second region, which meets the 4-hour target when the whole Frankfurt region is lost, is a later improvement, not a launch item (`docs/REQUIREMENTS.md` section 8). The database host has no second region inside the EU. Options: (1) the same host in London, simplest, but a copy of EU tenants' data sits in the UK (legal under the EU's adequacy decision for the UK, stated in the privacy notice); (2) another PostgreSQL host in an EU region, for example AWS in Stockholm, which also covers the loss of the database host or the account; (3) a second EU region at the same host, if it opens one. Cost: `docs/plan/COSTS.md`. | Until the standby exists, losing the whole Frankfurt region means about a day to come back, from the nightly copies (checklist item 1.12). | None chosen. The standby is built to work with any PostgreSQL host and stays switched off; its place is decided when the owner switches it on. | When the standby is switched on (`docs/plan/BUILD_ORDER.md`) |
| C14 | **Advertising platforms beyond the first five** (Google, Meta, Microsoft, TikTok, LinkedIn; part 41, `docs/REQUIREMENTS.md` section 16). The next ones (`docs/research/advertising-market.md`) each need their own approval, and some only admit partners. | Each added platform is build work and an application in the company's name. | Built in the order of the research's second tier, each only when its platform grants access; a platform that admits partners only waits for the owner to apply. | When the first five are in `main` |
| D12 | **May the server start a separate process to read a customer's document?** The import of PDFs, Word files, e-mails and photos (part 40) has to survive a file made to do harm. Measured: a 14 kB Word file held the server for 14 seconds and took 2.6 GB of memory; a PDF drawn in a thread of the server was told to stop at 5 seconds and stopped after 16.8; in a process of its own it was gone after 5 seconds every time (`docs/design/part-40-documents-review.md`, A3). The process would have no rights: it reads only its own program files, writes nothing, starts nothing, has no keys, and is ended at 5 seconds a page or 512 MB. Two security checks forbid live code to start any process (`tools/checks/script-sandbox.mjs`, `tools/checks/egress-only.mjs`); the one file they allow today is for development and tests only. Options: (a) allow one more named file, `packages/intake-docs/src/process/host.ts`, in both checks, with an independent review of that step; (b) do not allow it, and read documents in a separate small service, as Gotenberg draws PDFs, which is one more thing to run and pay for; (c) do not allow it, and leave documents and photos out until later. | Customers without any system start from documents and photos. CSV, Excel and address-book files and connected platforms are not touched. | Neither check is changed. Track TIMPU1 builds everything else and leaves that one file and the two check lines as a last step that waits; documents stay switched off. | Switching on `intake.documents` |

---

## E. Things to confirm with vendors before relying on them

The platform keeps the stack the MVP was built on (`docs/plan/STACK.md`). These checks come before the work that depends on them.

| # | Item | Default if not confirmed | Before |
| --- | --- | --- | --- |
| E1 | The sign-in library (Better Auth): passkeys, Google and Microsoft sign-in, company single sign-on (SAML and OIDC) and SCIM provisioning at the quality enterprise buyers expect. | A hosted sign-in vendor (WorkOS) behind the existing sign-in adapter for single sign-on and provisioning only. | F11, F12 |
| E2 | The email provider (Resend): sending from thousands of tenant domains with each tenant's reputation kept apart. Checked 7 December 2026: the Scale plan holds 1,000 domains, plus $20 a month per 100 more (`docs/plan/COSTS.md`); still to confirm: reputation isolation per domain. | Amazon SES behind the existing `sendEmail` adapter. | F15 |
| E3 | The database host (Neon): more than 1,000 projects when dedicated databases approach that number. Checked 7 December 2026: the Scale plan commits to 99.95 % uptime, and US regions exist (`docs/plan/STACK.md`). | Place further dedicated databases at another PostgreSQL host. | S6, S7 |
| E4 | The hosting provider (Vercel): whether traffic can be kept inside the EU (accepted for now, B1). Checked 7 December 2026: the Pro plan runs the every-minute cron, and a project takes up to 100,000 custom domains (a soft limit) (`docs/plan/STACK.md`). | Put a front door (for example Cloudflare) in front of the hosting provider. | When a customer requires EU-only traffic |
| E5 | The AI provider: can prompts and answers be excluded from retention entirely ("zero data retention") on the plan used? Checked 7 December 2026: it is arranged through Anthropic's sales team, content flagged by its safety systems may be kept up to 2 years, and requests are not processed inside the EU (`docs/plan/STACK.md`). Claude Fable 5.2, which the owner wants where a task needs it (`docs/REQUIREMENTS.md` section 10), requires Anthropic's 30-day retention and is not available under zero data retention unless Anthropic expressly authorizes it. | Assume the standard retention period and say so in the data-processing agreement. | Before AI chat is switched on |

## Added 22 December 2026 (the owner's plan of that day)

Recorded for when the owner is back; each has the default that is built until he answers.

- **C15. Who keeps an old price when a plan's price changes?** Answered 22 December 2026: "existing customers keep theirs". Was the default: a company that already pays keeps its price until staff move it.
- **C16. Does the export to other systems (TINT, TINT2, paused by the owner on 21 December 2026) resume?** Answered 22 December 2026: "stay paused". Was the default: it stays paused until he says so; the tracks that need it (TCH) wait.
- **C17. Which company provides voice for the assistant** (speech to text and back)? Answered 22 December 2026: "Choose who you think is the best provider"; chosen: Microsoft Azure Speech to start with, measured against others from the first day (`docs/DECISIONS.md`). Was the default: chosen by the design of part 46 among providers with an EU region, behind a replaceable adapter; its key is asked for in `docs/HUMAN_TODO.md`.
- **C18 (answered 23 December 2026: every screen is built now, `docs/REQUIREMENTS.md` section 23). May a plain working screen be built before the mock-ups, where a part cannot be tried without one** (the assistant's button and panel, the staff pages for offers and plans)? Default: yes, from the existing design system, replaced when the mock-up comes (`docs/REQUIREMENTS.md` section 23).

### Part 44, automations that improve themselves

Numbered by part, because several parts are designed at the same time (`docs/design/part-44.md`, section 14).

- **C44.1. Which hard limits hold for each automation?** Section 17 of the requirements gives this list to staff. Default: until staff have written the limits of an automation, a new version is tried on a small share only (at most 15 % and 500 cases), its figures are shown to them, and it does not replace the old one. A suggested list is offered to them as a draft.
- **C44.2. May a tenant's own past cases be used to try a new version inside that tenant?** Nothing but counts and grades leaves the tenant. Default: yes, built with its own feature key (`automations.replay`), which stays off until the customer contract says so; without it, new versions are tried on invented cases only.
- **C44.3. How much may the platform spend on AI in a month to improve its automations?** One amount covers everything: writing new versions, trying them on invented and past cases, and grading the ones that are being tried with customers. It is never passed. Default: 100 US dollars, changed by staff. Estimates, in dollars: one attempt at a better version 8, trying it on invented cases 3 to 20, on past cases 8, grading one version for a month 20 to 30. So 100 dollars carry about one new version of a conversation automation at a time. At the amount, writing and trying wait for the next month, and a version that is being tried stays at its share. The improver starts switched off.
- **C44.4. After a new version has won, may the old one keep 10 % of the cases for 14 days?** Only while both run can it be seen that the new one falls below the old one. Default: yes.
- **C44.5. May the results of one customer's advertising (its leads and customers, the money we allotted) help to choose how another customer's advertising is run?** Section 18 of the requirements lets totals be compared between customers; Meta's data rule, as we read it (design 41, A21), forbids it for Meta's own figures and is silent about ours. Default: no. The advertising automations are built and tried on an invented market, and no version is compared across customers until Meta or a lawyer has confirmed it in writing (`docs/HUMAN_TODO.md` 41-6, point 4) and staff release it.
- **C44.6. May a company be moved from the old to the new version of an advertising automation while the new one is being tried?** Section 17 says a company keeps the version it first saw (a default). Advertising runs once per company, so there a share can only grow by moving companies. Default: yes, once, from old to new, and back only when the new version is withdrawn; a company that leaves or stops meanwhile counts against the version it had. It has no effect before C44.5 is settled.

## Added 22 December 2026 (part 39, lead finding together with advertising)

From the design of part 39 (`docs/design/part-39.md`, section 13). Each has the default that is built until he answers.

- **C19. What does a customer pay for each business that lead finding writes to or gives to a caller?** The price covers finding it, reading its website, the letter and one reminder. Our own cost is roughly 8 to 16 US cents (an estimate). Two things follow from how the money works: our advertising fee (the percentage) is charged on this part of the budget too; and a letter that comes back or is never answered stays charged. Also: in this version only a customer that pays its advertising through us in advance can have lead finding; one that connects advertising accounts of its own, even beside ours, or wants lead finding without advertising, cannot yet, because it pays us nothing in advance. That would be a later part. Default: no price is set, and without a price lead finding does not start; staff type it in the admin app.
- **C20. Whose mailbox do the letters come from?** Default: the customer connects one mailbox of its own, once, at its own domain (not a private Gmail address, whose rules forbid such mail). The risk is not only complaints: the terms of Google and Microsoft forbid unsolicited mass mail and do not say how few letters are few enough, so a customer can lose its mailbox. We advise one on a second domain and send at most 30 letters a day. The other way is that we buy a domain and a mailbox for each customer: then it has to do nothing, but it costs money for each customer, and the risk is ours. If he wants that, it is one more track.
- **C21. May the letters go out by themselves in a country as soon as a lawyer has approved it?** Default: yes, as with advertising (section 16, "Fully automatic"). A lawyer approves each country, and letters and calls apart; staff enter the approval in the admin app; before that nothing goes there. The customer's admins can read every letter sent in its name, but do not approve it. Staff can make every letter wait for their yes.
- **C22. Who makes the calls when a business is better called than written to?** Default: people of the customer, and only where staff have named them; otherwise there is no call list. The other way is the owner's own staff. Calls in the United States are left out until a lawyer has looked at the federal and the states' rules.
- **C23. Is it right to leave out Google Maps?** On 16 December he accepted paying for it through Apify. Google's terms forbid reading it by machine, and section 16 says "only the front door". Default: it is left out; the businesses come from open data (Overture Maps), which may hold fewer telephone numbers and websites in some countries. The first step of track TLFC counts them.
- **C24. Is he content with what is left out of his request of 16 December?** Four things, each with what is built instead: (1) nothing of his own project leadrank is taken over: its method is kept out of this public repository, and lead finding is built new and simpler; (2) one source of businesses instead of "every possible source": others can be added one by one; (3) no named people and their addresses, only general addresses of companies: most of the open countries ask consent for people; (4) no signals that a business is about to buy: a plan can ask up to five questions that a website answers. And one thing follows from finding businesses only: customers that sell to households, which many small companies in the United States do, get no lead finding; their whole budget goes to advertising.

### Part 45: websites and the shared knowledge base (design of 22 December 2026)

Nothing waits for these; the default is built.

- **C45-1. Under which domain name do the websites live** (`<company>.<name>`), for companies without a domain of their own? It must be another name than the app's, so that one bad website never harms the app. Default: the build takes the name from a setting, `SITES_DOMAIN`; until it is bought, no site is online.
- **C45-2. Must a company say yes to every version that a test shows on its website?** Default: yes, once per version ("may be shown to visitors and may become the site"). The other way: one yes at the start for small changes of text; tests then run without asking the company each time.
- **C45-3. Is the consent question also shown to visitors outside the EU?** Default: yes, the same question everywhere. Only visitors who agree are counted and take part in tests, so fewer are counted than visit.
- **C45-4. Does the owner's company take a share of what its customers sell on their websites?** Default: no. The money goes straight to the customer's own Stripe account, and the customer is the seller.
- **C45-5. Which search provider may the platform use to find what is public about a company?** (A paid service.) Default: none; the platform follows the links of the company's own website and the addresses the company gives.
- **C45-6. What happens to the website of a company that does not pay?** Default: it stays online while access is restricted and goes offline when access is shut (30 days after the failed payment).

## Added 23 December 2026 (parts 49, 53, 55 and 57, the industry modules)

Nothing waits for these; the default is built.

### Part 49: buying and intake

- **C49-1.** May a buyer approve their own purchase when no second person is there? *Default taken:* no; at least one approval must come from somebody who neither made the calculation nor handles the case. A company can switch this off in its settings.
- **C49-2.** Up to which amount may a buyer purchase without asking anybody? *Default taken:* none is set, so in a new company every purchase needs an approval until its admin enters the amounts and the usual costs and margins. We put in no numbers of our own.
- **C49-3.** How many earlier sales are enough to show a value? *Default taken:* 5 in the last 365 days; with fewer the app shows no number and asks for a typed value. Somebody who may not see all the sales behind a value sees it only when at least 10 are hidden from them, and then rounded.
- **C49-4.** When is the owner of a unit on consignment paid? *Default taken:* after the buyer has paid the invoice in full. Editable.
- **C49-5.** Must a second person confirm a private seller's bank account before money is paid? *Default taken:* yes, it stops the common fraud with changed bank details. A company with one person can switch it off.
- **C49-6.** Should bought market data come early? It costs money per company or per question. *Default taken:* no contract; values come from each company's own sales, and the connection is ready with invented data for tests.

### Part 53: financing and money around a sale

- **C53-1. May the platform show and pass on loans and insurance at all?** Showing a monthly cost, or sending an application to a lender, may need a licence or registration for the company, and rules say what must be shown. Default taken: the functions are built and stay off; members can calculate, the website shows no monthly cost until a lawyer has confirmed the text per country.
- **C53-2. Whose contract with lenders and insurers?** One contract of the platform for all companies, or each company its own. Default taken: each company connects its own contract; a contract of the platform can be added later without a rebuild.
- **C53-3. Which outside accounting systems after Fortnox and Visma eAccounting?** Default taken: these two for Sweden, none for the United States yet (QuickBooks would be the next). Other Swedish systems take our SIE file.
- **C53-4. Sending money out through a payment provider (payouts).** Default taken: built, off, and with a daily limit of 0 until an admin of the company sets one; more than half of the limit needs a second person.
- **C53-5. Own work in the value of a unit in stock.** The company's own hours are part of a unit's margin but not of its stock value in the accounts. Default taken: the difference is shown by name and not booked.

### Part 55: rental and storage

- **C55-1. May repeating invoices (rent, storage, service contracts) go out by themselves?** Default: no. The platform prepares each invoice as a draft, and a person at the company checks and sends it. A company that wants it can later switch on sending by itself.
- **C55-2. May a customer who rents something send photos of its state by phone without signing in?** They scan a code at the counter; the link works for one day, takes only pictures for that one rental and shows nothing else. Default: yes.
- **C55-3. Does a storage agreement go on by itself when its season ends?** Default: no. The company is reminded and renews it, many at once if it likes; "goes on until cancelled" can be chosen per agreement. The rules for private customers differ per country.
- **C55-4. When a rental ends and the company has posted the final invoice, is the customer's deposit used for it at once?** Default: yes, and then for other unpaid invoices of the same rental. What is left of the deposit is shown, and a person pays it back.

### Part 57: figures and advice

- **C57-1. May a scheduled report go to someone who has no account in the workspace, for example an accountant or a board member?** Each report is made with the rights of the person who gets it; someone without an account has no rights to go by. Default taken: no, only members of the workspace. If yes: the company would choose whose view is sent, and every such mail would be listed.
- **C57-2. May sellers and service staff see each other's results and rank?** Default taken: each person sees only their own; the company's admin can give a role the right to see everyone's, and gets a note about informing the staff first.
- **C57-3. Which public statistic should come first?** Default taken: Eurostat, because it covers every EU country, costs nothing and needs no contract; it is by country or region, not by make, and it is an index of turnover. So at first a company sees its own growth beside the trade's growth, not a market share. A share needs sales counts by make and district, and those need a contract (see HUMAN_TODO).
- **C57-4. Are totals over several companies meant for steering the business, or as official group accounts?** Default taken: for steering only, with that sentence on every such total. Official group accounts would be a part of its own with an accountant.
