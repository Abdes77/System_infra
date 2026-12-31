# Review of TIP14S05b · Acceptance and documents

The step's own changes are commit ad9a9e468 (documents, readings, two raised floors); the rest of the named
diff is the merge of `main` f91b68c12 (6913baba3), whose content was not reviewed again.

## Found and changed

1. **Medium, docs/HOWTO.md, "The orders in use".** The table claimed to give the orders of the designs but had
   only those of parts 48, 50 and 54. Parts 49, 55, 56 and 57 and the specs of TSAL1, TSAL5, TSAL8, TSAL9,
   TSHO1, TSHO11 and TSHO12 fix orders too, so a later module could have taken a used number. The missing rows
   and numbers are added (places `sale`, `offer` and `supplier_bill` are new), and a sentence says that a panel
   named without an order is not in the table.
2. **Medium, docs/BUILD_REPORT.md, "Not solved", the place for the page of a deal.** The brief (point 8) asks for
   the reason; it stood only in `autobuild/handoff/TIP14.md`, which is deleted at the archive step. Now said: the
   check `no-crm-code` refuses the word `deal` in `packages/*/src`, TSAL2 needs a neutral word and then changes
   the node of `deal_detail`. HOWTO's "A new place is one line" says the same about the words.
3. **Low, docs/BUILD_REPORT.md, named actions.** Design part 53's panel `payment_links` (TFIN10S10) needs the
   action `pay`, which `registerRecordPanel` refuses; named there, so that the step does not meet it unprepared.

Documents only: no behaviour changed, so no test was added. Nothing under packages, apps, e2e or templates was
changed. No frozen contract file was changed by the track or by this review.

## Checked, no fault found

- ARCHITECTURE and HOWTO against `panels.ts`, `module_panels/**`, `Boundary.tsx`, `prefetch.ts`, `device.ts`,
  the builder's `BlockView`, `locked-modules.ts`, `sw.ts` and `pages.json`. The builder's correction is
  right: `contact_detail` has the place `person`.
- Readings: `.tmp/tip14s05-verify.json` (114,955 passed, 0 failed, 63 skipped), the log's `exit 0`,
  `docs/acceptance/suites.json`, `autobuild/kpi.json` and KPI_LOG agree with the report and BUILD_REPORT; the
  "before" values are those of `main` at f91b68c12. Both floors were raised, none lowered.
- KTIP14A rests on real counts of loader calls and requests, in `module-panels.test.tsx` and
  `e2e/a11y/client.spec.ts`.
- Merge base f91b68c12; no frozen file changed and no file of `main` deleted.

## Run after the changes

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (`check` again after the
  last edit). `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, `tools/accept/run.mjs --floor`: ok.
- The 36 test files that name HOWTO, BUILD_REPORT, KPI_LOG or `suites.json`: 933 tests passed.
- **Not repeated:** the full `pnpm verify` (47 minutes) and the browser and KPI suites, because only two
  documents changed after the builder's green runs. Those I checked from their logs and records.

## For the chain session

- Still open: the line in `autobuild/FINDINGS.md` that the brief asks for. A step may not write that file; the
  text is in the builder's report under "Deviations".
- TSAL1's availability and TFIG2's `figures_outcome` both have order 25 on `unit`: allowed, the key decides.
- `autobuild/state.json` shows as changed in the tree; that is the orchestrator's, not this review's.
