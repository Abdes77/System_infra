# Spec of track TPREP7: partner links on steps

Part 50 (`docs/design/part-50.md`, sections 4, 5.1, 6.1, 6.4, 7, 8 and 13). An outside partner gets a link for chosen steps of one or several units, confirms, uploads and finishes them, without an account and without seeing anything else (build report 06.07).

Step ids are `TPREP7S01` and so on; requirement ids `Q50.<n>`. Migrations 5060 to 5069. Feature key `processes.partners`, off; it needs `processes.core` and `action_links.core`. Branch `claude/final-build-tprep7`.
Needs: TPREP2 and TPREP4 in `main`. Read besides this page `CLAUDE.md`, the named sections of the design (they hold the exact names) and the files a step names.

## Where the track starts

- TPREP4: `defineLinkAction`, `createActionLink`, files of a link, the page and its registry of views. TPREP2: `applyStep`, steps with a `partner` in the template.
- `principalOf` (`packages/server/src/workflows/principal.ts`): a member's rights at this moment. `sendTenantMail` (`packages/server/src/email/tenant-mail.ts`) with its limits and blocked addresses.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; times in UTC; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`. Conditions are JSON.
- Order inside every procedure: feature on and not stopped; the subject is read with the **person's own** record store (`get`, else `not_found`); the right (design section 7); lock; look again; write; audit row and event in the same transaction. Nobody imports `@erp/records/system`: `system-importers.allow.json` stays as it is.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with what happens after a restore (design section 4), in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. Migrations are additive and use this track's numbers only.
- Every procedure names its feature key, has a K1 case (`tenant procedure <path>:`), a K2 case for each right it checks, and a row with its class (design 6.1) in `packages/server/src/assistant/rules/processes.ts` if part 46 is in `main`; else the row waits in the branch notes and the closing step says so.
- Neighbours (parts 48, 49, 51, 54) are called only through `packages/server/src/processes/ports.ts`; its stand-in keeps the neighbour's promises. **Nothing of part 48 is made here**: no state, event, table or function of a unit, no pack, no layer format. A unit is written only in a job of ours, in the order of locks of design 5.2.
- Neutral words in code, checked by `neutral-words` once TIP1 is in `main`; words of one trade only in a pack. Built-in text from the catalog, "unit" as `$t(words:unit.one)` once TIP11 is in `main` and as the neutral word before; labels are language maps; logical directions; colours from tokens.
- **A screen is built with its feature**, as design section 8 describes it: the parts, every state (loading, empty, error, locked, no right), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen as named there, one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names, prices or tokens. A job may be killed at any point and may run twice.
- **This track opens a company's data to outsiders.** The last step is a review on the stronger model.
- A missing variable switches the feature off and says so; it never stops an app. Lists that several tracks add to get one line, in the order of the key.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with a migration, K4, with the current `main` merged in.

## Requirements

