REVIEW: PASS

# T05: independent review of the third merge of main

Reviewed: merge commit `e2a05895` (`git show --remerge-diff e2a05895`), the KPI commit `2a45eca2`, and the
three `- T05 third merge of main:` lines at the end of `docs/DECISIONS.md`. I took no part in the work.
No changes needed.

Frozen files changed by the merge (full paths):
- `docs/contracts/tenancy.md` (manifest entry in `tools/contract-frozen.json`, now `cb8f7cda…`)

## 1. `docs/contracts/tenancy.md`: §6.4 to §6.7

- Hashes: merge base `b1021351` holds `c87a38a0…`; T05 side `a4be9084` holds `dd9eb88e…`; main `a4b11da4`
  holds `1ccc94d9…`; the merge holds `cb8f7cda…`.
- `git diff a4be9084 e2a05895 -- docs/contracts/tenancy.md` is exactly main's three additions to the
  base (`git diff b1021351 a4b11da4`): the portal clause, now numbered **6.7**, new §7.4 and the
  three §9 helpers. The §6.7 text is character for character main's §6.4 text; only the number moved.
  §7.4 and §9 are main's text unchanged. Nothing of T05's side was lost: §6.3 is T05's wording (main
  never changed §6.3 against the base, so taking T05's side of that conflict hunk is the right
  three-way result), §6.4 to §6.6 are T05's.
- Section 6 now runs 6.1 to 6.7 with no gap and no duplicate; section 7 runs 7.1 to 7.4.
- References: every citation of the portal clause in live code, tests and docs cites §6.7:
  `docs/THREAT_MODEL.md` line 361, `packages/server/src/portal/rpc.ts` line 9,
  `packages/server/test/portal/containment.test.ts` line 2,
  `packages/server/test/isolation/portal.test.ts` lines 1 and 586 (test title). The remaining
  `tenancy … §6.4` citations (`packages/server/src/auth/signin-hooks.ts`, `signin-session.ts`,
  `instance.ts`, `packages/server/test/auth/signin-session.test.ts`,
  `signin-existing-sessions.test.ts`) are T05's own and mean the session lifetime clause, which is
  §6.4. No reference to the portal clause as §6.4 remains outside history. Not changed, on purpose:
  the T20A record lines of `docs/DECISIONS.md` (`5ea76eec…`, `6627df4f…`) and
  `autobuild/reports/T20AM5.review.md` describe the file as it was at their hash; the third-merge line
  records the renumbering.
- The renamed test title (`a portal user is never a member (tenancy §6.7)`) is not in
  `tools/test/count-baseline.json` (that baseline predates T20A), so nothing keyed on it breaks.

Observation, no change possible here (`autobuild/specs/**` is never edited by a step): the specs of
later tracks name clause numbers that are now taken: T12E "new §6.7" (`autobuild/specs/T12E/SPEC.md`
lines 139 and 187), T09A and TS7E "new §6.4", T19C "new §6.5". `docs/design/part-20.md` section 6
already says a new clause "takes the next free number of its section when the step runs", so those
tracks take §6.8 and on; their builders should be told when they merge.

## 2. Record lines and manifest

- `docs/HOWTO.md` "How to change a frozen contract", item 3: a hash can be a merge parent once.
  `c87a38a0…` was already a parent of main's T20A merge line (`1ccc94d9…` = merge of `82798dd0…` and
  `c87a38a0…`), so T05's second merge line (`dd9eb88e…` = merge of `27ae694c…` and `c87a38a0…`)
  could not stay a merge line. It is now a change line with clause (§1.3, §6.1, §6.3 to §6.6, §7),
  reason and review (`autobuild/reports/T05S06.review.md`, found in
  `autobuild/archive/T05/reports/`), the same repair T19A and T20A made before. The file's change
  against main is still only T05's reviewed sentences.
