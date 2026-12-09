# Checks left for later

The owner decided on 8 December 2026 (docs/DECISIONS.md): to save usage, while GitHub starts no
jobs (account billing), a finished track is merged into `main` on its own check against the
current `main` (`pnpm verify` after merging `main`), without a clean-copy run, the browser suite
or the KPI runs. Every track merged that way gets one line here. When the owner says GitHub works
again, one full run is made on `main` (`pnpm verify`, `pnpm test:e2e`, the KPIs,
`node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`); each
failure becomes a repair track of priority 1, merged before anything else.

Merges are made by the owner's conversation (session_016VpDmoj9LKrAA4t9znidnm), which adds the
line here.

| Track | Pull request | Merge commit | Checked before the merge | Not run |
| --- | --- | --- | --- | --- |
| T11B | 9 | 0082be0f48b6951ae4e4c155e3aa9b9ec4158d5a | `pnpm verify` on b816ddf containing main 261477b (6,253 passed); the head only re-records KF1 | browser suite, K1, K2, K4, clean-copy run |
| T01B | 8 | 127c4561e0a6be99db665b1a94d96d1d7b3d8207 | full closing checks of the track against main b57c218 (verify, browser suite 96/96, K1 to K7 at target, frozen and e2e-gate); after merging main 0082be0 (T08B, T11B): `pnpm verify` stages up to the tests passed, tests 6,416 passed and 1 failed on the suite time-limit total, fixed (limit 150 to 80 s) and `tools/accept` 33/33; frozen and e2e-gate --reviewed ok | full `pnpm verify` and browser suite on the final merge, KPIs |
| T10P | 12 | 7b8b094e02d9a4f8626616464e850bc41dc41e67 | full closing checks of the track against main 127c456 (verify 6,977, browser suite 104/104, frozen and e2e-gate); after merging main 5b22ea3 (MIT-0 only): `pnpm check` ok, frozen and e2e-gate --reviewed ok | `pnpm test` on the final merge; real Gotenberg (stand-in only); Fable second looks of T10PS03 and T10PS09 owed |
| T14P | 13 | a8d9dcf766560d335a4bbfcfd1f80a55d6002010 | full closing checks of the track on main 7b8b094 merged in (verify 9,819, browser suite 104/104, frozen and e2e-gate) | none for this track; `cron.test.ts` flaky once (timing), not repaired |
| T10C | 14 | c6e4bdcf6693ef277da047cc32e6815964790bdb | full closing checks of the track against main 7b8b094 (verify, browser suite 114/114, a11y 14/14, K1, K2, frozen and e2e-gate); after merging main a8d9dcf (T14P, a package nothing imports): typecheck, `pnpm check`, tests of tools/accept and packages/money (2,874) ok | full `pnpm test` on the final merge; `e2e/blocks-board.spec.ts:88` failed once in one run |

Closed on 8 December 2026: GitHub runs again (the repository is public). The full run on `main` c6e4bdc, which holds every merge above, passed: run 48070982257 (attempt 2), jobs `verify`, `e2e` (the browser suite) and `migrate` green. KPIs other than those measured by the tracks are read at the next acceptance run.
