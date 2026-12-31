# Review: merge 6949038ad9 (TINB4 599d3e66cb + main ebb138158a, base 833fdb67bb)

Verdict: PASS. No MUST, no SHOULD. Read from git only; nothing was run.

1. Nothing lost. `base..main` and `parent1..merge` are line for line the same, and so are `base..parent1` and `main..merge`, but for: `autobuild/kpi.json` (K1, K4), the new line in `docs/DECISIONS.md`, the new K1 row in `docs/KPI_LOG.md`. No file deleted on either side, no conflict marker left, the three JSON files met by both sides parse. No archive but TINB4's own differs from main. Ten files were changed by both sides; the only code-side ones are the two catalogs `packages/i18n/locales/en.json` and `ar-XB.json`, in different places.
2. Meaning. No code of the track relies on what main changed:
   - Object store: the track's inbox files only write (`storeSystemAttachment`), but the widget's `completeUpload` (`packages/server/src/files/complete.ts:154`) reads a range after a `stat`. A 404 without `NoSuchKey` there now throws instead of marking the upload failed: the file stays `uploading`, may be tried again, and until then counts in `visitorRoom` (`packages/server/src/inbox/storage.ts`). The safe side.
   - Handing a role on: `coverageOf` and `heldRoles` are gone from the server and have no caller left; the track stores no role for others to act with. `assertMayMerge` uses the caller's policy and `mayAllLinked`, neither touched by main.
   - `workflows.start`: no test, input or matrix of the track expects the old 403; `isolation/workflows.test.ts:306` is about the record, for which 403 stays.
   - Sign-out, build check, SCIM, picture limits, registry time limit: not used by the track's code.
   - Tenant deletion: main changes the kept documents, not the list of tables. The track's three new tables start their key with `tenant_id`, are protected, and have no foreign key that would set an order.
3. The DECISIONS line is true: main's lines first in the three documents, no code conflict, K1 and K4 of the track committed later (17:19 against 15:58 UTC), 4,909 is main's K1 at c517ac8121, and main adds no table, migration, feature key, procedure or security finding (it adds optional inputs to two existing procedures).

NOTE 1: `autobuild/kpi.json` K1 (4,980 cases) and K4 were measured before this merge. Main brings one more isolation case (`isolation/lifecycle.test.ts`), so the merged tree has not been measured at this number.
NOTE 2: the working tree had uncommitted changes (FABLE_OWED, FINDINGS, BUILD_REPORT) during the review; they are not part of it.

Not covered: no test, build, type check or database run; main's own changes were read for their effect on the track, not reviewed anew; browser suites and staff screens; the track's code outside what touches main's part. No fault open in main was found in what was read.
