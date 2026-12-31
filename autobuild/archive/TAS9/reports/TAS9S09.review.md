# Review of TAS9S09 Documents

Six statements did not match the code. All are repaired in the documents; no code or test was touched.

## Found and changed

1. **Medium: a decision line said the opposite of the code** (`docs/DECISIONS.md`). "In CSV, a quote never closed is measured as the unfinished row, not from the quote itself" comes from the report of TAS9S03, but that step's review changed it. `openQuoteChars` in `table.ts` measures from the quote, and `table.test.ts` "counts from the open quote, not from the start of a wide row" proves it. The line now says what the code does. The builder's report says that all lines hold; this one did not.
2. **Medium: the threat model promised too much about hidden characters** (`docs/THREAT_MODEL.md`, `docs/ARCHITECTURE.md`). It said invisible marks leave a text. Run through `limitContent`, U+200B, U+200C, U+200D, U+2060, U+FEFF and U+00AD all stay, without a notice; only control characters, direction marks and tag characters go. Both documents now say so, and it is named as a residual.
3. **Low: a proof that did not prove its row** (`docs/THREAT_MODEL.md`). The row "hidden data" covered pictures and texts, but `pictures.test.ts` proves only the picture half. It is now two rows, the text one with `readers.test.ts`.
4. **Low: who reads a file** (`docs/ARCHITECTURE.md`). `fileForModel` also reads a waiting file and stores the reading (`ownFile`, `settled`), not only `add` and `get`.
5. **Low: the byte limit of a picture** (`docs/ARCHITECTURE.md`). 3,750,000 bytes is the limit of the cut copy, not of the file (`pictures.test.ts`, "limits the copy, not the file").
6. **Low: how long lines are kept** (`docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md`). "A row lasts a day" left out that a daily job deletes it, so it can lie in the table for up to about two days, reached by nobody. The review of TAS9S07 had noted this.

Also added to the threat model: a colour profile stays in a picture with any text it holds, and the audit and events of the clean-up hold its rule and file ids.

## Checked and right

- Against the code: who reaches a file and the one `NOT_FOUND` (also for a missing feature, in `rpc.ts` and `mayUseFiles`), `files_not_configured`, the limit of 20, table 4630, the job, its feature `core` and its two rules, effect `change` and the read-only rule, `attachmentForModel` and `fileForDownload`, the text limits, the 8 seconds, the 24 hours of `files.sweep`, the browser side.
- `docs/HOWTO.md`: every step against `readers.ts`, `stored.ts`, `detect.ts` and `hostile.ts`.
- `docs/BUILD_REPORT.md`: the readings against `docs/KPI_LOG.md` and the report of TAS9S08; the verify times against the step reports.
- `docs/DECISIONS.md`: the eleven lines of the brief hold; `packages/intake-files` is neither in the tree nor in the local `origin/main`.
- `autobuild/UI_DEFERRED.md`: one row; the only texts that exist are the two of the browser side, as it says.
- Every path under `packages/` named in the new sections of the architecture, HOWTO and threat model exists. Nothing another track wrote changed: 0 lines removed in all six documents against the step's base.
- No frozen contract file changed, and no file was copied.

## Commands, after the last change

- `node tools/verify.mjs --only check`: exit 0.
- `pnpm test packages/api-contract/test/contract.test.ts`: 18 tests passed.
- `node tools/checks/findings.mjs --schema` and `--report`: exit 0 each. As the builder says, `--schema` does not read the new threat table; its proofs were checked by hand.
- The full `pnpm verify` was not run, as the brief says: no code changed.
