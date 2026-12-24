# TUI10: hand-over, renewed after each step (chain A may pause at any time)

Branch `claude/final-build-tui10`, all work pushed. Chain A runs on for the time being and stops when its chain session
writes "pause" (board order 66: 80 % of the week).

## Where it stands

- **PAUSED on 24 December, 10:35 UTC**, until the chain session wakes it (29 December). Done and reviewed: TUI10S01 to
  TUI10S06, 6 of 21.
- **Next: TUI10S06a (board order 306), attempt 1, interrupted after a few minutes.** Its builder was stopped before it wrote
  a report; nothing of it was verified or reviewed, and it may be half done. The work is in the working tree of the old
  container and, the same, in `autobuild/handoff/TUI10S06a.wip.patch` (11 files, no `autobuild/` file).
- To go on with it: if `git status` shows no changed files under `packages/`, run
  `git apply autobuild/handoff/TUI10S06a.wip.patch`. Delete the patch file, `resume`, `next`, and start the builder: no agent
  runs, whatever the note "already issued" says. It reads the tree and finishes the step from its brief.
- After it: its review (Fable at high, ceiling in the SPEC's last section), then TUI10S07.
- Main is not merged since the start (84d043c3e); merge it between steps only.

## To go on

1. A new container: `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`.
2. The same session: `node autobuild/ab.mjs resume`, then `start`, and its check-in on again. Another session of chain A:
   `node autobuild/ab.mjs takeover`. Another chain: only when the board says so, on a copy of the branch.
3. Read `autobuild/SPEC.md`, "For the track session only": which agents may run on Fable, and what to do instead.

## Traps

- **Never edit `autobuild/SPEC.md`, `plan.json` or a brief while a step is issued.** The gate restores the file and counts a
  failed attempt (it cost S03 one). A passing gate issues the next step at once. To change the plan: `pause` before the review gate, gate, edit, `replan`, `resume`.
- Full verify takes 32 to 38 minutes here. Reds so far were all in files the steps do not touch, and green alone and in the
  next full run: `db/test/registry/sealed-path.test.ts` (run crossed midnight UTC), `tools/db/prune-test-tenants.test.ts`,
  `db/test/migrate/invalid-index.test.ts`, `api-contract-admin/test/contract.test.ts` (time limits). If the prune test is slow:
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` (local databases only).
- `pnpm test:e2e` is near its 2,400 s limit; the full run closes only with chain A's split of the suite in main.

## Open notes

The notes of the reviews of S02 to S06 are in the briefs of S06a, S07, S08, S10 to S15 and S18 since 24 December.

## Other tracks

- TUI09 (chain D) was told of `print.button` in order 175. S06 has since moved its press logic to a shared `usePrintJob`.
- TUI01 answered the wish of order 134 in order 151; read it before S08 (My files).
- For the chain session, outside this track: the blocks `list` and `form` show "cannot be shown" when every column is hidden.
- An empty file `/x` stands at the root of this container, made by a mistyped command; it is outside the repository.
