STATUS: BLOCKED

TWEMS08 Documents. All texts are written and full `pnpm verify` is green. One "Done when" command fails, and no honest edit of this step can make it pass: `twem-checks.mjs` counts a line that TWEMS06 had to change.

## The blocker

`node autobuild/steps/twem-checks.mjs code TWEMS08` exits 1:

    docs/BUILD_REPORT.md: 1 lines of others removed or changed: "- Security: 41 findings, 34 closed by a test, 6 accepted, 1 open (F-18)."

- The line was changed by TWEMS06 (commit 7002eacfb), not by this step: it now reads `- Security: 42 findings, 34 closed by a test, 6 accepted, 2 open (F-18, F-TWEM-1).`
- It is the generated summary of `docs/security/findings.json`. `tools/checks/findings.mjs --report` (part of `pnpm check`) requires it to match the register, which holds F-TWEM-1, so the old line cannot be put back in its place.
- `autobuild/steps/twem-checks.mjs` is what is wrong: `goneFrom` compares `docs/BUILD_REPORT.md` with TINB2's commit line by line and has no exception for this line, which every track that adds a finding must rewrite.
- Not done on purpose: pasting the old sentence somewhere else in the report would satisfy the comparison only, and would leave a stale count in the document.
- Fix for the chain session: in `goneFrom` (or in the `TWEMS08` check), skip the lines of `docs/BUILD_REPORT.md` that begin with `- Security: `. Then this step passes as it stands. Nothing else in that command failed.

## Done when

1. `node tools/verify.mjs --only check`: `verify: pnpm check ok in 68.0 s`, `verify: ok`. Holds.
2. The two new sections (`## Website chat client (track TWEM)` in `docs/ARCHITECTURE.md`, `## Use the widget client` in `docs/HOWTO.md`), `## Final build, track TWEM` as the last section of `docs/BUILD_REPORT.md`, the package table row and the `| TWEM |` row of `autobuild/UI_DEFERRED.md`: exist; the command of item 4 reports none of them missing. Holds.
3. `THIRD_PARTY.md` has rows for `packages/inbox-widget-client/src/client.ts` and `tools/build/widget.mjs`: not reported missing by the same command. Every file named under `Copied files:` in the reports already had its row, so the file is unchanged. Holds.
4. `node autobuild/steps/twem-checks.mjs code TWEMS08`: exit 1, the one line above. Does **not** hold. This step only added lines.

Verify (`pnpm verify`, run after the last document edit): exit 0; `Test Files 1535 passed | 27 skipped (1562)`, `Tests 58546 passed | 50 skipped (58596)`; typecheck, lint and check ok.

Deviations:
- The deferred screen stands as its own headed table at the end of `autobuild/UI_DEFERRED.md`, as other tracks did (one line in `docs/DECISIONS.md`).
- The TINB2 section of `docs/ARCHITECTURE.md` still says "There is no embed script yet". It is another track's line and was left; the new section says a script is built and no route serves it.

Rule 14: nothing generic in this step

Copied files: none

Skipped: none
