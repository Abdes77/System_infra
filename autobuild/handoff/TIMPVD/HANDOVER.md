# TIMPVD: hand-over

- How far: `node autobuild/ab.mjs status`; what each step found: `autobuild/reports/`. To go on: `node autobuild/ab.mjs start` (`takeover` first in a new session).
- Briefs and `plan.json` are changed only between two steps: `node autobuild/ab.mjs pause <reason>` before the last gate of a step, then the change, `replan`, `resume`, `next`. Changed during a step, they make its gate fail.
- Before TIMPVDS05a: the merge of `main`, by `autobuild/MERGE_NOTES.md`, section 3, with findings 1 to 3; then write `.tmp/mo-shell-main.json` (`{"commit","shellKb"}`, main's own shell at the merge base).
- Before anyone gets the key `intake.monday`: the terms (12.TIMPVD-1), TIMPVG's change of `call.ts`, TIMPVH's `sources`.
- Check-in: `trig_01JcC1wA4X3VL8hvNGxs1o2y`. Report only to chain F's session.
- 25 December 2026, 03:58 UTC: 01a, 01b, 02 and 03a are done and reviewed; TIMPVDS03b is next and not begun, because the account was to stop at about 05:05 UTC and chain F asked for no large new step before it. Go on with `node autobuild/ab.mjs start`.
