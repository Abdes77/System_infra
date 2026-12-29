# TIMPV1S06, review: the Pipedrive source; KIMP20 to KIMP22

Two problems found and repaired, one limit written down. No frozen contract file is touched, by the step or by this review.

| # | Problem | How serious | What was done |
| --- | --- | --- | --- |
| 1 | The messenger list of a person could be lost without a word. The source renamed the field `im` to `ims` and read the rows by `ims` only. The npm package 43.0.2 calls that member `im` in its type of a version 2 person and `ims` in its text. If the rows say `im`, `ims` and `ims_all` were empty for every person, with no notice. | medium: silent loss, on a fact that is not confirmed | A standard field is now read under the name the source gives it and, when the row lacks that, under the name in the vendor's list (`readerOf`). It holds for every entry of `RENAMED`. Test: "reads the messengers where the rows call them `im`" and "`ims`" |
| 2 | `label` in a list of fields was taken for `label_ids` for leads only. If the version 2 lists of organizations, persons or deals still say `label`, that column was empty and the labels were lost. The same doubt was already handled for `email` and `phone`. | low to medium: silent, not confirmed that it occurs | Three entries in `RENAMED`. Tests: describe "labels", one for each object |
| 3 | A read of changes does not say that a deal was deleted: `/deals` leaves deleted ones out unless asked with `status`, which the connector does not send. The brief does not ask for it, but nothing said so. | low; a limit, no fault of this step | Written in the head of the source file. Asking for deleted deals (the vendor keeps them 30 days) would be a change of the connector |

Changed files: `packages/server/src/intake/sources/pipedrive.ts`, `packages/server/test/intake/sources/pipedrive.test.ts`. With the source as the step left it, 4 of the 5 new tests fail; the fifth (`ims`) guards the form that already worked.

For the live check (S09), beside the four in the step's report: whether persons carry `im` or `ims`, and whether the version 2 field lists say `label` or `label_ids`. Both forms are read either way.

## Checked and found right

- **Reading whole:** the cursor, offset and deal-line paths, the order of the parts, the early row and its id (V9), size 1, a list that repeats its cursor, empty pages against the runner's limit of 6,000.
- **Codes:** 400 on a used cursor (V1); 403 on a first page and in the middle.
- **Cursors:** strict schemas, closed set of parts, ids and vendor cursors by pattern; nothing in a cursor reaches a path. The connector checks each value again.
- **Fields:** standard before custom over all pages, cut and counted (V8, V11), names made unique, options, references, money, addresses, ranges.
- **Tests:** expected cells are literals in the fake, compared whole. `cases.ts` is unchanged; no case or test was loosened. The step's lines `Runner changes: none` and `Kit changes: none` are true: neither those files nor the connector are in the diff. The three changes to the fake are as reported, and none makes a case easier.
- **V rows:** V1, V6, V8, V9 and V11 each name a test that exists and proves the line.
- **Scope, licences, secrets:** no screen, no `file` member, nothing copied, no key; `THIRD_PARTY.md` needs no row.

## Runs after the last change

- All nine checks of the step's plan: exit 0. `pipedrive.test.ts` 122 and `kit.test.ts` 119 tests passed, none skipped; `--only typecheck`, `--only lint` and `--only check` exit 0.
- Figures: rows 2,682, missing 0, repeated 0, pages 18, stops 18, requests 844, badRequests 0, badBuilds 0, planted 1, found 0. The same as in the step's report.
- `packages/server/test/intake/sources` with `packages/server/test/connectors`: 19 files, 840 tests passed. After that run only the wording of one comment changed.
- No full `pnpm verify`: the gate note asks for none when a change stays in `packages/server/src/intake/sources` and `packages/server/test/intake/sources`. The copy `.tmp/timpv1-verify-TIMPV1S06.json` is therefore the builder's run, from before this review.