- **Q50.701 Tables.** Migrations 5060 to 5062. Partners are rows of `process_partners`; a task and a process name them by id, so that name and address stand in one place that can be emptied. `processes.partnerContacts.*`. The schema of a step gets the member `partner` (design 4.2). A task is the subject of the link (`partner_task`), with 1 to 50 steps of at most 20 units, all of one company, fixed when it is made.
- **Q50.702 Giving work out.** `processes.partners.create({ stepIds, partnerId or { name, email, language }, language, days, fieldIds, message, commandId })`: change on every unit; `fieldIds` at most 5, only fields the maker may read, never of type person, money, file or relation, never one that carries any tag at all (`personal`, `financial`, `secret`, `unit_cost` or the company's own), and never `holding`, `holder_person` or `holder_company` of a unit; the step's owner stays. Days 1 to 90, default 30.
- **Q50.703 What the partner sees.** The action `process.partner`: the company's name, the message, per unit its title and the chosen fields, per step label, help, state, photos the partner sent, and the checklist if the step has one and the setting `partnerFillsChecklists` is on (off by default). In that checklist only the answers and photos given through this link are shown, never those of staff; a different answer of staff to the same item is kept beside it (design 6.2) without telling the partner. Units and fields are read with the maker's present rights (`memberAccess` of TPREP4, never `principalOf`): a unit or field the maker may no longer read is left out. Other steps, stages, owners, notes, prices and other partners never appear.
- **Q50.704 What the partner does.** A union: `confirm`, `add_files { stepId, fileIds, note }`, `save_checklist { stepId, answers, photos, complete? }` (`saveChecklistAnswers`), `finish { stepId, note }`. A step outside the task is `refused`. The page saves a checklist when a section is left, before *Done* and 30 seconds after the last change, in parts of at most 64 kB; when the uses are nearly spent it says that a new link is needed. `finish` goes through `applyStep` with the link's command as source, with the same demands (checklist, photos, approver) as for staff. When the checklist is not the partner's to fill in, or staff and partner answered an item differently, the step keeps the link's report waiting and is finished when staff have completed the checklist (design D31); the page says "Done. The company still completes a checklist", without saying what. `applyStep` and all it imports pass the portal's bundle test.
- **Q50.718 Limits.** The action has `maxUses` 2,000 and 500 files; `.create` refuses steps that ask for more photos than that (`too_many_photos`).
- **Q50.705 Several units.** Each is finished alone; "all of them" on the page is several commands.
- **Q50.706 Sending.** `sendByItself` in the template: when such a step opens, the job `partners.send` makes a task (fields, language and message from the step; none: the title only, the partner's language, no message) with the rights of the rule's or card's `runs_as` or starter and sends one e-mail. Otherwise a person presses "send". The e-mail: fixed text, the company's name, at most 500 characters of the sender's own without addresses, the link. 20 a day per address. `made_for` makes one task per step and opening. At that limit, or at 1,000 open links, the step shows "Not sent: today's limit" or "Not sent: too many open links", the responsible person gets one `process.step`, and the job tries again the next day. Both jobs of this track are defined with the feature `core` (else the runner drops them) and follow design 14: while the key is off `partners.send` ends, and a person presses *Send* later; `partners.close` waits and has its line in `after-restore.ts`.
- **Q50.707 The link in an e-mail.** The address must exist when the e-mail is written and is stored nowhere: `partners.send` makes the link and sends in one run; if it is killed between, the next run makes a new link that ends the first (`replaces`). So two e-mails can arrive, and only the last link works.
- **Q50.708 Renew, end, close.** `.renew` makes a new link and ends the old; `.end` ends it. A task closes by itself, and its link with it, when all its cards have ended, by the job `partners.close` after that change, never inside it (Q50.420: the link's row first, then the task, as `.end` and `.renew` do); until it ran, the link shows the step as ended and refuses. When all steps are done the link still works until its end date, and only shows them as done; a step that is reopened within the link's time can be done again.
- **Q50.709 Staff see.** On the card: partner, sent, confirmed, done, "by link"; a late partner step is late work like any other.
- **Q50.710 Screens.** Design 8.2, screens 15 and 16: "Give to a partner" on the card, also from the board for ticked cards; the partner's page.
- **Q50.716 The person at the partner must be forgotten.** The line `partners` in `privacy/erasers.ts` empties name and address in `process_partners`; its id and the hash of the address stand in `preparation_erasures`, with a handler for `partner` in the restore hook and a matcher for `address` in `after-restore.ts`, so a restore leaves it empty, also a partner that held the address only at the restore point; `eraseRuns` of TPREP2 also removes the rows of `partner_task_steps`, and a task without steps; a step that names such a partner says "no partner" and sends nothing.

## Questions answered

- **Q50.717 The unit leaves while the partner still works.** Its card ends (Q50.213), and the link shows "This step has ended" for that unit; its other units go on. When the last card of the task has ended the task closes, and the link says "This link has ended".
- **Q50.711 May the partner see the other partner's work on the same unit?** No.
- **Q50.712 Can a partner choose another day?** They write it in a note; the owner changes the plan.
- **Q50.713 Two people of the partner use the link at once.** Both can; a step is finished once.
- **Q50.714 Does finishing by a partner count as done?** Yes, unless the step has an approver. The settings page advises one for work that costs money.
- **Q50.715 Where do the partner's bills go?** To the ordinary supplier's bills.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KPREP8 | 0 of 10,000 hostile requests with the action `process.partner` succeed; 0 names, fields or ids of units outside the task in any answer | `node tools/kpi/preparation.mjs --only KPREP8 --gate` |
| KPREP3 | as in TPREP2, with partners among the actors | `node tools/kpi/preparation.mjs --only KPREP3 --gate` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K4 | 0 requests failed during the upgrade | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing until `processes.partners` is on.

## Independent review

**Fable, high**, over the whole branch: everything a partner could see or change beyond the task, with a maker whose rights shrink, with reused and shared links, with e-mails that go to the wrong person, and with the template that sends by itself.

## Frozen clauses changed

None (design section 21). If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` and have it independently reviewed.

## Owns

`packages/server/src/processes/partners/`, one handler in `packages/server-admin/src/restore/preparation-erasures.ts`, its rows in `processes/erase.ts`, `apps/portal/src/action/views/partner.tsx`, migrations 5060 to 5069.

## Out of scope

Accounts for partners, chat, prices and bills of partners, their calendars.

## Early starts

S01 and S02 when TPREP2S10 is in the lane (tables, `eraseRuns`; TPREP1S10 with the hook is in it), S03 when TPREP4 S01 to S03 are: all are server code without an open door, and need no unit and no TIP8. The rest waits for both tracks in `main`.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPREP7S01 | Partners | 5060 to 5062, `.partnerContacts.*`, `partner` in the schema of a step, the eraser | K1 for three tables; a process with an archived and an emptied partner; no address in a version of a process; emptied, restored, still empty, also one that held the address only at the restore point; a person's card erased with its task | opus, high | opus, high | Q50.701, Q50.716 |
| TPREP7S02 | Making a task | `.create`, `.list` | no right on one unit of three; a hidden field; a field with any tag, the company's own too; 51 steps; too many photos | opus, high | fable, high | Q50.702, Q50.718 |
| TPREP7S03 | What the partner sees | action `process.partner`, `view`, `title` | maker loses a field, a unit, the membership; strict output | opus, high | fable, high | Q50.703, Q50.711 |
| TPREP7S04 | What the partner does | `run`, all four kinds | step outside the task; finish twice at once; approver; missing photo; a checklist not theirs, completed later by staff; two answers; the bundle test | opus, high | fable, high | Q50.704, Q50.705, Q50.713 |
| TPREP7S05 | Sending | job `partners.send`, e-mail in the catalog | killed between link and mail; blocked address; 21st mail, sent the next day; opened while the key is off: no mail after switching on, *Send* works; two runs for one opening; an address in the message | opus, high | opus, high | Q50.706, Q50.707 |
| TPREP7S06 | Renew, end, close | `.renew`, `.end`, job `partners.close` | cancel against `/run` a thousand times at once; card cancelled while the partner uploads; the unit leaves; step reopened; one of two cards ends; a person's card erased while the partner finishes a step; the card ended while the key was off, then on | opus, high | opus, high | Q50.708, Q50.717 |
| TPREP7S07 | Screen: give to a partner | the sheet, states on the card and the board, partner and list of partners in the settings of processes | `e2e/partners-staff.spec.ts`: one unit and three; component tests: every refusal, preview of the fields, phone | opus, high | opus, high | Q50.709, Q50.710 (screen 15) |
| TPREP7S08 | Screen: the partner's page | view `partner` | `e2e/partners-link.spec.ts` on a phone's size: confirm, photo, finish; component tests: one of three refused, waits for approval, right-to-left | opus, high | opus, high | Q50.710 (screen 16) |
| TPREP7S09 | Measuring, acceptance and documents | KPREP8 with this action, KPREP3 with partners; the acceptance; THREAT_MODEL; the "ready" message with its Deploy line | the attack program finds a planted unit of someone else | opus, high | opus, high | all |
| TPREP7S10 | Independent review on the stronger model | findings repaired and written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | fable, high | all |

## Acceptance of the track

1. A partner opens a link, confirms, uploads photos and finishes the steps of one unit and of three, and the cards move once (06.07).
2. The partner sees nothing of any other unit, step, price or person, whatever is sent to the server (06.07).
3. The maker loses the right to a field: at the next request the partner no longer sees it.
4. After the end date, and after "end", the link answers "This link has ended".
5. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: migrations 5060 to 5062 run; no variable is needed; nothing changes until `processes.partners` is on.
