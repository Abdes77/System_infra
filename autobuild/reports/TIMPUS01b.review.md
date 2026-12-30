# TIMPUS01b · Review

One problem found and repaired, in a test. The production code is unchanged. No frozen contract file was changed by the step or by this review.

## Found and repaired

1. **The proof "no production code reaches the parsers" had two holes** (minor: no code uses either today).
   `packages/server/test/intake/document-reader.test.ts`, repaired there:
   - The walk passed over every folder named `test`, `tests` or `fixtures`. `packages/server/src/inbox/channels/test/` is production code
     (`channels/registry.ts` and `routes/inbox-hooks.ts` import it). Now only the test folder of a package, an app or a tool is passed over, the rule
     `isTestPath` of `tools/checks/lib.mjs` has.
   - Production code could import `test/intake/document-stand-in.ts`, whose `realReader` starts the parsers on this machine. The import rule, the
     gate and the test all let it through, since the line does not name `intake-docs`. A new test refuses every import out of production code into a test folder.
   - Tried with one planted file for each: both tests go red. The files are gone.

## Open, not changed

- `node autobuild/steps/timpu-gate.mjs outside` has the same two holes: it said `ok` with both planted files there. It belongs to the orchestrator, so it is as it was. The
  repaired test covers both.
- For TIMPUS03a: `readWithReader` does not compare the pages of a later answer with those before it. A scripted reader that gave page 1 and a
  `resume` each time was asked 1,000 times without an end. With the real `readDocument` this cannot happen: `parent.ts`, which runs on our side, lets a call go
  on only from the page of its `resume`. Whoever stores the parts can refuse a page that is stored already.
- 3,000,000 rows of `places` for a table without rows are refused only after 1.4 s and 421 MB. `MessageReader` refuses such a table before the port sees it.

## Checked

- **Port:** read against `types.ts`, `protocol.ts`, `parent.ts`, `collect.ts` and `read-pdf.ts`. 73 files through the real parsers and the port (all made-up documents, the two
  border PDFs in two calls each, the fixtures of the package, some HTML and text of my own; 75 calls): each answer came through equal but for `detail`; none was refused wrongly.
- **Attacks on `readWithReader`:** arrays of holes, 3,000,000 notices, a `resume` with `__proto__`, one 200,000 levels deep, a `toJSON`, a big integer, members that throw or change, an
  answer that rejects when awaited. It never rejected and gave no word of an error.
- **`DrawInput`, `DrawnCuts`:** equal in shape to those on TIMPUR's branch, `hiddenText` too. That deviation is right.
- **Import rule:** planted `import()` of `@erp/intake-docs/process` and of `process/parent.ts` in the server were refused.
- **Setting, limit, restore:** `documentSends` is `none` below `examples`; the restore keeps the stricter side of each setting by itself, also against a preset; the catalogs, the
  assistant's texts and `docs/SETTINGS.md` are there. The limit follows the brief.
- **Paths closed to the builder:** none changed.

## Run after the repair

- `timpu-gate.mjs tests` with the four files of "Done when" 1: 124 passed, `ok`. With `packages/server-admin/test/restore/intake.test.ts`: 25 passed, `ok`.
- `timpu-gate.mjs outside`, `fences`, `phases`: `ok`.
- Not run: the whole `pnpm verify` (`TIMPU-common.md`: a reviewer never does). The builder's run ended with exit 0, before this repair; the code changed since, so the
  session has to make it again.
