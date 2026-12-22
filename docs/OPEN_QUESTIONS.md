# Open questions for the owner

First written 5 December 2026; rewritten 7 December 2026 after the owner answered the brief's assumptions, the launch-checklist decisions and every question of sections B, C and D.

## Summary in plain language

This file lists only what is **not** decided yet, each with a default that applies until it is. Answered questions have moved out: product answers into `docs/REQUIREMENTS.md` (section 14 lists each answered number and where its answer is), launch-checklist answers into the `OWNER:` lines of `docs/DECISIONS.md`. Numbers are never reused, so other documents can still cite an answered question by its number.

Three kinds of numbers appear in the documents: questions are a letter from B to E and a number (B1, D6); work groups of `docs/plan/ROADMAP.md` are S, F, L, M or V and a number (S7, F18, L1); items of the launch checklist `docs/HUMAN_TODO.md` are two numbers (item 4.1).

**Thirteen owner questions are open**: C10, D10 and D12 below, C14 about advertising (part 41), and at the end of this file C15 to C18 and C19 to C23 (both added 22 December 2026; C19 to C23 are about lead finding, part 39). C11 to C13, also about advertising, were opened and answered on 21 December 2026 (`docs/REQUIREMENTS.md` section 16). Every other owner question is answered, including B7 and D11, which the audit that prepared `docs/plan/BUILD_ORDER.md` opened on 7 December 2026 and the owner answered the same day (`docs/REQUIREMENTS.md` section 14). The rest are checks with vendors, done by Claude before the work that depends on them.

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

## Added 22 December 2026 (part 39, lead finding together with advertising)

From the design of part 39 (`docs/design/part-39.md`, section 13). Each has the default that is built until he answers.

- **C19. What does a customer pay for each business that lead finding writes to or gives to a caller?** The price covers finding it, reading its website, the letter and one reminder. Our own cost is roughly 8 US cents (an estimate). Default: no price is set, and without a price lead finding does not start; staff type it in the admin app.
- **C20. Whose mailbox do the letters come from?** Default: the customer connects one mailbox of its own, once; we advise one on a second domain, because complaints can harm a mailbox. The other way is that we buy a domain and a mailbox for each customer: then it has to do nothing, but it costs money for each customer and we answer for the mailboxes. If he wants that, it is one more track.
- **C21. May the letters go out by themselves once a lawyer has agreed to the texts and the list of countries?** Default: yes, as with advertising (section 16, "Fully automatic"); until the lawyer has agreed nothing goes out at all. Staff can make every letter wait for their yes.
- **C22. Who makes the calls when a business is better called than written to?** Default: people of the customer, and only where staff have named them; otherwise there is no call list. The other way is the owner's own staff.
- **C23. Is it right to leave out Google Maps?** On 16 December he accepted paying for it through Apify. Google's terms forbid reading it by machine, and section 16 says "only the front door". Default: it is left out; the businesses come from open data (Overture Maps), which may hold fewer telephone numbers and websites in some countries. The first step of track TLFC counts them.

