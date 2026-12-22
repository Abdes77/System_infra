# Open questions for the owner

First written 5 December 2026; rewritten 7 December 2026 after the owner answered the brief's assumptions, the launch-checklist decisions and every question of sections B, C and D.

## Summary in plain language

This file lists only what is **not** decided yet, each with a default that applies until it is. Answered questions have moved out: product answers into `docs/REQUIREMENTS.md` (section 14 lists each answered number and where its answer is), launch-checklist answers into the `OWNER:` lines of `docs/DECISIONS.md`. Numbers are never reused, so other documents can still cite an answered question by its number.

Three kinds of numbers appear in the documents: questions are a letter from B to E and a number (B1, D6); work groups of `docs/plan/ROADMAP.md` are S, F, L, M or V and a number (S7, F18, L1); items of the launch checklist `docs/HUMAN_TODO.md` are two numbers (item 4.1).

**Thirteen owner questions are open**: C10, D10 and D12 below, C14 about advertising (part 41), and at the end of this file C15 to C18 and C44.1 to C44.5 (added 22 December 2026). C11 to C13, also about advertising, were opened and answered on 21 December 2026 (`docs/REQUIREMENTS.md` section 16). Every other owner question is answered, including B7 and D11, which the audit that prepared `docs/plan/BUILD_ORDER.md` opened on 7 December 2026 and the owner answered the same day (`docs/REQUIREMENTS.md` section 14). The rest are checks with vendors, done by Claude before the work that depends on them.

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

- **C15. Who keeps an old price when a plan's price changes?** Default: a company that already pays keeps its price until staff move it.
- **C16. Does the export to other systems (TINT, TINT2, paused by the owner on 21 December 2026) resume?** Default: it stays paused until he says so; the tracks that need it (TCH) wait.
- **C17. Which company provides voice for the assistant** (speech to text and back)? Default: chosen by the design of part 46 among providers with an EU region, behind a replaceable adapter; its key is asked for in `docs/HUMAN_TODO.md`.
- **C18. May a plain working screen be built before the mock-ups, where a part cannot be tried without one** (the assistant's button and panel, the staff pages for offers and plans)? Default: yes, from the existing design system, replaced when the mock-up comes (`docs/REQUIREMENTS.md` section 23).

### Part 44, automations that improve themselves

Numbered by part, because several parts are designed at the same time (`docs/design/part-44.md`, section 14).

- **C44.1. Which hard limits hold for each automation?** Section 17 of the requirements gives this list to staff. Default: until staff have written the limits of an automation, a new version is tried on a small share only (at most 15 % and 500 cases), its figures are shown to them, and it does not replace the old one. A suggested list is offered to them as a draft.
- **C44.2. May a tenant's own past cases be used to try a new version inside that tenant?** Nothing but counts and grades leaves the tenant. Default: yes, built with its own feature key (`automations.replay`), which stays off until the customer contract says so; without it, new versions are tried on invented cases only.
- **C44.3. How much may the platform spend on AI in a month to improve its automations?** One amount covers everything: writing new versions, trying them on invented and past cases, and grading the ones that are being tried with customers. It is never passed. Default: 100 US dollars, changed by staff. Estimates, in dollars: one attempt at a better version 8, trying it on invented cases 3 to 20, on past cases 8, grading one version for a month 20 to 30. So 100 dollars carry about one new version of a conversation automation at a time. At the amount, writing and trying wait for the next month, and a version that is being tried stays at its share. The improver starts switched off.
- **C44.4. After a new version has won, may the old one keep 10 % of the cases for 14 days?** Only while both run can it be seen that the new one falls below the old one. Default: yes.
- **C44.5. May the results of one customer's advertising (its leads and customers, the money we allotted) help to choose how another customer's advertising is run?** Section 18 of the requirements lets totals be compared between customers; Meta's data rule, as we read it (design 41, A21), forbids it for Meta's own figures and is silent about ours. Default: no. The advertising automations are built and tried on an invented market, and no version is compared across customers until Meta or a lawyer has confirmed it in writing (`docs/HUMAN_TODO.md` 41-6, point 4) and staff release it.
