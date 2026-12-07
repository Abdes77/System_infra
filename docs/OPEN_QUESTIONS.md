# Open questions for the owner

First written 5 December 2026; rewritten 7 December 2026 after the owner answered the brief's assumptions, the launch-checklist decisions and every question of sections B, C and D.

## Summary in plain language

This file lists only what is **not** decided yet, each with a default that applies until it is. Answered questions have moved out: product answers into `docs/REQUIREMENTS.md` (section 14 lists each answered number and where its answer is), launch-checklist answers into the `OWNER:` lines of `docs/DECISIONS.md`. Numbers are never reused, so other documents can still cite an answered question by its number.

Three kinds of numbers appear in the documents: questions are a letter from B to E and a number (B1, D6); work groups of `docs/plan/ROADMAP.md` are S, F, L, M or V and a number (S7, F18, L1); items of the launch checklist `docs/HUMAN_TODO.md` are two numbers (item 4.1).

**Four owner questions are open**, added on 7 December 2026 by the audit that prepared `docs/plan/BUILD_ORDER.md`: B7, C10, D10 and D11 below. Every earlier owner question is answered. The rest are checks with vendors, done by Claude before the work that depends on them.

---

## Questions for the owner, opened by the audit of 7 December 2026

| # | Question | Why it matters | Default until answered | Before |
| --- | --- | --- | --- | --- |
| D10 | **Losing a whole hosting region.** The 4-hour target now covers the loss of the Frankfurt region (`docs/REQUIREMENTS.md` section 8, D4). The only design that can meet it is a copy of every database and file kept up to date in a second EU region, with a rehearsed switch. It roughly doubles the database cost (`docs/plan/COSTS.md`: about $330, $1,460 and $6,290 a month more at 100, 1,000 and 5,000 tenants). Do you launch before it exists, and do you accept that cost? | Nothing built today can meet the target, and the plan documents still say "within a day". | Launch without it and say so in `docs/plan/RISKS.md`; build it in part 2 of `docs/plan/BUILD_ORDER.md`, right after launch; accept the cost. | The launch (part 1) |
| B7 | **The 99.9 % promised in contracts** (`docs/REQUIREMENTS.md` section 8, B3) rests on hosting plans that promise less: the hosting provider's Pro plan gives no uptime commitment, the database host's Scale plan commits to 99.95 %. When the figure is missed, the service credits come out of your own margin. Do you accept that, with a ceiling on the credit in the terms of service, or do you want a hosting plan with its own commitment? | It decides the wording of the terms of service (checklist item 12.3) and a cost line. | Accept it; the terms cap the credit for one month at that month's fee; uptime is measured from outside by a status-page service from the launch on. | The terms of service (part 1) |
| C10 | **The launch price in figures.** C1 is answered (one paid plan, priced per seat), but no amount is written anywhere, so `docs/plan/COSTS.md` cannot compare cost with revenue. What is the price per seat and month, and in which currency? | The Stripe price (checklist item 5.3) and the cost model need it. | The owner types the amount into Stripe at checklist item 5.3, and Claude writes it into `docs/plan/COSTS.md` afterwards. | The live payment test (part 1) |
| D11 | **Consent for changes to frozen contracts.** Almost every work group changes a frozen clause (`docs/plan/BUILD_ORDER.md`, "What the roadmap does not say about frozen contracts and migrations"), and each change needs your yes (`CLAUDE.md`). Do you give it once per part, on a list Claude shows you before the part starts, or clause by clause as the work reaches it? | Clause by clause stops an unattended build many times. | Once per part, on a list shown before the part starts; nothing on that list is changed before your yes, and each change still gets its independent review where it touches isolation, sign-in or permissions. | Part 1 |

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
