# T15U, review of the merge of T15K (a2ba510a3) and of 1ab495529

**Verdict: approved.** No line, table, grant, row-level-security rule, list entry, test or assertion of either side is lost
or weakened by the merge. One low finding, in a brief, is repaired here. Nothing was run on the database and no suite was
run (another run had the machine); what is still to be proven stands at the end.

By an agent that did not make the merge. Parents: 2499bebd9 (T15U) and a3ed6b841 (T15K, with main 869ea4c4d).

## The frozen contract file

`docs/contracts/tenancy.md`, clause §1.4: **approved.** The sentence differs from each parent only by the other side's exception.

| Table | Migration | Grants of the app roles after it | §1.4 |
| --- | --- | --- | --- |
| `tax_entity_settings`, `tax_registrations` | 1500, 1501 | all four (nothing revoked) | the general rule, no exception |
| `tax_vat_checks` | 1502 | `SELECT, INSERT` (`revoke update, delete`) | named, `SELECT, INSERT` only |
| `invoicing_tax_waits` | 1541 | `SELECT, INSERT, UPDATE` (`revoke delete`) | named, no `DELETE` |
| `tax_provider_accounts` | 1542 | all four (nothing revoked) | the general rule, no exception |

- The older exceptions (`legal_entities`, `country_pack_entities`) and the rest of the clause are unchanged; nothing is widened.
- All five migrations are byte for byte those of their side, call `tenant_fn.protect` in the same file, start the primary key with
  `tenant_id`, and revoke from `erp_client` and `erp_admin` alike (§1.7 needs both).
- `packages/db/test/client-role.extras.json` holds the same five grants (148 entries, none twice).
- The file's SHA-256 is `64caa1bc2cb0e09aabc036a2fed99f80db84c0178118235140c06572dd13e2e7`, the same in `tools/contract-frozen.json` and in the
  `- CONTRACT 2026-12-23` line of `docs/DECISIONS.md`, which names this report. The record lines of both parents (T15KS02, T15US01) are
  kept, as is every other `- CONTRACT` line of either side. No other frozen file was changed by hand.

## Findings

1. **Low, repaired. `autobuild/steps/T15US06.md`, "Waits for".** The text of 1ab495529 said that of the three T15K functions only
   the first two refuse through `requirePack`. `storedVatCheck` (`packages/server/src/finance/vat.ts`, `askerOf`) does so too when a
   `requester` is given, and then also refuses an archived entity (`archived` at `legalEntityId`). The brief now says it.
2. **Low, not the merge's, nothing changed. `tools/test/count-baseline.json`** (15 December) still lists
   `packages/tax/test/starter.test.ts` (117 tests) and three `starterCodes` cases of `packages/tax/test/edge.test.ts`, which T15KS01 removed on purpose
   (its line in `docs/DECISIONS.md`, after T15KS01's own review). So `node tools/test/count.mjs --compare` names them as lost. On main
   it already fails, for the older title of `packages/db/test/tenant-tables.test.ts`. No gate, check or workflow runs the comparison. The baseline was not
   edited: whoever takes a new one should do so on a whole green run.

## What was checked

- **Lines, by script.** In each of the 15 files that differ from both parents, each line was counted against both parents and both
  merge bases. Different are only the values that had to change: §1.4 and its hash, the counts of `tenant-tables.test.ts`, one comma in
  `client-role.extras.json`, and two readings of `autobuild/kpi.json` (K1, K4), where main's are kept as `autobuild/CHAIN.md` says; T15U's stay
  in `docs/KPI_LOG.md`. `plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md` are T15U's. No conflict marker is left.
- **Blocks.** The five new table definitions in `packages/db/src/schema/tenant.ts` and the five factories in `packages/db/test/tenant-rows.ts` equal their
  side's text and stand there once.
- **Counts.** Counted in the merged `packages/db/src/tenant-tables.ts`: 58 `restore`, 39 `keep` (37 without the two of T06A), 2 counters,
  2 transient, 1 guard; 102 tables, no name twice, each with a row factory. The test's numbers and titles say the same.
- **Files missing against main.** `autobuild/specs/T14K/SPEC.md` was moved to `autobuild/archive/T14K/SPEC.md`; the old path is named only in reports.
  `packages/tax/src/starter.ts` and its test: no import, export or use is left in code or tests, T15U's included; `packages/tax` equals T15K's.
  T15K put the rate facts into the tests of `packages/country-packs` as literals.
- **Names both sides could share.** No migration number twice; no table, export, feature key or heading of a shared document twice.
  T15U's `invoicing/us-tax` and `adapters/tax-provider*` import from `@erp/tax`, `@erp/country-packs`, `@erp/money` and `@erp/egress` nothing that T15K
  changed or removed, and are unchanged by the merge. The registrations `planUsTax` takes have the type `registrationsOn` answers.
- **The briefs T15US04 and T15US06 against the code.** Every path, function, parameter and refusal named exists as written, apart from finding 1:
  `setSettings`, `requirePack`, `lockEntities`, `lockedEntity`, `MoneyCallContext`, `mapped`, `callContext`, `packCodesAt`, `registrationsOn`, `storedVatCheck`,
  `usePackRegistryForTests`, the test helpers, `taxRegistrationId`, the locked country. The shipped US pack has an `invoice` section and the engine
  `provider`, so `requirePack(..., 'invoicing')` can pass for a US entity. `t15u-checks.mjs waits T15US04` passes; T15US06 still waits for T15I, as planned.
- **Light scripts that passed:** `frozen.mjs`, `migrations.mjs` (152 files), `layout.mjs`, `owner-docs.mjs`, `claude-md.mjs`, `runbook.mjs`, `notify-only.mjs`,
  `env-example.mjs`, `ci-workflow.mjs`, `kpi-log.mjs KTP1`.

Known and already given to T15K's later steps: `docs/ARCHITECTURE.md` "The list is empty today" (T15KS10) and `docs/THREAT_MODEL.md` "none exists yet" (T15KS08).

## Still to be proven by running

1. `pnpm verify` on the merged tree (typecheck, lint, the check list, all tests). Nothing was compiled in this review.
2. On a database with all five migrations, in both databases of the tests: `packages/db/test/tenant-tables.test.ts`, `packages/db/test/contract`,
   `packages/db/test/tenant/tax-tables.test.ts`, `us-tax-tables.test.ts` and `country-packs-table.test.ts`. They prove the grants and the policies above against the catalog.
3. A database where T15U's 1541 and 1542 were applied before 1500 to 1502 (this branch's own local databases) migrates.
4. `packages/server/test/finance`, `test/packs`, `test/invoicing`, `test/adapters`, `test/isolation`, `packages/permissions/test/matrix`, `packages/tax`, `packages/country-packs`.
5. `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate`: K1 has not been read with all 102 tables; its time was close to the limit of 240 s in T14K.
6. `pnpm rehearse:upgrade` (K4) with the five new migrations together, at the latest at T15U's acceptance.