- The new line `cb8f7cda…` = merge of `dd9eb88e…` and `1ccc94d9…` matches a real git merge
  (`e2a05895`) whose parents hold those two recorded hashes. Its one non-union edit (the renumbering
  6.4 to 6.7) is covered by this review.
- `tools/contract-frozen.json` holds `cb8f7cda…`, the sha256 of the committed file.
- `git fetch --deepen=2000 origin`, then `node tools/checks/frozen.mjs --reviewed`:
  `frozen ok: 52 frozen files match the manifest and are reviewed` (exit 0);
  `node tools/checks/frozen.mjs`: `frozen ok: 52 frozen files match the manifest` (exit 0).
- The three new DECISIONS lines are at the end of the file; the converted line stays in place, as
  item 3 requires.

## 3. Unions of the other conflicts

- `apps/client/server/index.ts`: both imports kept; `start()` still runs `assertSafeDbRole`,
  `assertEgressConfig` and T05's `assertSigninConfig` before serving, and main's
  `shutdown` from `@erp/server/shutdown` (re-exported as before). Nothing dropped.
- `packages/server/src/emails/index.ts`: the type export list has both main's `PortalCode…`,
  `PortalInvitation…` and T05's `SecurityNotice…`; imports and message functions of both present.
- `packages/db/test/tenant-tables.test.ts`: 36 `keep` in all, 34 without T06A's two; the base had 31
  and 29, T05 adds `signin_policy`, T20A its four portal tables: 29 + 1 + 4 = 34, correct. The
  `signin_policy` `keep` assertion stays, next to main's. `restore` still 48.
- Test plans (`packages/server/src/testing.ts`, `packages/server/test/billing/support.ts`): both
  exclude `signin.*`, `changes.feed` and `portal`; nothing else changed.
- `packages/server/test/billing-stage/matrix.test.ts`: the read list is main's (with
  `portalSettings.get`, `portalUsers.list`) plus T05's `signin.policyGet`, `signin.account`,
  `signin.devices`; no name removed.
- `packages/api-contract/test/contract.test.ts`: only the title merged (signin keys after
  `tenant_restore`, portal key last); the assertions are unchanged.
- Auto-merged files touched on both sides checked: `packages/server/src/app.ts` (main moved the
  common stages into `middleware/common.ts`; T05's `m.mount(app, { auth: deps.auth })` for host
  routes is intact), `packages/server/src/middleware/rpc.ts` (T05's `signinSwitchedOff` checks on the
  platform address and the workspace host intact, before the stage and feature checks),
  `packages/config/src/features.ts`, `packages/db/src/tenant-tables.ts`,
  `packages/db/test/client-role.extras.json`, `packages/server/test/email/union.test.ts`,
  `tools/accept/suites.json` (74 at the base, +4 T05 `signin:*`, +2 main `portal:*`, 80 merged).
- No sign-in or isolation behaviour changed by the resolution, no check loosened.

## KPI commit `2a45eca2`

K1 detail matches my run (2182 cases, 89 tables, 199 procedures). K4: the first run's one failed
request (a 502 while build A closed its connection) is logged in `docs/KPI_LOG.md` as "target
missed", the re-run (0 failed of 5116) as "target met"; nothing was hidden.

## Commands and results

- `pg_ctlcluster 16 main start`; `pnpm db:setup`: ok.
- `pnpm test packages/server/test/portal packages/server/test/isolation/portal.test.ts packages/db/test/tenant-tables.test.ts packages/api-contract/test/contract.test.ts packages/server/test/billing-stage/matrix.test.ts packages/server/test/email/union.test.ts`:
  13 files, 216 tests passed.
- `pnpm test packages/server/test/auth`: 35 files, 394 tests passed.
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (2182 cases, 0 failed; tenant tables covered 89 of 89; tenant procedures covered 199 of 199; tenant jobs covered 44 of 44)`.
- `node tools/checks/frozen.mjs --reviewed`: ok (see 2).
- `pnpm verify` not run (run on this commit by the merge, as instructed).
