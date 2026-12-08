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
