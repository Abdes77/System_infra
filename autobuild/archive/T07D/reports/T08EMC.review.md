# T08EMC review: the T08E merge-check fixes (D1, L1, L2)

Independent review (docs/REQUIREMENTS.md section 12). The reviewer did not see the work. Scope: `git diff 0f8636ba5b0795bf0bf0961e859389f52e681b3c 0bb61b8e71bf62222892adc266b70ff85d807350`, branch `claude/final-build-t08e`. I judged it from the code and from docs/contracts/permissions.md and configuration.md §7.14, §7.15 and §10.7.

## Frozen contract files changed

- `docs/contracts/configuration.md`. The repair appended sentences to §7.14 and §10.7. This review changed those same sentences again (F-28, below). Both changes have a `- CONTRACT` line in docs/DECISIONS.md, with sha256 `5b7a1b26…` and then `1cb9ebdd…`, and `tools/contract-frozen.json` was rebuilt with `pnpm contract:record`.
- No file under `packages/*/test/contract/**` changed.

## Findings

### F-28 (medium, security, fixed): D1 could be bypassed through a placeholder whose value is a record

**The problem.** `render.ts` draws a template placeholder whose value is a record by that record's label, and it reads the label as the run's principal: `principal.store.labels(type.record, [value])`. A record value can be:
- a reference;
- `id`;
- `old.<reference>`;
- a reference of a saved record;
- a list of records.

The repair's `workflowFormulaReads` counted only the reference field itself. Two concrete bypasses followed:
- **Conditional type.** A `runAs: trigger` workflow on notes (which the publisher reads on every record) emailing `{{ ticket }}` to an outside address published cleanly. Each run then sent the subject (the label) of tickets that the publisher reads only under a condition.
- **Hidden label field.** `{{ related }}` sent a label field that is hidden from the publisher.

The same applied to connector template inputs and to `upgrades` (`workflowReads`).

**Fix.** In `packages/config/src/workflow-check.ts`, `workflowFormulaReads` now looks at template placeholders. For each placeholder whose checked plan type is a record (or a list of records) of a type with a label field, it notes that label field as a read at the placeholder's path. Template paths come from the step definitions, `kind: 'template'`. Author texts are excluded because they are drawn per recipient with the recipient's own rights.

What is not drawn reads no label:
- a reference copied into a record;
- a connector formula input;
- an update target.

The existing `triggerReadIssues` then reports the label read:
- `{ path, typeId, field }` for a conditional type;
- `{ path }` alone for a hidden label field.

The upgrade check gets the same reads through `workflowReads`.

**Contract.** In §7.14 and §10.7, the reads now also name "the label field of a record that a template placeholder draws".

**Records.**
- Finding F-28 was added to `docs/security/findings.json` and `findings.lock.json`, closed by `trigger-reads.test.ts`.
- `docs/BUILD_REPORT.md` was regenerated with `findings.mjs --report --write`.
- A `docs/THREAT_MODEL.md` row and a `docs/ARCHITECTURE.md` paragraph were added.

**Test.** `packages/server/test/workflows/trigger-reads.test.ts` has a new block, "D1 review (F-28)". It runs on a stack where tickets are labelled by their subject and notes by a title hidden from the publisher. Its three cases:
1. A note workflow mailing `{{ ticket }}`, a connector template `/{{ ticket }}` and a ticket workflow mailing `{{ id }}` are each refused, and each names the ticket's subject.
2. `{{ related }}` is refused with `{ path }`, and the hidden field's id appears nowhere in the answer.
3. A copied reference and a connector formula input still publish (the control case).

Without the fix, cases 1 and 2 failed and case 3 passed.

### Residuals, low, left as they are (recorded in docs/DECISIONS.md, `- T08E merge-check review:`)

- **`trigger_user`.** In a record trigger, `trigger_user` tells who saved a record that the publisher may not read. It is of the same kind as the run firing at all, which the repair accepted in `- T08E merge-check (D1)`. It is a person in the workspace, never a value of the record.
- **UTC midnight.** `lockUsage` locks today's usage row. Two checks made on either side of UTC midnight lock different rows, so the steps running at that instant may together pass a monthly limit.

## What I checked and found holding

### D1

