STATUS: DONE

TIMPVNS10, documents only. Sections added: `docs/HUMAN_TODO.md` "Connected platforms: Notion (track TIMPVN)" (TIMPVN-1 to 5, after Pipedrive's group), `docs/ARCHITECTURE.md` "Reading from Notion (track TIMPVN)", `docs/BUILD_REPORT.md` "Final build, track TIMPVN", one row in `docs/HOWTO.md`, two `- TIMPVNS10:` lines in `docs/DECISIONS.md`. No code or test changed. Nothing was sent to Notion.

## Done when

The checks of this step in `autobuild/plan.json` were run as written after the last change, each exit 0 (the one that reads this report is met by the table below).

- **The sections exist; TIMPVN-1 is first and unticked, with clauses, address, date, the day read, the token entry that must not be switched on and the file import**: the three `awk`/`grep` checks of ARCHITECTURE, HUMAN_TODO and BUILD_REPORT, and the HOWTO check: exit 0.
- **The live test still stops at the terms**: `node tools/db/ensure.mjs` (`db ok`), then `INTAKE_NOTION_TOKEN=none pnpm test:live intake-notion`: exit 0, `live intake-notion: skipped, the terms are not answered (docs/HUMAN_TODO.md, TIMPVN-1)`, 2 passed, 1 skipped.
- **Every sentence agrees with the code, no fact given as checked against Notion**: written from the six source files and the step reports and reviews; ARCHITECTURE, BUILD_REPORT and TIMPVN-4 say that nothing was tried against Notion.
- **No line of another track removed; only the track's own files**: the `git diff --numstat` check against the last commit of TIMPVNS09 (0 removed) and the check of files outside the track: exit 0.
- `node tools/verify.mjs --only check`: exit 0, `verify: pnpm check ok`.

No full `pnpm verify` (gate note).

Deviations:
- TIMPVN-1 says that the planner read the clause words and that no builder compared them again (the correction TIMPVNS01 asked for), beside "read in a browser on 24 December 2026".
- TIMPVN-4 holds more than "Not stated" of TIMPVNS01: the open facts of the later readings and of the live test too.
- The head of `connectors/types/notion.ts` is right about the terms. It points to `autobuild/archive/TIMPVN/`, which exists only once the closing has archived the run; not changed.

Skipped: the live check against Notion; `docs/HUMAN_TODO.md`, TIMPVN-1 to TIMPVN-3 (`pnpm test:live intake-notion`).

For the orchestrator, `docs/THREAT_MODEL.md` (not this step's file), a part for Notion beside "Data from a connected platform (track TIMPV1)":
- Large answers hold the one thread all tenants share: `callConnector` cleans an output text by text (`connectors/call.ts`, `cleanJson`); Notion is bounded at 100,000 texts an answer, other connectors with `cleanSecrets` were not looked at.
- Memory: labels of saved options repeat in every row; bounded at 64,000,000 characters a page.
- A token split over two pieces of a text, or with U+0000 inside, is joined in a cell (known, two tests pin it).
- A pasted integration token reads everything shared with the integration and is forbidden to receive by clause 3.1(l); the key stays off.
- Until TIMPVH, a workflow step of a workspace with both features on could call the `import_*` operations.

Rule 14: documents only; no search for code, no dependency.

## Screens owed

No screen exists before TIMPVW, so none is built here.

| Track | Step | Screen | What it needs |
| --- | --- | --- | --- |
| TIMPVN | TIMPVNS10 | Notion in the picker of connected platforms | name and state; hidden while `intake.notion` is off |
| TIMPVN | TIMPVNS10 | The token form, or later the sign-in | where the token is made, which two read rights to give, and to share the parent page and every related table; test of the connection |
| TIMPVN | TIMPVNS10 | The list of tables | labels, choosing what a table is for, what was left out and why a table can be missing |
| TIMPVN | TIMPVNS10 | Notices of a list and of a read | a text for each code of the table "Notices" in ARCHITECTURE, with column and count |
| TIMPVN | TIMPVNS10 | Refusals and waiting | a text for each code, among them read anew, waiting, and that deletions need a full read |
