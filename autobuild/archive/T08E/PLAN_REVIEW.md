# T08E plan review

One round. Three read-only critics on opus at high (completeness and architecture would have been Fable; Fable waits for the owner, so it ran on opus and a second look is owed): completeness/architecture (15 findings, 4 MUST), step design (15 findings, 5 MUST), model/effort/cost (14 findings, 6 MUST). Full list and the orchestrator's eight decisions: `autobuild/PLAN_REVIEW_FINDINGS.md`.

The planning agent applied every finding; C10 only in part (the integrate step T08ES21 runs the whole workflows test directory on purpose). Main changes: engine jobs on feature `core` with key checks inside; camelCase limit keys accepted by staff overrides; KW3/KW4 full bodies under `ERP_KW=1`, out of `pnpm verify`; `inCommit` and `advanceRun` in T08ES03; K1 world seeded with workflow rows; approvals and hooks split (T08ES19, T08ES20); integrate step T08ES21; readings step T08ES22; suite seconds taken from `kpi:k1` (`test:pwa` stays 340 s); all Fable reviews written as opus/high with "Fable second look owed"; design line ranges and several unfailing checks corrected; SPEC.md updated (Q8.70, 22 steps, §7.14 change).

Result: 22 steps, `node autobuild/ab.mjs validate` valid, 0 errors, 0 warnings. No second round needed: no finding was left open.

Reported to the chain session at closing: `LIMIT_KEY` in `packages/server-admin/src/procedures/overrides.ts` also refused the part 4 keys `config.rolesPerItem` and `config.pageNodes` (fixed generally by T08ES02).
