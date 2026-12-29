# Handoff to chain B: the preview repair for main (second patch, 22 December 2026)

One commit for `main`, made on `21a6bcd4e3147d9bbd8abf2b6f344f302e8544b1`. It replaces the first patch
(pull request 107). A preview (`x-config-preview`) reads, writes and exports records with the published
roles, types and fields only; the draft supplies only what is drawn. It closes the HIGH finding of
`autobuild/FINDINGS.md` (configuration.md §8.3) on main.

    git checkout -B claude/final-build-t12d-preview 21a6bcd4e3147d9bbd8abf2b6f344f302e8544b1
    git am autobuild/handoff/preview-main/0001-preview-uses-published-roles.patch

If main has moved, only the end of `docs/DECISIONS.md` should conflict: keep both sides, then
`pnpm contract:record` must say there is nothing to record.

New against the first patch: a field only the draft has is drawn again (columns, forms, views), marked
`unpublished`, read-only and always empty; the browser leaves it out of its record calls. The record
store still sees nothing of the draft.

- `previewmain.review.md`: the independent review of the whole repair (approved); also inside the patch.
- `build-report.md`, `build-report-revision.md`: what was built and proven, first and second patch.
- Run: 203 vitest files (3,395 tests), the frozen exploit test (20 of 20 cases fail without the repair),
  61 browser tests (every builder and blocks spec, role-apps and seven more, unchanged), on main
  `691aa9ae` plus the patch. `21a6bcd4` adds only documents and one slow test to that; typecheck, lint,
  check and `frozen.mjs --reviewed` ran again on it. **Not run:** the full `pnpm verify` and the full
  browser suite; GitHub's checks on the pull request are the first.
- For the owner: in a preview, new record types show no records and new fields are empty until published.
- Left, low: a chart grouped by a new field is not exact on an empty type or above 10,000 records; in a
  live preview a button that sets only a new field reports success and stores no value.
