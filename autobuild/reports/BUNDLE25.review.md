# Bundle 25 (keeper 64 and 66), independent reading of the joined code

Head 530e5ec07c, base a068347301. Read only, no test or SQL was run by the reader. **Verdict: may merge.**

- **Medium, test only (older than this change):** `packages/db/test/platform/ended-cost.test.ts`, scenario `release`: the seed gives each insert its own `now()`, so the hold does not stand and the scenario repeats `usual`; the cost with holds that stand is not measured. Repair: seed in one transaction, correct the expected counts.
- **Low:** the comment in migration 6003, line 8, is not true for `erp_admin` (staff role; no leak). `schema/platform.ts` names the new columns on `siteDomains` only. `domain-release.ts` swallows every error of `looked`, not only "row gone" (nothing blocks: the lease makes the next run skip the name).
- **6004 against 5991:** same workspaces, same states, same order and locks; no migration between them redefines the function.
- **The lease:** database time on both sides, one process wins, a dead process blocks for five minutes at most, rights to `erp_client` only. Its limits are in `docs/DECISIONS.md`.
- **Tests:** no test lost; the limit of 1.5 now holds per workspace, which `docs/DECISIONS.md` says openly.
- **Not checked:** test results (GitHub's run), the page figures, real query plans, how the provider treats abandoned requests.

After the reading two test files changed (05ee846cf4): the comparison of the two sweeps writes in short transactions, a thousand workspaces in each, and proves that holds stand. The finding on `release` is open as F-KEEPER66-2. TUI02's closing documents (e0ff56b3af, no code) were joined.
