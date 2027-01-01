STATUS: DONE

# TWS7S13b: The documents

KWS1: 100 points, largest content 1,652 ms, 7,239 bytes with script 461; target met (`autobuild/kpi.json`)

KWS2: 0 violations on 144 pages, 12 parts, 29 variants; target met (`autobuild/kpi.json`)

KWS3: 10,000 documents, 0 exceptions, 0 intrusions; target met (`autobuild/kpi.json`)

K1: 0 leaks, 2,510 cases, 0 failed; target met; before: 0, 2,510 (`autobuild/kpi.json`, `autobuild/reports/TWS7S13a.md`)

K2: 100 %, 13,003 of 13,003; target met; before: 100 %, 13,003 (the same two files)

E2E: 190 passed, 0 failed, 0 flaky, 0 skipped, 2,027.6 s (`docs/acceptance/suites.json`, `test:e2e`)

Licences: `licences ok: 863 packages` (inside the check run below). No file was copied, so `THIRD_PARTY.md` is unchanged.

Deleted files: none (`git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` printed nothing; no new fetch in this step)

Deploy: nothing (no variable, start-up check or migration)

## Done when

- The documents hold the sections: `docs/ARCHITECTURE.md` (row in section 1, line and paragraph in section 2, three rows and the file contract in section 17, the last section "Sites: format, check and renderer (track TWS7)" with the hand-over); `docs/HOWTO.md` (three command rows, point 8 of "Add a part to the sites" corrected: it still said the script comes with TWS7S09); `docs/BUILD_REPORT.md` (last section "Final build, track TWS7"); `docs/DECISIONS.md` (six lines at the end). Readings were copied from `autobuild/kpi.json`, `docs/acceptance/suites.json` and the step reports.
- Names: every backticked word of the added lines was searched with `grep` in `packages/site`, `tools/kpi` and `tools/build`. Not found there: names of documents, checks and root files, and `safePicture`, which belongs to track TWS18 and is marked as not on this branch.
- `node tools/checks/kpi-log.mjs KWS1`, `KWS2`, `KWS3`: each exit 0, `kpi-log ok: row for KWS<n>`.
- `pg_ctlcluster 16 main start` (already running), then `node tools/verify.mjs --only check` after the last change to the documents: exit 0, `licences ok: 863 packages`, `findings ok`, `check ok`, `verify: ok in 81.9 s`.

Verify: the full `pnpm verify` was not run (documents only; the brief asks for `--only check`).

Existing code (rule 14): none searched; documents only.

Deviations:
- The hand-over names `@erp/inbox-widget-client` beside `altcha-lib`, because `client-packages.json` holds both, and says that the footer links the legal pages where the site shows them.
- `docs/BUILD_REPORT.md` also lists the findings of TWS7S09, S10 and S05b, which stay open: among them the privacy page at 90 points from the font swap, a page KWS1 does not measure.

Skipped: none.

`autobuild/state.json` was already changed when this step began and was not touched.

For the chain session:


1. `SiteBase` also has `version`, `own(path)` and `chatScript`; `PartRenderInput` also has `site`, `sectionId`, `page`, `heading`
   and `firstPicture`; `PartDef` may have `css`; `TextSlot` may have `markdown`; `definePart` fills `texts`; two more changes,
   `setPage` and `setSite`. These are additions: nothing in the contracts of the spec was taken away.
2. `<body>` carries `data-page` and `data-version`: tickets (TWS18) and visits (TWS3) read them there. `data-page` is left out for a
   page whose key is none, `data-version` when `base.version` is null.
3. TWS1 passes `pictureWidths(real width)` (of the widths 480, 960, 1,440 and 1,920) to `safePicture` of TWS18 (not on this
   branch), and answers any width from 1 to 1,920 with the nearest file there is.
4. Addresses: the default language has no prefix, the others `/<language>/…` (the language in lower case). Paths whose first
   segment is `api` or a language of the site are refused (`path_reserved`), and so is every path that begins with `/_s`.
5. The files of `SITE_FONTS` are served beside the style sheet, under `fonts/`.
6. `T('site')` is already allowed for `packages/server`; no browser app may import the package.
7. A file `tools/kpi/sites/kws<n>.mjs` exports `kpi = { id, target }` and `measure({ argv, root })`, which gives
   `{ value, pass, detail, reading }`.
8. The browser places are `src/client/**`, `src/parts/<key>/client.ts`, `src/parts/chat/browser.ts` and
   `src/parts/chat/browser/**`; a package is imported there only where `client-packages.json` names it (`altcha-lib` only in
   `src/client/ticket.ts`, `@erp/inbox-widget-client` under `src/parts/chat/browser`); `fetch` only there; `MODULES` of
   `src/client/modules.ts` gets one line a module.
9. The footer always links the pages with the legal details and the privacy text, where the site shows them; the three codes
   about them (`legal_missing`, `legal_page_missing`, `privacy_missing`) stand apart from all others.
