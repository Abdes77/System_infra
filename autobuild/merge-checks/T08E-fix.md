# T08E merge-check fixes: D1, L1, L2 (L3 kept)

Repairs of the defects that the independent pre-merge review of track T08E found (review of T08ES15, PR 46, head 0f8636ba). Branch `claude/final-build-t08e`, 12 December 2026.

Every new proof is behavioural: it calls the publish check, the API procedures or the step jobs and checks what they answer and write. None of them matches source text. Each new test was run against the code before its fix (the fix switched off in place, then restored) and failed there.

## D1 (MEDIUM, security): a `runAs: trigger` workflow read beyond its publisher

**Rule chosen.** The conservative publish-time rule, which judges reads the way `coverIssues` judges a service role. I did not choose a run-time intersection of rights. The reasons are in `docs/DECISIONS.md`, `- T08E merge-check (D1)`.

A new or changed, enabled `runAs: trigger` workflow is refused with `run_as_exceeds` at `builder.publish` and `builder.rollback` for every read that its publisher cannot make on every record. The reads that count:
- any field a formula or template placeholder names. This covers `trigger.when`, record step values and targets, email addresses, subject and body, connector inputs and recipient formulas. Names are resolved in the schema with nothing hidden, and the reads include system names, every reference on the way and reverse relations;
- each `trigger.fields` entry;
- the trigger record's `id`, which a `notify` step with `record: 'trigger'` or an `approval` step hands to its recipients.

How each kind of read is reported:
- A field the publisher sees, on a type they read only under a condition, gives `{ path, typeId, field }`.
- A field hidden from the publisher, or a field of a type they cannot read, is left to the `invalid_formula` and `missing_ref` that already name it, as design 2.26 requires.
- Where nothing names such a hidden field, the issue is `{ path }` alone, so the message names no hidden field. This happens when the publisher reads a name as a variable while a wider user reads the hidden field that the variable shadows.

Unchanged trigger workflows are judged for the reads that the write's schema change gives them. This holds for tenant-held workflows and for template workflows, minus what staff's layers alone give.

**Upgrade check.** It had the same gap, so it is fixed too. In `workflowUpgradeIssues`, a tenant-held trigger workflow that an upgrade changes gets `run_as_exceeds` for each read that neither its body before nor the template's own version has. Reads are compared by type and field. Trigger fields are left out of this comparison because they are already judged as trigger names.

**Contract.** Two sentences were appended at the end of configuration.md §7.14 and one at the end of §10.7. `pnpm contract:record` was run, and the `- CONTRACT` line is in `docs/DECISIONS.md` with review `autobuild/reports/T08EMC.review.md`. The orchestrator must write that report, and it must name `docs/contracts/configuration.md`.

Files:
- `packages/config/src/workflow-check.ts` (`workflowFormulaReads`; exported from `packages/config/src/index.ts`)
- `packages/server/src/workflows/publish-check.ts` (`workflowReads`, `readsEveryRecord`, `triggerReadIssues`, wired into `workflowPublishIssues`; exported from `packages/server/src/index.ts`)
- `packages/server-admin/src/config/upgrade-check.ts`
- `docs/contracts/configuration.md`, `tools/contract-frozen.json`

Tests:
- `packages/server/test/workflows/trigger-reads.test.ts` (new, F-25). It holds the reviewer's scratch test adapted to the rule: the role version is refused as before, and the trigger version's email out and copy into notes are now refused with their reads named. It also covers:
  - every place a read can sit: condition, address, connector input, trigger field, `notify` record, `old.*` and a reference path;
  - workflows that read only within the publisher's unconditional reads, which still publish;
  - a hidden field that is refused only by `invalid_formula`, and the shadowing case, refused as `{ path }` without naming the field;
  - a schema change that retargets a reference under an unchanged workflow.

  On the API: `builder.publish` refuses a deal workflow that mails `{{ name }}` to `drop@attacker.test`, and one that copies it into a company. The issue is `run_as_exceeds`, and versions, the published version and logs are unchanged. A company workflow that mails the company name publishes. `builder.rollback` to a version holding the mailing workflow is refused and writes nothing.
  - Before the fix: 7 of its 10 tests failed. The three controls passed: the role refusal and the two "publishes" cases.
  - After the fix: 10 of 10 pass.
- `packages/server-admin/test/upgrades/upgrade-check.test.ts`, new case "T08E merge-check D1": a new read is `run_as_exceeds`; the same read elsewhere, or one the template's version has, passes.

## L1 (LOW): per-tenant limits held under concurrency

- **Locking (`usage.ts`).** `lockUsage` writes today's `workflow_usage` row if it is missing and locks it `for update`. Every count adds to today's row, so a check made after the lock sees every count committed before it and lets none in.
- **Runs (`runs.ts`).** `startRun` checks `workflows.runsPerMonth` after the lock, in the transaction that writes the run: the caller's transaction, or its own `workflow.run.start` change. A reached limit rolls that change back, then counts `skipped_limit`.
- **Reserving ahead.** Each step counts what it will use in the commit that checks the limit, and the count is kept on the step run. This uses the new columns `usage_reserved` and `usage_reserved_on`, added by migration `packages/db/migrations/tenant/0825_workflow_usage_reserved.sql` (additive; schema updated in `packages/db/src/schema/tenant.ts`).
  - Connector step (`steps/callConnector.ts`): after its input is worked out, a commit of its own (`workflow.step.call_reserve`) locks the step run and the usage row, checks the limit and reserves the call.
  - Email step (`steps/email.ts`): the claim's commit does the same for its messages, after the subject and body are rendered.
  - A step run that has already reserved checks only beyond its reservation. This covers a job repeated after a crash or after a transient failure.
