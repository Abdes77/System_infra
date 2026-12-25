STATUS: DONE

# TIMPL1S01: The format

Built: `packages/server/src/intake/learned/format.ts` (`learnedBodySchema`, types, `readLearnedBody`, `headerIssue`,
`unfamiliarHeaders`, `bodyBytes`, `DATE_FORMATS`, `DATE_TIME_FORMATS`, `BOOLEAN_PAIRS`), exported by one statement in
`packages/server/src/index.ts`; `@erp/intake` as a workspace dependency of `@erp/server` (lock file, one line in
`.dependency-cruiser.cjs`); tests in `packages/server/test/intake/learned/` (`format.test.ts`, `wrong-bodies.ts`).

## Done when

- Format, lists and functions built and exported; dependency check passes: `node autobuild/steps/timpl1-checks.mjs static`
  gave `pnpm lint ok`, `pnpm typecheck ok`, `pnpm check ok`, `timpl1 static ok`.
- `pnpm test packages/server/test/intake/learned/format.test.ts`: `Tests  44 passed (44)`. The titles of the table:
  `node autobuild/steps/timpl1-checks.mjs cases passed ... 'shape:#2' 'KIMP54:' 'limits:#5' 'case 38:#6' 'header:#5' 'date formats:#2' 'boolean pairs:' 'unfamiliar:#3' 'size:#2'` gave `timpl1 cases ok`.
- KIMP54: 5,000 wrong bodies (seed 40, 42 kinds) all refused; no refusal holds a value or an unknown member name.
- `bodyBytes` was also held once against PostgreSQL 16 `jsonb::text` for 42 bodies of the helpers: difference 0 for all.
- Decisions are at the end of `docs/DECISIONS.md`. Full run below, `.tmp/timpl1/TIMPL1S01.log` ends with `exit 0`.

Verify: exit 0
Verify time: 1687 s

Reused: from `@erp/intake`, `detectColumns` (email, web address, phone, date of one header), `normalizeHeader`, `loadDictionary(['en', 'sv'])`; in tests `planSchema`, `planIssues` and `DATE_SHAPES`, `TIME_JOINERS`, `TIME_SHAPES` of `shapes.ts`. zod for the schema. Later steps use `readLearnedBody` (not `learnedBodySchema` alone, see the decisions), `headerIssue` on the header as the file has it, `unfamiliarHeaders`, and `goodBody`/`edgeBody`/`wrongBodies` of `wrong-bodies.ts`.
Searched: installed packages only (`@erp/intake`, zod). The format and its checks are product-specific, so no registry search (rule 14); nothing was copied.
Text members: `sourceId`, `from[]`, `transform.currencyFrom`, `transform.by.column` are the one header schema (normalized form, `headerIssue` null); `template`, `typeKey`, `fieldKey`, `match.fieldKey`, `match.also[]` are keys (`^[a-z][a-z0-9_]{0,39}$`); `signature` is 64 hexadecimal signs; `id` and `transform.table` are `t1` to `t20`; every other text is a literal or a fixed list (`kind`, `part`, `decimal`, `thousands`, `format`, `separator`, `words`, `by`, `join`, `onError`). The `shape:` tests walk the schema for this.

Deviations:
- `headerIssue` also judges the NFKC form of the header (full-width `@` and dots), stricter than the brief; see the decisions.
- `readLearnedBody` checks for an own `__proto__` member itself, because zod drops it without an issue.
- The `KIMP54:` case has its own time limit of 30 s (it takes about 3.5 s alone), as other long cases of the repository do.

Frozen files changed: none.

Skipped: none.
