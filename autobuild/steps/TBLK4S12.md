# TBLK4S12 · Everything together

## Outcome

The pieces work as one, together with what main and the sister tracks brought meanwhile, and the document of the architecture says what is there.

## Read

- autobuild/SPEC.md; the reports of this track (Deviations, `Shell:`, `Requests:`); `git diff --stat "$(git merge-base origin/main HEAD)" -- . ':!autobuild'`
- docs/ARCHITECTURE.md section "Blocks first: the check and the names (track TBLK1)"

## Owns

- any file of this track, to repair a seam; docs/ARCHITECTURE.md (new section `## Settings as a block, and pages that ship with the app (track TBLK4)`); docs/DECISIONS.md

## Do not change

- docs/contracts/**, packages/*/test/contract/**; e2e/plan-and-settings.spec.ts; autobuild/steps/tblk4*. Merging main is the track session's; it has done it before this step when it was due.

## What to do

- **One of each.** Does this tree have packages/runtime/src/data/modules.ts (TBLK2)? Then `modules` is made once: `settings` and `settingsHref` are ours over its `view`, `useRows`, `useOne`; the catalogue is loaded by one loader; the cases of both tracks in cost.test.tsx pass. Is `runOperation` there (TBLK3)? Then `ours` is one member, set in `StandardPage` alone, read by `run`; the rule for `blocks.general` in config-edit-rules.ts is one rule over blocks and actions. If neither is there, say under `For the chain session:` what the later merge has to join, by file and name.
- **The whole diff, read as one:** two helpers for one thing, names that differ, a text written twice, a leftover of form.tsx, a comment that no longer holds, a test weakened.
- **The page before and after:** open `/settings/modules/shell` of the gallery at desktop and phone width, light and dark, and compare with the pictures `e2e/pictures/tui08.shots.ts` draws (`pnpm test:pictures tui08`); say what differs.
- Is the shipped file still small, the catalogue out of the first load, one request per page?

## Done when

- docs/ARCHITECTURE.md has the section, once, with exact names: the two ways a module keeps settings, the seam, the block, a page's way from file to screen, who decides what is seen, what is still missing and which track brings it
- the report has `Plan changes needed:`, `For the chain session:` (what TBLK2, TBLK3, TBLK5, TBLK7 to TBLK12 and the running TUI tracks must know), `Pictures:` and `Shell:` (`bash autobuild/steps/tblk4.sh shell`)
- `pnpm test:e2e e2e/blocks-settings.spec.ts` passes; `pnpm test:a11y` is run by the gate, not by you as well
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` exit 0, and no frozen file differs from main by this track's hand
- the gate's commands exit 0; a whole run follows the review. The review on Fable (TBLK4S12b) reads the code as you leave it

## Commands

While you build, run this step's own tests: `pnpm test <files>` (add `VITEST_MAX_WORKERS=2` beside anything else). `pg_ctlcluster 16 main start` first if PostgreSQL is down. Give long calls `timeout: 600000`; what takes over nine minutes: `bash autobuild/steps/tblk4.sh run <name> '<command>'`, the same call again while it answers 3.
Last, when every file is final: this step's tests once more, then `bash autobuild/steps/tblk4.sh static` (typecheck, lint, check). After the review one whole run covers every test of the repository, on GitHub or here, and the step does not end before it is green; a red one costs an hour, so `grep -rl` who imports or lists what you changed and run those first. **You do not run `pnpm verify`.**
Never together: two commands of the browser stack (`test:e2e`, `test:a11y`: ports and database), two that write `apps/client/dist` (`tblk4.sh shell`, `bundle:report`, `kpi:k6`). Never raise a limit, never skip, loosen or narrow a test or a check.
In the report a line named above (`Shell:` and the like) starts at the first column, without markup; also `Rule 14:` (what existing code was used or searched) and `NOT FROM BLOCKS:` (or none).
The repository is public: a fault you find in code `main` already has, in permissions, sign-in, isolation or money, gets only number, area and severity in a file; the way to it goes into your last message as `PRIVATE FINDING`.

## For the reviewer

You did not see the work. Read the whole diff of the track once: is something of the spec claimed and missing, a test weakened, a text or a request changed for people using the app? Follow the new section of the architecture with the code beside it.
You never run the whole verify and never wait for one. If you are called because a whole run of this code was red (`.tmp/tblk4/whole.log`, or the jobs the track session names): repair its cause, prove it with the test that failed, and add it to the review report. If you changed a file: this step's tests, then `bash autobuild/steps/tblk4.sh static` until it passes.

## Out of scope

- Merging main; measuring (S13); HOWTO, BLOCKS, RUNBOOK (S14).

## Agreed with the chain session on 31 December 2026

- In `packages/server/src/config-edit-rules.ts` both rules stay at the join: ours for `blocks.general`, TBLK3's for `runOperation`.
- TBLK2 gives the runtime its `modules`. Join it only once it is in main; never merge or copy from its branch.
