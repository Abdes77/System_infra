STATUS: DONE

Three tests of TUP1 were red after main was merged in. The product was right in all three; only tests, one recording and documents changed.

## 1. The recorded answer (`path 4` of packages/server/test/personal/layout-path.test.ts)

Why: T15I (T15IS01a, 5b77fb8d8f) added fields to companies in the CRM template; apps/client/test/personal-answer.json was recorded before.

What: `WRITE_GOLDEN=1 pnpm test packages/server/test/personal/layout-path.test.ts` writes the file from `cut` and formats it with biome; then the same comparison as before runs on it. Without the switch nothing is written. Every comparison's failure names the command. `WRITE_GOLDEN` is the switch two connector tests already use (there only for a missing file); no product code reads it. `toMatchFileSnapshot` was not taken: an ordinary local run writes a missing file, and it compares text in place of values. The command stands in the head of apps/client/test/personal-layout.test.tsx, in docs/HOWTO.md ("Add a record type to the CRM template", 4) and in the comment of `WRITE_GOLDEN` in .env.example.

Difference of the recording: 87 lines added, none removed, all in the type `company`: the fields `vat_number`, `registration_number`, `country`, `billing_address`, `billing_email`, `peppol_id`, `payment_terms_days`, and one rule (`country` is a two-letter code).

Proof:
- "VAT number" changed to "VAT no" by hand: `path 4` red, the message names the command, the file's sha1 unchanged (e9908200); the same with `CI=1`.
- The command: 6 passed, sha1 439b323f; the command again: 6 passed, the same sha1.
- `biome check` of the file: no fixes.

## 2. `registry 1` of packages/blocks/test/personal-lists.test.ts

Why: main brought ten blocks that had no line. Each has its sentence in `WITHOUT` now, from its settings. Nothing was added to `PERSONAL_LISTS`. No document lists the blocks without a list, so none was changed.

**Finding for TUP2:** `report.list` has `columns`, 1 to 20 ids of fields, the same kind as the `columns` of `list`, which a person may arrange. docs/design/part-47.md section 5 does not name the block. Whether a person may arrange it is open; its sentence says so. Its schema does not refuse a field named twice, which `PERSONAL_LISTS` reads as no list. The other nine have no list of ids of fields or tabs.

Proof: the sentence of `report.compare` taken away: `registry 1` red. The backticks of `calculated` (`report.table`) taken away: `registry 4` red. Both restored.

## 3. `the source guard` of packages/server-admin/test/tenant-access/logged.test.ts

Why: `countLeaversAnew` (packages/server-admin/src/restore/access.ts, TUP1S11) opens the tenant and had no entry.

Decision: the opener is right. `PhaseContext` holds no handle on the live tenant, only on the snapshot; the one in `excludedUsers` is local to that function. The phases beside it (`swappingPhase`, `dropDeletedIndex`) open the tenant for their own change too. It runs in the worker, with no staff request. One entry of kind `own-change`, as `dropDeletedIndex` has; it says that the change logs itself without a name, with the run's id as request. Guard, pattern and product code are unchanged.

Proof: the entry taken away: red. A second `getTenantDb` put into `countLeaversAnew`: red. Both restored.

## On the final tree

- `pnpm test` over layout-path, personal-layout, personal-lists, server-admin tenant-access and restore, and return.test.ts, in one command: 38 files, 416 tests passed. Before that each of the two asked-for commands alone: 2 files, 21 passed; 36 files, 395 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after the other: each ok, exit 0.
- The whole `pnpm verify` was not run.

Deviations: .env.example is changed beyond the task's list, because its comment said `WRITE_GOLDEN` writes one file only.
