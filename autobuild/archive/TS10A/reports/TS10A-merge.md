# TS10A: second merge of main (6befe96f), 22 December 2026

Resolved in the working tree, staged, not committed. `pnpm verify` exits 0.

## The 22 conflicted files

| File | How it was settled |
| --- | --- |
| `autobuild/kpi.json` | main's readings |
| `docs/DECISIONS.md` | both sides, main's lines first; merge lines and record lines at the end; one older line of this track changed (see "Contracts") |
| `docs/contracts/tenancy.md` | both sides' rows of section 3 |
| `package.json` | both scripts, `db:typemoves` and `feed:reset` |
| `packages/config/src/resolve.ts` | rewritten where the two meet: main's `resolve(input, roles, user, live)`, `resolveTypes`, `withDraftFields` with this track's `pagesFor` and `storedPages`; new `hiddenIn` and `hiddenInPreview` (below) |
| `packages/config/src/server/loader.ts` | one import line; main's `loadAccess` and this track's `copyStoredPages` in `keepResolved` stand beside each other. A preview neither reads nor writes the cache |
| `packages/db/src/contract.ts`, `platform-api.ts` | union of the functions and types |
| `packages/db/src/env.ts` | both targets, `moved` and `feed` |
| `packages/db/src/index.ts` | main's `dated-parts` export and this track's `generated/*` exports |
| `packages/db/src/migrate.ts` | only the head comment conflicted: files, then main's dated parts, then the generated phase (`--generated` runs neither files nor parts) |
| `packages/db/src/testing.ts` | main's `setTenantWorkWaitMs`, this track's optional `env` of `urlOf` |
| `packages/db/test/client-role.extras.json` | union; `print_outputs`, which both sides held, stands once |
| `packages/db/test/tenant-rows.ts` | union |
| `packages/db/test/tenant-tables.test.ts` | counts of the merged manifest: 53 restore, 38 keep (36 and the two of the feed), two counters, three transient, three guard |
| `packages/db/test/write-path/exports.test.ts` | union, in order |
| `packages/server-admin/src/restore/outside.ts` | union |
| `packages/server/test/isolation-inputs/platform-api.ts`, `isolation/client-functions.test.ts`, `isolation/world.ts` | union: each function with its input and verdict, each platform table with its planted row and fingerprint |
| `tools/contract-frozen.json` | written again by `pnpm contract:record` |
| `tools/tenant-restore/test/cli.test.ts` | this track's file; main's only change, `captureCli`, is dropped (DECISIONS line) |

`implies.test.ts` merged by itself and has both repairs.

## Conflicts git did not show

1. Report files (T10B, on main only) read `config.pages`, which this track cleans: 106 of 353 cases
   of `packages/permissions/test/matrix/part-10b.test.ts` failed, because a report block with a
   hidden measure or grouping was gone from the file instead of blank with its notice. `reportPage`
   (`packages/server/src/print/build.ts`) and `reports.export`
   (`packages/server/src/procedures/reports.ts`) now read `pagesAsStored`, as print templates do.
   Product code outside the conflicted files: the reviewer should read it.
2. This track's first merge line for `tenancy.md` and main's T06A line both named `0cbc69c3...` as a
   merge parent, which the frozen check refuses. This track's line became a change line, as T19A,
   T20A, T05 and T06B did.
3. `packages/db/src/queue.ts`: read as a whole. Main added `failures.openCounts` and
   `openCountsSince`: counts that take tenant ids, no claim, no drain and no dead-job path. Every
   claim that carried the tenant scope still does. `claimDue` takes its tenants per call, as before
   (`dispatch.ts` passes them). Main's new callers (`server/src/health/facts.ts`,
   `server-admin/src/fleet/rollouts/gate.ts`) claim nothing. No change was needed.

## The preview rule

A page of a preview names no live field of the published stack or of the draft, by id, or in a
formula by the key it has in either, except:

- a field that the `recordTypes` of the `config.resolved` answer list: a published one the published
  policy shows, or one only the draft has that is drawn `unpublished`;
- a field only the draft has, of a record type only the draft has, that the draft's own rules show to
  the drawn roles. Configuration.md 8.3 draws such a block as one the user cannot read; without this
  exception it would be removed.

