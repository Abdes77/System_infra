# TUI02S13a · Settings: Network and Audit log; staff app: the number of roles per user

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens. Rule 17, "Blocks first", holds too (section 9 of the design file).

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. One step with one whole run in place of three (orders 1031, item 2, and 1214). Its three parts have their own briefs, and **each of them holds in full**, every "Done when" item included:

| Part | Brief | Patch in `autobuild/handoff/TUI02/` |
| --- | --- | --- |
| Settings, Network (QU02.9) | `autobuild/steps/TUI02S13.md` | `S13.patch` |
| Settings, Audit log (QU02.10) | `autobuild/steps/TUI02S14.md` | `S14.patch`, on top of S13 |
| Staff app, plan tab (QU02.4) | `autobuild/steps/TUI02S15.md` | `S15.patch`, stands alone |

Only this differs from them: there is one report, `autobuild/reports/TUI02S13a.md`, with one line `Verify: GitHub` (section 8 of `autobuild/steps/TUI02-DESIGN.md`); what one part may change, the others' "Do not change" does not forbid; and the staff part has a review.

**Done on 31 December 2026:** the three patches were joined and checked on 2f40c84ec8. `autobuild/handoff/TUI02/S13a.patch` holds the result and takes their place; the three are in git (`git show 7346b04048:autobuild/handoff/TUI02/S13.patch`).

## Outcome

The two settings pages and the row on the staff's plan tab stand together in the tree as their briefs ask, built from the patches, with every check of the three green on the joined code.

## Read

- the three briefs above; autobuild/steps/TUI02-DESIGN.md (sections 2 to 6, 8, 9)
- the three reports inside the patches (the patches also hold pictures, so never print a whole one): for `n` in 13, 14, 15
  `awk -v f="b/autobuild/reports/TUI02S$n.md" '/^diff --git/{on=index($0,f)>0} on' autobuild/handoff/TUI02/S$n.patch`
- the files the patches bring, before you change one

## Owns

- what the three briefs own, together, and nothing else

## What to do

1. From the root, S13, then S14, then S15: `git apply --exclude=docs/DECISIONS.md --exclude='autobuild/reports/TUI02S1*.md' autobuild/handoff/TUI02/S<n>.patch`. On 31 December 2026 all three applied so. Where one does not any more, add `--3way` and join by hand; nothing of either side is lost. `ar-XB.json` is generated, never joined by hand.
2. `docs/DECISIONS.md`: add the lines of the patches at the end of the track's section (`grep -hE '^\+- TUI02S1[345]:' autobuild/handoff/TUI02/S1[345].patch`, without the `+`), and this one: "- TUI02 plan, 31 December 2026: TUI02S13, S14 and S15 are one step, TUI02S13a, with one review and one whole run (orders 1031 and 1214). Every check and every "Done when" of the three stays; the staff part gets a review it did not have."
3. Compare each part with its brief, item by item. The patches were reviewed by nobody: what misses the brief is repaired here. Where the code moved on since they were made (a merge of main: `grep -rn "audit.entries\|viewProcedure" packages/api-contract/src`, see TUI02S14.md), the brief holds, not the patch.
4. Run everything under "Done when" on the joined code. A number from an old report proves nothing.

## Blocks first

Nothing new is chosen; the reasons stand in the three briefs. The report has their three lines `NOT FROM BLOCKS:` word for word: `/settings/network`, `/settings/audit-log`, `staff app, plan tab`.

## Done when

- every "Done when" item of TUI02S13.md, of TUI02S14.md and of TUI02S15.md is met; the report goes through them under a heading for each part
- `pnpm test apps/client/test packages/server/test/shell packages/i18n/test/i18n.test.ts` and `pnpm test apps/admin/test packages/config` pass
- `pnpm test:e2e e2e/network.spec.ts e2e/audit-log.spec.ts e2e/a11y/access.spec.ts` and `pnpm test:e2e e2e/admin/overrides.spec.ts e2e/a11y/admin.spec.ts` pass, both with `PICTURES_DIR=.tmp/gate-pictures`; afterwards `nordic` has no network list
- `node autobuild/steps/tui02-checks.mjs pictures network network-warning network-refused audit-log audit-log-export audit-log-empty plan-roles-per-user` passes, and you looked at each stored picture
- `pnpm bundle:report` and `node autobuild/steps/tui02-checks.mjs shell 3` pass; the line `First load:` says the reading before and after the step, and what of each part came into it
- the change of `procedures/signin.ts` and of `procedures/audit.ts` is the one entry and its import, nothing else (`git diff` of both files)
- the report has `Browser seconds: network.spec.ts …` and `Browser seconds: audit-log.spec.ts …`, each on a line of its own, the seconds of the other three spec files, and, for each part, `Changed tests:`, `Deviations:` and `Review items:` as they are true now; the files `autobuild/reports/TUI02S13.md`, `S14.md` and `S15.md` do not exist
- `Verify: GitHub` stands alone on a line of the report (section 8)

## Out of scope

- what each of the three briefs puts out of scope; TUI02S13b to S13d, which close the first part of the track after this step; TUI02S11a and TUI02S12c, which come after that in a second pull request (the second proves all pages on the real router). So nothing here may lead to "Check access" or "Who can see this?": `node autobuild/steps/tui02-checks.mjs absent` passes.

## Working

**When a permission check refuses a command, stop and report it. Do not make the same change by another tool** (order 1256; builder and reviewer).
Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs, the patches. In `apps/admin` only the plan tab and its new test, in `packages/server/src` only the two entries. The shell's registry is in main: how a page gets its address and its entry stands in section 3 of the design file, and no route is written.
**Reviewer** (an agent that saw nothing of the building): the code was written ahead and read by nobody, so take the three parts one after another, each against its own brief, and only then what they share (`entries.test.ts`, `shell-of.ts`, `access.spec.ts`, the catalogs). Network: every refusal and the warning before a list applies; audit log: what the details and the export show to whom; staff: 0 holds and is not 200. The review report has a heading for each part with what was checked, "nothing found" included. Changed nothing, run only what a doubt needs; changed files, run the tests they touch and write `Verify: GitHub` (section 8, "For the reviewer").
