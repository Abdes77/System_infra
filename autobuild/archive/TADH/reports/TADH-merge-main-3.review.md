# TADH: independent review of the third merge of `main` (`b57175db7`)

**Verdict: the merge is good. No changes needed.** Two remarks at the end, neither a fault of the merge.

Reviewed: `b57175db7` (track `113bcbbf6`, main `0f71ee659`, base `21abb65dc`), with `474942460` (readings only) on top. The reviewer had not seen the work.

## 1. Nothing lost, doubled or weakened

- By script over every path of the four trees: a file changed on one side only equals that side. 15 files changed on both sides; in 14 every line occurs exactly as often as both sides together ask for. The 15th, `autobuild/kpi.json`, holds main's readings, as the commit says; K1 and K2 were then replaced by this tree's own.
- `autobuild/FABLE_OWED.md` is main's file plus the track's own rows. The row `part 45 | design review` that the last merge brought back is gone.
- No conflict mark is left in `autobuild/` or `docs/`. No id is twice in `docs/security/findings.json`.
- Contract files: the track changes none under `packages/*/test/contract/` or `docs/contracts/`; they are main's.

## 2. Does what merged without a conflict fit?

- **K1's new configuration** (one process per worker, fresh modules per file): it takes 58 files, `advertising-transport.test.ts` among them. Run with it, that file passes 95 of 95 in 12 s, although it mocks nothing, loads the transport twice (`vi.resetModules`) and holds the manager lock; `fresh.ts` closes its servers and connections. `platform-api.test.ts` runs 58 cases on the track's `ads_*` functions. All count: 3,181 cases.
- **K1's self-test:** `docs/HOWTO.md` now asks for `pnpm kpi:k1:selftest --whole` when a file is added to the isolation suite. The track added one and no such run was recorded, so I ran it: exit 0. Green without a fault (3,181 cases), red for `policy` (1,710 failed), `membership` (533), `handoff` (6) and `workspace-host` (1). No file names a leak without being listed, so `FAULT_CASES` and `LEFT_OUT` need no line for the track.
- **`world.ts`:** A and B are now built at once and `fingerprint` uses prepared statements. It reads the same tables as before; the track's file uses only ids, `db` and `fingerprint`.
- **Lint for floating promises:** it covers the track's tests (lint is part of the `pnpm verify` already run). A search for `fc.assert`, `.rejects`, `.resolves` and `forEach(async` without `await` in the track's files found none.
- **`.dependency-cruiser.cjs`, `tools/checks`:** one rule per folder instead of one per pair, the same folders closed. The track adds no folder and no rule.
- **Guards new in main since `21abb65dc`:** the tax provider's start-up check (client, portal, worker) and the check of legal entities in the record store and the CSV import. The track writes no record and has no start-up path of its own, so it bypasses neither. main changed nothing in `routes/`, `connectors/`, `cron.ts`, `packages/egress`, `server-admin` or the migrations; of `packages/db/src` only `testing.ts`.
- **The gate:** main's Stripe Tax driver sends through the same gate and sets no `maxRequestBytes`, so it keeps the 262,144 byte limit.
- **`closedQueueEnv`** is for tests that start a worker. The track's one test that starts an app starts the admin API.

## 3. What I changed

Nothing. `git status` was clean before this file.

## 4. Commands

| Command | Exit code |
| --- | --- |
| `node tools/kpi/k1-selftest.mjs --whole` (17 min) | 0 |
| `vitest run --config=tools/kpi/k1.vitest.config.ts` on the isolation files `advertising-transport`, `platform-api`, `client-functions`, `definer-temp-types` | 0: 774 passed |
| `vitest run` on `k1-faults`, `floating-promises`, `importers`, `oauth-tiktok` | 0: 90 passed |
| `node tools/checks/pending.mjs --none` | 0 |

Typecheck, lint and check were not run again, as nothing was changed.

## 5. What stays open

1. `advertising-transport.test.ts` does not import `./faults.ts`, as most files of the suite do (`portal-domains.test.ts` does not either). In the self-test's `policy` run it therefore works on `erp_test` and stays green. Its cases test the transport, not the record tables or the session, so no proof is missing.
2. `autobuild/FABLE_OWED.md` has no row for this review (Opus at high). A reviewer may not edit that file.
3. K4, K6 and the browser suite were not repeated after this merge; `docs/BUILD_REPORT.md` says so.
