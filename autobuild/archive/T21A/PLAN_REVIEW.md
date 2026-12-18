# Plan review notes, track T21A

Written by the planning agent after one review round (18 December 2026).

## Critics

Three read-only critics reviewed the plan: cost and model choice, correctness of the engine rules
(completeness), and step design. The completeness critic ran on Opus at high instead of Fable (no
agent runs on Fable until the owner says so, `autobuild/CHAIN.md`). One round was enough.

## Plan-level choices

- `models` is `["haiku", "sonnet", "opus"]`: with `fable` listed, the retry ladder's fourth attempt
  and the third review try of `ab.mjs` would start a Fable agent (T21B, TSET, TOBX did the same).
- No migration, online step, frozen-contract change or change to isolation, sign-in or
  permissions, so no independent review step.

## Round 1

### Cost and model

| # | Finding | Applied | How / why not |
| --- | --- | --- | --- |
| 1 | Builders and reviewers do not run `pnpm verify` (11 to 21 min here) | applied | every build brief's first Done-when item: the gate runs verify; run `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (flags checked in tools/verify-run.mjs) and the step's tests |
| 2 | Enforce the reference model's time budget | applied | T21AS07 and T21AS08: a check writes vitest's JSON report to `.tmp/t21a/` (`.tmp/` is gitignored) and fails over 30 s, and greps the model's log line; test timeout 60_000; T21AS08's offline check timeout 180 |
| 3 | T21AS10 without the separate verify | applied | `skip_verify: true`, checks `node tools/verify.mjs --only check` and `pnpm test packages/api-contract/test/contract.test.ts` (it reads ARCHITECTURE section 10, confirmed) |
| 4 | T21AS10 without a review | applied | `review: null`, `why` updated |
| 5 | Drop K1/K2, test:a11y; drop T21AS09's offline test check; fix the duration | partly | K1, K2 and test:a11y stay because the spec names them; the separate offline test check is gone (verify runs it); the duration now reads 60 to 80 minutes |
| 6 | T21AS01 at medium without a review | applied | sonnet/medium, `review: null`; T21AS02's reviewer focus reads types.ts and memory-storage.ts member by member against design 4.1 |
| 7 | T21AS08 checks the later briefs | applied | its report's `Later briefs:` line lists every statement or name of T21AS09, T21AS10 and their checks that no longer matches the code; a check requires the line |

T21AS02 stays on Opus, as asked.

### Correctness of the engine rules

| # | Finding | Applied | Where |
| --- | --- | --- | --- |
| 1 | Rebase only when safe | applied | T21AS03: to `row.version` for a create or when `row.version === base + 1`, else the earlier base is kept; DECISIONS, tests; T21AS07 judges clashes against the version the user saw |
| 2 | Part 3 is merged | applied | T21AS07's fake server follows records.md §6.8 to §6.11 and §6.14 exactly (answer as `get` finds it now, `NOT_FOUND` when gone, `key_reused`, `referenced`); autobuild/SPEC.md "Where the track starts" and Q21.11 updated |
| 3 | Verify and `retry(old)` | applied | T21AS05: the item stays `sending` during `verifyCreate`, only the final outcome is settled, tests include an enqueue during it; T21AS03: `settle(verify)` counts an attempt, `retry(old)` keeps attempts |
| 4 | No merge that names a later queued create | applied | T21AS02, with a test; T21AS07 draws reference values |
| 5 | Discard of a create | applied | T21AS03: later items of the record go too, dependants stay held; DECISIONS, tests |
| 6 | Restart only on first load; one multi-tab contract | applied | T21AS03 (restart), T21AS02 (storage first: every operation reads the storage in the chain); T21AS10 writes it into ARCHITECTURE |
| 7 | Pause on `wait` | applied | T21AS05, `kick()` resumes; test |
| 8 | Time-out reports a failure | applied | T21AS05: a `TimeoutError` to the connection, offline; test |
| 9 | `onSettled` | applied | T21AS05; DECISIONS, test; the plan check greps it |
| 10 | Codes and catalog keys, no English copies | applied | T21AS02 (errors and `OFFLINE_QUEUE_TEXT`), T21AS03, T21AS04, T21AS05; every step's purity check now also refuses `locales/` and `en.json` under src/offline |
| 11 | Derived-old items | applied | T21AS03: problem `{ code: 'OLD', message: key }`, not mergeable; tests |
| 12 | DECISIONS line per touched existing file | applied | T21AS02 (i18n init.ts and test), T21AS04 (errors.ts, RuntimeDataProvider.tsx), T21AS06a (optimistic.ts), T21AS06b (records index files); T21AS10's ARCHITECTURE subsection lists them (checked) |
| 13 | Richer generator | applied | T21AS07: a reference field, `referenced` refusals, `CONFLICT` without `fields`, all counted |

### Step design

| # | Finding | Applied | Where |
| --- | --- | --- | --- |
| 1 | `markSending` answers the stored item | applied | T21AS03 (`Promise<QueueItem \| null>`), T21AS05 sends exactly that item; tests |
| 2 | (= completeness 3) | applied | see above |
| 3 | `resolveConflict` and unnamed fields | applied | T21AS03: `mine` when `problem.fields` is present and does not hold it, else `theirs`; DECISIONS, test |
| 4 | (= completeness 8) | applied | see above |
| 5 | Text order differs from the store | applied | T21AS06b: Interfaces, Reviewer focus, DECISIONS, a pinning test |
| 6 | Split T21AS06 | applied | T21AS06a (overlay; opus high, review opus high) and T21AS06b (local answers; sonnet high, review opus high); T21AS07 depends on both; T21AS05 stays one step. T21AS06b sits in M3 so that M2 keeps three steps (no integrate step needed) |
| 7 | (not applied) | not applied | to save a gate, as decided by the coordinator |
| 8 | Protect the rest of packages/records | applied | T21AS06b's protect list and a check that packages/records has only added lines, in the two index files |
| 9 | Wider protect lists | applied | every step protects formula, money, tax, einvoice, regions, settings-registry, workflow, jobs, egress, api-contract-admin, blocks-staff (all exist), runtime's top-level tests; `packages/runtime/src/index.ts` is open only in T21AS01; `packages/i18n` only in T21AS02 |
| 10 | Model counts and log line | applied | T21AS07: asserts 2,000 sequences and minimum counts per event kind, logs `offline model: 2000 sequences, 0 divergences, …`; the check greps it |
| 11 | ARCHITECTURE section end | applied | the awk ends at `/^###? /` |
| 12 | Exports check | applied | T21AS08: `pendingView`, `OFFLINE_QUEUE_TEXT`, `queueItemBytes` added; `it.each` over `'../../src/index.ts'` asserting `typeof` |

## Warnings of `node autobuild/ab.mjs validate`

- "the last step should be kind accept": the documents step T21AS10 comes after the acceptance
  step T21AS09 on purpose (the spec's order): the documents report what the acceptance recorded,
  and T21AS10 changes no code, so nothing it does can change a reading.
