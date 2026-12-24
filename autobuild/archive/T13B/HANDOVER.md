# Hand-over of track T13B (24 December 2026)

Finished: 14 of 14 steps, pull request 185, branch `claude/final-build-t13b`. It holds main 3dc414200; the merge was
reviewed independently (`reports/merge-main.md`, `reports/merge-main.review.md`). It lands with chain A's bundle.

## For whoever merges it with other tracks

1. `packages/server/test/isolation/world.ts`: `fingerprint` is main's, whole. Git can join two faster versions without a
   conflict into one that returns before it reads the tenant tables; K1 is then green and proves nothing. After
   the merge compare the function with main's and run `pnpm kpi:k1:selftest` and `pnpm kpi:k1 --gate`. Ours in
   that file: `aiQuestion`, `proposalFixture`, `setMockFixtures` for both tenants before `buildTenant` (cleared in
   `finally`), `aiProposalId` and `aiSpareProposalId` in the ids and in the sentinels.
2. `checkWrite` (`packages/records/src/store/rights.ts`) repeats, without writing, what `create` and `update` in
   `write.ts` do. A track that adds a field type, a default, a lock or a refusal to the store must add it here too;
   git shows no conflict. `packages/records/test/check-write.test.ts` compares the two.
3. `checkButtonStart`, `startButton`, `startableButtons`, `namedButtons` (`packages/server/src/procedures/workflows.ts`): a
   new check of a button start belongs in them, not in the handler, or a confirmed proposal goes around it.
4. Both sides kept: `packages/config/src/features.ts` and `packages/api-contract/test/contract.test.ts` (`ai.actions`
   after `ai.history`), `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` (`ai.actions` off, in no
   plan), `packages/db/src/tenant-tables.ts` (`ai_proposals`: keep), `packages/server/test/isolation-inputs/types.ts`.
5. Numbers to add up again: `packages/db/test/tenant-tables.test.ts` (here 60 keep in all, 58 without the feed's two,
   56 restore, 2 counters, 3 transient, 3 guard), in the values and in the titles.
6. `tools/accept/suites.json`: the core list is exactly full, 12,600 of 12,600 s. `ai:actions` 46 s was paid for by
   `rehearse:split` 600 to 554 s. Two tracks that each took room must be added up again; no cap is raised, and
   a timeout stays at least 1.5 times its measured time.
7. `packages/server/test/ai/actions.test.ts` needs its import and `afterAll(removeSupportStaff)`.
8. `autobuild/kpi.json`, `docs/acceptance/suites.json`: main's entries, then run `ai:actions` again. In `docs/*.md` both
   sides, main first.

## Open

- `pnpm kpi:k1` takes 285 to 354 s here against 240 s, with 0 leaks; main alone 343 s on the same machine.
- `pnpm kpi:k4` lost 1 of 5,115 requests in one run and none in the next: TAB1-F4, repaired by the keeper.
- No live model was asked. The card is built by TUI16.
