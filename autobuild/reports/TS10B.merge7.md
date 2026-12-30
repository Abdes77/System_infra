# TS10B.merge7: merge of origin/main (2f26226093) into claude/final-build-ts10b-e-a

Parents `a9d3db4295` and `2f26226093`; merge base `b7b7de539b`; 1,649 files, among them T20D (public links), TADY (advertising money), TUP5 (personal layer), TUI18 (inbox settings),
TSHO18, TPO10 and the keeper's repairs 20 to 22. **No new migration**, so nothing in the database needs a review for this merge.

## The conflicted files

| File | How it was resolved |
|---|---|
| `autobuild/FINDINGS.md`, `docs/DECISIONS.md` | Both sides; the line of TSI1-merge2-F1 has main's repair and our sighting. |
| `docs/security/findings.json`, `findings.lock.json` | Both sides. F-TS10B-1 keeps its id: main has the same form (`F-TSHO18-1`) and the check accepts it. |
| `docs/BUILD_REPORT.md`, `tools/contract-frozen.json` | Rows of both; the security line written by `findings.mjs --report --write`; `contract:record` finds nothing to record. Main changed `configuration.md` and `permissions.md`, we `records.md` and `tenancy.md`. |
| `packages/db/test/write-path/exports.test.ts` | Both entries. |

`autobuild/kpi.json` and `docs/acceptance/suites.json` are main's.

## Conflicts git did not see

| Found | Repair |
|---|---|
| Main archived TUI08's run files, and git followed the renames: our `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` stood in `autobuild/archive/TUI08/`, none in `autobuild/` | Ours are back, unchanged; the four archive files are main's. |
| `packages/server-admin/test/advertising/funds.test.ts` builds a `JobContext` without our `remainingMs` (typecheck) | Added. |
| The new inbox settings (`channels:errors`) did not know `RECORD_TYPE_MOVING`; their test channel writes records | Text in `en` and `ar-XB`, and an assertion in `parts.test.tsx`. |

Looked at, nothing to repair:

- **Readers and writers.** The public links read through the record store. The advertising money, the personal layer and `restore/links.ts` name no record or index table.
- **`RECORD_TYPE_MOVING`.** Of the new `catch` blocks, those around the record store or the configuration throw what they do not know on. The Meta set-up treats every 5xx as unsure.
- **Restore.** `personal_users` is `restore` and gets `replace`; `portal_links` and the four tables of advertising money are `keep`. All stand in the manifest and in `export-columns.ts`. The restore tests pass, so 3815 needs no successor.
- **Migrations.** 2001, 4105 to 4109, 4172, 4173, 4700, 4701: no clash; none was edited.
- **Procedures.** Main's bring their rule rows and isolation inputs; this track added none.

## For later steps (in the briefs now)

| What | Step |
|---|---|
| The swap ends public links (place 8 of its locks); rows left out of an export through `ROWS_KEPT_OUT`; a deletion settles advertising money first | TS10BS28 |
| Seventeen rules in `FLEET_RULES` | TS10BS28a |
| This merge's list beside the others | TS10BS33a |

TS10BS28b needs no change: `deleted.ts` is as it was, and `count.ts` got one number for the links.

## Findings

TS10B-F5 stays **open**: main changed neither `kept-again.test.ts` nor `restore/deleted.ts`. It did not fail in this merge's run. TS10B-F3 and F4 were closed before.

## Commands

| Command | Exit | Result |
|---|---|---|
| `pnpm install`, `db:setup`, `db:migrate`, `--target test`, `--target moved --no-generated` | 0 | 10 files each |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | 0, 0, 0 | on the final tree |
| `node tools/checks/frozen.mjs --reviewed` | 0 | on the merge commit; before it three merge lines of main could not be found in git |
| `node autobuild/ab.mjs validate` | 0 | no errors |
| `ERP_CONTRACT=1 pnpm vitest run` on `packages/{db,builder,api-contract,i18n,jobs,permissions}`, `packages/records/test/{move,owner}`, eight folders of `packages/server/test` (all of `isolation`), six of `packages/server-admin/test` (all of `restore`, `lifecycle`, `export-delete`), `packages/config/test/server`, the inbox settings of the client, `tools/{portal,db,test}` | 0 | 42,239 passed, 3 skipped; 1,474 s |
| `pnpm test:moved` on isolation, raw records, portal, personal, records-moving, config server | 0 | 5,729 passed |
| `parts.test.tsx` (changed during the wide run), i18n, fleet, `packages/server/test/jobs` | 0 | 258 passed |

## The full verifies so far

Four full `pnpm verify` runs, all **exit 1**: `109b0ae1ce` (3 failed: one ours, repaired; `shared-list` and `media`, main's), `e78e63b52d` (`media`, `trials/lock-order`), `78ab3ad678`
(`trials/lock-order`) and `9b2951592d` (`restore/swap`, one cause, board order 1152). None of the failures still open then came from this track, and main has since changed all four tests to repair them. No
full run has shown that yet, so steps TS10BS16b to 22 still owe a green one.

## Not done

A full `pnpm verify` (GitHub runs it next), a whole `test:moved`, `test:legacy`, `test:split`, `test:contract:indexed`, browser suites, KPIs, and an independent review of the merge.
