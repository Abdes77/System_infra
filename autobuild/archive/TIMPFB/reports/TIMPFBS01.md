STATUS: DONE

# TIMPFBS01: What exists

Every line number below was read on 2026-12-22 in this tree. Paths without a prefix are under `packages/server/src/`.

Verify: exit 0 in 1574 s

`.tmp/verify-TIMPFBS01.log` ends in `exit 0`: 1402 test files passed, 26 skipped; 50740 tests passed, 46 skipped.
Command: `mkdir -p .tmp && { echo "start $(date +%s)"; pnpm verify; echo "exit $?"; } > .tmp/verify-TIMPFBS01.log 2>&1`

## Done when
- The four headings `Parts:`, `File kinds:`, `Differences:` and `Shared lists:` follow, each with its table or list.
- Every row and difference carries `path:line`.
- Nothing but this report changed: `git status --short` printed nothing before the report was written.
- `Verify: exit 0`, from a full run on the unchanged code (above).

Parts:

| Need | Existing code | Result |
| --- | --- | --- |
| type, name | `files/detect.ts`: `DETECT_BYTES` :15, `FILE_STATUSES` :20, `ATTACHMENT_TYPES` :33, `extensionOf` :82, `nameFitsType` :89, `cleanFileName` :104, `detectType` :161 | confirmed |
| bytes | `adapters/object-store.ts`: `MAX_ATTACHMENT_BYTES` :30, `ObjectStat` :79, `ObjectStore` :96 (`stat`, `readRange`, `read`, `write`, `remove`), `objectStore` :221 (null when there is no store) | confirmed |
| scan | `adapters/scan.ts` `scanFile` :55, `ScanResult` :21; `jobs/file-jobs.ts` `SCAN_GIVE_UP_SECONDS` :48, `scanUpload` :220 (ask outside a transaction, one commit guarded on `status = 'scanning'`, then remove the bytes, then set `deleted_at`) | confirmed; `scanUpload` itself reads only `kind = 'attachment'` (:229, :262), so it is a pattern, not a call |
| kind changes | `print/outputs.ts` `attachStart` :522 (update :531), `attachUndo` :611, `ATTACHMENT_KIND` :490; `packages/records/src/store/attachments.ts` `claimFiles` :55 (claim update :84-93) | confirmed |
| room | `limits/quota.ts` `STORAGE_BYTES` :62, `QuotaUsageCache` :103, `quotaUsageCache` :155 (takes its own `read`), `QuotaContext` :221, `quotaRefusal` :242; row shape `UsageNow` at `packages/db/src/contract.ts:283`; `usage-sweep.ts` `storageBytes` :69 | confirmed; corrected: the sweep is `packages/server/src/usage-sweep.ts`, not under `limits/`, and `storageBytes` is not exported |
| fetch | `adapters/egress.ts` `egress` :205 (test override, then `FAKE_EGRESS_DIR` fake :208, then environment), `setEgressForTests` :243; `packages/egress/src/types.ts` `EgressPolicy` :5, `EgressErrorCode` :49, `request` :85; caller: `knowledge/crawl-job.ts:293-294` passes `egress()` and `sitePolicy` (`knowledge/site.ts:54`), `knowledge/crawl.ts:231` calls `gate.request` | confirmed; the gate returns a 3xx as a response when `maxRedirects` is 0 (`packages/egress/src/request.ts:621`) and throws for `timeoutMs` above `MAX_TIMEOUT_MS` (`check.ts:10`, :110) |
| writes, ids | `commitChange` `packages/db/src/write-path.ts:273`; `newId` `packages/db/src/id.ts:9` (export `@erp/db/id`) | confirmed; corrected: `Change` is at `packages/db/src/contract.ts:827` and `Actor` at :802 (:800 is the section comment above them) |
| fakes | `packages/egress/src/testing.ts` `createTestEgress` :37, `startTestServer` :137; `packages/server/test/files/support.ts` `useLocalStore` :10, `useS3Store` :21, `sha256Hex` :28, `bytesOf` :31; `jobs-support.ts` `inTenant` :12, `fileRow` :54 (takes `kind`), `fileState` :101, `hasBytes` :112, `writesOf` :116, `contextOf` :134; `packages/server/test/procedures/support.ts` `crmWorkspace` :93 | confirmed |

File kinds:

The kinds in use are `attachment`, `logo`, `print_output` and `report_export`. No database constraint limits them: `packages/db/migrations/tenant/0305_file_objects.sql` constrains only `size` and `status`, and no other migration names the table. It also revokes delete (rows are only marked).

