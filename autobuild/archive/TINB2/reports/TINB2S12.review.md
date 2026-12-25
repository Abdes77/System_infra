# TINB2S12 review

Scope: the step's own repairs (commit 5a202a54, `git diff f20b6272..5a202a54`), as the brief's
"For the reviewer" section asks. I formed these findings before reading the step's report.

No changes needed to code or tests. I made one bookkeeping edit, in `autobuild/FABLE_OWED.md`:
- The step's `TINB2S12` row gave "the step's commit (made by the orchestrator after this report)"
  where its commit hash belongs. I put in the hash, `5a202a54`.
- I added the `TINB2S12 review` row that the brief asks for.

## What I checked

- **F-34, `inbox/channels/store.ts` `releaseRoute`.** `createChannel` now gives back its route
  claim with `inbox_route_release_channel(tenant, kind, externalId, id)`. It does this both after a
  failed claim of the business account's route and after a failed write.
  - Correctness: `inbox_route_claim` (3600) inserts the route with the new channel's id. A claim
    for the same tenant but another channel raises `ROUTE_TAKEN`. So the create's own claim always
    names `id`, and the channel-bound release frees it.
  - The bug it fixes: a route that was released and claimed again for another channel in the
    meantime now stays (3610 deletes only where `channel_id` matches).
  - No channel-blind `inbox_route_release` call is left in `packages/server/src`.
  - The email path claims no route, so it is not affected.
  - The rating of low is honest: the fault needs a narrow race with the reconcile run, and it
    stays inside one tenant.
- **F-34 test, `packages/server/test/inbox/channels-release.test.ts`.** The test is real:
  - With the old channel-blind call put back, the first case fails (mutation run).
  - The second case proves that a plain failed write still frees the create's own claim.
  - The hook `channelStoreHooks.beforeWrite` already existed and is reset in `afterEach`.
  - The test's routes are released in `afterAll`.
- **F-35, `TINB2 attack 9`.** I checked each origin guard on its own:
  - Removing `session.origin === origin` from `isLive` (`inbox/widget/service.ts:294`) makes the
    case fail.
  - Removing the `isOriginAllowed` check from `authed` (line 316) makes the case fail.
  - The `finally` block puts the allowed origins back. The control read from the session's own
    site afterwards returns 200. So the refusals come from the origin checks, not from the session
    being revoked by the settings update.
  - The fingerprint baselines are taken per test, so changing A's channel settings does not upset
    later cases.
- **F-36, `TINB2 attack 7`.** Removing `if (!listed) return unproven();` from `proveAccount`
  (`store.ts:665`) makes the case fail. Under B's own business account the case now requires
  exactly `['inbox_account_unproven']`. The earlier assertions are all kept.
- **Earlier tests are not weakened.** The diff only adds assertions and cases. No frozen file
  changed: no `packages/*/test/contract/**` and no `docs/contracts/**` file is in the diff.
- **No duplicate of `main` (rule 15).** The repair reuses the existing
  `inbox_route_release_channel` and adds no migration.
- **Findings are honest.**
  - `docs/security/findings.json`, `findings.lock.json` and `docs/BUILD_REPORT.md` agree.
  - F-34 to F-36 do not clash with `main`'s F-29 to F-33 (checked with
    `git show origin/main:docs/security/findings.json`); the DECISIONS line records why.
  - Each `closedBy` file contains its id.
- **Licences.** No file was copied, so there is nothing for `THIRD_PARTY.md`.

## Commands run (after my edit)

- `pnpm verify`: exit 0, 799.6 s (under the 900 s limit). Vitest: 914 test files passed,
  18 skipped.
- `env -u INBOX_KPI pnpm test packages/server/test/isolation/inbox.test.ts packages/server/test/inbox`:
  42 files and 518 tests passed.
- `node tools/checks/findings.mjs --closed TINB2S12`, `--schema` and `--report`: all three ok.
- `pnpm kpi:k1 --gate`: exit 0, "K1: 0 leaks (1553 cases, 0 failed; …)".
- Mutation runs (attack 7, attack 9 and F-34, each with one guard reverted): each reverted guard
  made its case fail. I restored each source file from a copy afterwards; `git status` shows no
  source change.
