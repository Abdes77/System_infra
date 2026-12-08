# Plan review of track T01B

Two rounds. Round 1: three read-only critics in parallel (completeness and architecture on
fable/high; step design on opus/high; model, effort and cost on opus/high): 7 MUST and 30
SHOULD findings, merged into 23 items. All were applied; the plan went from seven to ten steps
(export exclusion split from the tables step; the KD test split from the planner; an optimize
step for K3; the hard K3 pass moved to the acceptance step). Round 2: one opus/high critic
checked the fixes: all round-1 MUSTs resolved; 1 MUST and 8 SHOULD new findings, all applied.
`node autobuild/ab.mjs validate`: valid, 10 steps, no errors.

## Decisions for the orchestrator

- T01BS01 (tables, grants, write path of the record index) is reviewed by a fresh opus agent at
  high, not fable: design §5 does not list item 1.3 among the isolation, sign-in or permission
  changes. The step runs `pnpm kpi:k1 --gate` (11 of 11 tenant tables), and its brief gives the
  reviewer an isolation checklist (`tenant_fn.protect`, grants per §3.2, `erp_admin` SELECT
  only, tenant id in every statement, no platform join).
- No step of T01B builds on fable. When the retry ladder would send a builder to fable, start it
  on opus at high instead (CHAIN.md: Fable builds nothing).
- No harden step: the track adds no procedure, sign-in or permission rule (design §5). The risks
  of the new tenant tables are covered by T01BS01's reviewer checklist and `kpi:k1 --gate`; the
  read path by T01BS05's reviewer checklist, `kpi:k2 --gate` and the KD test. T01BS08 and
  T01BS09 run K1 and K2 again.
- T01BS09: if the gate fails only because K3 misses (`validate.mjs --pass K3`, the first check),
  do not retry it. T01BS07 already used its tuning rounds, so mark T01BS09 blocked and close the
  track as CHAIN step 7 says; T01BS10 still runs because it does not depend on T01BS09.
