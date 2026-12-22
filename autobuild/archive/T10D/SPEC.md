# Spec of track T10D: CRM depth (quotes, logged interactions, calendar)

Part 10 of `docs/plan/BUILD_ORDER.md`, work group M1 of `docs/plan/ROADMAP.md`. The design is
`docs/design/part-10.md` (sections 2.2, 2.30 to 2.32, 4.5, 5 "T10D", 9); it holds the exact
names and this spec points at them. Step ids are `T10DS01` to `T10DS07`. No migration, no online
step. Branch `claude/final-build-t10d`.
Needs, merged: T10A (print blocks, `print.button`), T10C (block `calendar`, form `defaults`),
T07C (block `timeline`), T07D (computed fields, `defaultValue`, number patterns). Through them:
T03 (`autoNumber`, `onDelete`), T04 (format 2, per-node upgrade merge).

Words: an *interaction* is a logged call, meeting or e-mail, a record of the CRM type
`interaction`. A *quote* is an offer with lines. A *related source* is a record type whose records
point at the record a timeline shows.

## Where the track starts

- `templates/crm/` holds company, contact, deal, note and task, their pages, navigation and
  roles; `pnpm seed:templates` publishes a new version when the folder changes; staff apply it to
  existing tenants through Upgrades (`docs/HOWTO.md`, "Add a record type to the CRM template").
- `tools/checks/no-crm-code.mjs` forbids CRM words in `apps/**/src` and `packages/**/src`; CRM
  content lives only in `templates/crm`.
- Block `timeline` (version 1) shows comments, field changes and activity entries of one record.
- Fields can be computed (`computed`), have a `defaultValue` and an `autoNumber` pattern.

## Requirements

- **Q10.70 Related records in the timeline.** Deferred to UI_DEFERRED.md (owner, 9 December
  2026); kept for the screens built later: Block `timeline` version 2 with `related` and the
  event `openRelated` as design 4.5; `migrate` from version 1; each source read through
  `useRecords`; entries merged by T07C's rule; generic code only. Tests in
  `packages/blocks/test/timeline-related.test.tsx`.
- **Q10.71 Record types.** `quote`, `quote_line`, `interaction` as design 4.5 in
  `templates/crm/objects/quote.json` and `interaction.json`, with labels as language maps; the
  line amount computed at save, the quote total stored by T07D's job (reference `quote`
  indexed), the number pattern `Q-{YYYY}-{seq:4}`; the template opens (`parseConfigDoc`,
  `stackIssues` empty) and every formula plans (`packages/server/test/crm-template.test.ts`).
- **Q10.72 Roles.** Each role of `roles.json` gets on the three types the rules it has on `deal`;
  the test of design 5 (T10D) proves the same answers.
- **Q10.73 Logging interactions.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for
  the screens built later: On the company, contact and deal pages: a timeline with the related
  source `interaction`, and buttons "Log a call", "Log a meeting", "Log an e-mail" opening the
  interaction drawer with the record and the kind filled in through `defaults`; an entry opens
  the interaction.
- **Q10.74 Quotes.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: Navigation "Quotes"; a list page; a quote page (details, lines with add, edit and
  remove, the total, `print.button`, timeline); on the deal page its quotes and "New quote" (the
  deal, company, contact and status `draft` filled in through `defaults`).
- **Q10.75 Quote print template.** A page with root `print.document` for `quote`: the logo, the
  company's name and address through `via`, the quote's number, dates and status, `print.lines`
  over `quote_line` (product, description, quantity, unit price, discount, amount; the sum of
  amounts), `print.totals` with the total, `print.pageNumber` in the footer; `feature:
  'print.templates'`.
- **Q10.76 Calendar page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: Navigation "Calendar"; a `calendar` with tasks by `due` and meetings
  (`interaction` with `kind = meeting`) by `happened_at` and `ends_at`; `create` opens the
  interaction drawer with the date and kind `meeting`.
- **Q10.77 Demo data and upgrade.** `pnpm seed` gives the demo tenant a few quotes with lines and
  interactions; a test proves that a tenant on the previous CRM version gets an upgrade change
  list with the additions and no conflict, and that applying it adds the new record types, roles and print template (the new pages are deferred with the screens, owner 9 December 2026).
- **Q10.78 Browser proof.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `e2e/crm-depth.spec.ts` (a quote with lines and its total, its PDF
  through the stand-in holding the number and the total, a logged call in the deal's timeline, a
  meeting created from the calendar and moved) and `e2e/a11y/crm-depth.spec.ts` pass;
  `minPassed` raised. `pnpm check` (with `no-crm-code`) passes.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K7 configuration fixtures open | not worse | `pnpm kpi:k7 --gate` |