I re-ran the reviewer's scenario (`trigger-reads.test.ts`). Then I looked for ways around the fix:
- **Every step type** (`packages/workflow/src/steps/*`):
  - formulas and templates go through `workflowIssues`, so `workflowFormulaReads` sees them all: conditions, `wait.until`, `updateRecord` targets and values, email addresses, connector inputs and recipient `userFields`;
  - author texts (notify and approval titles) are drawn per recipient (`steps/notify.ts`);
  - `notify` with `record: 'trigger'` and `approval` hand on the id, which is counted.
- **Formula functions.** None reads records outside the type environment. There are no rollups in workflows (`NO_ROLLUP`). Records have no computed field type. `via` paths are noted for each hop.
- **Variable shadowing.** Names are resolved with nothing hidden, and the first scope entry wins in both the environment and `varType`.
- **Connector outputs.** They are declared members, not record data.
- **Schema change under an unchanged workflow.** Handled by `newReadIssues`. Template workflows are handled minus staff's reads.
- **`builder.rollback`.** It uses the same function, with the target as `after`.
- **Upgrades.** Reads are compared by type and field against the body before and the template's own version.
- **Default `runAs`.** `runAs` is required by the schema, so no default bypasses the check.
- **`allowsAll`.** It treats `via` as conditional (a policy rule with `via` always has `when`).

### L1

- `lockUsage` locks today's row and every count adds to today's row. That covers:
  - `startRun` in its own change and in the caller's transaction (trigger job, hook and schedule callers are all job or hook transactions, never a record save);
  - the email claim;
  - the connector reserve.
- Lock order is always step run, then usage row. Nothing takes the usage row first and then an existing step run.
- `workflows.retry` makes a new step run (`preview-guard.test.ts` shows `stepRuns + 1`), so a reservation never carries over to a retried call.
- A cancelled step reserves nothing (`closed`).
- An unsettled reservation stays counted, which errs on the safe side.
- Migration `0825_workflow_usage_reserved.sql` is additive (`add column … default 0`, plus a check that existing rows satisfy). It is in the part's block. `pnpm check:migrations` and `pnpm db:migrate` pass.

### L2

The T08E procedures that cause effects are `workflows.start`, `retry` and `cancel`, and `approvals.decide`; all four use `readOnlyPreview`. `workflowHooks.create`, `rotate` and `remove` manage endpoints from the builder, not from the preview canvas; under §8.3 the store already refuses record writes there.

### Each new test fails without its fix

I disabled each fix in place, ran its tests, and then restored the fix:

| Fix disabled | Result |
| --- | --- |
| L1 and L2 sources reverted to 0f8636ba | `limits-concurrent.test.ts` 4 of 4 failed (8 went every time); `preview-guard.test.ts` 3 of 3 failed (200 instead of 403) |
| `triggerReadIssues` made to return `[]`, and `upgrade-check.ts` reverted | 10 D1 tests failed: the 8 non-control `trigger-reads` tests and the upgrade-check case |
| F-28 fix removed | its 2 tests failed |

## Commands and results

| Command | Result |
| --- | --- |
| `pnpm vitest run packages/server/test/workflows packages/server-admin/test/upgrades packages/config/test packages/permissions/test/workflow-principal-matrix.test.ts packages/server/test/procedures/builder` | 60 files, 2081 passed, 2 skipped |
| `pnpm verify` (in the background) | `verify: ok`, exit 0; 847 test files passed, 16 skipped; 31,758 tests passed, 28 skipped |
| `pnpm kpi:k1 --gate` | exit 0: K1 0 leaks (1473 cases; tables 64/64, procedures 131/131, jobs 31/31) |
| `pnpm kpi:k2 --gate` | exit 0: K2 100% (12134 of 12134) |
| `pnpm check:migrations` | ok, 91 migration files |
| `pnpm db:migrate` | ok |
| `node tools/checks/frozen.mjs` | ok, 52 frozen files match the manifest |
| `node tools/checks/findings.mjs --closed T08ES15` | ok |
| `node tools/checks/findings.mjs --schema` | Fails only on the row "Print templates and made files (part 10)", which was already there before this work (same as at 0bb61b8e). |

Licences: nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no new row.
