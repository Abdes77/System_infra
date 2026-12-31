STATUS: DONE

# TS9CS12 · Documents

## Done when

1. **Only lines were added in docs/, and no other file changed.** `git diff --numstat -- docs`: ARCHITECTURE 116 0, BUILD_REPORT 68 0, DECISIONS 1 0, HUMAN_TODO 7 0, RUNBOOK 39 0 (added, removed). `git status --short` shows these five files and `autobuild/state.json`, which was modified before the step began and was not touched; plus this report.
2. **The sections are there** and name `thenBy`, `storeDeps`, `reporting.status`, `Figures as of`, `Data as of` (ARCHITECTURE names all five).
3. **Checks.**
   - `node tools/checks/report.mjs`: `report: ok` (exit 0; it prints nothing else). Before the step it printed `suite kpi:k1 result should be "fail"` and `suite test:legacy result should be "fail"`. These were this track's own readings (TS9CS11); one inserted row each above the first row of the id repairs them. The tree at TS9CS02 (a71abc736) printed other lines (K3, `kpi:k3`, `staff-roles`, `signin:*`, `ai:actions`), none of which the present tree prints.
   - `node tools/checks/findings.mjs --schema`: `findings ok`.
   - `node tools/checks/runbook.mjs`: `runbook ok: docs/RUNBOOK.md has 8 sections`.
   - `node tools/verify.mjs --only check`: `verify: ok in 72.7 s`, exit 0.

The full `pnpm verify` was not run: the brief does not ask for it and only documents changed.

Shared documents:
- docs/ARCHITECTURE.md, `## Report pages and exports on stored totals (track TS9C)` (end of file)
- docs/RUNBOOK.md, `## Is the reporting copy used?` (end of file)
- docs/BUILD_REPORT.md, `## Final build, track TS9C` (end of file); one row `kpi:k1` and one row `test:legacy`, each `fail`, above the first row of that id
- docs/HUMAN_TODO.md, item `TS9C-1`, after 2.TS9A-1
- docs/DECISIONS.md, one line `- TS9CS12: ...` at the end

For the chain session:
- `kpi:k1` (240 s) and `test:legacy` (225 s) end on their limit with no failing test: findings TS9C-11-1 and 11-2, for the keeper.
- `autobuild/FINDINGS.md` TS9C-R1 still names report exports; TS9CS09 closed that part. Narrow it to printed documents and e-mails.
- The screens of this track (the note in report blocks, the reporting copy on the Operations page, the browser test) are part 59's.
- A merge of main may add rows above the two inserted BUILD_REPORT rows; run `node tools/checks/report.mjs` after it.

Reused: none needed (documents only). No search for outside code.
Deviations: the RUNBOOK and ARCHITECTURE also say what the code does beyond the brief's list: a build with a failed read gives no document (TS9CS09), and `pnpm test:replica` now runs three files.
Skipped: none.
