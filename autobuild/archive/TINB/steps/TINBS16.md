# TINBS16 · Documents: what the inbox is and how to run it

## Outcome

The documents describe what TINB built, as added sections and lines only (what other tracks
wrote is not rewritten; `autobuild/CHAIN.md` rule 4):

- `docs/ARCHITECTURE.md`: a section "Unified inbox (track TINB)": the lead-centred model (lead,
  conversation, message records; identities and keys; lead state; `inboxRecords(tenantId)`), the tables (tenant 3600–3606,
  platform 3600), the route map and the webhook, the jobs and events, the system store in
  `inbox/records.ts`, the mail socket, the eighteen procedures in one table (feature, grant,
  input → output), the interfaces TINB2–TINB4 rely on (design 11 and 13).
- `docs/HOWTO.md`: "## Add an inbox channel" (adapter, registry, `stageInbound`, `resolveLead`
  with the keys the channel proves, the route kind and claim, its feature key, isolation entries).
- `docs/RUNBOOK.md`: "## Inbox: a channel in error" (read `last_error_code`, test the channel,
  rebind), "## Inbox: routes out of step" (the reconcile schedule, a `ROUTE_TAKEN`), and the line
  that `tenant.inbox_identities` and `tenant.inbox_identity_keys` hold personal data that the
  erasure of one person (T12I) must erase, and that deleting a tenant
  (`packages/server-admin/src/procedures/delete.ts`) removes its `platform.inbox_routes` rows
  since TINBS01. (`autobuild/designs/tinb.md` still names this as a line for T11F; that file is not
  this step's to change: write the correction in your report for the chain session.)
- `docs/HUMAN_TODO.md`: check that TINBS08's line (test mailbox, four variables,
  `pnpm test:live inbox-email`) is there and complete; add nothing else.
- `docs/BUILD_REPORT.md`: "## Final build, track TINB": what was built, the KPI readings of
  TINBS15, what is not verified (live mailbox), the reviews done on Opus with Fable owed.
- `autobuild/UI_DEFERRED.md` (this brief names it): the rows of "Screens for later" of
  `autobuild/SPEC.md`, as they stand there (the lead list with platform icons and the lead
  timeline among them), under its section "Screens deferred until the owner's mockups".
- `THIRD_PARTY.md`: complete; one row per ported file (compare with the files whose header or
  report says "ported"), no empty cell.

## Read

- `autobuild/SPEC.md` "Screens for later", QINB.18, QINB.19, QINB.96
- `autobuild/reports/TINBS*.md` (their `Deviations:` and `Skipped:`), `autobuild/reports/TINBS15.md` (readings)
- `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/BUILD_REPORT.md`: their headings (`grep -n '^## '`) and one earlier track's section as the model (`## Final build, track T08C`)

## Owns

- Added lines in `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/HUMAN_TODO.md`, `docs/BUILD_REPORT.md`, `autobuild/UI_DEFERRED.md`, `THIRD_PARTY.md`

## Do not change

- Code, tests, tools (`packages/**`, `apps/**`, `tools/**`, `templates/**`, `e2e/**`); every frozen file.

## Done when

- `pnpm verify` exits 0
- `grep -q '^## Add an inbox channel' docs/HOWTO.md && grep -q '^## Final build, track TINB' docs/BUILD_REPORT.md` succeeds
- `grep -q 'inbox.leads.timeline' docs/ARCHITECTURE.md && grep -q 'inbox.leads.list' autobuild/UI_DEFERRED.md` succeeds
- `node tools/checks/report.mjs --extras`, `node tools/checks/owner-docs.mjs`, `node tools/checks/findings.mjs --report` and `pnpm check:licences` exit 0
- `git diff --numstat HEAD -- docs/ARCHITECTURE.md docs/HOWTO.md docs/RUNBOOK.md docs/HUMAN_TODO.md docs/BUILD_REPORT.md` shows 0 deleted lines

## Out of scope

- Any code; the track's pull request (the closing of the track session).
