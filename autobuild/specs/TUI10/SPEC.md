# TUI10: documents and reports

Part 59, priority 1.

Sources, in this order: the owner's words in `docs/REQUIREMENTS.md` sections 4.1, 21 and 23;
`autobuild/designs/vanyre/BRIEF.md` and its mock-ups `BlockOverview` (figures, charts), `ShellDesktop` (lists), `NavSettingsV2`;
`docs/design/part-59-screens-first-cut.md`, section "TUI10"; the rows of `autobuild/UI_DEFERRED.md` it names,
with the original tracks' build reports. Written by the chain session on 23 December 2026 from the first cut;
**step 1 compares it with the code, corrects it, writes the plan of the track and has it reviewed** before a
screen is built. Extend what stands in main, build nothing twice.

## What it builds

| Id | Requirement |
| --- | --- |
| QU10.1 | Document block with its preview and "Download PDF"; e-mail document block and the placeholders. |
| QU10.2 | Print button with progress. TUI09's quote page (chain D) and later TUI12 use this one: say on the board when it is on the branch. |
| QU10.3 | My files: outputs, download, attach to a record. |
| QU10.4 | Builder: new print template, new e-mail template, preview of the draft. |
| QU10.5 | Report page: parameter bar, table, comparison, pivot, chart, list. |
| QU10.6 | Report export block and the starter "New report page"; the problems of a calculated column in the builder. |
| QU10.7 | Browser and accessibility suites. |

A preview is shown without running anything from the document: no script, no request to a foreign address. A file or
report answers only to whoever may read it now, not to whoever had the link. A report shows hidden fields to nobody,
also not through a total, a pivot heading or an export. Large tables stay usable with the keyboard; a chart has its
figures as a table. Text in a chart uses the tokens' colours and is not told by colour alone.

## Rules for every step

- The shared shell (frame, navigation, Today, `packages/ui` tokens) belongs to TUI01. Until its part A is in main,
  build on today's shell and keep each entry in one place, so that the change is one line. The interface is order 97
  and 104 on the board: entries by `registerShellEntries` in the track's own procedures file, one file per page in
  `apps/client/src/screens/`, a page's main button is `MainAction`. TUI09 owns the look of the blocks `form` and
  `detail`: ask there, do not restyle them.
- The screen computes no right. The server decides and refuses again; a page opened by its address is checked.
  What a member may not see is not named, not counted and not hinted at in an error or an empty state.
- Loading, empty, error and no-permission states; phone width, keyboard, screen reader; catalog texts, `start/end`,
  tokens; a browser test per screen and `pnpm test:a11y` in English and `ar-XB`. Where no mock-up fits, build from the
  same parts and write the choice in `docs/DECISIONS.md`.
- A procedure that is missing or wrong is repaired by cause in its own step, with its own test. Existing feature keys
  decide who has the screen; a new key starts off.
- The first load stays under K6's limit: heavy editors are loaded when they are opened.

## Closing

Verify, the browser suites, a11y, K1 (0 leaks; a time over 240 s alone does not hold the track up and is reported with
its full reading), K2, K6, pictures of each screen for the owner's page at desktop and phone width, and an independent review of
the preview and the downloads.
