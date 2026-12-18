STATUS: DONE

TINTS10: procedures `integrations.rules.list/create/update/remove` and the save check.

Files: `packages/api-contract/src/contract/integrations.ts` (new, registered in `contract/index.ts`),
`packages/server/src/procedures/integrations.ts` (new, registered in `procedures/index.ts`; adapters
imported through `integrations/adapters/index.ts`), `packages/server/test/procedures/integrations-rules.test.ts`,
`packages/server/test/isolation-inputs/integrations.ts`, the read list of
`packages/server/test/billing-stage/matrix.test.ts`, one row in `docs/ARCHITECTURE.md` section 10 (the
contract test reads its procedure table), DECISIONS lines at the end.

## Done when

1. `pnpm verify` exits 0.
   Ran `time pnpm verify` → `verify: pnpm check ok in 40.7 s`, `Test Files 898 passed | 20 skipped (918)`,
   `Tests 32631 passed | 33 skipped`, `verify: ok in 687.2 s`, exit 0. **Wall time 11 min 27 s** (`real 11m27.464s`).

2. `pnpm test packages/server/test/procedures/integrations-rules.test.ts packages/api-contract/test/contract.test.ts`
   → `Test Files 2 passed`, `Tests 39 passed` (25 in the rules file, 14 in the contract test). The rules file covers:
   each procedure's valid call (create with audit `integrations.rule.create`, event `integrations.rule.saved { id }`,
   `created_by` the saver; client-made id and its `CONFLICT id_taken`; update to version 2 with audit
   `.update`; stale version `CONFLICT` on update and remove; remove with event `integrations.rule.removed { id }`
   and the journal row kept; a non-admin saver holding `config.edit.workflows`); a mapping naming a field hidden
   from the role (`mapping.0.source unknown_field`, only that issue) and one hidden from the saver; a condition
   naming a field hidden from the role, one hidden from the saver, and an unknown field (`conditions unknown_field`);
   a type-mismatched condition (`type_mismatch`) and a malformed one (`invalid_shape`); a saver who does not hold
   the role (`roleId run_as_exceeds`); the `conditionIssues` half (the test asserts `coverIssues` is `[]` and
   `conditionIssues` non-empty for that role, and the save answers `run_as_exceeds`; the same role shape with a
   condition the saver reads is accepted); B's connection (`connection_missing`, B's row unchanged, no rule in B);
   B's rule not found by update/remove; the vendor feature off (`feature_off`); `role_reads_nothing`, `role_gone`,
   `unknown_type`, `unknown_object`, `missing_required`; update with `connectionId`, `object` or `typeId` answers
   400 and the row keeps its connection, object, type and version; no answer of the file holds either tenant's
   token; a member without the grant gets 403.

3. `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts`
   → `Test Files 2 passed (2)`, `Tests 537 passed (537)`; the verbose run lists the 15 `integrations.rules.*` cases
   (B's `integrationConnectionId` swapped into create, B's `integrationRuleId` into update and remove, the
   cross-host and outsider cases, the valid calls as A).

4. `pnpm check` → `check ok: layout, pins, licences, imports, db-access, ..., feature-keys, contract, pending, frozen, ... selftest`.

5. `pnpm kpi:k1 --gate` (run in the background) → `K1: 0 leaks (1523 cases, 0 failed; tenant tables covered 67 of 67;
   tenant procedures covered 135 of 135; tenant jobs covered 35 of 35)`, exit 0 (1 min 26 s). It wrote `autobuild/kpi.json`.

## Reuse (rules 14, 15)

Nothing generic, no search needed. The save check reuses `hiddenFor`, `publishedHolder`, `conditionIssues`
(publish-check.ts), `visibleSchema` (procedures/workflows.ts), `coverIssues` and `buildServicePolicy`
(`@erp/permissions`), `rolesOf` (`@erp/config`), `holderAttributes`/`loadConfigInput`/`getUserRoleIds` as
`workflows.check` builds the holder, `publishedConfig` (workflows/principal.ts), `publishedSchema`
(integrations/records.ts), `parseMapping`/`mappingIssues` (TINTS03), `readRule` (rules.ts), `readConnection`/
`getConnector` and `adapterForConnector`, and `parseExpr` + `evaluate` of `@erp/records/expr` as the only
condition checker. The source's `server/service.ts` was not ported. Both DECISIONS lines the brief names are written.
No file copied, so no THIRD_PARTY row.

## Deviations

- `update` uses a strict input object: a `connectionId`, `object` or `typeId` is refused as malformed (400), not
  silently dropped. Every update runs the full save check again with the caller as saver and sets `created_by` to
  that saver (DECISIONS line).
- Codes the brief left open: `no_adapter` (connectionId), `unknown_object` (object), `unknown_type` (typeId, also for
  a type the saver cannot read, as for a type that does not exist). The mapping and conditions are judged only on a
  type both the saver and the role read, so `role_gone`/`role_reads_nothing` do not also bring an `unknown_field`
  for every field. The write still happens only when there are no issues at all (DECISIONS line).
- `list` reads the rows with its own select in the procedure, because `integrations/rules.ts` (frozen for this step)
  has no list function. A row that no longer parses is left out and logged by id, as `rules.ts` treats it.
- Wiring outside Owns: the isolation world (`test/isolation/world.ts`, `test/isolation-inputs/types.ts`) now seeds a
  `hubspot` connection and a sync rule per tenant (`integrationConnectionId`, `integrationRuleId`, `integrationRoleId`,
  `integrationRuleVersion`, read again by `refresh`). Without them B's rule and connection ids cannot be swapped in.
  Also one row in `docs/ARCHITECTURE.md` section 10, which the contract test needs.
- No UI (rule 16). Line for `autobuild/UI_DEFERRED.md` (TINTS15 writes it): track TINT, step TINTS10: the
  sync-rule list and editor screen (list the rules; create/edit name, connection, object, type, events, role,
  field mapping and conditions; show the save check's issues by path; remove). Procedures:
  `integrations.rules.list/create/update/remove`, `connections.list`, `config.resolved`.

## Skipped

None: no live check in this step.

## For the reviewer

Permissions change: an independent review is owed (`autobuild/reports/TINTS10.review.md`, `autobuild/FABLE_OWED.md` row).
