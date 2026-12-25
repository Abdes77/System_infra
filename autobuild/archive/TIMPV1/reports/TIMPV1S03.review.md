# TIMPV1S03: review

Eleven problems found and repaired, all in the test kit. `run.ts` and `oauth-fake.ts` needed no change. No case was loosened.

No full verify: `pnpm verify` was not run. The brief forbids it, since the kit's cases fail until TIMPV1S04 writes the runner.

## Found and changed

| # | How serious | Problem | Change | Test |
| --- | --- | --- | --- | --- |
| 1 | High | V9 asks for a case for **every** list read by offset and names files. `row-deleted` looked at objects only, and a fake had no way to name another list, so a file list that skips a row would have passed | `SourceFake.offsetLists`; the case deletes a row in those lists too. It fails when an object or list is asked for by `start`, `offset`, `skip` or `page` and the fake does not name it. The sample now reads files by offset | breaker `trusts-the-offset-of-files` |
| 2 | High | A harness test was hollow: "writes down a request the gate refuses" pushed the entry into the list itself | It sends a request for a foreign host through `callConnector` and the gate, and checks the refusal, that the vendor received nothing, and the count | the test itself |
| 3 | Medium | Reads of changes compared ids only. Repeated rows, empty cells and old cells passed `changes` and `mark` | Rows are compared whole and must come once; `FakeObject.mark` holds `rows` in place of `ids` | breakers `repeats-a-change`, `empties-changed-rows` |
| 4 | Medium | `only-reading` never read changes, so another path used only for them passed | It also reads since a time and from a mark | breaker `changes-from-elsewhere` |
| 5 | Medium | `hostile-param` tried `read` only, but a source may use its parameters (links of sheets) in its lists | Tried in objects, fields, pipelines, users and files as well | breaker `raw-param-in-a-list` |
| 6 | Medium | `only-reading-operations` and `policies` judged only the operations the source names, while KIMP21 counts every `import_*` operation | Every `import_*` operation of the connector is judged and needs a sample input | harness "judges an import_* operation the source does not name" |
| 7 | Medium | In `hang`, the 300 ms timeout stayed on for the rest of the read, so a slow machine could fail it | `StartedSource.once`: fault and timeout apply to one request only | harness "spoils one request only" |
| 8 | Medium | Cells are optional in a fake, so `complete` could compare none | Each column must be written in at least one row of the fake | harness "refuses a fake that leaves the cells of a column unwritten" |
| 9 | Medium | Two cases would have refused right sources of S06: `bad-text` needed rows on the first page (`deal_products` begins with an empty one), and `row-deleted` deleted the first row even when the cursor was already in a second list (archived leads) | `bad-text` goes on to the first page with rows; before the last page, the last row handed on is deleted | see "Not in a permanent test" |
| 10 | Low | A line break in a request header was not seen as a formed request | `badRequest` looks at headers | harness "tells reading from everything else" |
| 11 | Low | `cutTransfer` counted characters, not bytes; `bad-text` took any code for a number id made text | Bytes; only `bad_answer` | none of their own |

`cases.ts` has five more broken sources, 63 in all; the 38 cases are the same. It is frozen from this review's commit on. Two lines added to `docs/DECISIONS.md`.

## What was run

- All ten commands of the step's plan entry, after the last change to code and decisions: each exits 0. `kit.test.ts` has 119 tests: 27 pass (2 cases, 7 broken sources, 18 harness tests), 92 fail with only the fixed text. Connectors: 221 pass. The four test files of S02: 148 pass.
- The cases past their first runner call: I put the builder's throwaway runner (from the session's scratch folder, not in the repository) in the place of `run.ts`, ran `kit.test.ts`, and restored the contract, compared with git. All 119 pass. This shows the cases tell right from wrong with that runner; it does not prove S04's.
- Figures of such a run: 18 rows, 8 pages, 16 stops, 627 requests, 3 planted; `missing`, `repeated`, `badRequests`, `badBuilds`, `found` 0.

Not in a permanent test: for number 9, a sample whose `orders` begin with an empty page passed all 38 cases with the throwaway runner, in a temporary test file that is deleted. The object made of two lists was **not** tried; S06's `leads` will be the first.

## For the next steps

- S05: name `files` in `offsetLists`, let `deleteRow` take `files`, and give `import_account` a sample input. The archived leads need at least two pages of their own, otherwise the deletion before the last page moves nothing.
- `never-ending` expects a list by cursor. A vendor with only lists by offset (Sheets) may rightly end at the first empty page, and the case would refuse it; that track must settle it.
- The kit does not compare the types, options and labels of fields. Each vendor's own tests must.
- The builder's report gives the counts from before this review (111 tests, 58 broken sources).

Frozen contract files changed: none.
