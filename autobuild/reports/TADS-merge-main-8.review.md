VERDICT: PASS. No MUST, no SHOULD.

Independent review of merge aa1eb8c1f4 (parents 877dd494e2, track TADS, and c7222eda3e, main with TUI16; merge base 9a262aa7a4). Brief, read only: git and two small scripts; no test of TUI16 was run.

- **By hand:** git's own merge and this commit differ in `autobuild/FINDINGS.md`, `docs/RUNBOOK.md` and `autobuild/kpi.json` alone. In the first two only the conflict marks are gone (and one blank line set before the next heading). `kpi.json` keeps our line of K1 (177 tables, 5,022 cases); it is valid JSON.
- **Lost:** nothing. Nine files were changed by both sides. In the seven documents and settings among them every line either side added is still there. Lines were compared as a set, so a line that stands twice was only looked for in the hand-made parts: none. No conflict marks in any of the files both sides changed.
- **Weakened:** no test file was changed by both sides, so each is as its own side left it. TUI16's own changes to its tests were not judged here.
- **Meeting in meaning:** none found. Main brings no migration, no change under `packages/db`, and none to the frozen list. The track changed nothing in `packages/blocks`, `packages/runtime`, `e2e` or `packages/server/src/ai`, where main's work lies. The two platform migrations numbered 0646 stand in the base and in both parents.
- **Read in main's server code:** the new `AI_STAND_IN_FILE` is ignored unless `APP_ENV` is `development` or `test`; the card of a proposal now holds all its values or none. Neither touches advertising.

Not covered: TUI16's test files may be missing from `tools/test/count-baseline.json`; the next full run gives them. The whole verify of the merged tree is GitHub's run.
