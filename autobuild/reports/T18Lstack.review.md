# Review: the eight steps of `t18l-stack` moved onto 343629aef6

**Verdict: the move lost and bent nothing. The steps may go on to their test run. One Low finding, a comment.**
A reading review: no test, typecheck or biome ran, by order. Nothing in the reviewed worktree was changed.
Compared: `b2c891692c~8..b2c891692c` with `343629aef6..t18l-stack` (head 91e6eede3f).

## Findings

| # | Severity | Finding | Repair (not made) |
| --- | --- | --- | --- |
| 1 | Low | `packages/server/test/ledger/packs.test.ts` line 423 says "a link's store has no method that writes". It has them: `linkStore` spreads `...store`, so `create`, `update` and `remove` are there. What stops a write is its actor (`readOnlyActor`), which the pre-commit check in `portal/access.ts` refuses with `ForbiddenError`. The entry in the list is right, its reason is not. | Replace the line by `// Reads only (public links; a change by a link's actor is refused before it commits).` |

## 1. The differences

- **T18LS15, T18LS20, T18LS21, T18LS21 links:** equal by range-diff. Every step's files under `autobuild/` are equal too.
- **All 12 files outside `docs/` that differ from the old head** were traced: six hold only what the base brought (`packages/db/src/index.ts`, `exports.test.ts`, the two catalogs of `packages/i18n`, `packages/server/src/index.ts`, `isolation/world.ts`), as does the assistant's `en.json`; the other five are below.
- **T18LS08b, `packs.test.ts`:** both files can write no account.
  - `portal/link.ts`: one store is asked `allows` only; the other belongs to a read-only actor (finding 1).
  - `procedures/portal-links.ts`: the store is local to `linkReads`, which calls `get` only. Its own writes go to `tenant.portal_links`.
  - I computed the list as the test does: 13 files found, the same 13 listed, hooks included.
- **T18LS14, `audit.ts`:** the code holds both rules.
  - Ledger: `aboutOf` gives rows of `ledger_settings` the account type (or null); `aboutTypes` in `packages/records`, called through `auditDetailsFor`, answers `{}` when that type is null or not readable.
  - Main: `auditDetails` then calls `withoutPersonalCounts` for the rows of a restore. The two concern different kinds of row and do not meet.
  - The joined comment is true.
- **T18LS14, `procedures.test.ts`:** same 13 malformed calls for each procedure, same expected 400, same bounds and the same case of text that cannot be stored. Only the drafts used as input are made more often (one per case, before: one). No limit changed.
- **T18LS18, `verify-balances.test.ts`:** the same two runs with the same expected answer, one per case. No limit changed.
- **T18LS26:** right. `platform/4174_retained_kinds.sql` exists, holds main's kinds and `ledgeraccounts`; no 1806 migration is left. The remaining mentions of 1806 in `DECISIONS.md` are history, and the line of merge 4 explains them.
- **`docs/DECISIONS.md`:** the 33 lines the steps add are the same, none missing, and no line of the base is taken away.
- **Frozen manifest:** `frozen.mjs --reviewed` is green (54 files); `configuration.md` and `permissions.md` have the base's hashes, `records.md` the step's. No conflict mark is left in the tree.

## 2. Would a step be wrong because of the new base?

Nothing found, by reading:

- **`personal_users`:** the counts of tenant tables stand in tests of the base, and the stack adds no table and no migration. `harden 5` copies a fixed list of seven ledger tables. The world of K1 holds both the personal row and the books.
- **`PLAN_FEATURES`:** leaves out `ledger.core`, which `settings-second.test.ts` needs. The stack's tests switch the key on by override.
- **Audit rules:** `hiddenFromTenant` leaves out personal rows only; the ledger's rows stay in the log.
- **Deletion:** `ledgeraccounts` has `yearsFrom: 'deletion'` and is still the first entry of `RETAINED_ON_DELETION`, which the test takes by place. `chart 7` runs without the settling of advertising money, and the order at the line (documents, then rows) is as it was, so its three visits still follow from the code.
- **Lists stated by tests:** no `ledger` in the adapters, app servers or worker that `harden 6` reads; no `LEDGER_` variable; the billing matrix has the two reads of the ledger, and the contract has no `personal.*` procedure yet.
- **Checks run on the moved tree, all green:** personal-tables, layout, feature-keys, migrations, licences, frozen, assistant-actions, public-api, markers, literal-text, db-access, log-tables, record-tables, runbook, owner-docs, neutral-words, ai-catalogue, settings-docs, contract. Both catalogs have the same 7,422 keys.

## 3. Files changed twice

T18LS08b, T18LS14, T18LS15, T18LS18 and T18LS20 share no file outside `autobuild/` and `docs/`. In the whole stack two files are changed twice, `packages/server/src/ledger/balances.ts` and `post.ts`, by T18LS20 and T18LS21, in that order.

## Open

- The tests have to run on the new base. First: `packages/server/test/ledger`, `test/isolation`, `test/assistant`, `test/billing-stage`, `packages/server-admin/test/lifecycle/ledger-accounts.test.ts`, `packages/db/test/write-path`, `tools/ledger`.
- `tools/checks/report.mjs` is red for the rows `test:e2e`, `kpi:k1` and `kpi:k2`. The review of T18LS26 named the same three before the move; T18LS25 writes that file anew.
- The `TO FILL (T18LS25)` values of `docs/BUILD_REPORT.md` are open, as before.

## The corrected workflow test

By reading only (`66b9d283a0`, `packages/server/test/workflows/harden.test.ts`). Verdict: right, nothing to change.

- **As strict as before:** one expected text is replaced by the new exact text. `buildServicePolicy(roles)`, exactly one `createRecordStore(`, no record table and no store write in `role-access.ts`, and the scan of the engine's files are untouched.
- **No new right or read for a role:** the store asks the hook only in `create`, after `writeAccess` allowed it. The hook gets a read-only transaction, reads the tenant's applied packs, and its values are not used for the access. It may set system fields only, else `InvalidChangeError`; a value the workflow sends for `pack` is still dropped. The answer goes through the same access as before, so a hidden `pack` stays hidden.
- **What does change:** a role that may create accounts now succeeds when the workspace has one applied pack; before, the empty `pack_id` (`not null`) stopped it. That is the purpose of the step. With no or several packs the step fails with `legalEntityId:pack_required`, since a workflow names no legal entity.
- **What the block protects holds:** effects still run through the principal's store under the role's policy; `account-pack.ts` writes nothing and builds no store.
- **Other pinned texts:** no other wrong one found. Read against the changes: the tests that pin `csv.ts`, `csv-import.ts`, `print.ts`, `contract.ts`, `schemas/records.ts`, `write.ts`, `write-path.ts` and `tenant-config.ts`, the list of system importers, and `packs.test.ts`, which lists `role-access.ts` with the hook.
