# TSCHS01, attempt 1: paused before its first verify gate (17 December 2026)

Track rule 3 (owner, 15-17 December): TVSP (pull request 51) was not merged into main at the
first verify gate, so the run was paused with `node autobuild/ab.mjs pause` and no gate was run;
no attempt or retry was used. The builder's work (`TSCHS01-waiting-for-TVSP.patch`, made with
`git diff` from the branch head before the pause; it includes the builder's report) is kept here.

The builder reported BLOCKED for one reason: `packages/formula/test/imports.test.ts` pins the
exports of `@erp/formula` to seven entries, and the brief adds `./dates` while leaving that test
outside "Owns". On resume: merge origin/main, apply the patch (`git apply --index` not needed:
`git apply`), and correct the brief (add that test to Owns: expected list gains `'./dates'`,
case renamed to eight entries) before the step is gated or rescued.
