VERDICT: APPROVED

# T15K, review of merge 3 (6ce73963a: a20cf679d and main 84d043c3e, base 7e4746361)

Reviewed by an agent that did not see the work. Only the merge commit was reviewed. The two later commits on the branch
(dbc7930e5, 06b5447d3) change nothing outside `autobuild/` and `docs/`, so the checks below ran on the code of the merge.

## What was checked

1. **Text: nothing is lost.**
   - `git show --remerge-diff`: only `docs/DECISIONS.md` differs from what git merges by itself. There the lines of main
     stand before the section "Final build, track T15K" and one line about this merge was added. A count of every line
     shows that all lines of both parents are there. No conflict marker in the tree.
   - Six files were changed by both sides: `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/HUMAN_TODO.md`,
     `docs/THREAT_MODEL.md`, `packages/server/package.json`, `pnpm-lock.yaml`. The other five hold no line that is in
     neither parent; the lines missing against one parent are those the other side changed or removed.
   - The files deleted or renamed against the first parent are exactly those main deleted or renamed since the base
     (all under `tools/checks/fixtures/ci-workflow/`).
2. **Meaning: main's new forms fit what the track added.**
   - `hosting.test.ts` and `request-path.test.ts` build their slices from the whole contract and check that the slices
     are the whole list, so the nine finance procedures are in them. No count or list has to name them.
   - The CI shards are made by Vitest from a hash of the path. `tools/test/shards.test.ts` proves that the three shards
     are every file once, the track's files included.
   - `ci-workflow`: both live workflow files are byte for byte their reviewed copies. The track touches no workflow.
   - `delegation.test.ts`, `census.json`, the feed order, `shutdown.ts` and the password mail after the answer: nothing
     of the track uses or changes them. The track's own lists (test plans without `finance.tax`, billing stage matrix,
     table list, isolation inputs) are in files main did not touch.
   - No duplicate tenant migration number; 1500 to 1502 stay the track's.
3. **Protections of both sides are there.** Main's: the hosting refusals, `bindAnswer` and `answering` around sign-in,
   the late deletion of an unused code, the wait of a stopping client API. The track's: row protection of its three
   tables, the `customize` grants, the feature key that starts off, the audit log cut for tax registrations and VAT checks.
4. **Contracts.** `docs/contracts/*` and `tools/contract-frozen.json` are the same as in the first parent; main did not
   change them.

## Commands run

- `node tools/checks/frozen.mjs --reviewed`: exit 0, 53 files match and are reviewed.
- `pnpm check`: ok, all checks, selftest 191 fixtures of 37 checks.
- `pnpm test` on hosting, request path, isolation part 15, permission matrix parts 14 and 15, server finance, packs,
  tenant tables, tax tables, billing stage matrix and audit: 20 files, 438 tests passed.
- `pnpm test` on shards, verify runner, ci-workflow, after-answer, password reset order and timing, pending sign-in,
  change feed, delegation, API contract, tax and country packs: 48 files, 12,445 tests passed.
- Not run: typecheck, lint, full `pnpm verify`, the browser suite, the K readings. They belong to the gate of T15KS09b.

## Findings

None.
