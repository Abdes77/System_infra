# Plan review of track T09A

Round 1, 21 December 2026: three critics (architecture 12 findings, steps 11, cost 12; 35 in all), each checked
against the code. All 35 hold in substance. 33 are applied; 2 are applied in part, because the owner's rules or
a settled choice decide otherwise (cost 1, cost 7). The settled choices came with the review.

## Step numbers

| Plan | Title | Spec outline |
| --- | --- | --- |
| T09AS01 | Tables | S01 |
| T09AS02 | The key and the credential registry | S02 |
| T09AS03 | Shared request path (new) | parts of S03 and S04 |
| T09AS04 | Acting as the role | S03 |
| T09AS05 | A `commandId` belongs to one key (new, migration 0902) | none |
| T09AS06 | The `/api/v1` stage, tenancy.md §6.8 | S04 |
| T09AS07 | `publicApi.self`, `publicApi.schema` | S05 |
| T09AS08 | Limits, metering, KC9 | S06 |
| T09AS09 | `apiKeys.*` | S07 |
| T09AS10 | Job `api_keys.audit` | S08 |
| T09AS11, T09AS12, T09AS13 | Attacks (KC1), leak (KC2), matrix and K2 (KC3) | S09 |
| T09AS14 | Harden | S10 |
| T09AS15 | Acceptance | S11 |
| T09AS16 | Documents | S12 |

## Architecture

1. MUST, applied (T09AS09): the holder is `publishedHolder` with roles read in the write's transaction, as built for `coverIssues`, effective for `conditionIssues`; `manageMembers` is checked again; tests with a computed field and with a warm role cache.
2. MUST, applied (T09AS06, T09AS08): new order; busy before any read, cached state first, `fresh()` only for an accepted credential, then status, feature and stage again; the "side by side" advice is gone and forbidden; a test counts the reads.
3. MUST, applied (T09AS08, T09AS14): the use per hour is joined with the lane helper of `usage.ts`. The lane is the key, not key and address as proposed: many addresses of one key would else again queue on one row; the sums inside a batch are per hour and address. A test with 50 parallel calls. Of the two options for the load test the neighbour case with a key flood is built (T09AS08: another tenant is answered while a write hangs); `pnpm kpi:limits` (about 10 minutes) drives sessions only and would not show it.
4. MUST, applied (T09AS09, T09AS11): `apiKeys.list` and `apiKeys.revoke` are `core` and lock-exempt; tests in `restricted`, `shut` and with `api.keys` off.
5. MUST, applied (T09AS04, T09AS07, T09AS09): `tenant-config.ts` and the `reads` list of `billing-stage/matrix.test.ts` are owned. Found while checking: `packages/api-contract/test/contract.test.ts` compares the contract with the table of ARCHITECTURE section 10, so T09AS07 and T09AS09 also own their table rows.
6. SHOULD, applied (new step T09AS05): migration 0902, the principal compared in `SEEN`, a two-keys test, records.md §6.14 changed on the record; the HTTP case is in T09AS11.
7. SHOULD, applied (T09AS10, T09AS16): the runbook revokes first and names what switching `api.keys` off hides; a test for hours counted before a switch-off.
8. SHOULD, applied (T09AS06, T09AS08): `test/front-door` is in both gates; `main-paths.test.ts` gets the case with a real key.
9. SHOULD, applied with one addition (T09AS10): 48 hours on ordinary runs, 100 days once a UTC day. Alone it would lose hours: a job that slept would write the last 48 hours and move `audited_until` past the older ones. So a run also reads the full range when a key used lately has older hours open.
10. SHOULD, applied (T09AS03): `publishedConfig` moves to `role-access.ts` and is re-exported; the gate greps for an import of `workflows/` or `auth/`.
11. SHOULD, applied (T09AS06, T09AS16): the route limit stays and its effect on raised limits and `observe` is stated; `docs/API.md` names both `429` codes and the 6,000 per address.
12. SHOULD, applied (T09AS08): the sentence about a client view is gone; `api.calls_month` is listed only while `api.keys` is on; `procedures/limits.ts` is owned.

## Steps

1. MUST, applied: see architecture 5.
2. MUST, applied (T09AS08, T09AS13): `ERP_KC9=` and `KC3_FULL=` in `.env.example`, each with a check.
3. MUST, applied: T09AS03 takes the moves out of the stage; its gate also fails when an existing test was edited.
4. MUST, applied (T09AS06): "Consumes" with types, the `api-keys/` files in "Read", and the import of `./kind.ts` with a check.
5. MUST, applied (T09AS10): `keysToAudit` and `advanceAudited` with their types, owned by the job's step; a test with 210 keys.
6. SHOULD, applied: attacks, leak and matrix are T09AS11, T09AS12 and T09AS13.
7. SHOULD, applied (T09AS04): see architecture 5; the staff suites that build that context are in the gate.
8. SHOULD, applied (T09AS06): `front-door` and `feed` in the gate and in "Done when".
9. SHOULD, applied (T09AS02): the gate looks at the import of `timingSafeEqual`, the brief states the rule, the `erp` grep is gone.
10. SHOULD, applied (T09AS08, T09AS14, T09AS15): KC9 is a hard gate where it can be repaired and a recorded reading at acceptance.
11. SHOULD, applied (T09AS06, T09AS01, T09AS16): types of `keyFor` and `v1`; a new row `CF-8 (T09AS01)` in the threat model with a check.

## Cost

1. MUST, applied in part (T09AS15): no existing limit is raised (owner rule), so `kpi:k1` and the two K1 extras keep theirs; the step reports how close K1 and K2 are. Only the two new suites get room, from as few donors as needed; without the raises two are enough, so no further donors are named beyond five.
2. MUST, applied (T09AS15): `autobuild/steps/t09a-checks.mjs suites` and `limits` compare the list with main and hold each changed or new limit to 1.5 times its time; the gate runs the lowered suites with `--strict`.
3. MUST, applied (T09AS15): `t09a-checks.mjs kpis` with the margins of T09DS05; K3 without a ready index is "not measured".
4. MUST, applied (T09AS10): review Opus high, with a paragraph for the reviewer.
5. MUST, applied: K1 in T09AS01, T09AS03, T09AS06, T09AS09, T09AS14 and T09AS15; K2 in T09AS13 and T09AS15; K4 in T09AS15, and in T09AS14 when it adds a migration. A DECISIONS line for each gate that moved.
6. SHOULD, applied: T09AS03, Sonnet high, review Opus high. It holds the moves of `roleAccess` and `resolveRecordTypes` too.
7. SHOULD, applied in part (T09AS13): the matrix is a Sonnet high step of its own, but keeps an Opus high review: it proves permissions. It stands after the attacks and the leak, not before them, and needs neither.
8. SHOULD, applied (T09AS11, T09AS12, T09AS13): attacks 30 s, leak 30 s, matrix sample 8 s and in full 25 s; the matrix is not in `api-keys:safety`; KC3 comes from K2.
9. SHOULD, applied (T09AS06, T09AS11): `openRouteLimits` with a small `max`.
10. SHOULD, applied: T09AS01 is Sonnet high.
11. SHOULD, applied (T09AS09, T09AS12, T09AS14, T09AS16): line ranges, and one `grep` over the reports instead of reading them all.
12. SHOULD, applied: 300 s for the short checks, 900 s for K3, K5 and K7, 1,800 s for the KPI suites, 600 s for K4 in T09AS14.

## Warnings of `ab.mjs validate`

- "the last step should be kind accept": the documents follow the acceptance run, as autobuild/CHAIN.md asks, because the build report quotes its readings.
