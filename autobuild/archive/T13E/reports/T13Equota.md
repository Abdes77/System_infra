STATUS: DONE

Closing repair for MUST 1 of `T13EmergeMain.review.md`. The finding holds: `rpc.ts` checks a quota only
when `meta.quota` is set, `ai.ask` had it and `aiBuilder.propose` did not.

## What changed

- `packages/api-contract/src/contract/ai-builder.ts`: `propose` carries `quota: 'ai.tokens_month'`; doc
  comment says when `QUOTA_EXCEEDED` is answered.
- `packages/api-contract/src/quota.ts`: `QUOTA_SITES['ai.tokens_month']` lists `aiBuilder.propose`.
- `packages/server/test/ai/ai-builder.test.ts`: a workspace that enforces a quota of 500 tokens and
  allows one AI request a day. At 900 and at 500 tokens: 402 with key, used and limit, the model not
  asked, no `ai_*` usage. At 499: 200 with that one daily request, so the refusals took nothing from
  the daily allowance. The replaced usage cache is put back in `finally`.
- `docs/ARCHITECTURE.md` ("Tenant limits" quotas; section 27 "Metering"), `docs/THREAT_MODEL.md` (T13E
  "Cost and records"), one line at the end of `docs/DECISIONS.md`.
- `autobuild/FINDINGS.md`: one line for NOTE 1. Claim checked in the code: `checkQuota` is called only by
  `packages/server/src/procedures/csv.ts`; `workflows/steps/ai.ts` calls `countDaily` alone. Not repaired.

No other test or snapshot lists the quota sites or this procedure's meta (searched `packages`, `tools`,
`docs`; the `quota-sites` fixtures are self-contained). `docs/design/part-06.md` shows the T06C list and is
never edited by a step. No frozen contract file changed (`record.mjs`: "nothing to record").

## Commands

| Command | Result |
|---|---|
| the new test with the `quota` line removed | fails (200 instead of 402); check `quota-sites` fails too; line put back |
| `turbo run typecheck` for `@erp/server`, `@erp/api-contract` | 15 of 15 tasks ok |
| `pnpm lint` | exit 0 (warnings and infos only) |
| `pnpm check` | exit 0, `quota-sites`, `contract` and `frozen` included |
| `vitest run packages/server/test/ai/ packages/server/test/limits/ packages/api-contract/` | 28 files, 422 tests passed |
| `vitest run` of `billing-stage/matrix.test.ts`, `permissions/ai-builder-grants.test.ts`, `ai-eval` | passed |

Deviations: in "Tenant limits" the procedure is named in an added sentence after the list, not inside
it, so main's lines stay as they are (the T13E documents check allows added lines only).

Skipped: the full `pnpm verify`, as instructed; it follows this repair.
