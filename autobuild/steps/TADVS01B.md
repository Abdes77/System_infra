# TADVS01B · [needs TADS] Check what was merged; the expected meters

- Mark: needs TADS. It does not start before TADS is in `origin/main` and `main` is merged into this branch (`C needs`).
- Requirements: Q41.2002, 2010, 2020, 2021. Print them:
  `node autobuild/steps/tadv-checks.mjs req Q41.2002 Q41.2010 Q41.2020 Q41.2021`

## Outcome

It is known, name by name, what TADS, TADH, TADY, TADI and T09A really gave, and every later brief that no longer fits is named
with its correction. The expected meters of five tenants are worked out by hand from the real tables.

## Read

- autobuild/steps/TADV-contract.md; autobuild/SPEC.md, "Where the track starts" (the table of names)
- packages/server/src/advertising/{index,jobs,events}.ts, report/report.ts; packages/api-contract/src/contract/advertising/ and
  src/schemas/advertising.ts; packages/server/src/procedures/advertising/
- the migrations of `ads_accounts`, `ads_changes`, `ads_objects`, `ads_platforms`; tools/ads/platform-switch.mjs (its usage text
  and one command)
- packages/permissions/test/matrix/part-41.test.ts; packages/server/test/isolation-inputs/ and isolation-jobs/ (names of the
  advertising files)
- autobuild/specs/part-41/NOTES.md section 8, what was added after 22 December 2026 for TADV
- the lists "Read", "Owns", "Interfaces" of autobuild/steps/TADVS{02B,05B,06,07,08,09C,09D,10A,10B}.md

## Owns

- docs/DECISIONS.md: the lines "TADV: names that differ from the spec", one per difference
- packages/server/test/advertising/reach/cases/meters.json, and its reader in cases.ts and cases.test.ts
- a shared list the merge broke, only to join both sides (`Merge notes:` of autobuild/reports/TADVS00.md); the `event` section of
  docs/WORKFLOWS.md where a payload differs

## Do not change

- Any brief or the plan (`Plan changes needed:`). Product code but for a broken shared list. The three case files of TADVS01A.

## Interfaces and what is settled

- Check each of these and write found, differs or missing with file and line: `adsReport` (its input, its answer, `ReportRow` with
  `platform` in every view, the key and order of `by: 'ad'`); the limits of `advertising.results`; the seven senders' payloads
  member by member; the columns and states that say an account is `active` and managed or connected, a campaign is ours and
  active, a change was sent and ended `applied`, and in whose day; the row `all` and the rights of `ads_platforms`; the form of
  the switch tool's commands; the feature keys; how `advertising/jobs.ts` registers a schedule.
- As read on their unmerged branches on 22 December 2026, to be checked: `ReportRow.platform` is made by TADS (step TADSS25b), so
  TADV does not touch `report.ts`; `ads_platforms` is migration 4117 and has seven rows; the tool is
  `pnpm ads:switch -- <command> --staff <email> --reason <text>`, so our switches become commands of that form and not
  `--events-off`.
- The chain from the workflow engine into advertising that is known and harmless once TADY is there: `middleware/tenant-state.ts`
  → `billing/index.ts` → `billing/events.ts` → `advertising/funds/events.ts`. Check that it is so, and that no chain from
  `workflows/steps/**` or `connectors/call.ts` reaches a module that defines one of the writing functions TADVS05B names; the keys
  of TADH's five connector types (`google_ads`, `meta_ads`, …) and that each has no operations.
- For T09A: in `main` or not; `accessContext`, `RequestContext.apiKey`, `ApiPrincipal.kind` and `roleId`, `role-access.ts`; how
  many public procedures the exact list of `public.test.ts` has. For TADI: `tenant.ads_lead_days` in `main` or not (the meter
  `advertising.leads`). For TADY: the two events of the funds.
- `meters.json`: five tenants, each `{ about, rows (accounts, campaigns, changes with sent and ended times, in the words of the
  tables), now, expect: { day, metric, value }[] }`: none at all; managed and connected; a change sent at 23:59 UTC and applied
  the next day; one applied 13 days later and one 15 days later; paused, closed and foreign objects that count for nothing.
- A name is missing and nothing does the same: `STATUS: BLOCKED` with the exact text. Never write a replacement.

## Done when

- the report has `Names:`, `Differs:`, `In main:` (T09A, TADI, TADY, TADH), `Plan changes needed:` with the brief and the
  corrected sentence, or none
- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach packages/workflow
  packages/server/test/workflows packages/server/test/isolation/advertising-tadv.test.ts
  packages/server/test/isolation/jobs.test.ts` passes
- `pnpm db:migrate` passes after the merge
- `C needs`, `C scope`, the three `--only` phases pass; last `C save TADVS01B`; the report has `Verify: exit 0 in <s> s`

## Out of scope

- Code of the later steps.

## Review

By an agent that did not see the work, on Opus at high effort. It does not run `pnpm verify`; this replaces rule 4 of its rules
and point 4 of its prompt. Check ten names yourself, among them every one marked "differs"; work out two tenants of `meters.json`
again; read every line the step joined.
