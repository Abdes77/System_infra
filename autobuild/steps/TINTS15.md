# TINTS15 · Documents, deferred screens and the reuse record

## Outcome

The documents describe what TINT built, as added sections and lines only (what other tracks
wrote is not rewritten; `autobuild/CHAIN.md` rule 4):

- `docs/ARCHITECTURE.md`: a section `## Integrations behind one adapter (track TINT)`: the
  module folder `packages/server/src/integrations/` and what each file does; `IntegrationAdapter`
  (`adapter.ts`, the interface TINT2 relies on) with `parent` objects; the three connectors and
  their objects; the mapping format and its transforms; the tables (tenant 3750, 3751) and the
  call source `integrations` (3752, also listing `inbox` for TINB2); the flow
  `record.created`/`record.updated` → `integrations.plan` → journal row →
  `integrations.event.planned` → `integrations.deliver` → `callConnector` → vendor, and the sweep
  `integrations.sweep`; reading as the rule's role (`principalOf`, `store.get`, `evaluate`)
  instead of a system store, and what a rule does when its role is gone (`role_gone`) or reads
  nothing (`role_reads_nothing`); the save check (hidden fields of saver and role, `coverIssues`
  and `conditionIssues`); states, retry bounds (24 h from `created_at`), the call quota shared
  with workflows (`workflows.callsPerMonth`); the seven procedures in one table (feature, grant,
  effect, input → output: `integrations.rules.list`, `integrations.rules.create`, `.update`,
  `.remove`, `.test`, `integrations.events.list`, `.retry`).
- `docs/HOWTO.md`: bring `## Add an integration adapter` (written once by TINTS05) in line with
  the code as it now is, changing lines **inside that section only**: connector, feature key,
  adapter and objects (`match`, `customTargets`, `parent`), fake routes, `Vendor: …` cases in
  `adapters.test.ts`, live test and `docs/HUMAN_TODO.md` line, `THIRD_PARTY.md` row, the
  `no-crm-code` exception paths, the isolation entries.
- `docs/HUMAN_TODO.md`: check that the three live-check lines of TINTS05 to TINTS07 are in
  section 9 and complete (account or sandbox, variables, `pnpm test:live integrations-<vendor>`,
  the note that vendor details were not checked against the vendors' documentation); add nothing
  else.
- `docs/BUILD_REPORT.md`: `## Final build, track TINT`: what was built, the KPI readings of
  TINTS14 (K1–K7, KINT1, KINT2), what is not verified (live vendor sandboxes; a rule whose role is
  later removed or narrowed stops pushing: `role_gone`, `role_reads_nothing`), the reviews done on
  Opus with Fable owed (TINTS01, 04, 08, 09, 10, 13), and "Reuse instead of port": every line of
  `grep -E '^- TINTS[0-9]+: reuse existing ' docs/DECISIONS.md`, plus what of the source was not
  ported and why (OAuth: TOAU; webhooks: T09E; notes and the lead payload; the source's jobs and
  sweeper; the source's registry and `testing/{payload,receiver,index}.ts`).
- `docs/DECISIONS.md` (lines at the end): if a step's reuse line named in its brief is missing
  (TINTS01: 1, 02: 4, 03: 4, 05: 1, 06: 1, 07: 1, 08: 3, 09: 4, 10: 2, 11: 1), add it as that
  step's line; and one line: "TINTS15: no step of TINT changed a frozen contract; the spec's
  system store (permissions.md §6.1) was replaced by the rule's role store (TINTS08)".
- `autobuild/UI_DEFERRED.md` (this brief names it): under its section "Screens deferred until the
  owner's mockups", the two rows of `autobuild/SPEC.md` "Screens for later" (integration rules
  with field mapping and a test push: `integrations.rules.*`; delivery log with retry:
  `integrations.events.list`, `integrations.events.retry`).
- `THIRD_PARTY.md`: complete; one row per ported file (compare with the files whose header or
  report says "ported" or "from the source"), each with source URL and branch, the commit
  `5e75fe36b576617e6b0c1c77781239d5c18196c1`, licence "owner's own code" and the changes; no
  empty cell.
- Your report carries `For the chain session:` "TINB2S01's `3612_connector_calls_source_inbox.sql`
  must list all four call sources (test, workflow, inbox, integrations); TINT's 3752 already does".

## Rules for this step

- Reuse before port: this step collects the record of it; a duplicate described as new code in a
  document is wrong. No UI (rule 16).

## Read

- `autobuild/SPEC.md` "Screens for later", Q37.78
- `autobuild/reports/TINTS*.md` (their `Deviations:` and `Skipped:`), `autobuild/reports/TINTS14.md` (readings)
- `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/BUILD_REPORT.md`: their headings (`grep -n '^## '`) and one earlier track's section as the model (`## Unified inbox (track TINB)`, `## Final build, track TINB`)
- `git diff origin/main --stat -- packages`

## Owns

- Added lines in `docs/ARCHITECTURE.md`, `docs/HUMAN_TODO.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md` (end), `autobuild/UI_DEFERRED.md`, `THIRD_PARTY.md`; lines inside `## Add an integration adapter` of `docs/HOWTO.md`

## Do not change

- Code, tests, tools (`packages/**`, `apps/**`, `tools/**`, `templates/**`, `e2e/**`); every frozen file.

## Done when

- `pnpm verify` exits 0
- `grep -q '^## Add an integration adapter' docs/HOWTO.md && grep -q '^## Final build, track TINT' docs/BUILD_REPORT.md` succeeds
- `grep -q 'integrations.rules.create' docs/ARCHITECTURE.md && grep -q 'integrations.events.list' autobuild/UI_DEFERRED.md` succeeds
- each step has its reuse lines (TINTS01 1, 02 4, 03 4, 05 1, 06 1, 07 1, 08 3, 09 4, 10 2, 11 1
  lines `- TINTS<nn>: reuse existing …`; the plan's loop check); at least 6 rows of
  `THIRD_PARTY.md` start with `| packages/server/src/integrations/`, `| packages/server/test/integrations/` or `| packages/server/src/connectors/types/<vendor>`
- `node tools/checks/report.mjs --extras`, `node tools/checks/owner-docs.mjs`, `node tools/checks/findings.mjs --report` and `pnpm check:licences` exit 0
- `git diff --numstat HEAD -- docs/ARCHITECTURE.md docs/HUMAN_TODO.md docs/BUILD_REPORT.md` shows 0 deleted lines; in `docs/HOWTO.md` only lines inside `## Add an integration adapter` change

## Out of scope

- Any code; the track's pull request (the closing of the track session).

## For the reviewer

Check the text against the code (names, flow, procedures, states), that nothing of other tracks
was rewritten, the HOWTO change stays inside its section, every ported file has its row. Always
write `autobuild/reports/TINTS15.review.md`, even with no findings.
