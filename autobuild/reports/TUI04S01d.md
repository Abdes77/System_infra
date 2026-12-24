STATUS: DONE

# TUI04S01d: A schema that changes under a workflow is judged at an upgrade, and a refused rollback says why

Verify: exit 1, set aside: packages/records/test/rollup/store-answer.test.ts

One full `pnpm verify` through `tui04-checks.mjs run TUI04S01d verify`: exit 1 in 2940 s. 90,772 tests passed, 63 skipped, 1 failed; typecheck, lint and check were green in it.
The red one: `packages/records/test/rollup/store-answer.test.ts` > "totals of a store with stored totals, table storage > memory-separate: ...":
`TestTimeoutError: Test timed out in 5000ms.` Alone it passes (47 of 47). It is in `autobuild/FINDINGS.md`; I did not trace the cause.
`node autobuild/steps/tui04-checks.mjs verified TUI04S01d` answered
`exit 1, set aside and green alone: packages/records/test/rollup/store-answer.test.ts` (it also checks that the test imports nothing the track changed).

U is `packages/server-admin/test/upgrades/upgrade-check.test.ts`, P is `upgrades.test.ts` beside it, C is `apps/admin/test/rollback-refusal.test.tsx`.

## Done when

1. **Tests on `workflowUpgradeIssues`, failing on the code before; one through `upgrades.apply`, one through `upgrades.rollback`.**
   U, "a schema that changes under a workflow (TUI04S01d)": a dropped field `trigger_user` (as a role, as the triggering user); a field replaced under its key, a retargeted reference, a changed label field, a computed field with a new meaning (five shapes), a number pattern; a template workflow without a tenant entry behind a retargeted reference (new step, new workflow, switched on).
   P, "TUI04S01d apply" and "TUI04S01d rollback": refused with exactly those issues; versions, published version and draft are equal before and after.
   With `upgrade-check.ts` of HEAD put back: 20 of 107 red, both API tests among them. With the step: all pass.
2. **Nothing refused too much.** In the same tests: another schema change, a computed field that reads less or the same, a role that sees both fields, a disabled workflow. "a workspace that changed no schema upgrades without an issue, whatever staff changed; ..." also covers one with only a field of its own.
3. **The real refusal, the screen with that shape, the runbook's codes.** P asserts the whole answer body of the refused rollback (`toEqual`). C gives a body of that shape to the real API client and sees the workflow's name, the reason, the way instead, and none of the server's English; also ids without names, an unknown code, and the texts of the other failures. Its last test reads docs/RUNBOOK.md and finds every code. `pnpm test packages/server/test/workflows packages/server-admin/test/upgrades apps/admin/test packages/i18n`: 47 files, 623 passed, 2 skipped.
4. **Record line.** `node tools/checks/frozen.mjs`: `frozen ok: 53 frozen files match the manifest`. New lines at the end of docs/DECISIONS.md answer the second-look lines; none was edited.
5. **Full verify:** above. `pnpm kpi:k2 --gate`: `K2: 100% (22533 of 22533 matrix cases pass, 0 fail`.

## Planted faults (each alone, the file put back, sha256 checked)

| Fault | Red |
|---|---|
| schema-only change not judged: the tenant's workflow | 15 of 107, API tests among them |
| the same: the template's workflow | 5 |
| comparison with the schema before out: tenant's / template's | 14 / 3 |
| comparison with the template's own schema out | 10 |
| computed fields not followed | 7 |
| the place of a formula issue not compared | 1 |
| a role widened in the same write not judged | 1 |
| who saved the record not judged | 5 |
| the holder's policy as built, not as the store applies it | 2 |
| a body that was off covers | 2 |
| the console shows the general text | 4 of 8 (C) |

## What changed

- `packages/server-admin/src/config/upgrade-check.ts`: `schemaGives` and its helpers, called for an unchanged tenant-held workflow and for a template workflow without an entry. The judging of a changed workflow is the same; choosing its holder moved into `holderBefore`, unaltered.
- `packages/server/src/workflows/publish-check.ts`: only `export` before `fieldsOf` (in `index.ts` as `exprFieldsOf`). No rule or answer of publishing changed.
- Console: `rollback.tsx`, new `workflow-refusal.ts`, texts `admin.rollback.refused`; `apps/admin/src/views/tenants/configuration.tsx` (outside "Owns") passes `canEdit`.
- Frozen file changed: `/home/user/System_infra/docs/contracts/configuration.md`, clause 10.7 only. Also docs/RUNBOOK.md, docs/THREAT_MODEL.md (its row), `tools/contract-frozen.json`.
- No existing assertion was changed. No path of `protect` is changed. `autobuild/state.json` was modified before I started.
- Existing code used, no package added: `plansOf` and `effectivePolicy` of `@erp/records`, the publish check's helpers. No outside search: nothing generic here.

Deviations:
- The console's reader of the issues is its own small one: `workflowPublishRefusals` is not exported by `@erp/builder`, which this step may not change.
- Run as a role, who saved the record counts as new whatever the role reads, as for a changed workflow; publishing lets a publisher pass who reads every record of the type.
- Beyond the brief's list: a template workflow on a role staff widen or make in the same version is refused for a field it reads only through the tenant's part of the schema.

For the reviewer and the chain session (all in docs/DECISIONS.md):
- **Left open, low:** a tenant-held workflow whose body or role changes in the same version is judged as S01c left it, so what a computed field newly reads is not followed there.
- **Safe side, as the brief words it:** a tenant who only renamed a template workflow is refused when a template version changes just the schema under it; one without an entry upgrades.

Skipped: no live check. No browser or `test:a11y` run of the new notice: `e2e` is on the step's `protect` list, so its test is C (happy-dom), which checks the alert role but not phone width or contrast.
