# TS9CS05e · Repairs of the Fable review of TS9CS05c

## Outcome

No refusal by the tenant's work limit turns into an empty table in a report file, whoever holds the places; both builds of one export cover the same moment; and two proofs of TS9CS05c test what their names say. The review (25 December 2026) read the code and ran nothing: prove each fault with a red test first. A fault that TS9CS05c's own review has repaired already is reported as such, not repaired twice.

## Read

- autobuild/steps/TS9C-common.md; autobuild/reports/TS9CS05c.fable.review.md; autobuild/reports/TS9CS05c.md and TS9CS05c.review.md; autobuild/steps/TS9CS05c.md, `Interfaces` (still in force)
- packages/server/src/reports/export.ts (`noticing`, `lastWord`, `firstWhole`, `exportReport`), packages/server/src/reporting-as-of.ts, packages/server/src/print/build.ts (`now`), packages/server/src/print/load.ts (`whyEmpty`, a failed list becomes an empty one; what it reads without the store)
- packages/db/src/tenant-work.ts (the limit, read only); packages/server/src/jobs/reports-export.ts (which errors are tried again, read only)
- packages/server/test/reports/export-reporting.test.ts: `holding`, `withOnePlace`, `copy-late-refusal:`, `copy-cap:`

## Owns

- packages/server/src/reports/export.ts, packages/server/src/reporting-as-of.ts
- added cases, and the one changed case named below, in packages/server/test/reports/export-reporting.test.ts
- docs/THREAT_MODEL.md, the row TS9CS05c added only; docs/DECISIONS.md, lines at the end

## Interfaces

1. **Work limit.** A build that met `TenantBusyError` gives no document in any case, not only while two builds of this export run or a read given up is held: the places may be held by another export or request of the tenant. When no other document comes, the export fails with `TenantBusyError` and the job tries it again. A copy's build that ended alone after such a refusal begins no second build. This also holds for an export without a copy: there too the empty table was wrong. Say so in docs/DECISIONS.md.
2. **One moment.** `now` is fixed once per export (`input.now`, else its start) and given to both builds.
3. **One tenant.** `trackingAsOf(db, own)` throws when `own.tenantId` is not `db.tenantId`.
4. **Words that match the code.** A build given up may still read people, entity names and images on the database itself until its next look at the deadline, and a read that waits for its transaction when it is given up still begins it. Correct the sentence of the threat model that says less, and the comment of `giveUp` if it does. Do not change packages/server/src/print.
5. **Written down, not repaired** (docs/DECISIONS.md, one line each): one build can hold more than one place, because the loader reads some things side by side, so a hung copy may leave the second build without a place and the export is then tried again; the build on the database itself that lost runs on to its next check and its running statement to its limit, and every export slower than its part on the copy costs the database itself one build.

## Tests, names with these tags

- `copy-cap-other:` one place, held by another read of the same tenant (not of this export) while the export's list is asked on the copy: the export rejects with `TenantBusyError`, never a file with an empty table. A second case: the same without a copy. Both red on the old code
- `copy-refused-late:` the copy refuses its last read about half way through the export's time, while the second build is held; the second build is let go only after the refused read has settled: the file equals the one without a copy, has no "Data as of", and the test proves that the refusal came before the export ended
- `copy-late-refusal:` stays, with its refusal at 50 ms before the deadline; if the export ends before the refusal arrives, make the second build end after it, so that the case tests its name. This is the one existing case that may change, and only to become stricter
- `one-now:` without `input.now`, the two builds get the same `now` (seen at the seam)
- `own-tenant:` `trackingAsOf` with a handle of another tenant throws

## Done when

- `pnpm test packages/server/test/reports packages/server/test/csv packages/server/test/print packages/server/test/isolation/reports.test.ts packages/server/test/isolation/reports-copy.test.ts` passes
- `node tools/checks/frozen.mjs` and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass
- the report has `Reused:`, `Deviations:` and `Red first:` (the failures of both `copy-cap-other:` cases on the old code; for the others whether a red run was seen). No full `pnpm verify` here: the next step runs it to its end on this code

## Out of scope

- An empty table after a list that failed for another reason (finding TS9C-R1), cancelling a running statement (it needs packages/db/src), docs/ARCHITECTURE.md (TS9CS12).

## For the reviewer

Look for a path on which a build that met `TenantBusyError` still gives the file, an export that is now tried again although it got its document from the other build, and an error of the copy's build alone whose meaning changed.
