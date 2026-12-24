# Hand-over: track TIMPVG (Google Sheets and Google Contacts as import sources)

Branch `claude/final-build-timpvg`; push to no other. Spec `autobuild/SPEC.md`, plan `autobuild/plan.json`, briefs `autobuild/steps/`, state `autobuild/state.json`. Chain session: `session_01Mqro95Ett8VU4D2ZEMwCTN`.

## Where it stands

- Steps 01 to 08 and 05a (9 of 13): built, each reviewed by an agent that did not see the build, gate passed, pushed. S07 is 419019225, its review 3588b23be; S08 is e112fbc03, its review 6fa03c817; nothing is unreviewed.
- S07 changed `connectors/call.ts` (another chain's file) by the chain's ruling: only the swap to `cleanData` and the option `numbers`, no catch. The chain has it read on a stronger model
  (`git diff 06cb95d67 3588b23be`). For its owner: TIMPVG-F1 to F3 in `autobuild/FINDINGS.md`. No figure of S07 comes from a green full run.
- Merged on 24 December: TIMPV1 8858454a1 (`f90d80f1b`), then main 42dad6d6b, which holds TIMPV1 (pull request 154). After it: typecheck, lint, check 0; 4,116 tests of
  connectors, intake, contract, config and i18n pass; K1 with `--gate` 0 leaks, 3,490 cases.

## Next, in order

1. TIMPVGS08a: two low repairs of `cleanData`, ordered by the chain after the stronger reading of call.ts (verdict: safe to land). The chain gets the reviewed commit.
2. TIMPVGS09 (harden; review owed on the stronger model): its one full `pnpm verify` proves S05a to S08a too. Before it: prune erp_test (`prune-test-tenants.mjs --all`), `vacuum analyze`, figures before
   and after, KINB9 alone with its p95, all to the chain. If KINB9 alone is red again: to the chain with the figures, change nothing. Then 10 and 11.
3. Closing: archive to `autobuild/archive/TIMPVG/`, last checks, "ready" to the chain.

## Rulings not yet built (chain session)

- "intake.google_sheets and intake.google_contacts are granted to no workspace before TIMPVH is in main": in HUMAN_TODO `12.TIMPVG-1` and DECISIONS (S05a), and once more in the Deploy line of "ready".
- TIMPV1 is in main. Main is merged again only when the chain asks, between two steps.
- "ready" goes to the chain with a Deploy line; then no merge and no push until it writes "at the head, merge main". No pull request by the track, no hosted migration, no key, no live call.
- Screens owed go into the report of S11 (`## Screens owed`), no rows in `autobuild/UI_DEFERRED.md`.

## Rules for the merge

Between two steps; a real merge commit, no squash, no rebase. For each file that was in conflict read `git diff origin/main HEAD -- <file>` for lines removed from main's side; each is explained
in the merge note or put back. `fingerprint` in packages/server/test/isolation/world.ts is main's, whole. `pnpm kpi:k1` with `--gate`. The lint rule for promises nobody waits for holds for all code:
repair, never silence. A test named in docs/security/findings.json may not be gone or skipped. A new workflow or action is pinned to a commit id. Then typecheck, lint, check and the tests of changed packages.
TIMPV1's repair of TIMPVM-F1 in `runRead` (a page with only deleted ids is no empty page) is not undone. Test F-3731 in packages/server/test/connectors/registry.test.ts stays, word for word.

## Owed

- To the stronger-model list (`autobuild/FABLE_OWED.md`): the review of S09, with its commits. A stronger reading of S04 and S05 was made on 5535d7696; S05a is its repair.
- To TIMPVH: the refusal of `import_*` from a workflow step (S05a's tripwire test turns round), `sources: ['import']` on every `import_*`, a pace over all workspaces (one Google project, one quota).
- To TIMPVW (the job that runs the reads): a read stopped by `too_large` in the middle is started again with the stopped read's `size`; with `pace.pageSize` it stops at the same page each time (review of S08).
- To the chain at closing: "ready" with the list of the first instruction (KPI readings, not verified, screens owed, Deploy line).

- To the owner of `packages/server/src/connectors/types/google-calendar.ts` (told to the chain on 24 December): it has a `revokeUrl` and the same Google app, so removing a calendar connection
  ends the person's Sheets and Contacts connections too (from memory). S11 states it as a known limit unless it is repaired by then.

## Not verified

- Nothing was ever checked against Google: every fact is from the notes of part 40, the types of the npm packages or memory (list "Not confirmed" in the head of google.ts, report of S01).
- **No green full `pnpm verify` since S05** (1,698 s, 23 December). Six finished runs since were red. The last (S08's first build, 24 December, main 42dad6d6b, 3,640 s): 89,510 passed, 1 failed, KINB9 of
  inbox/ai/kpi.test.ts (8,277 ms against 8,000; alone 3 of 3); every test file of this track passed in it. The chain counts it by the rule for a known chance-red test; it is never called green. The one before (S07): KINB9 and a timing test of ours, repaired since. The four of S06 are in its report.

## Traps

- Never edit a brief after its step was issued: the gate restores it and counts a failed attempt (it happened in S06).
- The gate issues the next step at once. To change the plan between two steps, before any agent has started: `git checkout -- autobuild/state.json`, edit, `node autobuild/ab.mjs replan`.
- The typecheck leaves test files out: each brief has a `tsc` line for them.
- A second attempt and every rescue build run on Opus at high; every review is on Opus at high by an agent that did not see the build.

## Commands

`pg_ctlcluster 16 main start`; `node tools/db/ensure.mjs`; `node autobuild/ab.mjs takeover`, then `node autobuild/ab.mjs next`; after an agent `node autobuild/ab.mjs gate --wait 540`.
Before a full run: drop erp_test, `pnpm db:setup`, `pnpm db:migrate` (after main is merged it rebuilds itself), nothing beside it.