`config` and `drawn` have the same cleaned pages; the pages as stored stay in the WeakMap for both.
The policy, schema and record store are main's and unchanged, so a draft role still gives nothing.

A `pages` preview (a page editor who may not publish) does not hold the draft's new fields in its
stack, so an id of such a field in a draft page stays there as a dangling id, as on main. No
published field is named by it. A reviewer may want to judge this.

Tests: `packages/config/test/resolve-preview.test.ts`, "the pages of a preview" (7 cases: drawn and
not drawn new fields; a hidden field shown, renamed, moved, dropped or made again by the draft; a
closed type; a type only the draft has; a field the draft hides or drops; as roles; stored pages),
and `packages/server/test/isolation/config-resolved-pages.test.ts` (5 preview cases through the API:
publisher with `1` and `live`, page editor, admin as the limited role, cached answers unchanged).
Three wrong rules were tried in the code and each failed cases: hidden fields taken from the draft
only (1), what the draft's roles show (8), what the published types show only (5).

## For the reviewer of isolation and permissions

- `packages/config/src/resolve.ts`: `resolve`, `hiddenInPreview`, `hiddenIn`, `withDraftFields`,
  `pagesFor`, `pagesAsStored`.
- `packages/config/src/server/loader.ts`: `loadAccess`, `keepResolved`.
- `packages/server/src/print/build.ts` `reportPage`; `packages/server/src/procedures/reports.ts`
  `reports.export`: the stored page must not reach the browser from there.
- `packages/db/src/queue.ts`: `scopeClaimStatement`, `openQueue`, `fetch`, `supervise`.
- `packages/db/src/generated/apply.ts`: the change of the second review try of TS10AS09 (`last_error`).
- `packages/server/test/isolation/`: `world.ts`, `client-functions.test.ts`,
  `config-resolved-pages.test.ts`, `record-type-moves.test.ts`; `../isolation-inputs/platform-api.ts`.
- `docs/contracts/configuration.md` 8.3 (one sentence added in this merge) and
  `docs/contracts/tenancy.md` section 3.

## Contracts

Merge lines: `configuration.md`, `records.md`, `tenancy.md`. Change lines: `configuration.md` 8.3 and
the older `tenancy.md` line. Both change lines name `autobuild/reports/TS10Amerge.review.md`: the
check takes letters and digits only, so `TS10A-merge.review.md` is refused. The review is owed and
must name `docs/contracts/configuration.md` and `docs/contracts/tenancy.md` by full path. Until then,
and until the merge is committed, `frozen.mjs --reviewed` fails. In this clone it also fails for older
merge lines, whose merges it does not find; the clone is shallow, which is the likely cause.

## Commands

| Command | Exit |
| --- | --- |
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target moved`, `pnpm contract:record` | 0 |
| `node tools/checks/frozen.mjs` | 1 (record lines missing, then conflict 2), then 0 |
| `node tools/verify.mjs --only typecheck`, `--only lint` | 0 |
| `node tools/verify.mjs --only check` | 1 (`frozen`, before the record lines), then 0 |
| the tests of the packages this track changed | failed: 106 of 13,292, all in `part-10b.test.ts` (hidden conflict 1) |
| after the repair: `part-10b.test.ts`, the report, print and preview tests | 0 (612 passed, 2 skipped). The whole list was not run again by itself; the full run covers it |
| `pnpm test:contract` (runs the whole suite) | failed: 1 of 58,247, see "Unstable" |
| `pnpm check:selftest` | 0 (213 fixtures) |
| `pnpm verify`, after compacting `erp_test`, nothing beside it | 0 |

`pnpm verify` took 1,666.2 s: 58,199 tests passed, 48 skipped, 0 failed.

## Unstable, not repaired

- `packages/server-admin/test/plans/billing-policies.test.ts`, "edits default with the values it has;
  there is no procedure that removes a policy": failed once in `pnpm test:contract` with "expected
  { key: 'default', ...(10) } to deeply equal ...", the answer holding one more plan
  (`t11dhealth1a9362c083`). Another file most likely made that plan between the two reads. It passed
  alone and in the full run. The file and the plan's test come from main.
- Some small runs ended with "close timed out after 10000ms ... 4 Vite servers", all tests passed.

## Left as found

The database `erp_rstcap_1797973151760_p` was made at 20:59 UTC, before the first test run of this
merge. It is not of this work and was not dropped.
