# Spec of track T18S: SIE export and import

Part 18 of `docs/plan/BUILD_ORDER.md`, work group M5 of `docs/plan/ROADMAP.md`: a fiscal year of a
legal entity exported as an SIE 4 file (chart, balances, results, every entry), and a chart with
opening balances imported from an SIE file. The design is `docs/design/part-18.md` (D9, D15, D19,
sections 3.3, 4.6, 5, 6, 8, 9); it holds the exact names and this spec points at them. Step ids are
`T18SS01` to `T18SS11`. Migration: tenant `1830_ledger_exports.sql`. No online step. Branch
`claude/final-build-t18s`. Needs: T18L (the ledger core, which brings T14K) and T14S (the Sweden pack:
`exports: ['sie4']` and the class map of imported accounts).

Re-cut of 9 December 2026 (country packs; `docs/design/part-18.md` section "Country packs re-cut (9
December 2026)", L6): SIE is part of the Sweden pack. Export and import are offered only for an entity
whose pack lists `sie4` in `exports` (else `VALIDATION` `not_in_pack`); an import adds accounts to the
entity's pack chart (`pack_id`, T18L Q18.36), with kind and report line from the pack's
`chart.classReportLines` by number prefix; an export writes the accounts of the entity's pack only.

Words: *SIE 4* is the Swedish standard text file for moving a ledger between programs; type 4E holds
entries, 4I is for import (design D19). A *full ledger reader* is a person whose role reads every line
and account with no condition and no hidden amount (design D9). *Admin* means a member holding the
grant `customize`.

## Where the track starts

- From T18L: `ledgerSumsSystem`, `fullLedgerReader`, `createSystemEntry` (kind `opening`), `ledgerTypes`,
  `readChildren` use through `@erp/records/system`, the `ledger` contract file composed per track, the
  settings menu, the K1 and K2 files of part 18.
- From T18P: `writeSie4`, `parseSie`, `REPORT_LINES`. From T14K and T14C: `requirePack`,
  `entityPack`; from T14S: the Sweden pack's `exports` and `chart.classReportLines`.
- From T03: `storeFile` with a free kind, `signDownload`, the object store's `remove`; from T02A:
  `defineJob`, `enqueueJob`, `defineSchedule`, queue `bulk`, a K1 case per job.
- From part 14: `getEntity` (name, registration number), `fiscalYearOf`.
- The planner compares every name above with the merged code; where one differs, the merged name is
  used and the behaviour of the design stays.

## Requirements

- **Q18.100 Table.** `1830_ledger_exports.sql` as design 3.3; Drizzle, factory, extras; tenancy.md §1.4
  with a record line.
- **Q18.101 Feature key and contract.** `ledger.sie` in `packages/config/src/features.ts`, in no plan;
  `packages/api-contract/src/contract/ledger-sie.ts` with the five procedures of design 4.6, joined to
  the `ledger` group.
- **Q18.102 Export.** `sie/export.ts`: `requestExport` (full reader, a fiscal year with entries,
  `too_large` above 200,000 lines, one change with the row and the job), job `ledger.sie.export` (system
  reads, `#IB`, `#UB`, `#RES` from `ledgerSumsSystem`, entries in pages of 1,000, `writeSie4`, `storeFile`
  kind `ledger_export`, `done` with size, SHA-256 and expiry, `too_slow` over 15 s), registered in
  `registerServerJobs()`.
- **Q18.103 Cleanup.** Schedule `ledger.sie.cleanup` every 86,400 s: expired files removed, rows
  `expired`.
