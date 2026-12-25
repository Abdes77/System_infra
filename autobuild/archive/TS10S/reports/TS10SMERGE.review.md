# TS10SMERGE: independent review of the merge of main into TS10S

Reviewer: Claude (Fable 5.2), 24 December 2026. I did not see the work and asked nobody.
Reviewed: merge `59295ff17` ("TS10S: merge main (TS10A is in it)"), first parent `5904d54b4`
(track TS10S), second parent `b069e2035` (origin/main), merge base `6befe96fa`; and the two
commits after it, `7c6bbbbbb` and `956f43964`, which only move lines of `docs/DECISIONS.md`.
Nothing was repaired or committed; this file is the only change.

## What I read

- `git show --remerge-diff 59295ff17` for all nine conflicted files, and the diff of the merge
  against each parent for them.
- The file sets: the track changed 35 files since the base, main 6,562, both 12. The 23 files
  only the track changed are byte-equal to the track; every file only main changed is byte-equal
  to main. The 12 files both changed are the nine conflicts and three that git merged alone
  (`docs/design/part-33.md`, `packages/api-contract-admin/src/index.ts`,
  `packages/server-admin/src/procedures/fleet.ts`); all three read and found right.
- `packages/api-contract-admin/src/roles.ts` at the base, both parents and the merge.
- Every platform migration that names `staff.roles`: 0006, 1200, 1201, 1204 (reads only), 1205,
  3310, 3901, 4101, 4302; and the apply loop of `packages/db/src/migrate.ts` (lines 519-560).
- `packages/server-admin/src/keyset.ts`, `procedures/rollouts.ts`, `procedures/fleet.ts`, and
  main's user of the exports, `procedures/experiments.ts` (line 44).
- The three conflicted test files, test by test; `packages/server-admin/test/coverage.test.ts`,
  `apps/admin/test/staff-catalog.test.ts`.
- `autobuild/FINDINGS.md`, `docs/DECISIONS.md`, `packages/i18n/locales/en.json` and `ar-XB.json`
  against both parents, line by line and (locales) key by key.

## 1. Permissions per role

`O` = in `STAFF_PERMISSIONS` (so `owner` holds it: `owner: [...STAFF_PERMISSIONS]` in all four),
`S` = in `STAFF_ROLES.support`, `-` = absent.

| Permission | base 6befe96fa | track 5904d54b4 | main b069e2035 | merge 59295ff17 |
|---|---|---|---|---|
| tenants.read | O S | O S | O S | O S |
| tenants.write | O - | O - | O - | O - |
| tenants.restore | O - | O - | O - | O - |
| templates.read | O S | O S | O S | O S |
| templates.write | O - | O - | O - | O - |
| upgrades.run | O - | O - | O - | O - |
| config.edit | O - | O - | O - | O - |
| plans.write | O - | O - | O - | O - |
| billing.override | O S | O S | O S | O S |
| support.signin | O S | O S | O S | O S |
| audit.read | O S | O S | O S | O S |
| usage.read | O S | O S | O S | O S |
| credits.read | O S | O S | O S | O S |
| credits.manage | O - | O - | O - | O - |
| design.manage | O - | O - | O - | O - |
| jobs.read | O S | O S | O S | O S |
| jobs.manage | O - | O - | O - | O - |
| fleet.read | O S | O S | O S | O S |
| alerts.manage | O S | O S | O S | O S |
| recordTypeMoves.read | - - | O S | - - | O S |
| recordTypeMoves.manage | - - | O - | - - | O - |
| experiments.read | - - | - - | O S | O S |
| experiments.manage | - - | - - | O - | O - |
| experiments.limits | - - | - - | O - | O - |
| staff.manage | O - | O - | O - | O - |
| totals.manage | - - | - - | O - | O - |
| advertising.read | - - | - - | O S | O S |
| advertising.manage | - - | - - | O - | O - |
| advertising.money | - - | - - | O - | O - |
| Count: all / support | 20 / 10 | 22 / 11 | 27 / 12 | 29 / 13 |

The merge is exactly the union: 29 = 20 + 2 (track) + 7 (main), support 13 = 10 + 1 + 2. No name
lost, none invented, none moved to another role, no duplicate, every support name is in the list.
Each parent's own order is kept (`roles.ts` lines 27-28 and 65 hold the track's names).

Locale entries (`admin.permissions` in `en.json` and `ar-XB.json`): 29 entries, one per name, none
extra, each with a label and a description, each byte-equal to the parent it came from.

Migrations. 3310 is byte-equal to the track's file; all of main's are byte-equal to main. Each
update only adds names, guarded by "does not hold them yet", and bumps the version once.

| Row | Fresh database, name order (1200, 1201, 1205, 3310, 3901, 4101, 4302) | Database of main, then 3310 last |
|---|---|---|
| owner | version 4, 20 names (the 9 names `owner` holds by definition are not in the row) | version 4, the same 20 names; 3310 does not write it |
| support | version 6, 13 names = `STAFF_ROLES.support` | version 5 with 12 names before, version 6 with the same 13 names after |

