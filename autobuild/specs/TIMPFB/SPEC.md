# Spec of track TIMPFB: keeping a file for a record

Part 40 (`docs/design/part-40.md`). The detailed design is `docs/design/part-40-settings.md` ("the
design" below; section numbers, P and attack-case numbers are its; "core" is
`docs/design/part-40-core.md`). This track makes the parts that store, scan and attach a file for a
person from a job, and that fetch a file from a fixed host. Nothing calls them yet. Step ids are
`TIMPFBS01` to `TIMPFBS08`. No migration, no feature key. Branch `claude/final-build-timpfb`. Needs:
nothing unmerged. It can start today. The chain rules are `autobuild/CHAIN.md` with the differences
of `autobuild/CHAIN_D.md`.

## Where the track starts

- `tenant.file_objects`, `objectStore()`, `scanFile`, `scanDelaySeconds`, `detectType`,
  `ATTACHMENT_TYPES`, `cleanFileName`, `nameFitsType` and `MAX_ATTACHMENT_BYTES` exist and are used as
  they are. `docs/HOWTO.md`, "Store a file of a new kind", has the rules.
- `packages/server/src/print/outputs.ts` (`attachStart`, `attachUndo`) shows how a file of an own kind
  becomes an attachment that the ordinary save claims.
- `quotaRefusal` of `limits/quota.ts` takes a cache of the caller.
- `egress().request(req, policy)` calls a host under an exact policy; the crawl of the knowledge base
  uses it so.
- Unmerged TINB2 changes `packages/server/src/files/complete.ts` and `system-file.ts`: do not edit them.

## Requirements

- **Q40.547 Keep.** `keepBytes` as 4.2: type from the bytes, name cleaned, size and hash stored; row and
  bytes under the id the caller gives, kind `intake_file`; the same call twice leaves one file. The order and the refusal `taken` as
  in 4.2: bytes that were scanned, or of any other file, are never replaced.
- **Q40.548 Scan.** `scanKept` asks the scanner outside a transaction. It compares
  size and hash of the stored object first. `infected` and, after 24 hours without a verdict or with a
  difference, `failed`: bytes removed, `deleted_at` set, never usable again.
- **Q40.549 Attach.** `releaseForAttach` turns clean, unattached files of that person into kind
  `attachment` with `created_at = now()`; `takeBack` undoes it unless a record claimed the file.
- **Q40.550 Never by hand.** An `intake_file` cannot be listed, downloaded or used as a value.
- **Q40.551 Room.** `storageLeft` asks `quotaRefusal` with the real sum of `file_objects`, own unscanned
  files included.
- **Q40.552 Fetch.** `fetchLink` with the seven steps of 4.2 and attack cases 62, 78 and 79: `https`, port 443, exact host, optional path
  prefix compared after normalising, no redirect, no user name, no IP number, the gate's block of
  private addresses, limits on bytes and time, only status 200, the refusals of `LinkRefusal`.
- **Q40.553 No secret leaves.** `fetchLink` takes and sends no header of the caller. The address, which
  may hold a signature, is in no log line, error or audit entry; an `EgressError` is never passed on
  (case 80).
- **Q40.554 Drop.** `dropKept` marks the row, then removes the bytes; repeating it is harmless.
- **Q40.555 Isolation.** Attack cases 59 to 63 and 75 to 80; a test pins the importers of `fetchLink`,
  `keepBytes` and `releaseForAttach`; K1 inputs for the file kind.
- **Q40.556 A cut** between any two steps leaves nothing that `dropKept` cannot remove, and no file
  with bytes but without a row.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 | whole; cases 59 to 63, 75 to 80 refused | `pnpm kpi:k1 --gate` |
| Fetch | 0 requests to a host not allowed over 500 generated addresses | `pnpm test packages/server/test/kept-files/fetch-link.test.ts` |
| Cuts | stopped at every step: Q40.556 holds | `pnpm test packages/server/test/kept-files` |

## What changes for people using the app

Nothing.

## Independent review

Step TIMPFBS07, by an agent that did not see the work (opus at high; its line in
`autobuild/FABLE_OWED.md`). It examines the TIMPFB points of section 6. It opens a new way for files and for outgoing requests: the track does not merge without it.

## Frozen clauses changed

None. If one seems needed, stop and report.

## Out of scope

- Tables, jobs and procedures of the import (TIMPF). Which hosts are allowed (TIMPFV).
- Any change to `files.*`, `files.sweep`, the record store or the connector gate.

## Decisions taken by default

P19, P20 and P23 of the design, with their reasons there. The folder is called `kept-files` so that it is not taken for the package `@erp/intake-files`.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPFBS01 | What exists | build | A report on the parts named above; which checks list file kinds | sonnet, medium | opus, medium | Q40.547 |
| TIMPFBS02 | Attack cases first | test | `test/isolation/kept-files.test.ts`; they fail until S03 to S05 | opus, high | opus, high | Q40.550, Q40.555 |
| TIMPFBS03 | Keep, scan, drop | build | `keep.ts` | opus, high | opus, high | Q40.547, Q40.548, Q40.554 |
| TIMPFBS04 | Attach and room | build | `attach.ts`, `storage.ts`; a test through `store.update` with an attachment field | opus, high | opus, high | Q40.549 to Q40.551 |
| TIMPFBS05 | Fetch | build | `fetch-link.ts` with a fake host | opus, high | opus, high | Q40.552, Q40.553 |
| TIMPFBS06 | Cuts | test | Every step stopped and repeated | opus, high | opus, high | Q40.556 |
| TIMPFBS07 | Harden: independent review | harden | Findings repaired, each with a test | opus, high | opus, high | Q40.547 to Q40.556 |
| TIMPFBS08 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs; ARCHITECTURE (files), HOWTO ("Attach a file from a job"), BUILD_REPORT, DECISIONS; the "ready" message with its `Deploy:` line (nothing to do) and the deleted-files reading | sonnet, medium | opus, medium | all |

Order: S01, S02, then S03; S05 needs only S02; S04 after S03; then S06 to S08.
The gates of the build steps are the step's own checks plus `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check` and the report line `Verify: exit 0`
(`autobuild/CHAIN_C.md`, difference 8).
