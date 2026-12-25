# Hand-over: chain F repairs 8 (branch `claude/chain-f-repairs-8`)

The two designs of `autobuild/handoff/chain-f-repairs-6.md` (branch `claude/chain-f-repairs-6`,
pull request 229) are built here, from main `fccd63fb6`. Nothing is pushed. The decisions, with
what was rejected, are the two entries of 25 December 2026 in `docs/DECISIONS.md`.

## What is on the branch

1. **F4, jobs keep the staff member of a support session.** `tenant.imports.started_by_staff`
   (migration `tenant/0622`) and `tenant.workflow_runs.started_by_staff` (migration `tenant/0826`);
   `recipientAccess` takes the staff id; the import job and a workflow run that acts as its starter
   (record trigger and button) write it beside the person. Test:
   `packages/server/test/support/job-actors.test.ts` (red before in all three cases).
2. **F3, the lines of a quote follow the quote.** An entry of a link rule may name
   `action: 'read' | 'update'`; absent is `read`, so every existing rule means what it meant. The
   role `sales` has it on `create`, `update` and `delete` of `quote_line`
   (`templates/crm/objects/roles.json`). Tests: `packages/server/test/crm-quote-lines.test.ts` (red
   before in six of seven cases), `packages/records/test/via/via-update-action.test.ts`,
   `packages/permissions/test/policy-via-action.test.ts`,
   `packages/server-admin/test/crm-upgrade-quote-lines.test.ts`, and cases added to
   `packages/config/test/access-rules.test.ts` and `packages/api-contract/test/access-rules.test.ts`.

## Open

- **The review.** Both repairs change permissions or what the audit says of a support session, so
  they ship after an independent review that did not see the work. F3 changes three frozen
  contracts (`docs/contracts/records.md`, `docs/contracts/permissions.md`,
  `docs/contracts/configuration.md`); their record lines name
  `autobuild/reports/chainFrepairs8.review.md`, which the reviewer writes, listing each of the three
  files by full path. Until it exists `node tools/checks/frozen.mjs --reviewed` fails on exactly
  that; `pnpm check` passes.
- **Existing tenants (F3).** After the release seeds the templates, staff upgrade the tenants on
  the CRM template (admin app, Upgrades). A tenant that replaced the role `sales` keeps its own,
  wider rule and the plan lists it as `kept`, `overridden`: those tenants need a word from staff.
  A line a seller put on a colleague's quote before the repair stays until an administrator
  removes it.
- **Screens (F3).** The browser gets the three rules as `opaque`, like every link rule, so "add
  line" still shows on a colleague's quote and the server refuses. Hiding the button is not done.
- **Dry run of an import (F3).** It judges no condition on a record (its contract says so), so it
  can call a row good that the real run refuses as `forbidden`.
- **Print and report jobs (F4, suspicion S3 of the review).** They write files and mail, no
  record, as the person without the staff id. Not repaired here.
- **Not run here.** The full `pnpm verify` and the browser suites (they run on the pull request).

## After review R8 (25 December 2026)

- Closed: M1 (release order and roll-back, `docs/RUNBOOK.md` and the Deploy line), S1, S2, L2
  (tests), L1 (`targetConditions` refuses an unknown action itself).
- Open, a product choice (DECISIONS, review R8, L3): whether `update` and `delete` of `quote_line`
  in the role `sales` drop their owner condition, so that whoever may change a quote may change
  all its lines and a handed-over quote takes its lines along. Template only, not built. To be
  decided before the first caller of `setRecordOwner`.
- Built for M1: `pnpm seed:templates` refuses a version with a new one-way member (`via.action`)
  over a published one without it until it is run with `--new-build-serves`. It asks, it does not
  look: nothing records which build serves. Open, not built: a reader level in the health answer
  of both apps that the seed could ask, which would make the refusal a real check.

