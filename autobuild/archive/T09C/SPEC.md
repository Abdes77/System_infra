# Spec of track T09C: email from the tenant's domain

Part 9 of `docs/plan/BUILD_ORDER.md`, work group F15 of `docs/plan/ROADMAP.md`. The design is
`docs/design/part-09.md` (decisions 2.23 to 2.33, data 3.3, server and client 4.4, isolation
section 5, stand-ins section 8, interfaces 10.1); it holds the exact names and this spec points at
its sections. Step ids `T09CS01` to `T09CS15`. Requirement ids `Q9.50` to `Q9.74`. Migrations:
platform `0910`, tenant `0911` (repairs `0912` to `0929`); no online step. Branch
`claude/final-build-t09c`.

Words: *tenant mail* is email the platform sends on a workspace's behalf (invitations,
notifications, workflow emails, later invoices); *platform mail* is the platform's own (sign-in
codes, the owner's billing mail, staff mail). A *sending domain* is a domain of the tenant,
verified at the email provider. The *fallback sender* is the platform's address used until then.
A *suppressed* address is one not mailed again for that tenant after a bounce or a complaint.

## Where the track starts

Needs no other track; `main` holds the MVP and T00. Today `sendEmail(message)`
(`packages/server/src/adapters/email.ts`) sends `{ to, subject, html, text }` through Resend when
`RESEND_API_KEY` is set, from `EMAIL_FROM`, or writes the fake inbox; it is called for the sign-in
code and the invitation in `packages/server/src/auth/instance.ts`. The every-minute route runs the
per-tenant `jobs` of `packages/server/src/cron.ts`; custom domains (`custom-domains.ts`, platform
`0007`) are the model for a platform row reached through `platform_api` functions. Before planning,
list which of these are on `main` and so must choose a sender kind in T09CS04: T02A's
`auth.invitation.email` job, T07A's notification and digest emails, T08E's email step, T06B's
billing emails, part 11's `EmailMessage.tenantId` and notices, T08A's `egress-allow.json`. A track
that merges after this one meets the type union and chooses (rule 10 of `autobuild/CHAIN.md`).
From T00: the KPI commands with `--gate`, `pnpm accept:run`, the frozen-contract guard (this track
changes no frozen file).

Grant of the procedures: the grant `domains.request` has on `main` when the step starts (design
2.47).

## Requirements

- **Q9.50 Platform tables.** Migration `0910_email_domains.sql`: `platform.email_domains`,
  `platform.email_sends`, `platform.email_tenant_state` and the functions of design 3.3, each
  `security definer`, typed in `packages/db/src/contract.ts` and `platform-api.ts`, with its
  extras line; `erp_client` holds no privilege on the tables. `pnpm db:migrate` passes twice.
- **Q9.51 Tenant tables.** Migration `0911_email.sql`: `email_settings`, `email_senders`,
  `email_messages`, `email_suppressions` exactly as design 3.3, protected, with Drizzle
  descriptions, row factories and extras lines.
- **Q9.52 Deletion.** `deleteTenant` deletes the tenant's rows of the three platform tables.
  `pnpm email:orphans` lists, and with `--remove` removes, provider domains no row holds.
- **Q9.53 The provider.** `EmailProvider` with the Resend driver and the fake (design 4.4): send
  with reply address, attachments, headers, tags and idempotency key; create, verify, read, list
  and remove domains in `EMAIL_REGION`; verify and parse events. The Resend driver is tested
  against a local stub through an injected fetch, never the network. The step checks Resend's
  documentation if it can be reached, else keeps the design's shapes and adds the line of design
  section 8. The file is listed in `tools/checks/egress-allow.json` if that file exists.
