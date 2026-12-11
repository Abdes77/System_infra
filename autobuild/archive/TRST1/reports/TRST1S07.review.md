# TRST1S07 review

Reviewed: `git diff b911bd7..bda93cf`, which covers `auth/tenant-restore.ts`, `restore/access.ts`, the wiring in `count.ts`, `engine.ts`, `swap.ts` and `replay.ts`, `test/restore/auth.test.ts` and the TRST1S07 lines in `docs/DECISIONS.md`. I read these against the brief and design sections 2.7, 2.10, 3.3 and 5.

## Problems found

1. **Correctness, serious: the dry run's `no_owner_after` could block a restore that `start` allows.** The check phase made its plan from the run's options, and a dry run has none yet, because `restoreRemovedAccess` is only chosen at `tenantRestore.start`. So the preview refused whenever the default plan left no owner. One case: the owner is removed or demoted after `at` and a new owner is added after `at`, which is a takeover, the very situation a restore exists to undo. Here the preview always ended `failed no_owner_after`. `start` needs a finished preview, so the tenant could never be restored, even though a start with `restoreRemovedAccess: true` would have given the owner back.
   - **Fix** (`restore/access.ts`): `accessPlan(ctx, restoreRemovedAccess?)` now accepts an optional override of the option. In a dry run, `noOwnerAfter` checks the plan with `restoreRemovedAccess`, so it refuses only when no start can leave an owner. A real run still checks with its own options in its check phase and refuses before its swap. Excluded (erased) users and deleted accounts are still never counted as owners, because the plan never re-adds or raises them.
   - **Decision:** recorded as a new `- TRST1S07 (review): ...` line at the end of `docs/DECISIONS.md`.
   - **Tests** (`auth.test.ts`): I corrected the G case, which asserted the wrong behaviour (the preview of G refused). It now proves three things:
     - the preview passes;
     - a real run without `restoreRemovedAccess` is refused `no_owner_after` and leaves every sign-in row of G as it was (`xmin`, `md5`);
     - a real run from the same preview with `restoreRemovedAccess` ends `done`, with the old owner back as `owner` and the new one removed.

     I added tenant H, where ownership moved the same way and the old owner is named by the excluded-users provider. Even its preview refuses `no_owner_after` and changes nothing. The old G assertion fails against the fixed code, and the new G case fails against the old code. Still one capture; the file takes about 13 s.

## Checked, no change needed

- **Narrowing only:**
  - Added members are removed by member id and bound to A.
  - Lowering applies to everyone.
  - Raising and re-adding happen only with `restoreRemovedAccess`.
  - Excluded users are never re-added or raised. Their ids are matched in lower case; the test uses an upper-case id.
  - Deleted accounts are never re-added: checked when the plan is made and again inside the insert (`exists auth."user"`). The unique key (organization_id, user_id) plus `not exists` prevent duplicates.
- **Every write is bound to A:**
  - `delete`/`update`/`insert` on `auth.member` name `organization_id = A`.
  - Invitations: `organization_id = A` and `created_at > at`.
  - Sessions: `tenant_id = A or active_organization_id = A`.
  - `organization`, `subscription`, `user`, `account` and `verification` are never written.
  - The test proves that every row naming B, plus X's user and account rows, keep their `xmin` and `md5`.
- **Repeatability:**
  - The plan is saved in `phase_cursor` before it is applied.
  - The role update is guarded by the role the plan saw.
  - A failure in `auth` is not failable, because `auth` is outside `BEFORE_SWAP`/`SWAP_STATES`, so the run stays in `auth` and is resumed. The test covers both.
- **Cancel:** `auth` is not cancellable, since it is not in `BEFORE_SWAP`.
- **Budget:** the engine keeps going past its time budget only while the run is in `auth`. That phase never answers `again`, so it cannot loop.
- **Tests:** the tests are honest; nothing in them is mocked away. Every rule in the brief has its own case.
- **Scope:** no frozen contract file, migration or earlier test file was changed (`guards.test.ts`, `swap.test.ts`, `dry-run.test.ts` and `support.ts` are as they were). Nothing was copied, so no `THIRD_PARTY.md` row is needed.
- **Minor deviation, left as is:** the new `auth` row helpers live in `auth.test.ts`, not in a new file as the brief asks. This is not a correctness problem.
- **Remaining edge, not fixed (design level):** the real run's `auth` phase plans again after the swap. If ownership changes between the check phase and `auth`, the narrowing can still leave no owner. After the swap the run cannot refuse, and keeping such an owner would mean keeping access added after `at`. This is left to the design.

## Commands run after the fix

| Command | Result |
| --- | --- |
| `pnpm test packages/server-admin/test/restore/auth.test.ts` | 20 passed, 12.8 s |
| `pnpm test packages/server-admin/test/restore` | 7 files, 97 tests passed, 25.5 s |
| `pnpm test:split packages/server-admin/test/restore/auth.test.ts` | 20 passed |
| `pnpm check:auth-imports` | ok |
| `erp_rstcap_%` / `erp_rstrun_%` databases left | none |
| `pnpm verify` | exit 0, `verify: ok`, total 777 s |

## Frozen contract files changed by the step

None.
