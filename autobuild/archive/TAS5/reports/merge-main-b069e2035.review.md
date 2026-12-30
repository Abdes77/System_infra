# Independent review of merge 6be634635 (main b069e2035 into TAS5) and its report ca7ead055

**Verdict: PASS.** No blocking finding. Nothing of either side is lost, doubled or altered beyond the conflicts, no check is weakened, and no
path of TAS5 was found that skips an access rule, hidden field or feature check main introduced. The reviewer did not see the work.

## Findings

| # | Severity | Where | Finding |
|---|---|---|---|
| 1 | low, known | `tools/accept/suites.json:106-110` | The report measured K1 at 284 s; the suite `kpi:k1` is stopped at 240 s, so `accept:run` will probably stop it on this branch. Not made by the merge: `docs/KPI_LOG.md` has the same stop for several tracks. Needs a decision (split or faster suite) before an acceptance run is relied on. |
| 2 | low | `autobuild/kpi.json`, K2 | The K2 reading is main's (23830 cases). K2 was not measured on the merged code; the report says so. Measure it before the track closes. |
| 3 | low | `packages/server/src/share/screen-types.ts` (`jsonbHolds`), `packages/server/src/storable-text.ts` | Two copies of one rule (zero character, half of a surrogate pair). The report names it. Join them in a later step. |
| 4 | note | `packages/server-admin/src/lifecycle/export.ts:113` | An export of a tenant takes tables from the catalog, so it holds the notes and addresses of shares while the rows hold them (30 days). True as reported; it follows main's rule for tenant content. |

## Checked

- **Lines, by script, for the four trees.** No file is in the result only and none is lost. Every file only one side changed is byte-identical to
  that side. For the 24 files both sides changed, each line's count equals track + main - base, except: `kpi.json` (new K1 reading, main's K2), the counts and
  titles in `tenant-tables.test.ts`, the title in `contract.test.ts`, and moved commas or `&&` in `client-role.extras.json`, `testing.ts` and `billing/support.ts`.
- **Lists, track / main / merged, none missing, extra or doubled:** tenant tables 125 / 130 / 132; feature keys 82 / 93 / 94; job registrations 34 / 37 / 38; notification
  kinds 15 / 14 / 16; notification texts 56 / 52 / 60; schema exports 106 / 111 / 113; client-role extras 182 / 208 / 210; excluded keys in `testing.ts` and `billing/support.ts` 56 / 60 / 61.
  `keep` is 66, which is 64 + 2. The isolation world, inputs and job cases of both sides are there.
- **Tests and limits.** No assertion was removed or loosened by the resolution. Frozen files equal main's; the check with `--reviewed` finds 0 exceptions.
- **Roles and the member's policy.** A share and its job both get `heldRoleIds`, configuration version and attributes hash from `accessFor`, so `rights_changed` compares like
  with like; portal roles are left out by the same loader on both sides. `readableType` (`assistant/screens.ts`) takes the configuration, now within the member's own policy, and still removes
  what the policy hides. The procedures read `tenantContext`, so a portal user or an API key cannot call them.
- **Stored totals.** Only `withAccess` sets `fromRequest`. `recipientAccess` does not, and `exportAccess` makes its store without `rollups` or the totals memory, so a copy is counted live under the
  export policy with its hidden fields.
- **Export right, features, tenant status.** `mayExport` and `mayExportTypes` are asked at the share and again in the job. The job reads the features fresh and uses role and attribute caches of its
  own. A tenant that is not `active` sends nothing (`notifications/recipient.ts`).
- **Mail and sign-in.** Main changed none of the mail files TAS5 changed. `tenantMemberByEmail` uses the unchanged `tenantMember`; main's sign-in changes (`sameCodeRefusal`) do not touch it.
- **Errors, audit, JSON.** `mapped` moved and is passed on unchanged. Main's new audit rule is by the object kind `totals`; TAS5's rows count addresses and shares, not records. TAS5 passes JSON texts to
  `::jsonb` parameters, as main's `json-types` check wants.
- **Deletion, export, restore.** `purge_order` and the export read the catalog; both tables of TAS5 are `keep` and have no foreign key.

## Commands

| Command | Result |
|---|---|
| `pnpm test` on `server/test/share`, `given-page`, `kinds`, `tenant-tables`, `shared-screens-table`, client role, `contract` | 17 files, 343 passed |
| `pnpm test` on lifecycle `export` and `delete`, restore `swap` and `functions`, `base-tables`, `audit`, `server/test/email`, `billing-stage` | 29 files, 467 passed |
| `pnpm test` on ten isolation files (tables, jobs, procedures, whole, lifecycle, portal-data, print and others), assistant screens, portal writes | 15 files, 2,169 passed |
| `tsc --noEmit` in `packages/server` | exit 0 |
| `biome lint` on the 68 TypeScript files of TAS5 | exit 0, 2 warnings (`any` in `packages/print/src/report`), no floating promise |
| checks `json-types`, `rollup-importers`, `migrations`, `imports`, `frozen`, `frozen --reviewed` | exit 0 each |

Not run: full `pnpm verify`, full K1, K2, browser suites, slow tests. The report's K1 figures and its account of the `migrate.test.ts` failures were not repeated.

**A slip of this review.** A loop over all files of `tools/checks` also started `run.mjs` and `verify-selftest.mjs`, which are not light, each cut off after 60 s. The second left its planted file
`packages/db/src/zz-selftest-lint.ts` and a `turbo run typecheck` at about 23:47 to 23:49 UTC. The file was removed, the processes had ended, and the tree was clean after it; no commit holds the file. A lint or
typecheck of another session that failed in those minutes should be run again. The same loop showed `tools/checks/report.mjs` red (`docs/BUILD_REPORT.md` against `suites.json`): it is
not in `tools/checks/index.json`, and both files are main's, byte for byte.
