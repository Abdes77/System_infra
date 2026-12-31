STATUS: DONE

# TWS5S12: 5,000 tenants: speed, the index if it is needed, and the early part together

**Speed: target met, with little room.** The largest p95 is 17.2 ms (target 20 ms), at most 3 queries a call. The first readings missed it (22.8 and 21.5 ms); one repair of the statements in `read.ts` brought it down, no index. Every run after the repair lay between 17.2 and 19.5 ms, so a slower or busier machine can miss it.

## Built

- `tools/kpi/knowledge/tws5-speed.mjs` (the measurement) and `speed-child.ts` (load and calls); `tools/kpi/knowledge.mjs` finds file names with a hyphen.
- `packages/server/src/knowledge/read.ts`: the pages of the website are read and ordered once, in the state query (before: a second time beside the pictures), and their path length is counted without a regular expression. An ask for the website alone now takes 1 query instead of 2.
- `packages/server/src/knowledge/profile.ts`: `readImages` is the one query of the pictures (logo first, then the largest, at most 100); `read.ts` calls it.
- Cases in `tools/kpi/test/knowledge.test.ts`, `read.test.ts` (number of queries) and `profile.test.ts`.
- Two lines in `docs/DECISIONS.md`, one row in `autobuild/FINDINGS.md` (TWS5-TWS5S12-1).

## Done when

Verify: exit 0 in 1701 s

- One full run after the last change of code: 62,826 tests passed, 48 skipped, 0 failed.
- **Speed, met.** `KWS_STEP=TWS5S12 node tools/kpi/knowledge.mjs --only TWS5-SPEED`, exit 0, about 100 s in all (load 47 s). `autobuild/kpi.json` holds `17.2`, `pass: true`, detail `step TWS5S12 at 2026-12-23T22:22:47.305Z; ...`.

  | Ask | p50 ms | p95 ms | p95 ms of only the calls of a tenant not read in the last 30 s |
  | --- | --- | --- | --- |
  | `{}` | 8.2 | 10.4 | 10.9 (334 calls) |
  | core | 10.4 | 13.3 | 13.5 (326) |
  | search | 10.5 | 13.5 | 13.5 (328) |
  | two categories | 9.9 | 12.9 | 13.1 (345) |
  | everything at once | 13 | 17.2 | 18 (232) |

  2,000 calls one after another; 177 of them answered with nothing (setting `off`); 5,000 tenants, 2,500,000 active facts, database 2.3 GB.
- **Indexes used:** state query: `knowledge_items_pkey`, `knowledge_images_pkey`, `knowledge_profile_pkey`, `knowledge_crawl_pages_state_idx`, `knowledge_sources_host_idx`, `module_settings_pkey`; facts: `knowledge_items_category_idx`; pictures: `knowledge_images_pkey`. No table is read whole. `knowledge_items_search_idx` was never used, in no explained plan (all readers, all asks, a question with rare words too) and with 0 scans in the server's own count over the whole run.
- `KWS_STEP=TWS5S12 node tools/kpi/knowledge.mjs --only KWS14,KWS15 --gate`: exit 0; KWS14 0 (51 cases), KWS15 0 (24 cases).
- `pnpm test` with the named suites and the other suites of the earlier steps (knowledge, its procedures, isolation of knowledge, `packages/knowledge`, the table tests, restore, module settings, `knowledge-door`): 49 files, 950 tests passed.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks (2,524 cases; tables 98 of 98, procedures 227 of 227, jobs 49 of 49).
- `psql`: 0 databases named `erp_knowledge_kpi`. Also tried: SIGTERM during the load ends with exit 1, no child process and no database left.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.

## The index: 4544 stays unused

Readings on one loaded database, largest p95 of the ask "everything":

| `read.ts` | Readings |
| --- | --- |
| before | 22.8 ms, 21.5 ms |
| after | 18.6, 19.2, 18.4, 18.0 ms while building; 19.1 and 17.2 ms by the KPI command, each on a fresh database |

The last reading is the recorded one; the 19.1 of the first command is also in `docs/KPI_LOG.md`. I ran the command again because I had added the last column of the table above to the detail, not because of the value. The measurement changed a little between the readings while building (a question with rare words was added to the search); 21.5 (before) and 18.0 (after) were taken with the same version, one after the other.

Every statement already read only the tenant's own rows by an index, so a new index had nothing to shorten. Building the state of each fact once instead of twice was also tried; it gave no measurable gain (19.5 ms) and was taken out.

The new counting of the path length was compared with the old regular expression on 450 made-up addresses (ports, user names, `?`, `#`, double slashes, no path): no difference.

## Double code (item 3)

Read: the diff of the track's product code. One search, one `AI_SENDS_SQL`, one display order beside the SQL order of `read.ts` (needed for its limits). Found and repaired: two queries for the pictures (`readImages`, which only its test called, and one in `read.ts`).

## What the measurement does not show

- The tenants are loaded one after another, so a tenant's facts lie together on disk, and the database fits in memory. Calls run one at a time.
- "Everything at once" sets all seven fields of the ask, and with a question at most 80 facts come back. An ask that lists all 14 categories without a question returns up to 500 facts; the brief does not name it and it was not measured.

Plan changes needed:

- **TWS5S13:** the search command of item 3 also prints `packages/knowledge/src/extract.ts` (a function of its own with a matching name, no reader of the tables) and `packages/server/src/procedures/knowledge.ts` (the listed exception): neither is to be swapped. If the step changes `read.ts`, the speed can be measured again in about 2 minutes.
- **TWS5S14:** add `packages/server/src/knowledge/restore.ts` to "Read": attack 12 calls its `keepStricterAfterRestore` (the hook itself is `packages/server-admin/src/restore/knowledge-replay.ts`).
- **TWS5S15:** item 2 says "up to 30 minutes" for TWS5-SPEED; it takes about 2 (30 is the hard stop). The reading has little room, so nothing else should run beside it.
- **TWS5S16:** in `docs/ARCHITECTURE.md` the three queries are: the state (always first; it also brings the pages when asked), the facts, the pictures. Migration 4544 is not used and there is no new index.

Pause and push, then wait for TKNW2.

Reused: `percentile` and `limitsEnv` of `tools/kpi/limits.mjs`, `psql` of `tools/db/lib.mjs`, `withConn` and `newId` of `@erp/db`, the repeatable random numbers in SQL of `tools/perf/seed.ts`, `statfsSync`. No new package, nothing copied.

Deviations:

- The load ends with `vacuum (analyze)`, not `analyze` alone, so that the server's own vacuum does not run during the calls (`docs/DECISIONS.md`).
- `readImages` changed its order (it was "oldest first" and had no limit). Its one test now seeds the photo before the logo and expects the logo first; it had no other caller.
- `node tools/kpi/knowledge.mjs` without `--only` now measures the speed too; its header says so.

Skipped: nothing.
