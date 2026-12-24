# TWS7S13b · The documents

## Outcome

What was built is written down so that TWS1, TWS2, TWS3, TWS4, TWS6, TWS8, TWS10, TWS15, TWS17 and TWS18 can use `@erp/site` without reading its code, with the readings of the acceptance beside their targets. Documents only.

## Read

- packages/site/src/index.ts, src/part.ts, src/check/index.ts (codes), the comments of src/render/page.tsx and src/canonical.ts, packages/site/client-packages.json, the header of tools/kpi/sites.mjs, docs/HOWTO.md "Add a part to the sites"
- the readings: autobuild/kpi.json (`KWS1` to `KWS3`, `K1`, `K2`), docs/acceptance/suites.json (`test:e2e`), autobuild/reports/TWS7S13a.md
- the earlier reports by one command: `grep -nE -A6 '^[-*# ]*(STATUS|Verify|Deviations|Findings|Left open|Early reading|Finding for the keeper|For the chain session)' autobuild/reports/TWS7S*.md`; docs/DECISIONS.md only from `## Final build, track TWS7` on
- the shape to follow: docs/ARCHITECTURE.md lines 13 to 80 and `## 6h. Purchasing library (track T17P)` (its first 30 lines); docs/BUILD_REPORT.md `## Final build, track TADT`

## Owns

- added lines in docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/DECISIONS.md; THIRD_PARTY.md only if a step copied a file and its row is missing (expected: none; an installed package is no copied file)

## Do not change

- packages/**, tools/**, apps/**, e2e/**, root files, autobuild/kpi.json, docs/KPI_LOG.md, lines of other tracks. Run no suite again: the readings are there. What is wrong is reported, not repaired.

## Interfaces

In plain English; every name you write must exist in the code.
- docs/ARCHITECTURE.md:
  - the row of `packages/site` in the table of `## 1. Components` (server; `src/client` in the browser); in `## 2. Dependency rules` the line `site -> blocks (/blocks/text/markdown only), config (/design), i18n (/text), workflow (/canonical)`, that `server` may import it and no browser app may, and the two narrow changes to checks (`no-crm-code`, `egress-only`);
  - a last section `## Sites: format, check and renderer (track TWS7)`: what the package is; the document and its limits; parts and the fields they are made of; `checkSite`, its codes, the three about legal details apart, reserved paths; that the renderer does not trust the check; `renderPage`, `SiteBase` member by member, `SiteData` (section id, then loader key), `profile.current`; `siteCss`; structured data;
    changes, and that `canonicalSite` must never change its form; the script, its places, limits and `client-packages.json`; the instruments of the tests;
  - `## 17. KPI measurement`: a row each for KWS1, KWS2, KWS3, and the contract of a file in `tools/kpi/sites/`.
- docs/HOWTO.md: in "Commands" a row each for `node tools/kpi/sites.mjs [--only <ids>] [--gate]`, `node tools/kpi/sites/quick.mjs` and `pnpm build:site-script`; the section "Add a part to the sites" corrected where the code differs.
- docs/BUILD_REPORT.md, a last section `## Final build, track TWS7`: what was built and that nothing changes for people yet; the sixteen steps with their state; commands and results; KWS1 to KWS3, K1, K2 with target, reading and verdict (K1 and K2 beside the values before); the browser suite; the findings of TWS7S11; `Not verified` (a real host, a real phone, the privacy text by a lawyer: 12.TWS3-1 in
  `docs/HUMAN_TODO.md`); `Deploy: nothing`.
- docs/DECISIONS.md, under `## Final build, track TWS7`, a `- TWS7S13b: …` line for each decision of the briefs that no step wrote: static rendering without React in the browser; no embedded maps or videos; quotes without stars; what was added to the contracts and why; each file outside the spec's list "Owns"; the split of steps S05, S12 and S13; the full verify as the builder's run.

**The hand-over**, in the section of docs/ARCHITECTURE.md as `### What the tracks beside and after this one must know`, and again in the report under `For the chain session:` (TWS1 and TWS18 are being built now and have not seen it). Everything is an addition; nothing in the contracts of the spec was taken away:
1. `SiteBase` also has `version`, `own(path)` and `chatScript`; `PartRenderInput` also has `site`, `sectionId`, `page`, `heading` and `firstPicture`; `PartDef` may have `css`; `TextSlot` may have `markdown`; `definePart` fills `texts`; two more changes, `setPage` and `setSite`.
2. `<body>` carries `data-page` and `data-version`: where tickets (TWS18) and visits (TWS3) read them.
3. TWS1 passes `pictureWidths(real width)` (480, 960, 1,440, 1,920) to `safePicture` of TWS18, and answers any width from 1 to 1,920 with the nearest file.
4. Addresses: the default language without a prefix, the others `/<language>/…`; paths whose first segment is `api` or a language of the site are refused.
5. `SITE_FONTS` are served beside the style sheet under `fonts/`.
6. `T('site')` is already allowed for `packages/server`; no browser app may import the package.
7. A file `tools/kpi/sites/kws<n>.mjs` exports `kpi = { id, target }` and `measure({ argv, root })`, which gives `{ value, pass, detail, reading }`.
8. The browser places and `client-packages.json` (`altcha-lib` only in `src/client/ticket.ts`); `fetch` only there; `MODULES` gets one line a module.
9. The footer always links the legal details and the privacy text; the three codes about them stand apart from all others.

Decisions of your own go to `docs/DECISIONS.md` too. No text for people in code, no server: the rules for code do not apply to this step.

The report has, each at the start of a line: `KWS1:`, `KWS2:`, `KWS3:`, `K1:`, `K2:`, `E2E:`, `Licences:`, `Deleted files:`, `Deploy: nothing` (no variable, start-up check or migration), and `For the chain session:`.

## Done when

- the documents hold the sections above, and every reading in them equals the file it comes from
- every name they give exists: check each with `grep` in packages/site, tools/kpi or tools/build
- `node tools/checks/kpi-log.mjs KWS1`, `KWS2` and `KWS3` exit 0
- `pg_ctlcluster 16 main start` and `node tools/verify.mjs --only check` exits 0 after the last change (it runs the check of licences and of the findings too)
- the report has the lines above, the hand-over in full

## Out of scope

- Repairs and measurements; merging `main`, the archive, the pull request and the messages (the track session).
