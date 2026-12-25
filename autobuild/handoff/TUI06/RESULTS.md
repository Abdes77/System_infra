# Readings on the merged tree (25 December 2026), written by the closing script

- verify: exit 0, 2641 s, on 77f4e0237, ended 09:00 UTC
      verify: node tools/db/ensure.mjs ok in 0.1 s
      verify: pnpm typecheck ok in 0.4 s
      verify: pnpm lint ok in 21.4 s
      verify: pnpm check ok in 85.0 s
            Tests  114849 passed | 63 skipped (114912)
      verify: pnpm test ok in 2640.9 s
      verify: ok in 2641.0 s
- e2e: exit 0, 2180 s, on 69c5398a6, ended 09:36 UTC
      pass       2179.7 s  test:e2e
- a11y: exit 0, 382 s, on 71918d492, ended 09:43 UTC
      pass        381.8 s  test:a11y
- k6: exit 0, 116 s, on f23a889d5, ended 09:45 UTC
      pass        115.1 s  kpi:k6
- k2: exit 0, 70 s, on 76b33772c, ended 09:46 UTC
      K2: 100% (23864 of 23864 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890, workflow principal matrix 988, key matrix 371, views resolve 165, webhook payloads 150, matrix folder 15563))
- k1: exit 0, 175 s, on 6a8f1f4cc, ended 09:49 UTC
      K1: 0 leaks (3953 cases, 0 failed; tenant tables covered 133 of 133; tenant procedures covered 316 of 316; tenant jobs covered 69 of 69)
- floor: exit 0, 0 s, on e05552faf, ended 09:49 UTC
      accept: raised test:e2e: 213 -> 216
      accept: raised test:a11y: 30 -> 31
      accept: floor ok
      accept: floor ok
- reviewed: exit 0, 2 s, on 9af9c4a2b, ended 09:49 UTC
      frozen ok: 54 frozen files match the manifest and are reviewed
      e2e-gate ok: 0 recorded exceptions are reviewed
