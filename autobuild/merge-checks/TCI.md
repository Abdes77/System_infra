# Clean-copy gate: track TCI, pull request #6

Run by the chain session on 8 December 2026, 04:55 to 05:08 UTC, while GitHub starts no jobs
(account billing). A fresh clone; `main` with the track branch merged in (`--no-ff`).

- `main`: 7668524bae5d35e58bd9d881ab2363de995b0784
- track `claude/final-build-tci`: 78176dffecf095fe21f2575e8215da58cf05eb60
- merge result (local only): ad0eede948a0fc0c70d4bf26f0b44271885ce66c

| Command | Exit | Result | Time |
| --- | ---: | --- | ---: |
| `pnpm install --frozen-lockfile` | 0 | | |
| `pnpm db:setup` | 0 | | |
| `pnpm db:migrate` | 0 | 13 files applied | 1 s |
| `pnpm verify` | 0 | 205 test files passed, 4 skipped; 4,124 tests passed, 4 skipped | 201 s |
| `pnpm test:e2e` | 0 | 96 passed | 588 s |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 52 frozen files match the manifest and are reviewed | 0 s |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 | 0 recorded exceptions | 0 s |

Duration: 800 s. Every command exited 0: passed.
