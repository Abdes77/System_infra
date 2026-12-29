# Hand-over of track TUI18 (channels, AI replies, knowledge base, website chat; part 59, chain F)

Written 25 December 2026, 20:50 UTC, on `claude/final-build-tui18-f`, for someone who knows nothing of it. The weekly limit of the account stopped the work; it opens again
on Thursday 31 December 2026, 13:00 UTC. Rules: `autobuild/CHAIN_F.md` (on `claude/compassionate-lovelace-r7jxjf`), then `autobuild/CHAIN_C.md` (its differences 2, 5, 7, 8, 9),
then `autobuild/CHAIN.md`, "A track session, step by step". Plan `autobuild/plan.json`, briefs `autobuild/steps/`, spec `autobuild/SPEC.md`.

## 29 December 2026, 13:40 UTC: chain A goes on (wins over what is below)

- The run is on `claude/final-build-tui18-f-a`, taken over and resumed. Main 5067f0a71 is merged (d594e51bc), reviewed and accepted: `autobuild/reviews/TUI18-merge-main-3.md` and `.review.md`.
- S23 is issued; its work is uncommitted in the container and was taken out of the branch by 4a58651cf. To have it back in a new container: `git checkout 42c6f9145 -- apps packages tools docs/DECISIONS.md autobuild/FINDINGS.md autobuild/FABLE_OWED.md && git reset -q` (only right after 4a58651cf), then the builder of `node autobuild/ab.mjs next`. Its narrow checks were run again on the merged code; the full `pnpm verify` was running at 13:37.
- After S23's gate and before S24: the two SHOULD of the merge's review (one builder, one review of its commits).
- The step's recorded base is older than the merge: the reviewer reads the step's own commit, not the range.

## Where it stands

- 24 of 27 steps are closed (S01 to S22, S12A, S18A): built, reviewed, gated, pushed (`git log --oneline --grep '^TUI18S'`).
- **S23 (hardening) is built but not closed**: commit 7fcffd94c1 "WIP, not reviewed" holds it; one full `pnpm verify`, its report and its review are owed; `autobuild/handoff/TUI18/S23_PROGRESS.md` says what is done and what is not. The run is paused.
- Main is merged twice: f91b68c12 and 4cdcc8344 (with the new shell of TUI01). Both merges are independently reviewed and accepted: `autobuild/reviews/TUI18-merge-main*.md`.
  The three pages are entered in the shell menu. No migration, procedure or variable is new in this track.
- Then: S23's end and review (Opus, not Fable: orders 871, 874, 877), S24 acceptance, S25 documents, the close.

## Going on

1. New container: `git fetch --unshallow`, `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`. In a new session: `node autobuild/ab.mjs takeover`.
2. Make S23's work uncommitted again, as the gate expects it, without rewriting pushed history (`<wip>` is 7fcffd94c1):
   `git revert --no-edit <wip>`, then `git cherry-pick -n <wip>`, then `git reset -q`.
3. `node autobuild/ab.mjs resume`, `node autobuild/ab.mjs next`: the printed builder; tell it also to read `autobuild/handoff/TUI18/S23_PROGRESS.md` first. Then
   `node autobuild/ab.mjs gate --wait 540`, the review, S24, S25 (`autobuild/ORCHESTRATOR.md`).
4. The close: `CHAIN_F.md` difference 10 and `CHAIN.md` step 6: archive to `autobuild/archive/TUI18/`, delete `autobuild/specs/TUI18/` and `autobuild/handoff/TUI18/`, merge main once,
   verify, e2e, KPIs, the pull request, "ready" to the chain session.

## To know

- `pnpm verify` took 4,165 s here after the second merge, exit 0, with nothing beside it; the step gates do not run it.
- First load: main 4cdcc8344 alone 345.52 kB, this track 346.10 kB, allowed main plus 1 kB (346.52 in S24). Chat script 14,802 of 15,360 bytes after S22. Browser time of our three files 31.4 of 40 s.
- Floors of main: `test:e2e` 217, `test:a11y` 34. K1 on this branch: 4,238 cases, 0 leaks. A K suite that only misses its time: see S24.
- vitest in `packages/server`, `packages/db`, `packages/permissions` or `tools` migrates the shared test databases: never from a second worktree while tests run in the first.
- Open, by number: the list of `autobuild/specs/TUI18/S23_LIST.md` (suspicions until a test shows them) and the lines of TUI18 in `autobuild/FINDINGS.md`.
- Open, not in a step: no screen sets a fact's audience or `ai.sends` (API only); the phone "Save" bar of `/settings/scheduling` (TUI17) may lie under the bottom bar (not tried);
  after a lost answer, "Add" pressed again can make a second website chat or test channel, or a second fact when its title was edited.

## For the ready report, beside the step reports

- `Deploy:` the changes of `apps/client/vercel.json` word for word (S19, and S23 if it changed them); the storage bucket's CORS rule must allow `PUT` from any origin
  (`docs/HUMAN_TODO.md` 2.11): a visitor's file goes from the customer's website.
- Not verified: Meta itself (no account), a real bucket (412, signed headers, CORS), the hosting rewrite and headers, a real phone, a real screen reader.
- UI_DEFERRED row TKNW2S10 "Tenant, the playbook of its segment by section" is not in this plan: a step of its own later.
- One red warm start (K6) in S22, cause unknown; green in every run since.
