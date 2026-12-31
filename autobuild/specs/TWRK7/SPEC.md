# Spec of track TWRK7: the service report, and the customer's answer by link

Part 54 (`docs/design/part-54.md`, sections 4, 5.2, 5.4, 6.2, 12, 16 (screens 18, 19)). After a job the customer gets a signed report with checks, readings, photos and advice that nobody can change any more, and answers an estimate on a phone without an account (build report 14.05).

Step ids are `TWRK7S01` and so on; requirement ids `Q54.<n>`. Migrations 5470 to 5479. Feature keys `work.reports`. Branch `claude/final-build-twrk7`.
Needs: TWRK2, TPREP1 and TPREP4 in `main`. TSAL11 (signatures by a service; part 52, A54-52-1) is not waited for: S06 is built by whichever of the two comes second. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TWRK2: `answerEstimate`, whose core takes `tx` and an actor and imports nothing of `procedures/` (part 50 gives `run` a `LinkChange`, not our `c`), estimate versions with their PDF; setting `signatureAbove`. Each end of a version wants the follower `links`.
- TPREP1: `startChecklist`, `checklistsOn`, `checklistOf`, `lockChecklist(c, { id, by })` answers `{ version }` or refuses `not_complete`, `ensureChecklistTemplate`, `ChecklistFill`, `ChecklistView` (design 5.2).
- TPREP4: `defineLinkAction({ key, feature, input, output, files?, maxDays, maxUses?, title, view, run })`, `createActionLink(c, { action, subject, expiresAt, language?, replaces? })` answers `{ id, url }`, `revokeActionLinks`. Token, hash, limits, page frame and the check that the maker is still a member are part 50's. The link's row is locked **before** our order in `run`: nothing of ours ends a link while it holds an order.
- The code of a view must pass the portal's bundle test: nothing of `auth/`, `billing/` or `procedures/` may be imported by `view` or `run`.
- TSAL11 (A52-54-2, agreed; part 52, 5.3): `requestSignature`, event `signature.completed { source, fileId, sha256 }`.
- `renderDocumentPdf` and T15D's way to keep a document's file.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC, a calendar day in the legal entity's zone; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); `store.allows(type, action, id)`; lock; look again; write through the system store of `packages/server/src/work/system.ts` (the only file that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store.
- **Locks, always in this order:** person (time only), orders by id, their lines, stock balances, identifiers, units, the rest. Nothing of part 15 or 50 is called while a unit is locked.
- What follows from an order goes through `work_follow` (design 4.4): `wantFollow` in the change, the work in the follower, which reads the order as it is. Wanting takes no lock on an order; what is called from an invoice's or a unit's change wants and does nothing else. No job of ours carries the work itself in its payload.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with the restore kind of design 4, in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. A typed table also has its entry in `packages/records/src/model/typed-tables/work.ts`. Migrations are additive and use this track's numbers only.
- A table that holds a person's data has its lines in the erasers of design 4.5 in the same step, with a marked value in KWRK15.
- Every procedure and block names its feature key; new keys start off. Every procedure has a K1 and a K2 case and a row with its class in `packages/server/src/assistant/rules/work.ts` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neighbours are called only through `packages/server/src/work/ports.ts`, which has a stand-in for each. The first thing a step does with a neighbour is to check the names in design section 5 against the code in `main`; a difference is written into `docs/DECISIONS.md` and changes that file only.
- Neutral words in code, data and keys (check `neutral-words`). An industry's word only in its pack. Keys of the module's objects begin with `work_`. Built-in text from the catalog; labels are language maps.
- **A screen is built with its feature**: the parts of `autobuild/designs/vanyre/`, every state (loading, empty, error, locked, no right, not connected), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen with one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names or prices. A job may be killed at any point and may run twice.
- A missing variable switches the feature off and says so; it never stops an app.
- Lists that several tracks add to get one line, in the order of the key.
- A step's protect list names only paths that `git ls-files` shows when the step starts. Paths in this page marked "new" exist only after their step.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with migrations, K4, with the current `main` merged in.

## Requirements

- **Q54.701 Advice.** Record type `work_advice`: order, unit, text, priority (`now`, `soon`, `later`), date, done on order. It can be taken into a new order.
- **Q54.702 Building a report.** `work.reports.build({ orderId })` makes version n as `draft`: checklists, readings in and out, chosen photos, work done (lines without prices), advice, next service. Building again replaces the draft. An incomplete checklist is named.
- **Q54.703 Signing.** `work.reports.sign({ id, name, how: paper | screen | signature, drawing? })`: makes the PDF, writes file and SHA-256, locks the checklists, state `signed`, in this order: file first, then one change that compares the versions of the checklists with those in the PDF (`changed_meanwhile`). With `signature` the state changes when `signature.completed` names the same SHA-256.
- **Q54.704 After signing.** Nothing of a signed version changes; a correction is version n + 1, and both stay. A person who may read the order may fetch the PDF; it has no costs, and no prices.
- **Q54.705 Link for an estimate.** `work.estimates.link({ estimateId })`: `createActionLink` for the action `work.estimate`, subject the estimate, `maxUses: 1`, ends with the version, at most 60 days; asked again it replaces the earlier link. The procedure locks no order and wants the follower `links`, which runs with `lock: 'none'` and ends the links of versions that are no longer open (design 6.2). The address is shown once and sent by the person; no e-mail goes out by itself.
- **Q54.706 What the customer sees.** A fixed list of fields, checked by a strict `output` schema: company, number, unit's title, lines with quantity, price and tax, total, valid until, the PDF. Never cost, staff notes, names of workers, other orders. An estimate that is not open: `null`, and the page says that it was answered or changed.
- **Q54.707 Answering by link.** `run` gives `{ approve, decline, name, comment }` to `answerEstimate` with `how: link`. Above `signatureAbove` the page offers the signature instead, or, without a service, says to contact the company. Comment at most 2,000 characters, stored as text from outside. The service desk gets a notice.
- **Q54.711 Forgetting.** The eraser core gets reports and what a customer typed (design 4.5); the PDF is deleted, the row and its SHA-256 stay.
- **Q54.712 Screens.** Report and advice; the customer's answer (screens 18, 19).

