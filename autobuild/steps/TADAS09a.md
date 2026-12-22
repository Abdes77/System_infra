# TADAS09a · Size of a picture

- Mark: free. It uses nothing of TADK, TADS, TADW, TADH or TADP, copies and guesses nothing of them, and reads no budget. Why
  `pnpm verify` is green without them: A module without a caller passes; `image-dimensions` is a dependency of `packages/server`
  already.
- Requirements: Q41.1422. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1422`
- Independent of (may be built beside; contract file, section 7): TADAS02a, TADAS02d, TADAS03a, TADAS04a, TADAS04b, TADAS04c,
  TADAS10a.

## Outcome

Code can say whether a file is a clean file of this tenant and, for a picture, which aspect ratio its bytes have, without
loading more than it needs.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- packages/server/src/adapters/object-store.ts lines 44 to 112 and 165 to 180 (`readRange`)
- packages/server/src/procedures/builder.ts lines 70 to 125 (`imageDimensionsFromData` in use)
- packages/server/test/files/support.ts; packages/server/test/files/scan-job.test.ts lines 1 to 80 (a file row and its bytes in
  a test)

## Owns

- packages/server/src/advertising/planner/pictures.ts
- packages/server/test/advertising/planner/pictures.test.ts

## Do not change

- packages/server/src/adapters/**, packages/server/src/files/**.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- `cleanFile(db, id): Promise<{ id; contentType; size } | null>`: a row of this tenant, `status` `clean`, `deleted_at` null; a
  malformed id: null.
- `pictureSize(db, file): Promise<{ width; height } | null>`: `image/png`, `jpeg`, `gif`, `webp` only; the first 65,536 bytes;
  when they do not show it, the whole file up to 6 MiB (6,291,456 bytes); larger, unreadable, or no store configured: null,
  never an exception for bad bytes.
- `ratioOf<T extends string>(size, ratios: readonly T[]): T | null`: a ratio is text such as `1.91:1`; the nearest within 2 %,
  else null. The list comes from the caller, so no type of the kernel is needed.
- A JPEG that stands turned by its EXIF orientation: read in the package whether it takes that into account, and say it in the
  comment and the report; do not write a parser for it.
- No SQL outside the tenant handle, no read inside a transaction.

## Done when

- `pictures.test.ts`: each of the four types; a JPEG whose size stands behind 65,536 bytes of metadata; over 6 MiB; cut-off and
  wrong bytes; ratios at 1.9 %, 2 % and 2.1 % off; scanning, infected, deleted files and a file of tenant B: null
- the other commands of the gate pass:
  `node autobuild/steps/tada-checks.mjs tests packages/server/test/advertising/planner/pictures.test.ts`,
  `node autobuild/steps/tada-checks.mjs free`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS09a` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Size:`

## Out of scope

- What staff named, the kinds that need pictures, a video's ratio (TADAS09b).

## Review

By an agent that did not see the work, on Opus at high effort. Tenant check, limits, and that a broken picture cannot stop a
run. A reviewer does not run the full `pnpm verify`.
