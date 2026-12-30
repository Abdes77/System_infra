**Verdict: PASS. The merge is right; nothing has to change before it is used. One LOW remark; no fault of `main` found in sign-in, permissions, isolation or money.**

# Review of the merge dae575217e (parents 0dfc936aa1 and ce3475a2dd, base 2f26226093)

Independent: the reviewer did not make the merge. Read only; no test, no database, no migration was run.

## Findings

BLOCKER, HIGH, MEDIUM: none.

1. **LOW, `autobuild/kpi.json`, K1.** The reading is from before the last merges ("172 of 172" tenant tables, "80 of 80" jobs; the review of merge 5 counted 177 tables, and this merge adds none). It is no proof for the combined tree until the next full run writes it anew.

## What was checked

- **Nothing lost or doubled.** The merge touches no path that neither parent touched; every path changed on one side only equals that side. Nine files changed on both sides. In eight (`.dependency-cruiser.cjs`, `FINDINGS.md`, `kpi.json`, `ARCHITECTURE.md`, `DECISIONS.md`, `HOWTO.md`, `THREAT_MODEL.md`, `pnpm-lock.yaml`) the lines each side added and removed since the base are exactly those the merge has over the other side. In `DECISIONS.md` only the conflict marks went. Five headings stand there twice, in both parents too. No conflict mark is left.
- **`tools/test/count-baseline.json`** (the ninth). Compared entry by entry: each of the 3,511 files has the entry of the side that changed it, and no entry was changed differently on both. `tests` 158,380 = 151,920 + 156,250 - 149,790, and is also the sum over the files; `skipped` 89 is, too. Every file named exists. The old title of merge 5's review ("65 restore") is repaired.
- **Tests and limits.** The merge itself weakens nothing: every test file equals the side that changed it. `main` alone changed how some times are measured (`market/test/hostile.test.ts`, `posts/test/signs.test.ts`, `server/test/assistant/permit.test.ts`: more readings, same limits), joined two assertions of `server/test/share/wired.test.ts` into one, and opened the camera to the client's own pages in the expected headers (the portal and the staff app stay closed). Those are `main`'s.
- **LinkedIn posting against advertising.** `linkedin-restli` hands on one file of `ads-wire-linkedin`, which this track does not change; the new door `./restli` stands in its `package.json`. The posting wire imports nothing of advertising, the server or the database; neither the server, the staff server, the jobs nor any advertising package imports the posting wire. The test that holds every wire to the advertising contract takes folders named `ads-wire-*` only, so `posts-wire-linkedin/src/wire.ts` does not fall under it. Module rules: this track's line (server may use `ads`) and `main`'s two packages stand side by side; `layout.mjs` counts 59 packages.
- **Lists.** `main`'s side adds no table, migration, job, procedure, feature key, permission or isolation input, so those lists are this track's, unchanged. `contract-frozen.json`: all 54 sums recomputed, equal.
- **`main`'s search over all tenant tables** (`wired.test.ts`) now meets the thirteen advertising tables: the client role may read each whole table, so the joined statement can read them.
- **Isolation, sign-in, permissions, money.** `packages/db`, `packages/jobs`, `packages/permissions`, `packages/config`, `packages/server-admin/src`, the advertising code and its tests and the isolation tests equal this track's parent byte for byte. The one server source `main` changed is the pretended e-mail inbox (order of messages sent in one millisecond), which advertising does not use.
- **Checks run one by one, all ok:** `layout`, `frozen`, `migrations`, `db-access`, `auth-imports`, `job-account`, `region-sweeps`, `record-tables`, `feature-keys`, `personal-tables`, `pins`, `deploy-config`.

## What was not checked

- No test, typecheck, lint or browser suite ran; the full run has to show the combined tree green.
- `dependency-cruiser` did not run; its rules were compared as text and the imports by search.
- `pnpm-lock.yaml` was compared as text, not installed.
- The content of each parent was taken as reviewed; only what the merge joins was judged.
