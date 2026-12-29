# TS7AS09 review

No changes needed.

## What was checked

- **Brief and diff.** I read the full diff (12d2c953..946ab027) against `autobuild/steps/TS7AS09.md` and design
  2.7/2.9. I also read the code around it: `fenceDatabase`, `openApplicationRoles`, `endApplicationBackends`,
  stage `fence` and stage `open` in `tools/standby/switch.mjs`; `guardDecision`, `initPair` and `markPrimary`
  in `setup.mjs`; `assertSameDatabase` (sync.mjs); `requireSource` (config.mjs); `connectDb` (roles.mjs);
  and `waitFor` (pg-local.mjs).
- **A cleaned old primary cannot serve application roles.** The cleanup calls the existing
  `fenceDatabase` inside one transaction. That function revokes CONNECT from `public` and from every holder
  outside FENCE_ALLOWED, grants CONNECT to `erp_migrator`, `erp_replicator` and `erp_backup`, and rolls back
  if `has_database_privilege` shows that an application role (`erp_client`, `erp_admin`, `erp_dispatch` or
  `erp_ops`) could still connect through a membership or as a superuser. Application backends are then
  ended. The slow test proves `42501` for erp_client and erp_admin on `a` after the cleanup, and on `b` after
  the planned switch back.
- **The rebuild guard is not weakened.** `setup.mjs` is unchanged. The role is set to `standby` as the brief
  decides, and this is recorded in DECISIONS. The slow test shows that `standby:init` without `--rebuild`
  still refuses the cleaned database.
- **The cleanup cannot fence a live primary.** `cleanupDecision` adds a guard the brief did not ask for and
  is stricter than it. It refuses unless the pair's standby was opened as this pair's primary, and the
  database being cleaned is either an earlier primary or already this pair's `standby`. I walked through
  these orders of events:
  - cleanup before the swap;
  - variables swapped too early;
  - planned switch stopped before `open`;
  - a repeat on a rebuilt standby;
  - the cleanup inside the planned switch back.
  
  Each one either does the right thing or is refused with nothing changed. The decision compares
  `changed_at` values from two hosts, which could matter only under clock skew larger than the time between
  init and the switch.
- **Only the track's own slot and publication are dropped.** The slot query filters on
  `slot_name = 'erp_standby_<name>' and database = current_database()`. `assertSameDatabase` proves that
  the replicator URL reaches the same database as the migrator URL. Only the publication `erp_standby` is
  dropped, and its identifier is a constant.
- **Stage `open`.** It adds no new stage; the TS7AS06 resume and stage-list tests are unchanged and pass.
  The cleanup runs only in planned mode, after the standby's transaction commits. A failed cleanup is
  recorded through `cleanError` and the report names the command that repeats it. A resume repeats the
  cleanup safely: it takes the `unchanged` path or finishes the slot drop.
- **Secrets.** Every line and error goes through `standbyCleaner` or `cleanError`. A wrong `--old-primary`
  value is not echoed. The new `no-leak.test.ts` cases use the marker password and pass.
- **Tests.** The tests are honest:
  - `cleanup.test.ts` uses a spy connector to prove that no connection is opened, and covers every guard
    branch.
  - `switch-back.slow.test.ts` covers every item the brief lists for the round trip, and records
    acknowledged ids on both writers. It also checks that the cleanup is refused with the variables swapped.
  - No TS7AS03 or TS7AS06 test file changed.
- **Reuse.** The fence, `endApplicationBackends`, `assertSameDatabase`, `publicationExists`, `selectPairs`
  and `requireSource` are reused rather than copied, and the DECISIONS lines are present. Setup's private
  `dropSlot` is not reused; it refuses an active slot instead of waiting, and DECISIONS records the reason.
  No duplicate implementation was found.
- **Copies.** Nothing was copied from elsewhere (rule 7 for reviewers). No frozen contract file
  (`packages/*/test/contract/**`, `docs/contracts/**`) changed.

## Commands run

- `pnpm test tools/standby/test`: 10 files, 224 tests passed.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/switch-back.slow.test.ts tools/standby/test/switch.slow.test.ts tools/standby/test/setup.slow.test.ts`:
  3 files, 13 tests passed, 15 s wall time. `.tmp/standby` is empty afterwards.
- `pnpm verify` (in the background, output in `.tmp/verify.log`): `verify: ok in 912.3 s`, `EXIT 0`. The
  slow files are not part of verify. Verify now takes about 912 s of the 1,000 s budget. That is close to
  the limit, so a later step may need `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` first.
