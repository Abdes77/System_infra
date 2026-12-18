# TINTS10 review: integrations.rules.list/create/update/remove and the save check

I reviewed this independently and formed my findings before I read the builder's report.

## Findings

1. **Missing test (moderate; the code was correct).** No test showed that `update` runs the save
   check with the caller as the saver. That is the path the brief's reviewer note asks about: a
   saver with fewer rights changing a rule an administrator made. The code already did it right:
   `saveCheck(t, ...)` runs on every update with the caller's published holder. Only the proof was
   missing. I added the test `update runs the save check with the caller as the saver, not the
   rule's first saver` in `packages/server/test/procedures/integrations-rules.test.ts`. It covers
   three cases:
   - A saver who does not hold all of the rule's role cannot even rename the rule
     (`run_as_exceeds`).
   - That saver cannot point the mapping at a field hidden from them (`mapping.0.source unknown_field`).
   - That saver cannot point the conditions at a field hidden from them (`conditions unknown_field`).

   In all three cases the stored rows stay unchanged.

2. **Minor, not changed: `list` repeats part of `rules.ts`.** The `integrations.rules.list`
   handler has its own SELECT and repeats the parse-or-skip logic of `toRule`. `toRule` is not
   exported, and `packages/server/src/integrations/**` is frozen for this step unless a bug is
   proven, so there was nothing to reuse. The repeated code is about 15 lines of glue, not a second
   implementation of a feature, so I do not count it as a MUST duplicate. A later step could export
   a `listRules` from `rules.ts`.

3. **Minor, not changed: behaviour choices.**
   - Every update re-runs the whole save check. So a saver who does not hold all of a rule's role
     cannot switch the rule off with `update`, but can delete it with `remove`. This is the
     conservative choice and the builder recorded it in DECISIONS.
   - `role_reads_nothing` follows the brief's definition: it checks the role's read permission on
     the type, ignoring the condition attached to it. A role whose read condition can never be true
     therefore passes. The brief defined it this way.

## What I checked, with no other problems found

- **Hidden fields.**
  - The mapping uses `mappingIssues` with `hidden` = hidden from the saver OR hidden from the
    role. Both sides come from `hiddenFor`: the saver's from their published holder, the role's
    from `buildServicePolicy([role])`.
  - The conditions use `parseExpr` and then `evaluate` on the `visibleSchema(schema, hidden)` type
    with the same predicate. That is the record store's own checker. No second condition checker
    was written.
  - The saver's rights come from `publishedHolder` (with `holderAttributes` and
    `getUserRoleIds`), never from `ctx.policy`, so a preview header cannot widen them.
  - A staff actor is exempt, as in `workflows.check`.
  - The role is resolved with `rolesOf(published.effective, ...)`, the same lookup the runtime
    `rolePrincipal` uses.
- **Role cover.** It is `[...coverIssues(holder, role), ...conditionIssues(holder, role)]`, exactly
  as `workflowCheck` builds it. Both halves are tested, and the `conditionIssues`-only case
  asserts that `coverIssues` is empty.
- **Tenant boundary.**
  - `readConnection` and `readRule` go through `t.db`, so another tenant's connection gives
    `connection_missing`, and another tenant's rule gives NOT_FOUND on update and remove. Tests
    show the other tenant's rows are unchanged.
  - The isolation inputs swap in B's connection and rule.
  - `pnpm kpi:k1 --gate`: 0 leaks, 135 of 135 procedures covered.
- **Update cannot move a rule.** The input object is strict, so a `connectionId`, `object` or
  `typeId` is refused with 400. The handler always takes the connection, object and type from the
  stored row. The version is checked twice: before the save check, and again under `for update`
  together with `where version =`.
- **No secrets.** `list` returns only the rule's columns. Audit rows hold ids, target names and
  flags. Events hold `{ id }`. The test asserts that no answer holds either tenant's token.
- **Contract.** Every procedure has meta `feature: 'integrations.core'`, `scope: 'tenant'`,
  `grant: 'config.edit.workflows'` and the right `effect`. `list` is in the matrix read list.
- **Feature and adapter.** The vendor feature comes from `getConnector(...).feature` and is checked
  against `t.features`.
- **Reuse.** Both DECISIONS lines are present. No port of `service.ts`. Nothing was copied, so no
  `THIRD_PARTY.md` row is needed.
- **UI.** No UI was built (rule 16). The deferred-UI line is in the builder's report.
- **Scope.** The edits to `world.ts` and `types.ts` outside Owns are test wiring needed for the
  isolation swap, and DECISIONS records them.
- **Frozen contract files.** None changed (`packages/*/test/contract/**` and `docs/contracts/**`
  are untouched).

## Commands run (after my change)

- `pnpm test packages/server/test/procedures/integrations-rules.test.ts packages/api-contract/test/contract.test.ts`:
  2 files, 40 tests passed.
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts`:
  2 files, 537 tests passed.
- `pnpm verify`: exit 0, `verify: ok in 686.8 s` (it includes `pnpm check`).
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (1523 cases, 0 failed; ... tenant procedures covered 135 of 135 ...)`.

## Changed

- `packages/server/test/procedures/integrations-rules.test.ts`: one added test (finding 1).
- `autobuild/FABLE_OWED.md`: added the row the brief requires.