- **Q18.104 Download.** `ledger.sie.exports` (the caller's, all for an admin) and `ledger.sie.download`
  (the requester or an admin, full reader again, `done` and not expired, a 5-minute signed link);
  permissions.md §5.2 (the SIE sentence of design section 6) and §6.1, §6.2 with
  `packages/server/src/ledger/sie/export.ts` and `import.ts`, with a record line each.
- **Q18.105 Import.** `sie/import.ts`: `ledger.sie.preview` and `ledger.sie.import` (design 4.6):
  base64 at most 5 MB, `sie_parse` with the line, `not_in_pack` for a pack without `sie4`, accounts
  through the caller's store in the entity's pack with kind and report line from the pack's class map, the opening entry through `createSystemEntry` kind `opening` on the year's first day,
  `opening_unbalanced`, `opening_exists`, `unknown_account`; repeat-safe with `commandId`.
- **Q18.106 Page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: `apps/client/src/views/settings/sie.tsx` at `/settings/sie`, route and menu line:
  export a fiscal year, the exports with download, import with a preview step.
- **Q18.107 Proof.** A golden SIE file of a fixture year; export of 100,000 lines within 15 s (KS1);
  round trip: export a fixture tenant, import chart and opening balances into an empty tenant, the trial
  balance of year 0's first day equals the closing of year −1; `pnpm ledger:sie-sample` writes
  `docs/samples/ledger/sample.se` for the owner's check.
- **Q18.108 Isolation and permissions.** K1 cases 11 and 12 (both jobs) and K2 case 8 of design section 5;
  reviewer item 5 examined by an agent that did not see the work.
- **Q18.109 Documents.** `docs/ARCHITECTURE.md` (SIE), `docs/RUNBOOK.md` (a failed export),
  `docs/HUMAN_TODO.md` (the T18S line of design section 8), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KS1 export time | a fiscal year of 100,000 lines exported within 15 s | `pnpm test packages/server/test/ledger/sie/export-size.test.ts` |
| KP2 round trip | 100 % of fixtures | `pnpm test packages/server/test/ledger/sie` |
| K1 isolation leaks | 0; the table, the procedures, both jobs covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |
| KA browser suite | 100 % pass (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |

## What changes for people using the app

With `ledger.sie` on: Settings, SIE: export a fiscal year (a file ready within seconds, downloadable for
seven days) and import a chart with opening balances from another program, with a preview first.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §1.4 (`ledger_exports`) | T18SS01 |
| `docs/contracts/permissions.md` | §5.2 (SIE files), §6.1, §6.2 and `system-importers.allow.json` | T18SS04 |

Each with a `- CONTRACT` line and the review report of its step naming the file.

## Out of scope

- Importing journal entries (`#VER`), SIE types 1 to 3, SAF-T, exports of more than 200,000 lines.

## Decisions taken by default

- Our own writer and reader (design D19); code page 437.
- Exports only for full ledger readers, checked at the request and at the download; kept seven days.
- An opening entry that does not balance is refused with its difference.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T18SS07 (part), T18SS08 | Client `/settings/sie`, route and menu line: export a fiscal year, the exports with download, import with a preview step; `e2e/ledger-sie.spec.ts` (export, download, preview, import into a second entity); accessibility scans | `ledger.sie.export`, `ledger.sie.exports`, `ledger.sie.download`, `ledger.sie.preview`, `ledger.sie.import` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T18SS09 → T18SS08, T18SS10 → T18SS09, T18SS11 → T18SS10, T18SS12 → T18SS11; removed: T18SS08.

## Step outline

Tier and effort are suggestions. T18SS04 and T18SS05 serve a file of the whole ledger and write records
as the system; their review is by Fable at `high`, an agent that did not see the work. Each step leaves
`pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T18SS01 | Table | build | `1830`, Drizzle, factory, extras, tenancy.md §1.4 with its record line. Proven by `pnpm db:migrate`, `pnpm test packages/db` | sonnet, high | opus, high | Q18.100 |
| T18SS02 | Key and contract | build | `ledger.sie`; `ledger-sie.ts`, schemas, the member. Proven by `pnpm verify` | sonnet, high | opus, medium | Q18.101 |
| T18SS03 | Export builder | build | The collection of the year's data and `writeSie4` call, golden file test. Proven by `pnpm test packages/server/test/ledger/sie/export.test.ts` | opus, high | opus, high | Q18.102 |
| T18SS04 | Export job and download | build | `requestExport`, the job, the cleanup schedule, `exports`, `download`; permissions.md §5.2, §6.1, §6.2 and the allow list with their record lines; tests (full reader at both moments, expiry, KS1). Proven by `pnpm test packages/server/test/ledger/sie`, `pnpm test:contract` | opus, high | fable, high | Q18.102 to Q18.104 |
| T18SS05 | Import | build | `import.ts`, `preview`, `import`, tests (every refusal, repeat-safe, round trip). Proven by `pnpm test packages/server/test/ledger/sie/import.test.ts` | opus, high | fable, high | Q18.105, Q18.107 |
| T18SS06 | Isolation and matrix | test | K1 cases 11, 12 and K2 case 8. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q18.108 |
| T18SS07 | Sample script | build | The sample script `ledger:sie-sample`. Proven by `pnpm ledger:sie-sample` | sonnet, high | opus, medium | Q18.107 |
| T18SS08 | Integration and harden | integrate | Export and import against the seed; repairs the reviews left open. Proven by `pnpm verify`, `node tools/checks/frozen.mjs --reviewed` | opus, high | opus, high | all |
| T18SS09 | Upgrade measurement | test | `pnpm kpi:k4 --gate` with the migration; result in the report | sonnet, medium | none | Q18.100 |
| T18SS10 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`; KS1, KP2 in the report; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T18SS11 | Documents | docs | The lines of Q18.109. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q18.109 |

Order: T18SS01 and T18SS02 first (either order); T18SS03 after both; T18SS04 after T18SS03; T18SS05
after T18SS02; T18SS06 after T18SS04 and T18SS05; T18SS07 after T18SS04 and T18SS05; then T18SS08 to T18SS11 in order.
