# Review: pages of deleted ids only (TIMPVM-F1), and two points of the third merge of main

**Verdict: pass, after one repair** (a test of main that the merge had lost).

## Found and changed

1. **Medium, merge HEAD~1, repaired.** `packages/server/test/connectors/registry.test.ts` had lost main's test "F-3731:
   the calendar connectors ask for the least scopes their operations need". `docs/DECISIONS.md` (third merge of main)
   says it was kept, and `docs/security/findings.json` names it as the proof that closes F-3731. No check noticed.
   The test is back word for word. With `User.Read` added to the Microsoft connector it fails. The same scopes are
   also asserted in `test/schedule/google-calendar.test.ts` and `microsoft-calendar.test.ts`, so they were never
   without a test. Every other assertion of both parents is there, some in the form of the lists.

Nothing else was changed: no source file, no document.

## A. The repair of TIMPVM-F1: right

- A page is empty for the count in a row only with neither rows nor deleted ids.
- Keeping `EMPTY_IN_ALL` (500,000) over all pages without rows is right: deleted ids count against neither the rows nor
  the bytes, so without it cursors that take turns and repeat deletions would never end. The price: a true list of
  more than 500,000 pages of deletions only would stop with `bad_answer`.

Planted in `run.ts`, each restored (run with `run.test.ts`, `harden.test.ts`, `kit.test.ts`):

| Fault | Caught by |
| --- | --- |
| the old condition | 3 tests: "6,500 pages of deleted ids only ...", "one page of deleted ids between empty pages ...", "A6: two cursors in turn that repeat deleted ids ..." |
| `deleted` defined instead of its length | 2: "a page with an empty list of deleted ids ...", the kit's `never-ending` |
| deletions left out of the count in all | the same 3 as the old condition |
| rows ignored in `empty` | 3, among them "a read that never ends stops after 6,000 pages ..." |
| no bound in all | 2: both A6 tests of the count in all |
| `invalid_answer` mapping removed | 1: "V2: an answer an operation refuses with a ConnectorInputError is bad_answer" (`refused` came out) |

Throw-away probes, all as expected, file removed: duplicate ids are handed on as given; a last page of deletions with
both counts at their bound ends `done` with its mark, and a resumed done state asks nobody; `onPage` failing on a
deletion page leaves the state as it was and the same cursor is asked again; cursors in turn with rows and deletions
end at the rows; the same cursor twice and malformed or too long `deleted` lists are `bad_answer`; a whole endless
read of repeated deletions, from its first page over many slices, stops at 500,000.

## B. The merge

- `invalid_answer` to `bad_answer` is right: `callConnector` gives that code only where an operation's `read` throws a
  `ConnectorInputError`, which was `bad_answer` before the merge too. It is the only new code of `call.ts` since the
  first parent; `self_host` only moved to `isOwnHost` and is still `refused`.
- `intake.pipedrive` is off unless granted, and both test plans still leave out `intake.*`.

## Documents

`THREAT_MODEL.md`, `ARCHITECTURE.md`, `DECISIONS.md` and `FINDINGS.md` say what the code does (the line about the scopes
test is true again). The "about 10,700" deletions in `FINDINGS.md` could not be checked: its source is not on this branch.

## Commands

- `pnpm exec vitest run packages/server/test/intake/sources packages/server/test/connectors`: 26 files, 1,052 tests passed.
- `node tools/verify.mjs --only` `typecheck`, `lint`, `check`: exit 0 each. The full `pnpm verify` was not run.

## What remains

- For TIMPVW: the runner does not remove duplicate deleted ids and has no limit on their number (up to 500,000 pages
  of them), so the job that stores them must key them by id and bound them.
- A test named in `findings.json` can vanish while `findings.mjs --schema` stays green. Outside this review's paths.

No frozen contract file was changed.
