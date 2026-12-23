STATUS: DONE

# TADIS05b: origins and receipts, deleting and keeping

Verify: exit 0 (joined run of 05a, 06a, 07a, 10a, 05b, 10b, 11a, 12a)

New: `packages/server/src/origins/clean.ts`, `keep.ts`, `jobs.ts` (344 lines), `packages/server/test/origins/clean.test.ts`,
`keep.test.ts`, `packages/server/test/isolation-jobs/origins.ts`. One import and one line in `packages/server/src/jobs/index.ts`,
lines at the end of `docs/DECISIONS.md`.

## Done when

`pnpm test packages/server/test/origins/clean.test.ts packages/server/test/origins/keep.test.ts
packages/server/test/isolation/jobs.test.ts`: `Test Files 3 passed (3)`, `Tests 99 passed (99)`.

- `clean.test.ts`: `new`, `waiting`, `writing`, each with a record made and with a record found; `done`, `test`, `refused`,
  `expired`; a made record whose receipt was parked for billing (in `role-20`: after the bill is paid it is `done` and nothing is
  left to write); the event twice; a record of another tenant; the same lead offered again (0 rows). Also: a rolled back caller, an
  origin that is being written while the record is deleted, payloads that name no record, no write for a record without traces.
  The attack cases delete a real CRM lead and run the job through the real dispatcher and runner.
- `keep.test.ts`: the instant of each period and the last one before it (a day count: its day); an old receipt with a record and no
  end, also after ten years; one with a `left_box`, before and after its record is deleted; 2,500 rows in slices of 1,000 with a
  stop after the first, finished by the job (`again`, `done`); every "nothing due" counts audit and outbox rows before and after.
- `isolation-jobs/origins.ts` has both jobs; B and C hold rows just as old, and of the records the events name. The entry fails
  when the job did nothing for A.
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (2536 cases, 0 failed; ... tenant jobs covered 51 of 51)`, exit 0. **The first run had 1
  failed case.** The KPI deletes its report and prints no name, so I do not know which. Three later runs of the whole suite (two of
  them without the KPI, one with it) had 0 failed, and five more runs of `jobs.test.ts` with the origins tests passed. Written down
  as TADI-F1 in `autobuild/FINDINGS.md`.
- `node autobuild/steps/tadi-checks.mjs free`, `attacks TADIS05b`, `scope TADIS05b`: each `ok`. Cases run: leaks-13,
  foreign-ids-14, role-19, role-20, role-21. None moved.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.

The repository's typecheck does not read `packages/server/test`; the test files were checked once with a temporary configuration
(removed). It found one error in `clean.test.ts`, which is repaired; that configuration was not run again.

Rule 14: nothing searched for, the step is platform-specific. Used from the repository: `defineJob`, `defineSchedule`, `onEvent`
(`@erp/jobs`), `commitChange`, `BULK_BATCH_ROWS` and `SLICE_MS`, `isUuid` and the lock of `origins/store.ts`; in the tests
`leadTenant`, `plainTenant`, `runJobsUntilIdle`.

Provides:
- `origins/clean.ts`: `eraseOrigins(tx: TenantWriteTx, typeId: string, recordId: string, now: string): Promise<Erased>`;
  `cleanRecord(db: TenantDb, input: CleanInput): Promise<Erased>`; `Erased = { origins: number; receipts: number }`;
  `CleanInput = { typeId; recordId; now; actor; commit? }`
- `origins/keep.ts`: `keepSlice(db: TenantDb, now: string, options: KeepOptions): Promise<Kept>`; `KeepOptions = { actor; rows?:
  number; stop?: () => boolean }`; `Kept = { counts: Record<string, number>; more: boolean }`; `CLICK_DAYS`, `RECEIPT_WAIT_DAYS`,
  `ORIGIN_MONTHS`, `RECEIPT_MONTHS`, `DAY_COUNT_MONTHS`, `FORM_MONTHS`
- `origins/jobs.ts`: `registerOriginJobs(): void`; `ORIGINS_CLEAN_JOB`, `ORIGINS_KEEP_JOB`, `ORIGINS_KEEP_EVERY_SECONDS`
- `origins/store.ts`: `lockRecord(tx: TenantReadTx, typeId: string, recordId: string): Promise<void>`
- the events `origins.cleaned { typeId, recordId, origins, receipts }` and `origins.kept` (counts by rule)
- `test/origins/support.ts`: `receipt`, `insertRows`, `receiptOf`, `writesOf`, `tracesOf`, `PERSON`, `fieldsBox`, `leftBox`,
  `personKeys`

For later steps:
- TADIS12a: a transaction that locks a receipt and writes an origin locks the receipt first (`eraseOrigins` does the same), else
  the two can block each other. A receipt reset while it is in `writing` keeps `person_keys`.
- TADIS05c: `writeOrigin` does not ask whether the record still exists. An origin whose writing begins after the record was
  deleted and `origins.clean` ran stays until its 25 months are over.
- TADIS09c: the marked place is the first line of `keepSlice`, before the look that ends early when nothing is due.

Deviations:
- `packages/server/src/origins/store.ts` (not in "Owns"): `lockRecord` is exported and takes a reading transaction too, so that the
  cleaning waits for an origin that is being written.
- `packages/server/test/origins/support.ts` (not in "Owns"): the helpers above, used by both test files and the isolation entry.
- `autobuild/kpi.json` was written by the KPI (51 jobs); `autobuild/FINDINGS.md` has the line TADI-F1.
- `eraseOrigins` has a fourth argument `now` (for `done_at`), as every function of the step takes `now`; the brief names three.
- The brief empties `person_keys` in every receipt of the record. One in `writing` that found an old record keeps them until it is
  written: they keep a second lead of the same person waiting, else two records could be made.
- `click_id` is emptied wherever `fields_box` is. A receipt that is not at its end and names a record is not deleted after 25 months
  either: its answers are in no record yet.
- `origins.clean` writes no audit row or event for a record without origin and receipt.

Skipped: none.
