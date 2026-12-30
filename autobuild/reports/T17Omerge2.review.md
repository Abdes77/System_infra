Verdict: approved. The merge lost nothing of either side.

# T17O, merge of main 79c123d8e2 · Review

Read: merge commit 9197e91d92, parents af9c92ed07 (track) and 79c123d8e2 (main), merge base ed7069eea7, with `git show --remerge-diff` and a comparison by script of every file either side changed.

Code changed: no

The merge changes no frozen contract file beyond what its sides had: main changed none, `docs/contracts/records.md` and `docs/contracts/tenancy.md` are the track's, and both match `tools/contract-frozen.json`.

## Found

Nothing to repair. One remark: `autobuild/FINDINGS.md` has a line that is on neither side, T17O-F1 (a case of `packages/config/test/server/last-field-types.test.ts` that was red once in a full run). It is an addition made in the merge commit, it removes nothing, and whether its account of the cause is right was not examined here.

## Checked

- Files changed on one side only are identical to that side, but for that one line of `FINDINGS.md`. No file differs that neither side changed.
- `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `autobuild/FABLE_OWED.md`: every line either side added is there, no line a side took away came back, no conflict mark is left. `## Final build, track T17O` is the last heading of `DECISIONS.md`.
- `packages/config/src/feature-keys.ts`, `features.ts` and the list in `packages/api-contract/test/contract.test.ts`: main's `intake.google_sheets`, `intake.google_contacts`, `intake.microsoft_contacts` and then the track's `purchasing.orders`, in the same order in all three. The title of the case names all four.
- `tools/test/count-baseline.json`: the entries of both sides, with the joined title in place of the two old ones. 147294 tests = 145920 + 146838 - 145464, which is also the sum of its entries; 86 skipped. The line under `sources` that named the track's reports is main's now: information only, and T17OS21 writes the baseline anew.
- Main brought nothing into `packages/records`, `packages/db`, `packages/server/src/purchasing`, `docs/contracts` or `vitest.config.ts`, so what the reviews of T17OS03 and T17OS06b found still holds on the merged tree.
- The earlier merge a5da25fa2c (main 13d894911d with ed7069eea7) was compared the same way: nothing lost, 145920 tests = 145916 + 145464 - 145460.

## Not run

No test and no full verify: the full `pnpm verify` of this tree was still running when this was written. The approval holds only with its exit 0.

Open: none
