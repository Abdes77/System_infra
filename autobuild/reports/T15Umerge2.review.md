# T15U, review of the second merges of T15P and T15K (aa0b60805, a76623342, feee48390)

**Verdict: approved.** No defect in the merged code. One test added (finding 1). Reviewed by an agent that did not make
the merges.

## Frozen contract files

- `docs/contracts/tenancy.md`, clause **§1.4**, sha256 `c376e2d0df33445d87d2319d693a22a06b4b8550dd32be5a0305443ba4461eb8`:
  **approved**. The file is main's (`6ace32de…`) with one line changed, §1.4. That line is T15K's text (`e87bd4d1…`) with
  `tenant.invoicing_tax_waits` added in T15U's words. Every exception of both sides is there and none is wider:

  | Table | §1.4 | Migration | Grants of `erp_client` in the migrated test database |
  | --- | --- | --- | --- |
  | `country_pack_entities` | no `DELETE` | 1420, `revoke delete` | `SELECT, INSERT, UPDATE` |
  | `tax_vat_checks` | `SELECT, INSERT` | 1502, `revoke update, delete` | `SELECT, INSERT` |
  | `invoicing_tax_waits` | no `DELETE` | 1541, `revoke delete` | `SELECT, INSERT, UPDATE` |
  | `tax_entity_settings`, `tax_registrations`, `tax_provider_accounts` | no exception | 1500, 1501, 1542 | all four |
  | `audit_log`, `audit_log_v2` | `SELECT, INSERT` (main) | main's | `SELECT, INSERT` |

  The hash in `tools/contract-frozen.json` and the record line in `docs/DECISIONS.md` match the file.
- No other frozen file differs from main b97228fce. `docs/contracts/configuration.md`, `docs/contracts/permissions.md` and
  `docs/contracts/records.md` changed on this branch only by becoming main's files, with main's records.

## Findings

1. **Low, repaired (test only).** The audit rows of `finance.taxProvider.set` are covered for a reader without
   `customize`: their object kind is `legal_entity` and `accountRef` is not in that kind's list (`MONEY_SHOWN`,
   `packages/server/src/procedures/audit.ts`), so list and export give `{ changes: {} }`. No test pinned it. Added to
   T15K's cases in `packages/server/test/procedures/audit.test.ts`: the admin sees both values, the auditor none, in the
   list, the CSV and the JSONL. With `accountRef` put in the shown list the new case fails; as merged the file passes (26).
2. **Low, not changed: an assertion of TINB3 that can fail by chance** (the K1 case, below).
3. **Note, already on main.** §1.4 does not name every table of main where the client role has less than the four rights:
   `activity`, `config_object_revs`, `design_settings`, `device_settings`, `offline_*`, `print_outputs`, `signin_policy`,
   `staff_access`. The database is stricter than the text, and `packages/db/test/client-role.extras.json` holds the exact
   grants. Not this merge's to change.

## The failed K1 case: a chance match, proven

`TINB3 attack 6` failed on `43861` (the digits of the test's "USD 43,861"). The run's row was still in `erp_test` and is
the only one of 395 rows of `tenant.inbox_ai_turns` that holds `43861` or `94517`; no `inbox.ai.%` event holds either.
Its tenant id starts with `01a2a3b9-2008-72ad-834e`, as in the failure message. The digits are in the microseconds of
`created_at`: `2026-12-23T16:26:27.438612+00:00`. Its other columns hold ids, `seq` 2, `tokens` 13, `mock-model-id`,
`reply-v1.r2.d03f61421723` and `{disclosure_added}`. **No leak.** The merges change nothing of the inbox's code or of this
test file. By arithmetic the clock and the random ids give such a match about once in several thousand runs. The owner of
the inbox track can search the row without `created_at` and the ids; it was left, since changing another track's isolation
assertion is not this merge's work.

## Checked

- **Lines of both sides.** A script counted each line of both parents against the merge, for every file. Files changed by
  one side equal that side. In files changed by both, all differences are joined lines (the counts, the last entry of a
  list, titles and comments), table separators, or `autobuild/state.json` and `autobuild/kpi.json`, which keep T15U's side.
  No conflict marker is left and no record line of another track changed.
- **Manifest.** `packages/db/test/tenant-tables.test.ts` holds 59 `restore`, 44 `keep` (42 and the feed's two), two
  counters, three transient, three guard: main's plus T14K, T15K and T15U. Every table of schema `tenant` in the test
  database has row-level security enabled and forced.
- **Feature keys.** The union, in main's order and then `money.packs`, `finance.tax`, `finance.tax_provider`. The three are
  left out of both helper plans, as main's new keys are. The classification in `billing-stage/matrix.test.ts` is the union.
- **T15U's code under main's rules.** `finance.taxProvider.*` goes through the shared request path (network check, session
  rules, grant `customize`, feature), and writes through `commitChange` under the entity lock. Its event holds the entity
  id only and its audit row counts no records. `tax-waits.ts` writes only in the caller's transaction. `us-tax` is pure and
  uses only types, `TAX_MAX_LINES` and `reversedLineTax` of the adapter, which T15P's repair did not change.
- **Start without the key.** The five entries call `assertTaxProviderConfig`. An empty key logs one line and starts; the
  driver stays Stripe's and answers `unavailable` (`key_missing`) before the outgoing-call gate. A hosted preview or
  production never falls back to the fake. An unknown `TAX_PROVIDER`, `fake` in production and a malformed key still refuse.
- **Notes.** feee48390 says what the code does.

Run by this review: `packages/server/test/procedures/audit.test.ts`, `pnpm typecheck`, Biome on the changed file, and
`node tools/checks/frozen.mjs --reviewed`. Not run, as told: the full `pnpm verify` and K1.

## Still to be proven by running

- Nothing for these merges beyond the usual gate: this review changed one test file after the full run.
- No live call to Stripe Tax was made (`pnpm test:live tax-provider` needs the key).
- T15P, T14K and T15K reach main before this track; `pnpm contract:record` and a review follow the next merge of main.
