STATUS: DONE
Reviewed on: fable, high
Independent review: accept

# TUI10: independent review of tenant isolation and rights

Head bb39645b65. Read only: nothing was run, so every statement is from the code.

## What was read

- Rules: CLAUDE.md; docs/REQUIREMENTS.md section 12; autobuild/SPEC.md (QU10.2, "My files", "For
  the track session only"); docs/contracts/configuration.md §5.6, §5.9, §8.3; TUI10merge.md;
  docs/DECISIONS.md, "Merge of main ac70546eec into TUI10".
- Merge 8cfff3a5c8: all eleven files of the `Rights changed:` line, each against both parents
  (combined diff and the diff to main ac70546eec), and the five changed tests of main it names.
- Merge 9b112884d4 and S18 (c3f6a6f93f), final state at the head: server `procedures/print.ts`
  (whole), `procedures/reports.ts`, `print/template.ts`, `print/outputs.ts` (the copy rule),
  `print/text.ts`; runtime `data/print.ts`, `reports.ts`, `refusal.ts`, `own.ts`, `keys.ts`,
  `cache.ts` (`ownCache`), `render/periods.ts`, `print/printPage.ts`; blocks `document/allow.ts`,
  `DocumentFrame.tsx`, `DocumentPreview.tsx`, `EmailPreview.tsx`; `apps/client/src/outputs/*`.
- S06d (0cbcfce593, review 0069897a6e): `packages/config/src/page-rest.ts` (whole),
  `setting-ties.ts`, `resolve.ts` (`withoutTied`, `slotsTaken`, `trimBlocks`, `pagesFor`, the end of
  `resolve`, `pagesAsStored`), and its runtime files.
- Main's changes to block settings since the merge base 5067f0a710: whether one names a measure
  or column by `key` that `setting-ties.ts` does not know. None does.

## Findings

None that must be repaired before landing, and none that should. What was checked, by question:
1. Another tenant. Every new read goes through `ctx.db` / `getTenantDb` and the person's store;
   outputs are read with `user_id` in the statement (`readOutput`, `listOutputs`, `ownOutput`). No
   raw connection and no join of platform and tenant schemas was added.
2. A hidden field or type in `config.resolved`. `trimBlocks` now answers `{ root, lost }`; all three
   callers of main (`link-config.ts` 443, 494, 575) read `.root` with the same null handling, so
   main's guard there is kept and gains the tie rule. `resolveProposed` (main) closes its pages as
   `resolve` does. `pagesFor` keeps main's role and feature checks and adds the root's roles.
   `closePages` only removes. Nothing of main's or the track's guard is lost in the merge.
3. A file. A report file is built from `reportPageOf(config)` (the pages the browser gets, less
   the blocks of a type the person may not read), read through the export store of the row's
   person as of now; the loader stays the second lock. `reportNotices` has no `hidden` count, and
   `noticesOf` still drops it from old rows. A given page (main, a shared screen) keeps its path.
   `permVersion` is `accessVersion` on both sides (roles, version, attributes): main's
   `attributesHash` was not lost when the track's call was merged in.
4. Another person's file, an old right. `outputForDownload` / `copyAllowed`: own row, not under a
   preview header, `done`, not expired, the version of now, the record still readable, `export`
   still allowed. `outputAttach` has the same checks. `errorOf` tells `print_hidden_field` only to
   who holds `config.edit.pages` by the published grants; no other source line answers that code.
5. The person signed in before. `render`, `exportPage` and the page PDF ask through `askFor`
   (checked before the call and after the answer); `download` checks `mine()` before the call and
   before the link is opened; `savePagePdf` before `downloadBlob`; the lazy and the periods path
   of `prefetch.ts` before they ask. Print answers are kept in memory only (`device/persist.ts`
   keeps `records` keys alone); "My files" is keyed by the user id.
6. HTML of the server. One place draws it (`DocumentFrame`): `sandbox=""`, the frame's own policy
   first, and an allow list of tags, attributes, style functions and `data:` images. A policy other
   than ours, `//`, a backslash, a comment, `url(` and `@import` are refused.
7. The changed tests. Each change follows the stricter rule and none drops a check: the matrix
   now also demands no notice at all, the headings, and the untold words (`expectSheet`); the 352
   cases are still counted; the tests of main expect a page or list gone where it was empty, and
   no `reports:notice.hidden`. The frozen files (`configuration.md`, `resolve-cases.json`) differ
   from main and each hash has its CONTRACT line in docs/DECISIONS.md (the last: 07e8823b…).

## Suspected, not proven without running

- The merged code was never run whole (TUI10merge.md, "Open"). Before landing, green:
  `packages/permissions/test/matrix/part-10b.test.ts`, `part-32-reports.test.ts`,
  `part-ts10a-pages.test.ts`; `packages/server/test/isolation/config-resolved-pages.test.ts`;
  `packages/server/test/print/hidden-value.test.ts`, `hardening.test.ts`, `given-page.test.ts`;
  `packages/config/test/resolve-tab-slots.test.ts`, `resolve-emptied-pages.test.ts`,
  `resolve-proposed.test.ts`, `server/portal-link.test.ts`;
  `packages/blocks/test/security/documents-reports.test.tsx`, `test/document/allow.test.ts`;
  `packages/runtime/test/data/owner-print.test.tsx`, `print-refusal.test.tsx`.
- The frame's wall is proven only in Chromium: `e2e/print/document-frame.spec.ts` (and
  `e2e/print/margins.spec.ts`) must pass on the merged build; the reading above cannot stand for it.
- Function, not rights (it fails closed): `MeGate` makes its `ownCache` once per query client
  (`RuntimeDataProvider.tsx` 1493). If a provider can stay mounted while the client gets its first
  or another owner, `render`, `exportPage` and `download` answer `UNAUTHENTICATED` from then on,
  and a first-load prefetch of a report page asks nothing. Test: in
  `packages/runtime/test/data/owner-print.test.tsx`, mount before `me` answers, then press
  "Download PDF": the call must go out.
- A report page whose type the person reads but may not export: the file is built from the read
  page under the export store. Expected: headings as on screen, no rows, at most the notice
  `reports:notice.refused`. No case of the matrix has this person; a case in
  `packages/server/test/reports/export-reporting.test.ts` would pin it.

## Not read

- The other files of the merge: the builder, the block components (`list`, `calendar`, `detail`),
  the drawing of the report blocks, i18n, e2e, the jobs, `share/*`, the record store, most tests.
- `prune`, `withoutSolo`, `hiddenIn`, `hiddenInPreview`, `resolveViews` line by line (S02 to S06b).
- Faults already in main were not looked for; none was met on the way.