- **Q9.54 Every send chooses.** `EmailMessage` is the union of design 4.4 (`platform: true` or
  `tenant`); `EmailResult`; `EmailSendError`. Every caller on `main` chooses (the list of "Where the
  track starts"); the sign-in code is platform mail; the invitation is tenant mail, audience
  `member`. `pnpm typecheck` refuses a call that does not choose. The fake inbox stores `from`,
  `replyTo`, attachment names and `tenantId`.
- **Q9.55 The tenant path.** For tenant mail (design 2.24): one read; a repeated idempotency key
  returns the first outcome without sending; the send with the idempotency key and no transaction
  open; one `commitChange` writing the `email_messages` row (action `email.send`, event
  `email.status`); `email_send_note`; `tenantId` set for part 11's meter. Refusals are logged with
  their status. No subject or body is stored anywhere.
- **Q9.56 The sender.** Design 2.25: a verified sender, else the default sender on a verified
  domain, else the fallback `"<name> via <PLATFORM_NAME>" <<subdomain>@<FALLBACK_EMAIL_DOMAIN>>`, or
  `EMAIL_FROM`'s address with that name while the fallback domain is unset; the name cleaned; the
  reply address as the design orders it. A message never goes from a domain of another tenant or
  from a domain that is not verified.
- **Q9.57 Refusals.** Design 2.29: `held` (limit `email.external` = 0, audience external),
  `suppressed`, `limited` (`email.perDay`, default 2,000, external, UTC day), `paused` (external,
  tenant paused), `invalid` (address, more than 10 attachments or 10,485,760 bytes). Mail to
  members is refused only when suppressed or invalid. Defaults in
  `packages/server/src/email/limits.ts`.
- **Q9.58 Domains.** `emailDomains.list`, `add`, `check`, `remove` (design 4.4) with their codes;
  the platform's own domains refused (`reserved_domain`); a trial cannot add one
  (`trial_no_domain`); a provider error leaves no row; DMARC read through an injectable resolver
  and reported as `missing`, `none`, `quarantine`, `reject` or `invalid`; at most 20 checks an hour.
- **Q9.59 Senders and settings.** `emailSenders.*`, `emailSettings.get`, `set`, `sendTest` (to the
  caller's own address, 10 an hour) with the codes of design 4.4; one default sender.
- **Q9.60 The daily work.** The cron job `email-daily` (design 4.4): pending domains every hour for
  7 days, then `failed`; verified domains once a day; a verified domain that fails falls back at
  once and alerts the alert address; messages older than 90 days deleted in slices.
- **Q9.61 Delivery events.** `POST /api/email/events` (design 2.30): verified signature, else `401`
  and nothing changed; unknown type or provider id `204`; forward-only status in one
  `commitChange`; bounce and complaint add the suppression; event `email.status`.
- **Q9.62 The pause.** Design 2.31: at least 100 final external messages in 7 days, bounces above
  5 % or complaints above 0.1 %, pause the tenant's external mail and alert; members' mail goes on.
- **Q9.63 Log and suppressions.** `emailLog.list`, `emailSuppressions.check`, `remove` (design
  4.4); suppression by the fingerprint of design 2.32; audit action `email_suppression.remove`.
- **Q9.64 The Email page.** `/settings/email` with the tabs of design 4.4; records with copy
  buttons; DMARC advice; the paused banner; held and limited counts. Catalog namespace `email`;
  `start`/`end`; lazy route; accessible; settings menu item.
- **Q9.65 Staff.** `emailOps.domains`, `paused`, `pause`, `resume` and the page "Email" in the
  staff packages only (design 4.4), with staff audit rows.
- **Q9.66 Isolation.** K1 counts the four tenant tables and every new procedure; the cases of
  design section 5 for T09C pass; KC5 holds.
- **Q9.67 Live check.** `pnpm test:live email-domain` (design section 8), skipped with a message
  without `LIVE_EMAIL_DOMAIN`.
- **Q9.68 Documents and owner work.** Added lines only: `docs/ARCHITECTURE.md` (sections 5 and 12:
  tenant and platform mail, the log, the events route), `docs/HOWTO.md` ("Send email": choose
  platform or tenant mail; audience), `docs/RUNBOOK.md` (resume a paused tenant; a failing domain;
  orphan domains), `docs/THREAT_MODEL.md` (tenant mail as spam; forged events),
  `docs/HUMAN_TODO.md` (the lines of design section 8), `.env.example` (design 4.4).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; four more tenant tables and every new procedure covered; the T09C cases of design section 5 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % (no case added) | `pnpm kpi:k2 --gate` |
| K4 failed requests during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| KC5 tenant mail without a log row, from another tenant's domain, or to an outsider in a trial | 0 | `pnpm test packages/server/test/email/tenant-mail.test.ts packages/server/test/email/trial.test.ts packages/server/test/email/sender.test.ts` |
| KA browser suite | 100 % pass | `pnpm test:e2e` |
| KB accessibility | 0 serious or critical | `pnpm test:a11y` |

## What changes for people using the app

From the release on, mail the platform sends for a workspace comes from "<Workspace> via
<platform name>" and is logged; a bounced address is not mailed again by that workspace; a
trial's mail to outsiders is held. With `email.domains` switched on, administrators get Settings,
Email: verify a domain, add senders such as `invoices@acme.com`, set a reply address, read the
log. Staff get an Email page.

## Frozen clauses changed

None. New platform functions follow the precedent of `0007_custom_domains.sql`, which is not in
tenancy.md §3's table. If a step finds a frozen test failing, it stops and reports.

## Out of scope

- Releasing held trial mail later (design 2.29); open and click tracking; marketing and incoming
  email; a copy of sent text.
- The alias DNS arrangement of decision 020 (design 2.27; the live check is the owner's).
- Part 15's invoice mail (it uses design 10.1).
- Switching the provider to Amazon SES (open question E2; the interface allows it).

## Decisions taken by default

Each is decided in the design with its reason.

- `EmailMessage` is a union: every call chooses platform or tenant mail (2.23).
- The log row is written after the send; the provider's idempotency key covers a crash (2.24).
- The sender order and the fixed fallback form (2.25).
- Sending domains in the platform database, one tenant per domain (2.26).
- The provider's own DNS records; DMARC advice only (2.27).
- Re-checks through the every-minute sweep, not a T02A schedule (2.28).
- Held trial mail is dropped (2.29).
- Events found by provider id through `platform.email_sends` (2.30).
- A tenant's external mail paused alone (2.31). Suppression by fingerprint (2.32). Logs kept 90
  days (2.33).

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T09CS01 | Platform tables and functions | build | `packages/db/migrations/platform/0910_email_domains.sql`; wrappers and types; extras lines; `packages/db/test/email-platform.test.ts` (each function, `DOMAIN_TAKEN`, own rows only, 42501 on the tables). Proven by `pnpm db:migrate` twice, `pnpm check:migrations`, `pnpm test packages/db/test`, `pnpm kpi:k4 --gate` | opus, medium | fable, high (isolation: platform rows by tenant) | Q9.50 |
| T09CS02 | Tenant tables | build | `packages/db/migrations/tenant/0911_email.sql`; Drizzle descriptions; row factories; extras lines; `packages/db/test/email-tables.test.ts`. Proven by `pnpm db:migrate` twice, `pnpm test packages/db/test`, `pnpm kpi:k1 --gate` | sonnet, high | opus, medium | Q9.51 |
| T09CS03 | The provider | build | `packages/server/src/adapters/email-provider.ts` (Resend and fake), `.env.example` lines, `test/email/provider-resend.test.ts` and `provider-fake.test.ts`; Resend's documentation checked if reachable. Proven by those tests, `pnpm check` | opus, high | opus, medium | Q9.53 |
| T09CS04 | Every send chooses | build | The union in `adapters/email.ts`; `EmailResult`, `EmailSendError`; every caller on `main` chooses; fake inbox members; `test/email/union.test.ts`. Proven by `pnpm typecheck`, `pnpm test packages/server` | opus, high | opus, high | Q9.54 |
| T09CS05 | The tenant path | build | `packages/server/src/email/tenant-mail.ts`, `sender.ts`, `limits.ts`, `hash.ts`; `test/email/{tenant-mail,sender,trial,limit,suppression}.test.ts` (repeat by key, crash between send and row, every refusal, sender order, never another tenant's domain). Proven by those tests (KC5) | opus, high | fable, high (isolation: sender and log per tenant) | Q9.55, Q9.56, Q9.57 |
| T09CS06 | Delivery events and the pause | build | `packages/server/src/routes/email-events.ts` and its line; `postFakeEmailEvent` in `testing.ts`; `test/email/{events,pause}.test.ts` (bad signature, replay, forward-only, suppression, threshold); the provider's signature scheme checked if reachable. Proven by those tests | opus, high | fable, high (isolation: a route that finds a tenant) | Q9.61, Q9.62 |
| T09CS07 | Domains, senders, settings | build | `packages/server/src/email/domains.ts`, `dmarc.ts`; contract `email.ts` and handlers for `emailDomains.*`, `emailSenders.*`, `emailSettings.*`; isolation inputs; `test/procedures/email.test.ts`, `test/email/{domains,dmarc}.test.ts`; feature key `email.domains`. Proven by those tests | opus, high | opus, high | Q9.58, Q9.59 |
| T09CS08 | Log, suppressions, daily work | build | `emailLog.list`, `emailSuppressions.*`; `packages/server/src/email/daily.ts` and its `jobs` line; `test/email/daily.test.ts`. Proven by those tests | sonnet, high | opus, medium | Q9.60, Q9.63 |
| T09CS09 | K1 cases | test | The T09C cases of design section 5 in `packages/server/test/email/isolation.test.ts` and the isolation registry; `tenant cron email-daily` case. Proven by `pnpm kpi:k1 --gate` | opus, high | opus, high | Q9.66 |
| T09CS10 | The Email page | build | `apps/client/src/views/settings/email.tsx`, route, menu item, namespace `email` in every locale folder; `emails/locales/en.json` `fallback.senderName`. Proven by `pnpm test apps/client`, `pnpm kpi:k6` | sonnet, high | opus, medium | Q9.64 |
| T09CS11 | Staff page and deletion | build | In the staff packages only: `emailOps.*`, `packages/server-admin/src/procedures/email.ts`, `apps/admin/src/routes/email.tsx`, staff matrix rows; delete lines in `delete.ts`; `tools/email/orphans.mjs` and `pnpm email:orphans`. Proven by `pnpm test packages/server-admin`, `pnpm kpi:k2 --gate` | sonnet, high | opus, medium | Q9.52, Q9.65 |
| T09CS12 | Browser suites and the live check | test | `e2e/email-settings.spec.ts`, `e2e/a11y/email-settings.spec.ts`, `e2e/admin/email.spec.ts`; `test:live email-domain`. Proven by `pnpm test:e2e`, `pnpm test:a11y`, `pnpm test:live email-domain` printing its skip line | sonnet, high | opus, medium | Q9.64, Q9.65, Q9.67 |
| T09CS13 | Harden | harden | Every case of design section 5 for this track present and passing; `effect` on the procedures; repairs left by reviews. The review reads the union, the tenant path, the route and the sender end to end. Proven by `pnpm kpi:k1 --gate`, KC5 | opus, high | fable, high | Q9.54 to Q9.62, Q9.66 |
| T09CS14 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict` with KC5 added to `tools/accept/suites.json`; K3, K5, K7 read once | sonnet, medium | none | all |
| T09CS15 | Documents | docs | The added lines of Q9.68 | sonnet, medium | sonnet, medium | Q9.68 |

Order: S01 and S02 first (either order); S03; S04 after S03; S05 after S01, S02, S04; S06 after
S05; S07 after S05; S08 after S07; S09 after S06 and S08; S10 after S07; S11 after S01; S12 after
S10 and S11; S13 after S09 and S12; then S14, S15.
