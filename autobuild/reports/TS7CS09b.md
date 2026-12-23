STATUS: DONE

`pnpm standby:switch --registry` and `--region <r>` switch the pairs of the registry too. A new stage `registry` stands between `open` and `hosting` (`tools/standby/swap.mjs`, `swapStandbyCredentials` in `packages/db/src/standby-registry.ts`) and makes the registry point at the opened side.

## Done when

- `node autobuild/steps/ts7c-checks.mjs tests <the ten files of the brief>`: run together with four more files of the registry and the standby (`registry-commands.slow`, `registry.slow`, `migrate.slow`, `standby-seal`) after the last code change: `ts7c tests: ok, 224 test(s) of 14 file(s) passed, none skipped`. The ten alone, before the last change: `ok, 183 test(s) of 10 file(s) passed, none skipped`. New: `switch-registry.test.ts` 34 tests, `switch-registry.slow.test.ts` 10, `switch-region-lost.slow.test.ts` 5.
- `pnpm rehearse:standby --gate`: exit 0. KSB1 0 s (lag p95), KSB2 1.9 s, KSB3 0.3 s, each `target met`.
- One full `pnpm verify`: `verify: ok in 2076.1 s`, `TS7C-EXIT 0`. After it only this report was written.
- `docs/DECISIONS.md` has twelve lines `- TS7CS09b: ...`, among them the seven the brief lists.

Verify: exit 0 in 2076 s

## For the security review

- Stopped at every statement of the swap: `switch-registry.slow.test.ts` stops the swap of `d` at each statement in turn, and before the commit; both tables and both rows are as they were each time.
- Two runs of the stage at the same moment: one `swapped`, one `unchanged`. Two whole `standby:switch` commands side by side are not tested. By reading the code: a run whose opened side was opened again by another run stops and writes nothing.
- Swapping twice, a stop after the commit and before the file, a turned-round environment, an old side that is back while the opened one is silent: covered in `switch-registry.test.ts` and the slow file.
- Not covered by a test: a credential set by hand (`db:databases set-credential`) while a swap holds the rows waits for it and then overwrites the swapped value.

Reused: `sidesProblem` is the rule of `cleanupDecision`, which now calls it; `checkStandbyLogins` (with `opened`), `assertSameDatabase`, `openApplicationRoles`, `withDeadline`, `takeRegistryArgs`, `commandConfig`, `openCredentials`, the sealing of `seal.ts`, `forgetCredential`, `prepareHosting` with `region` and `databaseIds`, the backup's `cleaner`, `parseDatabases` and `placeOf`, the fixture `addRegistryPair`. No search (rule 14: the brief asks for none).

Deviations:
- The opened side is found by the time this run wrote into `standby.state.changed_at` there, kept in the state file as `openedAt`, and not only by the later of two primaries. With the old region gone, a finished swap and a failed fence with a silent opened side look the same to the brief's rule. Whether a pair is swapped is still read from the databases.
- In a disaster the preflight runs before the plan is printed, also without `--confirm`, because the plan and `--confirm` must name what is really switched. It is read only.
- The preflight tries the sealed `client` and `admin` in a real disaster run too, not only when planned and with `--dry-run`: a wrong one would otherwise stop the whole run at the stage `registry`.
- A planned switch that is resumed after its fence loads the registry with `disaster: true`, so that it can go on when the old side is lost meanwhile.
- The registry is refused as a place to write when the platform database reached is a standby or is fenced (not in the brief).
- Changed outside "Owns", to wire the step in: `tools/standby/roles.mjs` (`checkStandbyLogins(..., { opened })`); `packages/jobs/src/rebuild.ts`, `tools/jobs/rebuild.ts` and `tools/db/feed-reset.mjs` (they leave out the tenants of `STANDBY_LOST_DATABASES`, which the switch sets; without it a lost database with a tenant makes the stage `after` fail, and `jobs:rebuild` ends at the first such tenant); `.env.example` (that variable); `tools/standby/test/support.ts` (a shared key ring for two databases); one case each in `config.test.ts` and `packages/jobs/test/rebuild.test.ts`.
- `standbyEnv` still refuses a list with no pair at all, as its test asks.
- `cleanup.mjs` and `setup.mjs` needed no repair.
- `autobuild/kpi.json` was changed by the KPI measurement of the runs above.

For later steps:
- A server that takes three or more standbys needs `max_logical_replication_workers` above PostgreSQL's default of 4: with it the first copy of the third database went at about one table in five seconds. The two slow tests raise it on their private clusters. This belongs in the runbook and in the rehearsal of TS7CS10.
- Fences and swaps run one database after the other. When the lost region does not answer at all (instead of refusing), each database can cost up to 10 s in the fence and 5 s in the swap, so a region of some twenty databases could pass the 300 s of KSB2. Not measured here.
- `BACKUP_DATABASES` is reported for registered databases too, because the nightly copy does not read the registry on this branch; the track that changes that adapts `backupNames` in `tools/standby/swap.mjs`.
- `--registry` without a region names the reporting variables to unset only when no target was used at all; with targets in one region, a database of another region is not told apart. `--region` is the right form for a region without a target.

Skipped: none. Nothing here was tried against a real host (Neon, Vercel).

UI: none deferred.
