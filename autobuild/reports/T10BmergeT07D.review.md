# Independent review: T10B `thenBy` sentence in the merged records contract, and the not-ready repair of the merge of T07D

Reviewer: an independent Claude review agent that did not write the change (CLAUDE.md;
docs/REQUIREMENTS.md section 12; docs/HOWTO.md "How to change a frozen contract").
Branch `claude/final-build-t10b`, head `a2f7220a`, merge commit `3dbfadef` (T10B with main at
`6f44455e`, T07D). Date: 18 December 2026.

## What was reviewed

- Frozen file: `docs/contracts/records.md`
  - Reviewed hash (`sha256sum docs/contracts/records.md`):
    `93d532039b55ae0165e9073b0eed8e16eb2d41442c9bcf042fc9884adf1b9a3e`
  - `git diff origin/main -- docs/contracts/records.md` is exactly one added line, the `thenBy`
    sub-bullet of §6.7; nothing of main's text is removed or changed. Main's file is
    `cbd1cfea…` (checked with `git show origin/main:docs/contracts/records.md | sha256sum`).
  - T10B's earlier version `66eabb9e…` (first parent `d4265466`, record line of 2026-12-15 in
    docs/DECISIONS.md, which this report reviews) is main's earlier file `842ebbf4…` (at
    `4537f3e9`) plus the same one line and nothing else; the line is byte-identical to the one
    T10BS01 (`0581526a`) added. So the merged file `93d53203…` is the merge of `66eabb9e…` and
    `cbd1cfea…`, as the merge line of 2026-12-18 says.
- Code repair at the merge (`git show --cc 3dbfadef -- packages/records`):
  - `packages/records/src/store/computed.ts`: `NotReadyPath` gains `'thenBy'`.
  - `packages/records/src/store/totals.ts`: `resolve` takes the path `'groupBy' | 'thenBy' |
    'measures'` and turns a `FieldNotReadyError` into one at that path (`e.at(path)`); `totals`
    resolves through `withReadiness(readAccess(ctx, type), await readinessOf(ctx, type))`.
  - `packages/records/test/store/not-ready.test.ts`: one new case, a `thenBy` on a filling
    `save` field (with `groupBy` on a ready plain field) is `FieldNotReadyError` with the one
    issue `{ path: 'thenBy', code: 'field_not_ready' }`, on both storages (`json`, `table`).

## Checks

### 1. The §6.7 sentence is consistent with records.md and with the code: PASS

- "with the rules of `groupBy`": `checkGroupBy` is called for `thenBy` with the level
  `THEN_BY`, so field resolution, groupability, `id` refused, periods (`day` … `year`, only on
  `date`/`dateTime`, UTC for `dateTime`, Monday weeks) and key forms are the same code as for
  `groupBy`. Refusal codes `unknown_field`, `not_groupable` at path `thenBy` match.
- `needs_groupBy` without `groupBy`: thrown in `totalsParts` before the `thenBy` field is
  resolved (test "thenBy without groupBy is needs_groupBy, checked before its field"; my probe
  below also confirms it for a not-ready field).
- `key2` "in the same forms"; present exactly with `thenBy` (`paired`), absent otherwise (test
  "has no key2 without thenBy"). Matches `TotalsGroup.key2` in `contract.ts`.
- Order "by `key`, then by `key2`, each as §6.3 orders its field with null last": the SQL
  orders by `${key.order}, ${key2.order}`; each level's order is the §6.3 order of its class
  (text `und-x-icu`, choice by option position via `ord2`, others natural) with `nulls last`.
  Money is joined per pair on both keys as jsonb (null included).
- "`TOTALS_GROUPS_MAX` counts pairs": the `limit` and `row_number()` are over the paired groups;
  `truncated` is `raw.length > TOTALS_GROUPS_MAX` (tests at 1000 and over 1000 pairs).
- §6.7 count cap: `capped` is "never present with `groupBy`". `thenBy` needs `groupBy`, so a
  `thenBy` total is never capped; the code computes `capCounts` only when `groupBy` is absent,
  and a `thenBy` without `groupBy` is refused before. Consistent.
- §6.13 guard: "every `totals` with a `filter` or a `groupBy`" is watched. Every valid `thenBy`
  total has a `groupBy`, so the text already covers it; `totalsNeedsGuard` also names `thenBy`
  (harmless, defensive). A stopped `thenBy` total is `QUERY_TOO_SLOW` with no field, never
  refused (tests "watches a total with thenBy", "stops a thenBy total past the time limit").
- §2.4 read fields: a field computed on read named in `thenBy` is `unknown_field`, because the
  `withReadiness` resolver is the one `checkGroupBy` uses.
- Both storage settings: `not-ready.test.ts` and `totals-then-by.test.ts` run `describe.each`
  over `json` and `table`; I also ran them, the policy suite and the records contract suite
  with `RECORDS_TEST_LAYOUT=legacy` (results below).

### 2. Should §2.4 name `thenBy`: YES, a text gap (SHOULD; the code is right)

