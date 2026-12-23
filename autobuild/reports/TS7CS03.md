STATUS: DONE

# TS7CS03 · Sealed standby credentials and the pairs from the registry

## Done when

1. `node autobuild/steps/ts7c-checks.mjs tests packages/db/test/registry/standby-seal.test.ts:8 tools/standby/test/registry.test.ts:12 tools/standby/test/registry.slow.test.ts:9 tools/standby/test/config.test.ts tools/db/databases.test.ts packages/db/test/registry/seal.test.ts`
   printed `ts7c tests: ok, 83 test(s) of 6 file(s) passed, none skipped`.
2. `docs/contracts/tenancy.md` §1.7 has the sentence. `node tools/checks/frozen.mjs` exits 0: `frozen ok: 53 frozen files match the manifest`. The record line is in `docs/DECISIONS.md` (review `autobuild/reports/TS7CS03.review.md`).
3. One full `pnpm verify` to its end (`TS7C-EXIT 0 after 1657 s`; 1,572 test files and 59,908 tests passed; 26 files and 48 tests skipped):

Verify: exit 0 in 1657 s

4. `docs/DECISIONS.md` has the lines `- TS7CS03: ...` for: the environment wins over a registry row of its id, the side table of the platform database, `lost` in a disaster, a `switched` side is no pair, `unprotected`; and one for the role filter and the moved helper.

Also run, because `withDeadline` moved: `switch.test.ts`, `switch-lost-primary.slow.test.ts`, `roles.test.ts` and `no-leak.test.ts` of tools/standby (`ts7c tests: ok, 152 test(s) of 5 file(s) passed`, standby-seal.test.ts included). `switch.slow.test.ts` and `switch-back.slow.test.ts` were not run.

## What was built

- `packages/db/src/seal.ts`: `standbyCredentialAad`, one shared check with `credentialAad`.
- `packages/db/src/standby-registry.ts`: rows, sealing, opening, reseal. `packages/db/src/schema/platform.ts`: the two tables.
- `tools/standby/registry.mjs`: `loadRegistryConfig`, `registryPairs`, `CONTROL_PLANE_REGION`, `servingRegion`; also exported and pure: `registryConfigOf` (rows and opener injected) and `choosePlatformSide` (the side table). `platform` in the result is `{ name, side, url, warning }`.
- The slow test really stops a cluster, and also uses a host that accepts and never answers, and a registry read that blocks half-way. Every load there is asserted to take under 6.5 s.

Reused: `sealSecret`, `openSecret`, `loadSecretKeys` (seal.ts); `loadStandbyConfig` and its checks, now exported (`direct`, `primariesOf`, `pairNameOf`, `samePlaces`); `cleaner`, `secretsOf`, `standbySecrets`, `cleanError`; `connectDb`, `closeDb`, `withDeadline`; `startPair`, `fenceDatabase`, `createScratch` in tests. Rule 14: no search, nothing generic in this step.

Deviations:
- `tools/standby/switch.mjs` and `roles.mjs` are not under "Owns": `withDeadline` moved from the first to the second, unchanged, so that there is no second copy and no import circle when switch.mjs imports the registry (TS7CS09b).
- `tools/standby/config.mjs`: the name rule and the check for two entries on one place became the exported functions `pairNameOf` and `samePlaces`; messages are the same. With several mistakes in one environment, two standbys on one place are now reported after a missing entry. No option was needed there.
- `openCredentials` has a fifth, optional parameter `roles`, and takes the key ring also as a function (read only when there is a value to open). It returns a `Map`.
- `loadRegistryConfig` has one more option, `log` (default standard error), for the one warning line of the side table.
- `unprotected` also names `platform` when its environment pair says `preparing`, `switched` or `retired`; the brief lists registry databases only.
- In a disaster two registry databases on one place are both `lost`. A faulty `STANDBY_*` text stays fatal for every environment pair, also in a disaster, as in TS7A.
- A side that answers with an error (a refused login) counts as silent in the side table, with its reason. With `disaster` such a primary leads to reading the copy; the switch itself still decides about the fence.
- The credentials are opened one database after the other, about two queries each, over one connection. With hundreds of registry databases on a far host this takes a noticeable time; each read is limited to 5 s, the whole is not.

Skipped: none (no live check in this step; no entry in `docs/HUMAN_TODO.md`).

Changed frozen file: `docs/contracts/tenancy.md` (§1.7, one sentence), with `tools/contract-frozen.json`.
