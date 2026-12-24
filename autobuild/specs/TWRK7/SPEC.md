# Spec of track TWRK7: the service report, and the customer's answer by link

Part 54 (`docs/design/part-54.md`, sections 4, 5.2, 5.3, 6.2, 12). After a job the customer gets a signed report with checks, readings, photos and advice that nobody can change any more, and answers an estimate on a phone without an account (build report 14.05).

Step ids are `TWRK7S01` and so on; requirement ids `Q54.<n>`. Migrations 5470 to 5479. Feature keys `work.reports`. Branch `claude/final-build-twrk7`.
Needs: TWRK2, TPREP1, TPREP4 and TSAL4 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TWRK2: `answerEstimate(c, { estimateId, approve, decline, by, how })`, estimate versions with their PDF; setting `signatureAbove`.
- TPREP1 (assumed): `startChecklist(c, { templateId, subject })`, `checklistOf(ctx, id)`, `lockChecklist(c, { id, by })`; a checklist can hang on any record.
- TPREP4 (assumed): `defineLinkAction({ key, feature, input, view(c), run(c, input) })`, `createActionLink(c, { action, subject, expiresAt })`: 32 random bytes, only the hash stored, one subject, fixed actions, limits per address.
- TSAL4 (assumed): `requestSignature(c, { file: { id, sha256 }, signers, source })`, event `signature.completed { source, fileId, sha256 }`.
- `renderDocumentPdf` and T15D's way to keep a document's file.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); `store.allows(type, action, id)`; lock; look again; write through the system store of `packages/server/src/work/system.ts` (the only file that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. A typed table also has its entry in `packages/records/src/model/typed-tables/work.ts`. Migrations are additive and use this track's numbers only.
- Every procedure names its feature key, has a K1 and a K2 case and a row with its class in `packages/server/src/assistant/rules/work.ts` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neighbours (parts 15 to 18, 48, 50, 52) are called only through `packages/server/src/work/ports.ts`, which has a stand-in for each.
- Neutral words in code. Words of one trade only in a pack. Built-in text from the catalog; labels are language maps. No new screen: a line in `autobuild/UI_DEFERRED.md` instead.
- Events and logs carry ids and states, never text, names or prices. A job may be killed at any point and may run twice.
- A missing variable switches the feature off and says so; it never stops an app.
- Lists that several tracks add to get one line, in the order of the key.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2 with the current `main` merged in.

## Requirements

- **Q54.701 Advice.** Record type `work_advice`: order, unit, text, priority (`now`, `soon`, `later`), date, done on order. It can be taken into a new order.
- **Q54.702 Building a report.** `work.reports.build({ orderId })` makes version n as `draft`: checklists, readings in and out, chosen photos, work done (lines without prices), advice, next service. Building again replaces the draft. An incomplete checklist is named.
- **Q54.703 Signing.** `work.reports.sign({ id, name, how: paper | screen | signature, drawing? })`: makes the PDF, writes file and SHA-256, locks the checklists, state `signed`, in this order: file first, then one change. With `signature` the state changes when `signature.completed` names the same SHA-256.
- **Q54.704 After signing.** Nothing of a signed version changes; a correction is version n + 1, and both stay. A person who may read the order may fetch the PDF; it has no costs, and no prices.
- **Q54.705 Link for an estimate.** `work.estimates.link({ estimateId })`: an action link that ends with the version, at most 60 days; withdrawing or replacing the version ends it.
- **Q54.706 What the customer sees.** A fixed list of fields: company, number, unit's title, lines with quantity, price and tax, total, valid until, the PDF. Never cost, staff notes, names of workers, other orders.
- **Q54.707 Answering by link.** `run` gives `{ approve, decline, name, comment }` to `answerEstimate` with `how: link`. Above `signatureAbove` the page offers the signature instead. Comment at most 2,000 characters, stored as text from outside. The service desk gets a notice.

## Questions answered

- **Q54.708 What does an answer by link prove?** That somebody who had the link answered. It is no signature; the page and the order say so.
- **Q54.709 Does a report show prices?** No. The invoice does.
- **Q54.710 What if the checklist part decides that checklists hang on units only?** Then reports without a unit have no checks; the rest works (design A50-1).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK8 | 0 of 1,000 forged, old, foreign, second or changed answers accepted; of 8 at once one counts; 0 extra fields in the raw answer of the page | `node tools/kpi/work.mjs --only KWRK8 --gate` |
| KWRK9 | signing killed after each write: one file, one signed version | `--only KWRK9` |
| KWRK3 | 0 costs or prices in the report's PDF and text | `--only KWRK3` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `work.reports` is on. Then customers can get a link to answer an estimate.

## Independent review

**Fable, high** (someone without an account writes): the link, the fields shown, version and lines, signature limit, a signed file exchanged for another.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/work/{reports,advice,estimate-link}.ts`, migrations 5470 to 5479, types `work_report`, `work_advice`, print templates.

## Out of scope

The mechanism of links (TPREP4), signature services (TSAL4), customer accounts (T20B), screens.

## Decisions taken by default

- Report without prices.
- A link lives as long as the version, at most 60 days.
- The customer's page is a plain page of TPREP4 until the mock-up.

## Screens for later

*Report*: build, preview, sign on the phone; *the customer's page* for an estimate. Procedures: `work.reports.*`, `work.estimates.link`.

## Early starts

S01 to S04 need only TWRK2: checklists come from the stand-in in `ports.ts`. S05 and later need the real ones.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK7S01 | Advice | type, taking into an order | twice; other order | sonnet, medium | opus, high | Q54.701 |
| TWRK7S02 | Report table | 5470, type, rows only by the system | a person cannot change a row | opus, high | opus, high | Q54.702 |
| TWRK7S03 | Building | `.build` with the port to checklists | incomplete; no unit; no checklist | opus, high | opus, high | Q54.702 |
| TWRK7S04 | The paper | print template | no price or cost; photos turned right; two languages | sonnet, medium | opus, high | Q54.702, Q54.704 |
| TWRK7S05 | Signing here | `.sign` for paper and screen | twice at once; killed between file and change; changed checklist refused | opus, high | opus, high | Q54.703, Q54.704 |
| TWRK7S06 | Signing with a service | port to TSAL4 | other SHA-256; event twice | opus, high | opus, high | Q54.703 |
| TWRK7S07 | The link | `.link`, `view` | raw answer has exactly the listed fields; ended by a new version | opus, high | fable, high | Q54.705, Q54.706 |
| TWRK7S08 | Answering | `run` | KWRK8's cases by hand; above the limit; script in the comment | opus, high | fable, high | Q54.707 |
| TWRK7S09 | Measuring | KWRK3, KWRK8, KWRK9 in `tools/kpi/work.mjs`; K1 and K2 cases; time of K1 | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK7S10 | Independent review | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | fable, high | all |
| TWRK7S11 | Acceptance and documents | ARCHITECTURE, UI_DEFERRED, HOWTO where a pattern is new, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/work/` | sonnet, medium | opus, high | all |

## Acceptance of the track

1. A report with checks, readings, photos, advice and next service is signed; nobody can change it and its PDF can be fetched (14.05).
2. A correction is a second version; the first stays.
3. A customer answers two of three lines by link; the order shows who, when and how; the second try is refused.
4. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: migration 5470 runs; no variable is needed; nothing changes until `work.reports` is on.
