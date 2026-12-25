# TIMPVD: hand-over

- How far: `node autobuild/ab.mjs status`; what each step found: `autobuild/reports/`. To go on: `node autobuild/ab.mjs start` (`takeover` first in a new session).
- Briefs and `plan.json` are changed only between two steps: `node autobuild/ab.mjs pause <reason>` before the last gate of a step, then the change, `replan`, `resume`, `next`. Changed during a step, they make its gate fail.
- Before TIMPVDS05a: the merge of `main`, by `autobuild/MERGE_NOTES.md`, section 3, with findings 1 to 3; then write `.tmp/mo-shell-main.json` (`{"commit","shellKb"}`, main's own shell at the merge base).
- Before anyone gets the key `intake.monday`: the terms (12.TIMPVD-1), TIMPVG's change of `call.ts`, TIMPVH's `sources`.
- Check-in: `trig_01JcC1wA4X3VL8hvNGxs1o2y`. Report only to chain F's session.
- 25 December 2026, 04:55 UTC: 01a to 03b are done and reviewed; TIMPVDS03c is begun. If its agent was cut off, its work is in the working tree: start the same step's agent again (`node autobuild/ab.mjs next`). Give 05b two notes for TIMPVW from `reports/TIMPVDS03b.review.md` ("For later steps").
