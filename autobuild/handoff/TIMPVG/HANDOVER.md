# Hand-over: track TIMPVG (Google Sheets and Google Contacts as import sources)

Branch `claude/final-build-timpvg`; push to no other. Spec `autobuild/SPEC.md`, plan `autobuild/plan.json`, briefs `autobuild/steps/`, state `autobuild/state.json`. Chain session: `session_01Mqro95Ett8VU4D2ZEMwCTN`.

## Where it stands

- Steps 01 to 09, 05a, 08a, 10a, 10b and 10c (14 of 16): built, each reviewed by an agent that did not see the build, gate passed, pushed. The last five: S08a 983fe7d7d / 6007dd8d2, S09 39a1f182c / 4f41d90f3, S10a 126806750 / eef7fe02c, S10b ff4cee3b2 / cf058e7f8, S10c da274de24 / a887c02a3.
- S07, S08a and S10a changed `connectors/call.ts` (another chain's file) by the chain's ruling; S10a was read again on the stronger model (`git show d2c0a59bc:autobuild/handoff/reviews/timpvg-fable-s10a.md`): S10c is the answer. For its owner: TIMPVG-F1 to F3 in `autobuild/FINDINGS.md`.
- Merged: main 72a6fb265 (749d49d43) before S10b, main fccd63fb6 (beab18bfc, 25 December) before S10; typecheck, lint, check 0 after it. K1 with --gate is owed on the merged tree.

## Next, in order

1. The chain has said yes to the line of `cleanOf`; the review of S10c added `cleanOutput` (names of declared outputs), which the chain reads on its own time. Nothing waits for it.
2. TIMPVGS10 (acceptance): its files exist, its first full run was red. The new run covers 10a, 10b and 10c. Before it prune, `vacuum analyze`, restart the database. Red ONLY by time in KINB9 (line 215) or T10B case 3, each green alone three times, or in intake/decide/speed.test.ts by its CPU figure, green alone five of five:
   it counts by the chain's rule, with exit 1 and the cases named in the pull request. Any other red does not. Then TIMPVGS11 (documents).
3. Closing: archive to `autobuild/archive/TIMPVG/`, last checks, "ready" to the chain.

## Rulings not yet built (chain session)

- "intake.google_sheets and intake.google_contacts are granted to no workspace before TIMPVH is in main": in HUMAN_TODO `12.TIMPVG-1` and DECISIONS (S05a), and once more in the Deploy line of "ready".
- TIMPV1 is in main. Main is merged again only when the chain asks, between two steps.
- "ready" goes to the chain with a Deploy line; then no merge and no push until it writes "at the head, merge main". No pull request by the track, no hosted migration, no key, no live call.
- Screens: TIMPVW builds them (order 79). S11 names the keys and `NOTICES.md`; no rows in `autobuild/UI_DEFERRED.md`.

## Rules for the merge

Between two steps; a real merge commit, no squash, no rebase. For each file that was in conflict read `git diff origin/main HEAD -- <file>` for lines removed from main's side; each is explained
in the merge note or put back. `fingerprint` in packages/server/test/isolation/world.ts is main's, whole. `pnpm kpi:k1` with `--gate`. The lint rule for promises nobody waits for holds for all code:
repair, never silence. A test named in docs/security/findings.json may not be gone or skipped. A new workflow or action is pinned to a commit id. Then typecheck, lint, check and the tests of changed packages.
TIMPV1's repair of TIMPVM-F1 in `runRead` (a page with only deleted ids is no empty page) is not undone. Test F-3731 in packages/server/test/connectors/registry.test.ts stays, word for word.

## Owed

- On the stronger-model list (`autobuild/FABLE_OWED.md`): the review of S09. A stronger reading of S04 and S05 was made on 5535d7696; S05a is its repair.
- To TIMPVH: the refusal of `import_*` from a workflow step (S05a's tripwire test turns round), `sources: ['import']` on every `import_*`, a pace over all workspaces (one Google project, one quota).
- To TIMPVW (the job that runs the reads): a read stopped by `too_large` in the middle is started again with the stopped read's `size`; with `pace.pageSize` it stops at the same page each time (review of S08).
- To the chain at closing: "ready" with the list of the first instruction (KPI readings, not verified, screens owed, Deploy line).

- To the owner of `packages/server/src/connectors/types/google-calendar.ts` (told to the chain on 24 December): it has a `revokeUrl` and the same Google app, so removing a calendar connection
  ends the person's Sheets and Contacts connections too (from memory). S11 states it as a known limit unless it is repaired by then.

## Not verified

- Nothing was ever checked against Google: every fact is from the notes of part 40, the types of the npm packages or memory (list "Not confirmed" in the head of google.ts, report of S01).
- Deploy line for "ready": no new variable of the server, no start-up check, no migration; two feature keys that start off; granted to no workspace before TIMPVH is in main. The two variables in `.env.example` are for the live test only.
- The last green full `pnpm verify` is S09's (24 December, main 42dad6d6b, 3,691 s: 89,622 passed), made BEFORE the two repairs of its review. S10's first run (4,234 s) was red in three timing tests outside the track:
  KINB9 line 215 and T10B case 3 (both green alone 3 of 3), intake/decide/speed.test.ts (alone red 2 of 3; pull request 210 repairs it).

## Traps

- Never edit a brief after its step was issued: the gate restores it and counts a failed attempt (it happened in S06).
- The gate issues the next step at once. To change the plan between two steps, before any agent has started: `git checkout -- autobuild/state.json`, edit, `node autobuild/ab.mjs replan`.
- The typecheck leaves test files out: each brief has a `tsc` line for them.
- A second attempt and every rescue build run on Opus at high; every review is on Opus at high by an agent that did not see the build.

## Commands

`pg_ctlcluster 16 main start`; `node tools/db/ensure.mjs`; `node autobuild/ab.mjs takeover`, then `node autobuild/ab.mjs next`; after an agent `node autobuild/ab.mjs gate --wait 540`.
Before a full run: drop erp_test, `pnpm db:setup`, `pnpm db:migrate` (after main is merged it rebuilds itself), nothing beside it.