## Questions answered

- **Q54.708 What does an answer by link prove?** That somebody who had the link answered. It is no signature; the page and the order say so.
- **Q54.709 Does a report show prices?** No. The invoice does.
- **Q54.710 Does a report need a unit?** No. A checklist hangs on the order (part 50, A50-1).

## KPIs of this track

All with `node tools/kpi/work.mjs --only <KPI> --gate`.

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK8 | 0 of 1,000 forged, old, foreign, second or changed answers accepted; of 8 at once one counts; 0 deadlocks with staff withdrawing at the same time; 0 extra fields in the raw answer of the page | `--only KWRK8` |
| KWRK9 | signing killed after each write: one file, one signed version | `--only KWRK9` |
| KWRK3 | 0 costs or prices in the report's PDF and text | `--only KWRK3` |
| KWRK15 (reports) | 0 names, comments or files of an erased customer, also after a restore | `--only KWRK15` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `work.reports` is on. Then customers can get a link to answer an estimate.

## Independent review

**Fable, high** (someone without an account writes): the link, the fields shown, version and lines, signature limit, a signed file exchanged for another.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/work/{reports,advice,estimate-link}.ts`, `apps/portal/src/action/views/work-estimate.tsx`, migrations 5470 to 5479, types `work_report`, `work_advice`, print templates (new).

## Out of scope

The mechanism of links (TPREP4), signature services (TSAL11), customer accounts (T20B).

## Decisions taken by default

- Report without prices.
- A link lives as long as the version, at most 60 days, and takes one answer.
- Without a signature service an estimate above the limit is signed on paper.

## Early starts

S01, S02 and S04 need TWRK2 only; S03 and S05 TPREP1; S07 to S09 TPREP4.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK7S01 | Advice | type, taking into an order | twice; other order | sonnet, medium | opus, high | Q54.701 |
| TWRK7S02 | Report table | 5470, type, rows only by the system, eraser line | a person cannot change a row; erased and restored | opus, high | opus, high | Q54.702, Q54.711 |
| TWRK7S03 | Building | `.build` with checklists | incomplete; no unit; no checklist; points of a pack | opus, high | opus, high | Q54.702 |
| TWRK7S04 | The paper | print template | no price or cost; photos turned right; two languages | sonnet, medium | opus, high | Q54.702, Q54.704 |
| TWRK7S05 | Signing here | `.sign` for paper and screen | twice at once; killed between file and change; checklist changed meanwhile | opus, high | opus, high | Q54.703, Q54.704 |
| TWRK7S06 | Signing with a service | port to TSAL11, against its stand-in until it is in `main` | other SHA-256; event twice; without the service the way is not offered | opus, high | opus, high | Q54.703 |
| TWRK7S07 | The link | `.link`, `view` | raw answer has exactly the listed fields; portal bundle test | opus, high | fable, high | Q54.705, Q54.706 |
| TWRK7S08 | Answering | `run` | KWRK8's cases by hand; above the limit; script in the comment; staff withdraw at the same time | opus, high | fable, high | Q54.707 |
| TWRK7S09 | The follower `links` | ends links of closed versions | withdrawn, replaced, cancelled, answered by staff; feature off meanwhile; restore; 8 answers and 8 revocations at once: 0 deadlocks; a link made while the version ends | opus, high | opus, high | Q54.705 |
| TWRK7S10 | Screen: report and advice | screen 18 of design section 16 | component tests of every state; `e2e/work-report.spec.ts` (new); build and sign on a phone | opus, high | opus, high | Q54.712 |
| TWRK7S11 | Screen: the customer's answer | screen 19 of design section 16 | component tests of every state; `e2e/work-estimate-link.spec.ts` (new); answer two of three lines without an account | opus, high | opus, high | Q54.712 |
| TWRK7S12 | Measuring | KWRK3, KWRK8, KWRK9, KWRK15 in `tools/kpi/work.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK7S13 | Acceptance and documents | ARCHITECTURE, HOWTO where a pattern is new, pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/work/` | sonnet, medium | opus, high | all |
| TWRK7S14 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Carried into the steps

From the reading of the design on 24 December 2026; the step named does it and tests it.

- S01 to S03, whichever builds the PDF job: the file is stored as in TWRK2S05, never after an erasure.
- S07: `view` and `run` of the link ask for `work.estimates` themselves; with the feature off the page says "Not available at the moment".
- S01: a report keeps its order from being removed (`onDelete: block`).

## Acceptance of the track

1. A report with checks, readings, photos, advice and next service is signed; nobody can change it and its PDF can be fetched (14.05).
2. A correction is a second version; the first stays.
3. A customer answers two of three lines by link; the order shows who, when and how; the second try is refused.
4. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migration 5470 runs; no variable is needed; nothing changes until `work.reports` is on.
