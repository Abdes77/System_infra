# Hand-over: track TIMPVG (Google Sheets and Google Contacts as import sources)

Branch `claude/final-build-timpvg`; push to no other. Spec `autobuild/SPEC.md`, plan `autobuild/plan.json`, briefs `autobuild/steps/`, state `autobuild/state.json`. Chain session: `session_01Mqro95Ett8VU4D2ZEMwCTN`.

## Where it stands

- Steps 01 to 07 and 05a (8 of 12): built, each reviewed by an agent that did not see the build, gate passed, pushed. S07 is 419019225, its review 3588b23be; nothing is unreviewed.
- S07 changed `connectors/call.ts` (another chain's file) by the chain's ruling: only the swap to `cleanData` and the option `numbers`, no catch. The chain has it read on a stronger model
  (`git diff 06cb95d67 3588b23be`). For its owner: TIMPVG-F1 to F3 in `autobuild/FINDINGS.md`. No figure of S07 comes from a green full run.
- Merged on 24 December: TIMPV1 8858454a1 (`f90d80f1b`), then main 42dad6d6b, which holds TIMPV1 (pull request 154). After it: typecheck, lint, check 0; 4,116 tests of
  connectors, intake, contract, config and i18n pass; K1 with `--gate` 0 leaks, 3,490 cases.

## Next, in order

1. TIMPVGS08 (Contacts source). Its one full `pnpm verify` also proves S05a, S06 and S07: its gate wants their test files and call.test.ts in it, passed.
2. TIMPVGS09 (harden; its review is owed on the stronger model), 10 (acceptance, live test file), 11 (documents).
3. Closing: archive to `autobuild/archive/TIMPVG/`, last checks, "ready" to the chain.

## Rulings not yet built (chain session)

- "intake.google_sheets and intake.google_contacts are granted to no workspace before TIMPVH is in main": in HUMAN_TODO `12.TIMPVG-1` and DECISIONS (S05a), and once more in the Deploy line of "ready".
- TIMPV1 is in main. Main is merged again only when the chain asks, between two steps.
- No sixth full run on the old machine: if the shared run is red again only in files outside the track that pass alone, report the figures (`uptime`, `free -m`, `df -h /`,
  databases, tenants, own processes); the place goes to a fresh session on this branch.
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
- To the chain at closing: "ready" with the list of the first instruction (KPI readings, not verified, screens owed, Deploy line).

- To the owner of `packages/server/src/connectors/types/google-calendar.ts` (told to the chain on 24 December): it has a `revokeUrl` and the same Google app, so removing a calendar connection
  ends the person's Sheets and Contacts connections too (from memory). S11 states it as a known limit unless it is repaired by then.

## Not verified

- Nothing was ever checked against Google: every fact is from the notes of part 40, the types of the npm packages or memory (list "Not confirmed" in the head of google.ts, report of S01).
- **No green full `pnpm verify` since S05** (1,698 s, 23 December). On S06's work four finished runs were red, only outside the track: 1,812 s (definer-temp-types, lock timeout; alone 6 of 6),
  2,676 s (kpi.test.ts hook, delegation, request-path), 3,235 s (ads-wire-tiktok answers.test.ts "createAdGroup", invalid-index), 3,678 s (kpi.test.ts, answers.test.ts). The others passed alone,
  kpi and request-path only after `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`. None counts as green. The run on S07's first build (24 December, main 42dad6d6b, 3,743 s): 89,429 passed, 2 failed:
  KINB9, outside the track, and our own timing test of google-sheets-cells.test.ts, repaired in S07 (shortest of five readings, limit unchanged).

## Traps

- Never edit a brief after its step was issued: the gate restores it and counts a failed attempt (it happened in S06).
- The gate issues the next step at once. To change the plan between two steps, before any agent has started: `git checkout -- autobuild/state.json`, edit, `node autobuild/ab.mjs replan`.
- The typecheck leaves test files out: each brief has a `tsc` line for them.
- A second attempt and every rescue build run on Opus at high; every review is on Opus at high by an agent that did not see the build.

## Commands

`pg_ctlcluster 16 main start`; `node tools/db/ensure.mjs`; `node autobuild/ab.mjs takeover`, then `node autobuild/ab.mjs next`; after an agent `node autobuild/ab.mjs gate --wait 540`.
Before a full run: drop erp_test, `pnpm db:setup`, `pnpm db:migrate` (after main is merged it rebuilds itself), nothing beside it.