§2.4 says a stored computed field being recalculated refuses filters, sorting, grouping and
totals with one issue `{ path: 'filter' | 'sort' | 'groupBy' | 'measures', code:
'field_not_ready' }`. The code now also answers `{ path: 'thenBy', code: 'field_not_ready' }`,
and the §6.7 `thenBy` sentence lists `unknown_field`, `not_groupable`, `needs_groupBy` but not
`field_not_ready`. "With the rules of `groupBy`" carries the refusal over in substance, and §2.4
says "grouping", but its list of paths is closed, so the frozen text and the code differ in the
letter.

- Finding (SHOULD): the next change of `docs/contracts/records.md` SHOULD add `'thenBy'` to the
  paths of §2.4 (or append a sentence to the §6.7 `thenBy` bullet: "a stored computed field
  being recalculated is `{ path: 'thenBy', code: 'field_not_ready' }`, §2.4"), with its own
  record line and independent review. It is not a MUST: no rule is broken for isolation or
  permissions, and no client is misled about whether a total is refused, only about the path
  label.
- The code MUST NOT be changed to match the current §2.4 list: answering the second grouping's
  refusal at `groupBy` would point at the wrong field and contradict §6.7, which puts every
  other `thenBy` refusal at path `thenBy`. The contract text is what should change.
- `FieldNotReadyError`'s comment in `computed.ts` still says "A filter, sort, grouping or
  measure" (correct; `thenBy` is a grouping). No code change needed.

### 3. The not-ready repair: correct, tested, no isolation or permission weakening: PASS

- Correct: `resolve` maps `FieldNotReadyError` to the given path for `groupBy`, `thenBy` and
  `measures` alike; before the repair the merged code did not typecheck (`'thenBy'` was not a
  `NotReadyPath`). `pnpm --filter @erp/records typecheck` exits 0.
- Tested: the new case pins path, code, `fieldId` and class for `thenBy` on both storages.
- Nothing leaks through `thenBy`:
  - `withReadiness` asks the access's own resolver first, so a field the person cannot see
    is `ExprError('unknown_field')` before readiness is looked at; a hidden not-ready field is
    never `field_not_ready` (which would tell that it exists). Covered for `thenBy` hidden
    fields by `totals-then-by-policy.test.ts` ("a thenBy field the role hides and a field of
    another type are the same unknown_field") and `totals-then-by.test.ts` ("a hidden thenBy
    field is unknown_field, exactly as an unknown one").
  - The one combination no committed test pins is a field that is both hidden and not ready,
    named in `thenBy`. I verified it with a temporary probe (a copy of `not-ready.test.ts`
    with one extra case, run and then deleted; the working tree is unchanged): with `secret`
    and `tsecret` hidden and `tsecret` filling, `thenBy: { field: tsecret }` is
    `{ path: 'thenBy', code: 'unknown_field' }`, not a `FieldNotReadyError`, and equal to the
    refusal for an id the type does not have; `thenBy` on a not-ready field without `groupBy`
    is `needs_groupBy`. Passed on `json` and `table`, in both the default and the legacy
    layout. Optional (not required): a later step may add this case to the committed suite.
  - The read condition is unchanged: the `thenBy` key column sits beside `k` in the same base
    query with the same `where` (filter, then `access.conditions`), so pairs are only over
    readable rows (policy suite, "gets from groupBy … thenBy … the pairs of the equivalent
    queries").
  - The readiness states are read through `ctx.db.read` on the tenant's own transaction
    (`getTenantDb`); no raw connection and no cross-schema SQL is added.

### 4. Frozen tests unchanged versus main: PASS

`git diff origin/main --stat -- packages/records/test/contract` is empty (exit 0).

## Commands run

- `pg_ctlcluster 16 main start` (cluster already running).
- `pnpm test packages/records/test/store/not-ready.test.ts packages/records/test/totals-then-by.test.ts`:
  2 files, 52 tests passed.
- `ERP_CONTRACT=1 pnpm exec vitest run packages/records/test/contract`: 7 files, 979 tests passed
  (the records contract suite; the full `pnpm test:contract` was not run).
- `RECORDS_TEST_LAYOUT=legacy ERP_CONTRACT=1 pnpm exec vitest run packages/records/test/contract
  packages/records/test/store/not-ready.test.ts packages/records/test/totals-then-by-policy.test.ts`:
  9 files, 1017 tests passed.
- Temporary probe (deleted after the run): 24 tests passed; legacy layout with
  `totals-then-by.test.ts`: 54 passed.
- `pnpm --filter @erp/records typecheck`: exit 0.

Nothing in product code or tests was changed by this review.

## Findings

- SHOULD: amend `docs/contracts/records.md` §2.4 (or the §6.7 `thenBy` bullet) at its next
  change to name `thenBy` as a not-ready path, with its own record line and review. Keep the
  code as it is.
- Optional: add the hidden-and-not-ready `thenBy` case to `not-ready.test.ts`.

No MUST findings.

Verdict: APPROVED. `docs/contracts/records.md` at sha256
`93d532039b55ae0165e9073b0eed8e16eb2d41442c9bcf042fc9884adf1b9a3e` (and T10B's `66eabb9e…`
it was merged from) and the `thenBy` not-ready repair are accepted, with one SHOULD on the
§2.4 path list.
