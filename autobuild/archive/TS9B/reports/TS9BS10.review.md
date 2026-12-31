# TS9BS10: review

No wrong behaviour found in the product code. Three small things changed.

## Found and changed

1. **Missing proof at a permission boundary (moderate).** A preview as roles (`x-config-preview-roles`) now answers from stored totals too, under a policy narrowed to those roles. No test covered that path. It is right as built. Added `preview-as-roles:` in `packages/server/test/totals/request.test.ts`: an admin who previews as a role that reads only leads gets the stored total of the leads alone, and the total that is not stored is computed under the same rule. The test workspace got the feature `builder.role_preview`.
2. **Wrong statement in the record (low).** The step's report and its line in `docs/DECISIONS.md` say that `print.preview` and `print.emailPreview` can now answer from stored totals. They ask for no total: their registry holds the `print.*` blocks only, and `store.totals` is asked by the report blocks alone, which only a job builds. Corrected with a line at the end of `docs/DECISIONS.md`. The chat's totals tool can answer from stored totals, as the step says; its answer holds `computedAt`.
3. **Misplaced comment (trivial).** In `packages/server/src/context.ts` the new constant `storedTotals` stood between the comment about the creator's primary unit and the code it describes. Moved above it; no behaviour changed.

## Checked

- `fromRequest` is set by `withAccess` alone. The other callers of `accessFor` (jobs, workflows, the OAuth callback, `recipientAccess`) do not set it and stay live. The stores of the inbox and the schedule are not built by `accessFor`.
- `explainTotals` follows `isPreview`, decided on the published grants. Advice reaches no member without a `config.*` grant.
- Saves, rules and formulas read the live totals inside the store, so a request's store with `rollups` changes none of them.
- `computedAt` and `advice` pass `convertedTotals`, the client's `withoutUnpublished` and the output schema. The reasons in `@erp/blocks` equal those of the API.
- Polling: only a total whose last answer has `computedAt` is asked every `POLL_MS` while the feed runs; the interval ends with an answer without it, a hidden tab asks nothing, and the keys are unchanged. A person's own save asks with `fresh`.
- The tests assert what their tags say. No test was weakened, no frozen contract file changed, no file was copied, nothing new is on screen.

## Commands

- `node autobuild/steps/ts9b-checks.mjs cases s10`: `ok`
- `pnpm test packages/blocks packages/runtime packages/server/test/feed packages/server/test/permissions packages/server/test/money packages/server/test/totals`: 125 files, 1853 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok

The full `pnpm verify` was not run again: the rules of this track name the commands above for a reviewer, and the only change in product code is the order of two lines.
