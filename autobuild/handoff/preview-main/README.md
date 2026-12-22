# Handoff to chain B: the preview repair for main

One commit for `main`, made on `d696835a6` (22 December 2026). A preview (`x-config-preview`) reads,
writes and exports records with the published roles, types and fields only; the draft supplies only
what is drawn. It closes the HIGH finding of `autobuild/FINDINGS.md` (configuration.md §8.3) on main.

    git checkout -b <branch> d696835a6bda11ddf8970b39985ecb7013f37e3c
    git am autobuild/handoff/preview-main/0001-preview-uses-published-roles.patch

If main has moved, only the end of `docs/DECISIONS.md` should conflict: keep both sides, then
`pnpm contract:record` must say there is nothing to record.

- `previewmain.review.md`: the independent review (approved); it is also inside the patch, where the
  frozen check looks for it.
- `build-report.md`: what was built and proven.
- Run on the patch: the covering vitest files, the frozen exploit test (14 of 14 fail without the
  repair), the two builder browser specs, typecheck, lint, check, `frozen.mjs --reviewed`. **Not run:** the
  full `pnpm verify` and the full browser suite; GitHub's checks on the pull request are the first.
  The tests ran on main `f5a3aaa66`; `d696835a6` adds only documents to it, and typecheck, lint and
  check ran again there.
- For the owner: in a preview, new record types and fields show no records until they are published.
