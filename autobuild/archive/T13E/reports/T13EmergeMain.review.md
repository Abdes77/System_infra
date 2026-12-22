CHANGES NEEDED

Independent review of the merge e6ac64ed4 (T13E 1de693a9d with main 453109cf9). One MUST, no SHOULD,
five NOTEs. Nothing was edited except this file.

## MUST 1: `aiBuilder.propose` escapes the monthly AI quota (402)

Main brought T06C: a procedure that spends AI tokens carries `meta.quota: 'ai.tokens_month'`, and the
request path (`packages/server/src/middleware/rpc.ts`) answers `402 QUOTA_EXCEEDED` when it is used up.
`ai.ask` carries it; `aiBuilder.propose` does not. The design asks for it (`docs/design/part-13.md`,
contract of `aiBuilder`: "with part 6, the quota `ai.tokens_month` apply (`QUOTA_SITES` gains the
procedure)"). `docs/DECISIONS.md` 5620 put it off only until T06C was on main, which it now is. The
check `quota-sites` passes because it reads only the procedures already listed.

**Failing case, proved by running** (script against the test database: tenant with `limits.enforce` 1,
`ai.tokens_month` 500 and 900 tokens used this month, `ai.builder` and `ai.chat` on, admin member):

- `ai.ask` -> 402 `QUOTA_EXCEEDED` `{ key: 'ai.tokens_month', used: 900, limit: 500 }`
- `aiBuilder.propose` -> 200, the model was asked

So a tenant past its quota goes on spending through builder help, up to its daily limit (200 runs
by default, each of up to 8 steps of up to 4,096 output tokens). In `observe`, `over.ai.tokens_month`
is not counted for these calls either.

**Fix**

1. `packages/api-contract/src/contract/ai-builder.ts`, meta of `propose`: after `effect: 'spend',` add
   `quota: 'ai.tokens_month',`. Doc comment of `propose`: add "A tenant whose AI tokens of the month
   reached its quota `ai.tokens_month` gets `QUOTA_EXCEEDED` (when limits are enforced)."
2. `packages/api-contract/src/quota.ts` line 15:
   `'ai.tokens_month': ['ai.ask', 'aiBuilder.propose'],` (then `quota-sites` guards it).
3. A test in `packages/server/test/ai/ai-builder.test.ts`: a workspace of its own with `ai.builder` on and
   limits `{ 'limits.enforce': 1, 'ai.tokens_month': 500 }`; `setQuotaUsage(quotaUsageCache({ read }))`
   with `ai_tokens` `monthSum` 900 for that tenant (the old cache put back afterwards). Expect 402
   `QUOTA_EXCEEDED` with key, used and limit; no `ai_requests` or `ai_tokens*` usage item; and 200
   with `monthSum` 499.
4. Documents: `docs/ARCHITECTURE.md` "Tenant limits", list of `QUOTA_SITES` (add `aiBuilder.propose`), and
   section 27 "Metering" (the monthly quota beside the daily limit); `docs/THREAT_MODEL.md`, T13E "Cost
   and records" (the same); one line in `docs/DECISIONS.md` that 5620 is now carried out.

`templates.aiPropose` needs no quota: it belongs to no tenant and has its own limit of 200 a day.

## NOTES

