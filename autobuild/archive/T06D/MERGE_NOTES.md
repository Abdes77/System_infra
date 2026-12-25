# T06D: what the merge of main at the head of the lane needs (24 December 2026)

- `packages/server/src/middleware/rpc.ts`: main moved the quota check into `authorizeProcedure`; the billed-beyond rule goes with it
  (`ai.ask`, `ai.converse`, `aiBuilder.propose`). `packages/server/src/intake/ai-map.ts` (`admit`) asks `ai.tokens_month` too and
  merges without a conflict: it needs the rule. `api-keys/stage.ts`: no AI procedure today. Tests for `ai.converse` and `admit`.
  The keeper adds the monthly question to the job paths (order 518, repairs 6) with one helper: read it, the rule may belong there.
- Delete of a tenant: main has `deleteTenant` in `packages/server-admin/src/lifecycle/delete.ts`; the delete of `platform.meter_reports`
  goes there, the two calls of pull request 189 (order 473) stay; `delete-cancels` must drive the path a real delete takes.
- `tools/accept/suites.json`: the core total is full; the keeper makes the room (orders 461 to 463). Lower no limit of another owner,
  raise no total. Measured times of `kpi:meter`: 60.9 to 76.1 s on 23 December, before the repairs.
- K1 (orders 433, 441): `platform.meter_reports` in the fingerprint of `whole.ts`. `json-types` check. Pull request 200: amounts in
  Stripe's units. Order 477: a staff procedure locks the tenant first; money digits from `@erp/money` only.
- `git fetch --unshallow origin main` before `frozen --reviewed`; new record lines for merged contract files. K4 is read again.
- Local databases: 0670 changed in place, rebuild them.
