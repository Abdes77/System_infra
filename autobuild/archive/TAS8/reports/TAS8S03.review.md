# Review of TAS8S03

One small problem found and repaired. No product code changed.

## Found

1. **Low, `docs/HOWTO.md`, "Tell the assistant about a new procedure".** It said a procedure "named `remove`, `delete`, ..." must be `always` or `never`. The check compares the start of the last name part, so `removeOne` counts too. The sentence now says so. Text only, so no new test; the existing test that compares the closed list of `write` rows in this section with the check still passes.

## Checked

- **Classes.** All 31 rows against the brief's table, the contract and the handlers of `records` (with unique and search), `comments`, `workflows` and `approvals`. For the CSV import I read the contract and searched `csv-import.ts` for its error messages (reason codes), not its handlers in full. Every class is as the table asks.
- **Grounds.**
  - `workflows.runs`, `approvals.list` and `approvals.get` give a label only together with `record`, and a title holds the label only then.
  - Activity entries of `comments.list` take only numbers and the actor's name from their data.
  - `overflow` for `records.computed` and `workflows.runGet` is right: a step's `recordId` has no type in the output.
  - A deliberately wrong output or input member in `groundsOf<...>` fails the typecheck (tried with a temporary file, removed).
- **Repeat.** `workflows.cancel` as `once` is right: by workflow, a second call can end newer runs. The `safe` rows end in the same state when run twice.
- **The check.** A group file the index does not import counts for nothing (fixture `missing.unimported`). Each of the seven rules, and each variant the brief names, has its line in `rows/expect.txt`. An empty and an unknown `--only-groups` both exit 1 (run by hand; no fixture can pass arguments). None of the four `WRITE_ROWS` groups looked up in the contract (`print`, `reports`, `notifications`, `inbox.leads`) has effect `spend`.
- **Types.** They fit design 4.1, with the additions the brief names (`words`, the second argument of `grounds`).
- **Copies.** I saw no copied file in the diff. No frozen contract file changed.

## For TAS8S07a

The limit the builder recorded is real: the value of a link field is the id of another record whose type the output does not say, so the row does not name it. That test must treat such ids as a known case. I left this as it is: whoever may read the record sees that id as the record's own value.

## Commands

- `assistant-actions.mjs . --only-groups=records,comments,workflows,approvals`: exit 0, 31 procedures.
- Without `--only-groups`: exit 1; every finding is a missing row.
- Fixtures `rows` and `no-rules`: exit 1 each, and the report contains `expect.txt`.
- `pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts`: 4 files, 56 tests passed, run again after the edit.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, after the edit. The typecheck took 0.4 s, so it was answered from the cache.
- No full `pnpm verify`: the brief asks for it only when product code changed.

I read the builder's report together with the brief, before the code, not after my own findings as the brief asks. The points above were checked against the code itself.