1. **The AI step of workflows has the same gap on main, not from this merge.**
   `packages/server/src/workflows/steps/ai.ts` (head comment, point 2) and `docs/ARCHITECTURE.md` ("The AI
   step in workflows", "Part 6's quota") say `checkQuota('ai.tokens_month')` goes there once T06C lands.
   Both are on main now and nobody calls it. Read, not run. Add a line to `autobuild/FINDINGS.md`.
2. **`workflow_format` names step types whose feature is off.** Its `stepTypes` list is filtered, its
   `schema` (`workflowSchemaJson()`, `packages/server/src/ai/builder-help.ts`) is not. Proved: without
   `workflows.ai` the list lacks `ai`, while the schema holds the `ai` step (and `callConnector`, as
   before the merge). It is product code, no tenant data, and is documented in section 27; the cost is
   a possible wasted repair round. Optional: leave the members of absent step types out of the schema.
3. **No test names the new combination** (`ai` step, tenant without `workflows.ai`). The behaviour is
   right (below) and the `approval` case tests the same path. Optional: a case beside "a workflow step
   whose feature is off is feature_off" in `packages/server/test/ai/builder-help.test.ts`.
4. **There is no legal-entity field type in the code yet.** Only the description of `money.entities`
   names it; `FIELD_TYPE_KEYS` (`packages/records/src/contract.ts`) has none. The step that adds it must
   gate it in `featureIssue` (`packages/server/src/config-edit-rules.ts`), which then covers
   `builder.draftApply` and builder help together.
5. **Measured files hold main's readings.** The K1 to K6 entries of `autobuild/kpi.json` and
   `docs/acceptance/suites.json` are main's, taken without `aiBuilder.propose`. Measure K1 and K2 again
   on the merged code before closing. KX1 (20), KX2 (19) and KX7 (12) match the case files of the merge.

## 1. Conflict resolutions: nothing lost, nothing weakened

I read the remerge diff of every code conflict and compared by script, for each file both sides
changed, the lines each side added with the result. What is missing is rewritten lines or readings.

- `features.ts`, `contract.test.ts`, `testing.ts`, `billing/support.ts`: keys of both sides, exact list kept;
  `ai.builder` last and left out of both test plans.
- `tasks.ts`, `tasks.test.ts`: three tasks, exact assertion kept.
- `model.ts`: `textModelReady` and `abortSignal` of main, `runModelSteps` with a task of T13E. Only a
  comment conflicted.
- `templates.ts`, `templates-ai.ts`: `inStore` now comes from T11E's `config/store-conn.ts`, the same code.
- `ai-eval/*`: cases, checks and runners of all three tasks kept; duplicate ids and requests still
  refused; a run that throws is still a failed run.
- `tools/kpi/ai.mjs`: KX1 and KX2 count chat and AI step cases as on main, KX7 the builder's; a test was
  added, minimums unchanged.
- No frozen contract file differs from main.

## 2. What merged cleanly

- **Same refusals as `builder.draftApply`.** Both use `config-edit-rules.ts`; main did not change
  `procedures/builder.ts`, so no rule was lost in the move. Proved with `proposeDraftOps`: an `ai` step
  without `workflows.ai` returns with `feature_off` at `ops.0`, with the key it has no issue. As designed
  such an operation is returned with its issue, not dropped; `draftApply` refuses it. A field of type
  `legalEntity` is `invalid_shape` and returns no operation, with or without `money.entities`.
- **Object kinds.** Main added none; `role` stays excluded.
- **Block catalogue** is current (`ai-catalogue` run: ok). Main's changes to `@erp/blocks` touch hooks and
  money formatting, no block settings. `block_types` gives only types whose feature is on.
- **Request path.** The tenant and user rate limits and the database cap act on every procedure in
  `rpc.ts`, so on `aiBuilder.propose` too; its handler does not swallow `TenantBusyError`. It is in the
  billing lock matrix as a spending procedure, has its isolation input and its grant test. Only the
  quota is missing (MUST 1).
- **`templates.aiPropose`** reads the template tables through `authDb('admin')` and its daily counter through
  `authDb()`, and opens no tenant connection (read, not run); the test's spy on tenant connections is unchanged. `REDACTED_INPUT` still redacts `description`, and main's change
  to `targetOf` leaves its target `template:<id>`.

## What I ran

The checks `ai-catalogue`, `quota-sites`, `ai-tasks`, `feature-keys`, `contract` and `env-example` (all ok), and two
scripts of my own outside the repository (the quota case; the `ai` step and field type cases). I ran
no vitest file: its global setup prunes test tenants and the shared inbox under the running
`pnpm verify`. The result of that verify is not part of this review.

## Second look

**Final verdict: APPROVED.** This replaces the verdict on line 1. I judged only the repair, commit
527273553; the full `pnpm verify` running beside it is not part of this verdict.

- **MUST 1 is closed.** `propose` carries `quota: 'ai.tokens_month'` and stands in `QUOTA_SITES`, so the
  check `quota-sites` now guards it (run: ok, 5 sites). I ran my script again: the tenant with 900 of 500
  tokens now gets 402 `QUOTA_EXCEEDED` from `aiBuilder.propose`, as from `ai.ask` (it was 200). With
  `limits.enforce` 0 the call answers 200 and counts `over.ai.tokens_month` once beside its usage.
- **The test is sound** (read, not run). It goes through the real request path, covers above, at and
  below the limit (900, 500, 499), and proves that the model was not asked, no AI usage was counted
  and the daily allowance was untouched (one request a day, still free after two refusals). It puts the
  usage cache back in `finally`. Its author reports that it fails without the `quota` line; my first run
  showed the same 200.
- **The documents are true.** `docs/ARCHITECTURE.md` (section 27 and "Tenant limits"), `docs/THREAT_MODEL.md`,
  the contract comment and the `docs/DECISIONS.md` line match the code and what I ran, `observe` included.
  The `autobuild/FINDINGS.md` line states NOTE 1 correctly.
- **Nothing was weakened.** The change only adds: no existing assertion, limit or check was altered, and
  no frozen contract file changed.

NOTES 1 to 5 stand and block nothing; NOTE 1 is recorded in `autobuild/FINDINGS.md`. K1 and K2 are still
to be measured again on the merged code (NOTE 5).