Both checked against PostgreSQL: the local databases `erp_multi_platform` and
`erp_moved_platform` (migrated in name order) hold exactly these rows; and a replay in main's order
with 3310 last, in a transaction that was rolled back, gave the same rows and versions, and a second
run of 3310 changed nothing. The runner applies every file not yet recorded, whatever its number
(`migrate.ts` 536-544), so 3310 does run on a database that already has 4302. 4101 repeats the name
3901 gave `support` and changes nothing in either order. No custom role is written by any file.

## 2. Tests

| File | Tests track / main / merge | `expect(` track / main / merge |
|---|---|---|
| packages/db/test/platform/staff-roles.test.ts | 15 / 16 / 20 | 70 / 78 / 94 |
| packages/api-contract-admin/test/contract.test.ts | 24 / 34 / 35 | 103 / 141 / 145 |
| tools/seed/platform.test.ts | 8 / 10 / 10 | 26 / 31 / 31 |

Each merge figure is base plus what each side added (staff-roles: 11 + 4 + 5 tests, 54 + 16 + 24
expects; contract: 23 + 1 + 11, 99 + 4 + 42). Every test title of either parent is in the merge
(the one title of the track that is missing is the group list main reworded). No assertion of
either side is weakened. The changed values in `staff-roles.test.ts` follow from the migrations:

- line 271: `MIGRATION_3310` is replayed between 1205 and 3901, its place in name order;
- line 288: `six` = `STAFF_ROLES.support.length - 2 - FLEET_NAMES.length - 3` = 13 - 7 = 6 (the
  three are 3310, 3901 and 4302), the six names 1200 writes;
- `twelve` = 29 - 9 by definition - 4 - 2 - 2 = 12, the twelve names 1200 writes for `owner`;
- lines 297-298: owner version 4 (1200, 1201, 1205, 3901), support version 6 (1200, 1201, 1205,
  3310, 3901, 4302), as the databases show.
- `OWNER_BY_DEFINITION` in both test files is the union of both sides (9 names).

## 3. rollouts.ts

- Exports of main: `ROLLOUT_DEFAULT_LIMIT`, `encodeCursor`, `decodeCursor`, `listCursor` and the
  nine handlers; the merge exports the same thirteen. `experiments.ts` (main) still imports the
  three cursor functions.
- Against main the only change is the time check: `MICRO_TIME` is the same pattern as main's
  `CREATED_KEY`, and `microTimeExists` is main's `timeExists` plus the refusal of year 0000. So
  `listCursor` is the same or stricter; through it main's experiments lists now also refuse a
  year-0000 cursor instead of handing it to PostgreSQL. `fleet.ts` the same way.
- Main's additions (`staffProcessRole`, `staffTenantDb`, the `open` of the tenant log) are kept.

## 4. Documents and locale files

- `autobuild/FINDINGS.md`: no line of main removed; +2 lines (the track's two findings).
- `docs/DECISIONS.md`: no line of main removed; +10 lines at `956f43964` (the track's section of
  nine lines and one line for this merge). No line of the track lost (only three blank lines).
- `en.json`, `ar-XB.json`: 2,657 keys of main all present with main's values, +4 keys of the track;
  no key in neither parent.
- `docs/design/part-33.md`: main's file plus the track's three lines.

## Findings

MUST: none.

SHOULD: none open.

Notes (nothing to do for this merge):

- `docs/DECISIONS.md`: at `7c6bbbbbb` the line "TS10S, merge of main" stood at line 6943, the last
  line of the section of track TADF, not in the track's own section (heading at line 6945). The
  commit `956f43964` in the main checkout moves it to line 6952, inside "Final build, track
  TS10S"; it moves that one line and nothing else. Closed.
- `packages/server-admin/src/fleet/alerts.ts:475-481` and `config/change-sets.ts:217` still hold
  their own copies of the time check without the year-0000 refusal. Both are older than the merge;
  the second is finding TS10S-03-1 in `autobuild/FINDINGS.md`.
- No handler test sends a year-0000 cursor to `rollouts.list`, `isolation.checks` or the
  experiments lists; the refusal is tested on `microTimeExists` itself
  (`packages/server-admin/test/record-type-moves/rules.test.ts`). Older than the merge.

## Tests run (main checkout, head 956f43964)

| Command | Result |
|---|---|
| `pnpm test packages/api-contract-admin packages/db/test/platform/staff-roles.test.ts tools/seed packages/server-admin/test/staff-roles packages/server-admin/test/fleet` | 34 files, 1,063 tests passed |
| `pnpm test packages/server-admin/test/coverage.test.ts packages/server-admin/test/experiments/permissions.test.ts packages/server-admin/test/rollouts packages/server-admin/test/record-type-moves packages/i18n apps/admin/src/views/staff` | 14 files, 96 tests passed |
| `pnpm test packages/server-admin/test/experiments` | 8 files, 223 tests passed |
| `pnpm test apps/admin/test/staff-catalog.test.ts` | 1 file, 58 tests passed |
| `turbo run typecheck` for `@erp/server-admin`, `@erp/api-contract-admin`, `@erp/db` | 23 tasks passed (from cache) |
| `pnpm check` | ok, 41 checks, 217 selftest fixtures |
| `biome check` on the eight merged code and locale files | no problem |
| Replay of the role migrations in main's order with 3310 last (psql, rolled back) | owner 4 / 20 names, support 6 / 13 names, second run of 3310 changes nothing |

Not run: `pnpm verify`, the browser suites. Nothing was left running.

## Verdict

approved
