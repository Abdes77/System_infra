# TS9BS13 · Isolation cases and the permission matrix of part 32

## Outcome

K1 and K2 count stored totals: who reads what is proven over every role shape and query shape, stored and live, in both record layouts, and no way
into another tenant's stored totals is left untried.

## Read

- autobuild/steps/TS9B-common.md (all of it)
- `sed -n '/^### 5.3/,/^### 5.4/p' docs/design/part-32.md` (the cases; items 1, 2, 4 to 6 are covered by TS9BS01, 03, 08, 09, 11: check that they are, do not repeat them)
- packages/permissions/test/matrix/part-06a.test.ts and part-10b.test.ts with part-10b-oracle.ts (the form of a matrix and its reference model)
- packages/permissions/test/contract/matrix.test.ts (the frozen role sets), support.ts
- packages/server/test/isolation/part-14.test.ts, record-storage.test.ts (numbered attacks), world.ts
- the support files of packages/records/test/rollup; tools/kpi/k2.mjs (what it counts), package.json `test:legacy`

## Owns

- packages/permissions/test/matrix/part-32.test.ts (and part-32-oracle.ts), packages/server/test/isolation/part-32.test.ts
- product files only to repair a leak a case finds, with that case as its test

## Do not change

- packages/*/test/contract, the tests of earlier steps, tools/kpi

## The matrix: at least 300 cases, counted by an assertion, titles starting `part-32 matrix`

Role sets of the frozen matrix (none; reads all and hides a field; own records with a read-only field; a condition on a choice field with a hidden field; everything; the pairs) x queries (count; sum of a visible number; sum of a hidden field; average of money; group by a dimension; by month of a date field and of
`createdAt`; filter `eq` and `in` on a dimension; a whole-day and a whole-hour range; a range not on an hour) x source (live, stored). Expected from a reference model over the rows each role may read, written in the oracle file **without** using the matcher or the store. A stored answer equals it; a hidden field is `unknown_field` from both; `computedAt`
is there exactly where design 2.4 says the query can be answered. Extra: a rule on a hidden field that is a dimension (served; grouping by it refused); two people with "own records" get different totals from the same stored rows; a pair of roles whose rules are on two fields goes the live way; a person whose role is taken away gets nothing.

## Isolation, `part-32.test.ts`, names with these tags

- `two-tenants-one-template:` two tenants with the same type ids, definitions and hashes: A's answers equal A's live totals and never B's; plain SQL as `erp_client` with A set reads, changes and deletes none of B's rows in the three tables, also by B's rollup id
- `sync-reads-own-log:` change-log rows of B with A's type id and A's record ids: the job of A applies none of them
- `staff-ids:` the four staff procedures with A's tenant id and B's rollup id
- `advice-holds-nothing:` over all reasons the object has the one member `reason`; it is absent without preview and for a member without a `config.*` grant

Run the matrix with `RECORDS_TEST_LAYOUT=legacy` too.

## Time

No limit is raised, nothing is skipped. On record: `kpi:k1` up to 231 of 240 s, `kpi:k2` up to 91 of 100 s, `test:legacy` up to 210 of 250 s, `check:selftest` 49 of 60 s; the track adds to all four. So the additions are cheap: one shared set-up per file (a few dozen records, one build of each rollup, then only reads), the matrix over data built once, no case that builds its own
tenant when it only reads, the slow oracle in neither. Aim: at most 8 s for the matrix, 10 s for `isolation/part-32.test.ts`. Then measure all four with `pnpm accept:run --only kpi:k1,kpi:k2,test:legacy,check:selftest` and write each time under `Suite times:`. If your files are not the cause of an excess, say what is (`node tools/test/count.mjs --slowest 20 <folder>`) and make this track's tests in these suites cheaper first.
A suite that still ends on its own limit although every test passes: the gate (`ts9b-checks.mjs suites-in-full`) then runs its command to the end itself and wants exit 0; you name it in the report as **over its limit** with both times, and add a finding for the keeper to `autobuild/FINDINGS.md` (`TS9B-13-<n>`, with the suite's id). It is never called accepted.

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s13` and `... cases s13 legacy` pass
- `pnpm kpi:k1 --gate` exits 0 and says every tenant table, procedure and job is covered
- `pnpm kpi:k2 --gate` exits 0 at 100 % and counts the part-32 cases (its total grew by at least 300)
- `pnpm test:legacy` exits 0, and `node autobuild/steps/ts9b-checks.mjs suites-in-full TS9BS13 kpi:k1 kpi:k2 test:legacy check:selftest` passes
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`, `Suite times:`, and where each case of design 5.3 is proven

## Out of scope

- New behaviour.
