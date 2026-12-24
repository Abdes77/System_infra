# Review of TVSP2S05d

Verdict: proves the same.

Frozen contract file changed by the step, reviewed here: `packages/db/test/contract/sql-isolation.test.ts` (sha256 a334c82d…, as in `tools/contract-frozen.json` and in the record line; no other hash changed). This review did not change it.

## Problem found

- Minor, corrected: the `- TVSP2S05d: …` line of `docs/DECISIONS.md` said "4 to 16 at once took about the same time"; the report measured 4, 6, 10 and 14. The line now names those.

## Can the changed test miss a leak the old one finds?

Judged from the test and `docs/contracts/tenancy.md` section 2.4 first, then tried.

- **Nothing left out.** A scratch copy that recorded every check gave, in each of the four cases, 192 table and role pairs on 192 different server connections (one database) and 384 on 384 (two databases). At most 6 checks were open at once, and no connection served two tables.
- **Still fresh.** `withConn` is unchanged. A policy that leaks only while the setting is null failed only the "fresh connection" case; one that leaks only while it is an empty string failed only the "just served a tenant" case.
- **No finding lost.** Each table writes to its own place in the list, in catalog order, and a table nobody checked is itself a finding.
- **Concurrency cannot turn a leak into a pass.** The accepted answers are the expected count or, for `erp_client`, `42501`. Waiting on a lock gives neither: a deadlock or a timeout has another code and is a finding. Each check rolls back, so tables do not see each other's changes.
- **No error swallowed.** `select 1/0` for one table and one role failed all four cases with "division by zero".
- Conditions, finding texts, statements, savepoints, `begin … rollback` and assertions are the same as before. No timeout argument, no work in a hook.

## Isolation broken on scratch databases

Old and new test against clones of `erp_test`, changed only in import paths, a longer timeout and writing the findings to a file. The random id of tenant B was masked. In every row the findings of old and new were identical, order included.

| What was broken | Findings per case (fresh; served; tenant A; tenant without rows) |
|---|---|
| nothing | 0; 0; 0; 0 |
| row level security off on the last table, `workflow_usage` | 12; 12; 10; 12 |
| `records_v2` open while the setting is an empty string | 0; 12; 0; 0 |
| `comments` open while the setting is null | 12; 0; 0; 0 |
| `user_roles` readable while a tenant is set | 0; 0; 2; 6 |
| `email_messages` readable for `erp_client` only | 3; 3; 1; 3 |
| `audit_log` without `force` (owner only) | 6; 6; 5; 6 |
| `outbox` open for inserts only | 2; 2; 2; 2 |
| `files` open in the second of two databases | 12; 12; 10; 12 |
| row level security off on all 96 tables | 1104; 1104; 908; 1104 |

The scratch databases and copies are removed.

## Commands run

- `step-files.mjs TVSP2S05d --max-ms 1300 …`: passed 11 of 11 runs. In 10 runs on a clean database the slowest case took 0.96 s; one earlier run, right after the scratch work, had 1.22 s.
- The same with `--split --max-ms 2600`: passed 5 of 5; slowest case 1.68 s in four runs on a clean database, 2.03 s in the earlier one.
- `pnpm test:contract` on the file: 5 tests passed.
- `pnpm verify`: exit 0, 57,579 tests passed, 48 skipped. This file took 5.1 s in it.
- `sensitive-k.mjs --always`: exit 0, K1 and K2 at target (K2 13,003 of 13,003).
- `report-lines.mjs`, `guards.mjs`, `loosening.mjs`, `scripts.mjs`: ok.
- `clean-db.mjs`: run last.

## For the chain session

- That `pnpm verify` took 1,101 s here, over the track's 1,000 s limit. This step makes the suite shorter, so it is not the cause; the cause was not looked for.
- The margin to the 1.3 s bar is small in a slow run (1.22 s here, 1.18 s in the builder's). The test's own 5 s limit is far away.

No copied file, secret, stub or product change in the step.
