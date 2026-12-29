# T15D merge 3: independent review

Reviewed: merge 80a0abf1b (81414c9e8, track T15D, and f1fd90d20, main) and its follow-up 4a08ca79f.

**Verdict: the merge is sound. No source file and no test was changed.** Two files differ from 4a08ca79f:
`docs/DECISIONS.md` (one record line made exact, finding 1) and `autobuild/kpi.json` (written by the K1 and K2 runs).

Frozen files reviewed: `docs/contracts/records.md` and `docs/contracts/tenancy.md`.

## Findings

1. **Minor, repaired.** The change record of sha256 5c8dd89d (`docs/contracts/records.md`) said the two sides were
   "joined unchanged". `git show --remerge-diff 1781bef8e` shows one place where they were not: in §1.5 the two
   sentences on what creates a typed table became one, with the words "(these are no entries of `TYPED_TABLES`)" added.
   The meaning of both sides is kept. The record now says so.
2. **Time caps missed, not repaired.** Both suites pass; both ran over their cap in every run (times below). The
   merge adds 54 of 3430 cases to K1 and 48 of 19621 to K2, against main's figures in `autobuild/kpi.json`. Main
   alone was not timed here. `docs/KPI_LOG.md` already has K1 at 325 s without part 15 (T12ES18). No limit was raised.

## 1. Lines lost: none

For each of the 25 files both sides changed, the lines each side added and removed since the merge base 3787409287
were compared with what the merge has against the other parent. Every difference is one of these:

- lists and conditions joined at their end (a comma or `&&` on main's last line), one test title that names both sides' keys;
- counts, which are the real ones: 60 keep in all, 58 without the two feed tables, 56 restore, 7 guard. The test that
  compares the list with the database catalog passes, and it failed when an entry was taken out (fault 2);
- `swap.test.ts`: tenants `s` (main) and `v` (track) are both seeded, and both are in the last check of the stage;
- `docs/DECISIONS.md`: two older merge lines became change records, two merge lines were added;
- `tools/contract-frozen.json`: the hashes of the joined files;
- `autobuild/kpi.json`: main's figures were taken.

Outside those 25 files, the merge itself changed only `packages/api-contract/openapi/v1.json` (generated; `autoNumber.at`).

## 2. Meaning

- **API keys.** A temporary test ran a key and a member of the same role against the invoice types. Both got the same
  answers: a tax row is 403, a posted invoice is `document_posted` on update and on remove, a hidden field is never
  shown and a value sent for it is ignored (permissions.md §4.1). The key's create sent status, number and total; all
  were dropped and a draft was made. `finance.periods.list` is 404 for the key (not in the public API), 200 for the member.
- **Webhooks.** The payload of `record.updated` for a posted invoice, made with the endpoint's role, held the number and
  not the hidden note. The payload reads the record through the store, so typed tables are covered. `finance.*` topics
  are not defined as webhook events, so none is sent. Nothing posts documents in the product yet; the step that does
  must emit `record.updated`, as the head of `packages/records/src/store/documents.ts` says.
- **Assistant files, kept files, file sweeps.** All of them select their own file kinds; none takes kind `document`.
- **Company sign-on.** It touches no table or path of the track.
- **`packages/records`.** Main changed only `store/totals.ts`, which the track did not.
- **Restore.** Main's `lockBeforeSwap` runs first, then the track's locks and fingerprints of the guard tables, then the
  swap. Both sides' cases pass in one file.
- **Audit log.** The `document_render` case is in place beside main's cases (fault 1).
- **Isolation world.** `world.ts` and `whole.ts` are main's, byte for byte; the only difference from main in that folder
  is `part-15.test.ts`. K1 covers 128 of 128 tables, and part 15's comparisons are real (fault 3).
- **Migrations.** On scratch databases: main's files first and then the merged set, and the merged set on an empty
  database. The two schema dumps are identical (34585 lines), and a further run applied nothing. This compares schema,
  not a database holding tenant data.

## 3. Frozen files

- `docs/contracts/records.md` and `docs/contracts/tenancy.md`: against each parent, the change is exactly the other
  side's, line for line, and nothing else.
- Record of f2178b62 (`docs/contracts/tenancy.md`): true. 1781bef8e had a conflict in §1.4 and §1.5; the result is T14N's
  text with the track's five tables added to §1.4 and nothing else. Its parents hold 9cc74259 and 3551e7cf, and a merge line of main also names 3551e7cf.
- Record of 5c8dd89d (`docs/contracts/records.md`): true after finding 1. Its parents hold 0687d956 and bf6a1db8, and a
  merge line of main also names bf6a1db8.
- The two merge lines at the end name the hashes of the two parents and of the files on disk.

## 4. Faults planted, each seen red and taken out

1. `audit.ts` without the `document_render` case: 1 test of `audit.test.ts` failed (size and hash shown).
2. `rt_invoice_tax` out of `TENANT_TABLES`: 2 tests of `tenant-tables.test.ts` failed.
3. `rt_invoice_line` left out of the fingerprint in `world.ts`: 11 of 14 tests of `part-15.test.ts` failed
   ("compares nothing of 1 of 128 tenant tables: rt_invoice_line").

## Times

| Run | Result | Time | Cap |
| --- | --- | --- | --- |
| `pnpm verify` (not run by me; log read) | exit 0; 84588 tests passed, 62 skipped, 0 failed | 2957 s | - |
| `pnpm kpi:k1 --gate` | 0 leaks, 3430 cases; tables 128 of 128, procedures 296 of 296, jobs 65 of 65 | 362 s, second run 339 s | 240 s, missed |
| `pnpm kpi:k2 --gate` | 100%, 19621 of 19621 | 126 s, second run 106 s | 100 s, missed |

The verify ran on 4a08ca79f, before the one-line change of `docs/DECISIONS.md`.

## What I ran

- K1 twice and K2 twice, one at a time: pass, over the cap.
- 21 test files together: 505 tests passed. They are the tenant tables, documents, audit, part 15 of K1 and of K2,
  `whole`, restore swap, API contract, OpenAPI and webhook payload matrix tests.
- The temporary test of an API key, a member and a webhook on invoices: passed, removed.
- The migration comparison: identical, scratch databases dropped.
- The three faults: red, taken out.
- `node tools/checks/frozen.mjs` and the same with `--reviewed` (with a draft of this report in place): ok, 53 files.
- `pnpm check`, after the change of `docs/DECISIONS.md`: ok.

## What I read

- The remerge diff, and both parents' differences for the shared files.
- `restore/swap.ts` and `replay.ts`, `procedures/audit.ts`, `finance/*`, the webhook event and payload code, API key access,
  the public contract filter, assistant and kept file queries, main's changes to `packages/db/src` and `packages/records/src`,
  and most of the track's changes to `packages/records/src` (not the rest of `store/documents.ts`, nor `links.ts` and `numbering.ts`).
- Migrations 1510 and 1515 whole, 1511 to 1514 by their protection and trigger lines.
- The history of both frozen files and the frozen check.

Open point: K1 (339 to 362 s) and K2 (106 to 126 s) miss their caps of 240 s and 100 s on this machine; the acceptance run will stop them unless the suites get faster or the owner of the caps decides otherwise.
Open point: no permanent test covers an API key or a webhook on the invoice types; the temporary test passed, and the step that brings the invoicing template is the place to add one.
