# T06D: the merges of main

Merge 1 (25 December 2026, main d4c2ca2bc) was made locally before the head of the lane, by the chain session's ruling. At the head
the newest main is merged on top. What T06D adds to files that others move, to put back by hand if a conflict takes it away:

| File | What T06D adds |
| --- | --- |
| `packages/server-admin/src/lifecycle/delete.ts` | in `deleteTenant`, after `platform.billing_notices`: one `delete from platform.meter_reports`, after the subscription, billing row and overrides |
| `packages/server/src/cron.ts` | one import and one line `meterReportJob(),` right after `billingAdvanceJob(),`; the rates fetch stays last |
| `packages/server/src/middleware/rpc.ts` | `billedBeyond` in the context of the one `quotaRefusal` call |
| `packages/server/src/intake/ai-map.ts` | `billedBeyond` in the quota call of `admit` |
| `packages/server/src/procedures/limits.ts` | `billedBeyond` on every item |

- The keeper adds the monthly question to the job paths (board order 518): its helper needs the same rule.
- Orders kept: the two calls of pull request 189 in `deleteTenant` (473); a staff procedure takes the tenant first (477); jobs name what they
  do in an account that does not pay (652, 684): `billing-meter` is a platform job of the cron list, not a tenant job.
- `kpi:meter` is not in the acceptance run yet, by the keeper's ruling (645, 647, 651): slowest reading 76.1 s, 1.5 times that 114 s.
- Rebuild local databases when 0670 changes; `git fetch --unshallow` before `frozen --reviewed`; K1, K4 and `pnpm kpi:meter --gate` by hand.
