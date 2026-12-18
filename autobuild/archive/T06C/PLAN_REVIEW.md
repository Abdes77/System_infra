# Plan review of track T06C

Plan written by the planning agent (opus, high) against main as of 17 December 2026; two review
rounds, findings applied by the planning agent. Every applied finding has a line under
"## Final build, track T06C" in docs/DECISIONS.md. Fable is not used (owner, 9 December 2026).

## Round 1

Critics, read-only, in parallel: completeness and architecture (opus, high, in place of fable);
step design (opus, high); model, effort and cost (opus, high).

- A max_attempts 3 — applied (no fable tier above opus).
- B dependencies 03 → 01, 02 and 04 → 01, 02, 03; SPEC order sentence — applied (rpc.ts shared).
- C verify-time budget (≤ 15 s new tests, *.slow.test.ts with ERP_SLOW_TESTS=1, limits suite ≤ 45 s) — applied to 02, 03, 04, 05b, 06, 07, 09.
- D migration counts by block ^06[23]; doc check by the track's own commits — applied.
- E ARCHITECTURE §10 rows for the new procedures (05b, 07) with the contract test — applied.
- T06CS01 on sonnet high — applied (brief fixes every name; opus-high independent review stays).
- T06CS02 limiter admitting ≤ perMinute per 60 s window, peek, charge public procedures — applied.
- T06CS03 catch TenantBusyError before the handler, globalThis state, nesting rule, job runner, §4.1 wording, invariant case, precise case list — applied.
- T06CS04 review null — declined: T06CS09 reviews its diff for boundaries only, not the quota cache, check and staff cast. Local usage, K1 measuring path, bigint cast — applied.
- T06CS05 split into 05a (sonnet medium, no review) and 05b (opus high, reviewed) — applied.
- T06CS05 quota bypasses, restore classification with a restore step, drop kpi:k2 from 05/08, K2 row restated, e2e csv spec — applied.
- F reuse commandId / command_log instead of an import marker — applied: import_done, import-mark.ts, the pre-commit check and the §5.1 frozen change dropped; G therefore not applicable.
- T06CS06 billing-stage pause; stale-import sweep — applied.
- T06CS07 i18n namespace and nesting, ar-XB regenerated, queryClient retry, no runtime api-contract import, CustomEvent, nonpayment spec — applied.
- T06CS08 sonnet medium, admin contract group list, READ_ONLY_PROCEDURES — applied.
- T06CS10 no accept suite (16,200 s cap), no --gate, two tuning rounds, --only, opus-high review, KL4 distinct cells — applied.
- T06CS11 TPERFS06b pattern, kpi:limits --gate as own check, K5–K7 compared with the start — applied (5 % or a small absolute slack for timing noise).
- T06CS12 sonnet medium — applied.

## Round 2 (last)

One critic (opus, high).

1 MUST T06CS06 ctx.commit marks the event done; progress via commitChange, final via ctx.commit; HOWTO wording — applied.
2 MUST T06CS02 no weighted two-window option; non-aligned test; idle key shows used 0 — applied.
3 MUST T06CS10 KL4 queues with QueueOverrides to fit 8 minutes — applied.
4 SHOULD T06CS03 TenantBusyError in a job → again without an attempt — applied.
5 SHOULD T06CS05b upsert quota counts ids naming no readable record, importStart and importCsv — applied.
6 SHOULD T06CS05b/06 chunks deleted on cancel and every terminal transition, sweep by age — applied.
7 SHOULD T06CS05b restore step built into swap.ts (BUILT_IN_REPLAYS), no hook option — applied.
8 SHOULD T06CS06 key_reused and replayed NOT_FOUND count as written; signal; unknown import ends — applied.
9 SHOULD T06CS05a count only the tenant folder — applied (depends_on stays []).
10 SHOULD T06CS07 no-screen check by git diff since the plan commit — applied (working-tree check kept beside it).

## Validate

`node autobuild/ab.mjs validate`: valid, 13 steps, 0 errors; one warning, answered: the last step
is the documents step (kind docs) after the acceptance step, as autobuild/CHAIN.md step 3 orders.
