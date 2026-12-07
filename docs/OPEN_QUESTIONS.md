# Open questions for the owner

First written 5 December 2026; rewritten 7 December 2026 after the owner answered the brief's assumptions, the launch-checklist decisions and every question of sections B, C and D.

## Summary in plain language

This file lists only what is **not** decided yet, each with a default that applies until it is. Answered questions have moved out: product answers into `docs/REQUIREMENTS.md` (section 14 lists each answered number and where its answer is), launch-checklist answers into the `OWNER:` lines of `docs/DECISIONS.md`. Numbers are never reused, so other documents can still cite an answered question by its number.

Three kinds of numbers appear in the documents: questions are a letter from B to E and a number (B1, D6); work groups of `docs/plan/ROADMAP.md` are S, F, L, M or V and a number (S7, F18, L1); items of the launch checklist `docs/HUMAN_TODO.md` are two numbers (item 4.1).

**No owner question is open now.** What remains are checks with vendors, done by Claude before the work that depends on them.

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