| Place | Kinds it lists or filters |
| --- | --- |
| `adapters/files.ts:22` `OBJECT_FILE_KINDS` (used :84, :167; `tools/files/move-logos.ts:86`, :98, there on the older table `tenant.files`) | `logo` only |
| `procedures/files.ts:126`, :203, :249, :285 (fail, complete, pending) | `attachment` |
| `packages/records/src/store/attachments.ts:88` (claim), :202 (files read through a record, so `files.info`, `files.download`) | `attachment` |
| `procedures/csv.ts:144` | `attachment` |
| `jobs/file-jobs.ts:196`, :229, :262, :301, :379 (scan and sweep) | `attachment` |
| `jobs/print-outputs-cleanup.ts:75`, :92, :107, :206, :208, :231, :242 | `attachment`, `print_output`, `report_export`, each joined to or listed from print outputs |
| `print/outputs.ts:37`, :39, :490 (constants), :284 (insert), :531, :583, :620 | `print_output`, `report_export`, `attachment` |
| `packages/records/src/store/attachments.ts:72`, :109 (detach) | no kind; matched by record, so only a file a record claimed |
| `procedures/files.ts:159-160` (uploading count) | every kind |
| `usage-sweep.ts:72-73` (daily storage) | every kind |
| `packages/server-admin/src/procedures/export.ts:194` (staff export), `packages/server-admin/src/restore/count.ts:542` (restore count) | every kind |
| `packages/db/src/tenant-tables.ts:42` (restore rule) | the table as a whole |

`intake_file` needs no line in any of these. Its bytes are written with `objectStore()`, not `storeFile`, so not in `OBJECT_FILE_KINDS`. Every filter on a kind leaves it out, which is what Q40.550 asks, and the all-kind places cover it. `files.sweep` will never clean it up (`jobs/file-jobs.ts:301`). The other `kind = '` hits of the brief's grep are other tables (email settings, inbox channels, audit `object_kind`, domains).

`docs/HOWTO.md`, "Store a file of a new kind", step 5, asks for an isolation input. TIMPFB adds no procedure and no job, so no entry in `isolation-inputs/` or `isolation-jobs/` is forced; the cases go in `packages/server/test/isolation/`, which `pnpm kpi:k1` runs as a whole (`tools/kpi/k1.mjs:19`).

Differences:

1. Confirmed. The count in `files.uploadStart` filters on tenant, person and `status = 'uploading'` only, with no kind and no `deleted_at`: `procedures/files.ts:159-163`, `MAX_UPLOADING_PER_USER` 50 at :53.
2. Confirmed. `detectType(firstBytes, claimedType, options)` returns null without a claimed attachment type and judges `firstBytes.subarray(0, DETECT_BYTES)`: `files/detect.ts:161-168`, `DETECT_BYTES` 4096 at :15.
3. Confirmed. `sha256?` is at `adapters/object-store.ts:83` (S3 `stat` :361 adds it only when the store returns one); `files.uploadComplete` passes when either hash is missing: `procedures/files.ts:220`.
4. Confirmed. `status not in ('uploading', 'failed')` and `deleted_at is null`: `usage-sweep.ts:72-73`. `scanning` rows are counted.
5. Confirmed. `quotaRefusal(ctx, key, add)` reads `(ctx.cache ?? processCache).usageNow`: `limits/quota.ts:242-252`; `cache` is a field of `QuotaContext` (:221). It refuses when `used + add - 1 >= limit`, and in `observe` mode counts `over.<key>` and answers null.
6. Confirmed. No event, or an empty list, throws `InvalidChangeError`: `packages/db/src/write-path.ts:167-169`.
7. Confirmed. `attachStart` sets kind `attachment` and `created_at = now()` (`print/outputs.ts:531`); a hand upload is inserted as `attachment` (`procedures/files.ts:168-171`) and both are claimed by the same update (`packages/records/src/store/attachments.ts:84-93`). Once released, a file is also listed by `files.pending` (`procedures/files.ts:285`) and swept by `files.sweep` if no record claims it within 24 hours of `created_at` (`jobs/file-jobs.ts:326-327`).
8. Confirmed. `packages/server/src/files/` holds `detect.ts` only: no `complete.ts`, no `system-file.ts`.

Shared lists:

No line is needed, neither for a new folder `packages/server/src/kept-files` nor for an export without a caller.
- `tools/checks/index.json` has no unused-export check, and the repository has no `knip` configuration.
- `.dependency-cruiser.cjs` works on apps and packages, not on folders inside `packages/server`; `packages/server` may already import `db`, `records`, `egress`, `config` and `api-contract`. The only rules on subfolders of the server concern `portal/` and the staff packages.
- `tools/checks/egress-only.mjs` bans network modules and the test seams in server source. `kept-files` calls `egress()` and needs no entry in `egress-allow.json`; `setEgressForTests` and `@erp/egress/testing` stay in test folders.
- `quota-sites` checks contract procedures only; TIMPFB adds none.
- `packages/server/package.json` `exports` needs no new entry for tests or callers inside the package.
- New tests under `packages/server/test/kept-files/` are picked up by the node projects (`nodeInclude`, `vitest.config.ts:52`, used :689).

Code search (rule 14): none; this step writes no code.

Deviations:
- The first full verify run was stopped by SIGTERM when the container restarted (no `exit` line, no failing test). It was run again from the start with the same command, and that second run is the one reported.
- The full verify took 1574 s, above the 1150 to 1370 s the brief expects.
- No line added to `docs/DECISIONS.md`: nothing needed choosing, and the brief allows only this report to change.

Skipped: none.