- **Settling.** The step's own commit settles the reservation (`settleUsage`). What was not used goes back to the row of the day it was reserved on. So a refused call counts nothing, and T08ES15's case of one message sent and one refused still adds 1.

Tests:
- `packages/server/test/workflows/limits-concurrent.test.ts` (new, F-26). It runs eight concurrent `startRun` calls with room for 3 runs, eight concurrent `startRun` calls inside callers' transactions with room for 2, eight email step jobs at once with room for 2 messages, and eight connector step jobs at once with room for 2 calls (the connector call is replaced by a 100 ms fake). Exactly 3, 2, 2 and 2 go through, the rest are refused, and the usage counts exactly what went.
  - Before the fix: 4 of 4 failed; all 8 went every time.
  - After the fix: 4 of 4 pass.
- `packages/db/test/workflow-tables.test.ts`: one refusal case was added for the new `workflow_step_runs_usage_reserved_check`, which the catalog test asks for.
- Existing tests that still pass unchanged: `limits.test.ts`, `runs.test.ts` (the seven refusals), `wait-notify-email.test.ts` (day limit, crash, the T08ES15 pair case) and `connector-step.test.ts`.

## L2 (LOW): preview guard for run-advancing calls

- `packages/server/src/procedures/preview-guard.ts` (new) has `readOnlyPreview(t)`: true for a read-only preview, or for a preview as roles honoured by `previewRoles` (`live` included).
- `workflows.start` now uses it. `workflows.retry`, `workflows.cancel` (in `procedures/workflows.ts`) and `approvals.decide` (in `procedures/approvals.ts`) answer `FORBIDDEN` under such a preview and change nothing.

Tests:
- `packages/server/test/workflows/preview-guard.test.ts` (new, F-27). Each call runs under three previews: read-only, as roles under `live`, and read-only as roles.
  - Under each preview the answer is 403 `FORBIDDEN`, and the approval stays open, the failed run stays failed with no new step run, and the waiting run stays waiting.
  - With the roles header alone (no preview), each call does its work: approved and done, retried, cancelled.
  - Before the fix: 3 of 3 failed. After the fix: 3 of 3 pass.

## L3 (LOW)

`packages/server/test/workflows/harden.test.ts` is unchanged. All the new proofs above are behavioural.

## Records

- `docs/DECISIONS.md`: the `- CONTRACT` line, and `- T08E merge-check (D1)`, `(D1, upgrades)`, `(L1)`, `(L2)`, `(L3)`.
- `docs/security/findings.json` and `findings.lock.json`: F-25 (medium, D1), F-26 (low, L1) and F-27 (low, L2), all closed. Their step is `T08ES15`, the reviewed step, because the tool's step ids have no merge-check form. Each is `closedBy` its new test file.
- `node tools/checks/findings.mjs --report --write` rewrote the `- Security:` line and added the rows in `docs/BUILD_REPORT.md`: 27 findings, 21 closed, 5 accepted, 1 open.
- `docs/THREAT_MODEL.md`: the T08E rows "Runaway automations" (F-26) and "A workflow as a way to act beyond one's rights" (reads, preview guard, F-25, F-27) now name the new controls and tests.
- `docs/ARCHITECTURE.md`: one paragraph added after the T08E open points.

## Commands and results

| Command | Result |
| --- | --- |
| `pnpm vitest run packages/server/test/workflows packages/db/test packages/server-admin/test/upgrades packages/server/test/permissions packages/config/test` | 130 files; one failure in `workflow-tables.test.ts` (the catalog test asked for a case for the new check), fixed by adding that case; then `workflow-tables.test.ts` 34 of 34 pass |
| `pnpm kpi:k2 --gate` | exit 0: K2 100% (12134 of 12134; frozen matrix 737, preview matrix 5890, workflow principal matrix 988, matrix folder 4519) |
| `pnpm kpi:k1 --gate` | exit 0: K1 0 leaks (1473 cases; tenant tables 64 of 64, procedures 131 of 131, jobs 31 of 31) |
| `pnpm test:contract packages/server/test/isolation` | exit 0: 29 files, 1473 tests passed |
| `node tools/checks/frozen.mjs` | exit 0: 52 frozen files match the manifest. `--reviewed` needs `autobuild/reports/T08EMC.review.md`, naming `docs/contracts/configuration.md`, from the orchestrator's review |
| `node tools/checks/findings.mjs --report --write` | ok: BUILD_REPORT tells what findings.json says |
| `node tools/checks/findings.mjs --closed T08ES15` | ok: every finding of T08ES15 is closed by its test |
| `node tools/checks/findings.mjs --schema` | fails only on a row that was already there before this work ("Print templates and made files (part 10)", proof `packages/server/test/isolation/print.test.ts` (cases 1 to 11)); it fails the same way on HEAD, and none of the rows added here is named |
| `pnpm verify` (in the background) | exit 0: `verify: ok`; typecheck, lint, check, test; 847 test files passed, 16 skipped; 31,755 tests passed, 28 skipped |
