# Review of TS9CS05b

One problem found and corrected, in a document. No change to code, tests or contracts.

1. **Low, corrected.** `docs/THREAT_MODEL.md`, row `ST-1 (TS9B)`, still said that only the `store.totals` of a signed-in request reads the stored rows. Since this step a report export does too, in a job, under the export rule of the person who asked. The builder reported it and left it because the brief owns the row `ST-4` only. No later step owns the file, so a false sentence would have stayed in the control column of a security row. The row now names the report export and its proof (`stored-hidden:`). No test: it is a sentence.

## Checked, by reading the code

- **The person's own rule decides, at run time.** `exportReport` builds the access from the roles held now. `exportAccess` narrows it with `actionPolicy(..., 'export')`, and `totalsWithRollups` reduces that rule on every call; a rule that does not reduce is answered live. Hidden fields are refused before stored rows are read. `stored-hidden:` requires "Figures as of" in both tables, so it cannot pass on a live answer.
- **Nobody else got `rollups`.** `print/render.ts`, `print/email.ts` and `procedures/print.ts` pass no option. `context.ts` still sets it for a signed-in request only. `explainTotals` is not passed to an export.
- **What the removed guard protected.** Its reason was the time claimed on a copy that is behind; `computedAt` is now the earlier of the old value and `tx.asOf`. The totals memory (`store/totals.ts`) and the kept readiness of computed fields (`store/computed.ts`) keep their own `readsCopy` checks. A definition the copy still holds after a schema change is refused by `defHash` and `definitionAdvice`, as on the database itself. `records.exportCsv` asks no totals.
- **`tx.asOf`** is taken by `packages/db/src/reporting.ts` before or at the replay position, and is cached for a short time, so it errs to the older side. After a fall-back to the database it is the start of the run that answered.
- **Both contract sentences agree with the code.** With nothing pending, `computedAt` is at most `asOf`. With a change pending, the last pass is at most 120 seconds before the time of the read, so also before `asOf`. With `fresh`, stored totals answer only when the copy knows of nothing pending; otherwise the live answer of the copy holds what was committed up to `asOf`.
- **`reporting-handle-live:`** has a new expectation, as the brief orders, and is not weaker for what stays live: it checks the refusal while a field is not ready, the statements sent, and that the memory is neither asked nor filled.

## Changed frozen files of the step

- `docs/contracts/permissions.md` (§5.2, "Age")
- `docs/contracts/records.md` (§6.7, the point on `computedAt`)

Both sentences are those of the brief, each has its record line in `docs/DECISIONS.md`, and `tools/contract-frozen.json` matches. This review changed neither.

## Run in this review

- `pnpm test` on `export-reporting.test.ts`, `store-answer.test.ts`, `part-10b.test.ts`, `isolation/reports.test.ts` and `isolation/reports-copy.test.ts`: 5 files, 463 tests passed.
- `node tools/checks/frozen.mjs`: 54 frozen files match. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Not run again: the full `pnpm verify` and `pnpm test:replica`. The only change is a sentence in a document (TS9C-common.md, "Reviewers"); for both I rely on the builder's report and on reading `store.replica.test.ts`.

Left as it is: `docs/ARCHITECTURE.md`, "When an answer comes from stored totals", still says that jobs and a store on a reporting handle count live. It is on the list of paths not to change, and TS9CS12 is briefed to replace those sentences.