| K6 shell | not worse | `pnpm kpi:k6 --gate` |
| K1, K2 | unchanged (no server code) | `pnpm accept:run --only kpi:k1,kpi:k2` |
| KD1 the CRM template's formulas plan | 100 % | `pnpm test packages/server/test/crm-template.test.ts` |

## What changes for people using the app

After staff apply the CRM upgrade (new tenants at once): quotes with lines, a computed total and
a printable PDF; calls, meetings and e-mails logged on companies, contacts and deals and shown in
their timeline; a calendar of tasks and meetings. The PDF and the calendar need the keys
`print.templates` and `calendar.view`; the timeline needs `records.comments`.

## Frozen clauses changed

None.

## Out of scope

Sending a quote by e-mail (parts 8 and 15). Reading incoming e-mail (v2). Products as a record
type (part 16's inventory). Converting a quote into an invoice (part 15). A CRM report page.
Any code under `packages/` or `apps/` other than the `timeline` block's version 2.

## Decisions taken by default

- Rules on the new types copy those of `deal` for every role.
- `quote_line.quote` uses `onDelete: 'cascade'` if T03 offers it, otherwise `block`.
- Status `draft` is set by the "New quote" form's `defaults`, not by a field default.
- The interaction drawer is one page with parameters `company`, `contact`, `deal`, `date`,
  `kind`.
- If a template formula does not plan when T10DS01 runs, the step fixes the formula, never
  T07D's code; a missing capability is reported.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T10DS01 | Block `timeline` version 2 with `related` sources and the event `openRelated` (design 4.5), `migrate` from version 1, sources read through `useRecords`, merged by T07C's rule | `useTimeline`, `useRecords` |
| old T10DS03 | CRM: interaction drawer page; timeline with related source `interaction` and buttons "Log a call", "Log a meeting", "Log an e-mail" on company, contact and deal pages (`defaults` fill record and kind) | records create, list, get |
| old T10DS04 | CRM: navigation "Quotes", quote list page, quote page (details, lines add/edit/remove, total, `print.button`, timeline), line drawer; on the deal page its quotes and "New quote" | records create, update, list, get; `print.render` |
| old T10DS06 | CRM: navigation "Calendar"; `calendar` with tasks by `due` and meetings by `happened_at`/`ends_at`; create opens the interaction drawer with date and kind `meeting` | records list, create, update |
| old T10DS09 | Browser suites `e2e/crm-depth.spec.ts` (quote with lines and total, its PDF, logged call in the deal timeline, meeting created from the calendar and moved), `e2e/a11y/crm-depth.spec.ts` | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T10DS02 → T10DS01, T10DS05 → T10DS02, T10DS07 → T10DS03, T10DS08 → T10DS04, T10DS10 → T10DS05, T10DS11 → T10DS06, T10DS12 → T10DS07; removed: T10DS01, T10DS03, T10DS04, T10DS06, T10DS09.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T10DS01 | Record types and roles | build | `templates/crm/objects/{quote,interaction}.json`; `roles.json`; `packages/server/test/crm-template.test.ts`. Proven by the test, `pnpm seed` | opus, high | opus, high (template permissions) | Q10.71, Q10.72 |
| T10DS02 | Quote print template | build | the `print.document` page; a test that `buildPrint` of a demo quote holds number, lines and total (fake renderer). Proven by the test | opus, medium | opus, medium | Q10.75 |
| T10DS03 | Demo data | build | `tools/seed` additions for quotes, lines and interactions. Proven by `pnpm seed` twice (repeatable) | sonnet, medium | opus, medium | Q10.77 |
| T10DS04 | Upgrade test | test | `packages/server-admin/test/crm-upgrade.test.ts` (previous version to new: change list, no conflict, apply). Proven by the test | opus, medium | opus, medium | Q10.77 |
| T10DS05 | Hardening | harden | repairs from the suites; `pnpm check` with `no-crm-code`. Proven by `pnpm verify` | opus, medium | opus, medium | all |
| T10DS06 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k6,kpi:k7 --strict`; `pnpm accept:run --only kpi:k1,kpi:k2`; `node tools/accept/run.mjs --floor`; KD1; the latest run of GitHub job `e2e` read | opus, medium | opus, medium | all |
| T10DS07 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (the CRM template's types), `docs/HOWTO.md` (related sources in the timeline), `docs/RUNBOOK.md` (apply the CRM upgrade), `docs/BUILD_REPORT.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | all |

Order and dependencies: T10DS01 first. T10DS02 after T10DS01. T10DS03 after T10DS02; T10DS04 after T10DS03. T10DS05, T10DS06, T10DS07
last, in that order.
