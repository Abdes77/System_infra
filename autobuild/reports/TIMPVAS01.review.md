# Review of TIMPVAS01

Two small problems found and repaired; no file under `protect` and no frozen contract file was changed.

## Found and changed

1. **Minor, the kit's own proof.** With the judging of the *lists* (`files`, `users`, `pipelines`) taken out of `row-deleted`, `kit.test.ts` and `airtable-fake.test.ts` stayed green. TIMPVAS03b reads `files` by `offset`, so this half matters. Added to `cursor names`: `judges the lists as well as the objects` (the sample's files go by `start`; declared as a cursor, the number fails the case). Seen red with the fault planted. `kit.ts` itself is unchanged.
2. **Minor, the fake against the page.** https://support.airtable.com/articles/2111090641 says a personal token sent without the part after the point gets `AUTHENTICATION_REQUIRED`. The fake said `UNAUTHORIZED`, and its test demanded that. Both corrected in `fakes/airtable.ts` and `airtable-fake.test.ts`; a wrong token with a point in it is now tested for `UNAUTHORIZED`.

## Can a source that really reads by number pass `row-deleted`?

- Not with a plain number in an object or list: every matching name of every request is judged, on any page, also when percent-encoded. Names are compared exactly, so `Offset` is not covered by a declared `offset`.
- Two limits, neither changed:
  - A number in another form (`+40`, `p40`) under a declared name passes. The brief fixes the rule as `/^\d+$/`; only the written reason stands against it.
  - The case never judged the questions `objects` and `fields`, for any vendor, before or after this step. The review of TIMPVAS03 should look at the offset of `import_bases` by eye.

## Notes for later steps

- The facts table does not say that a refresh ends the previous access **and** refresh token. The page of the OAuth reference does say it, so the brief's value is confirmed (read 2026-12-25). Of use to TIMPVAS02 and TIMPVAS04a.
- The fake answers a lost base or table with 403 only. The page of errors also allows 404, so TIMPVAS03 and TIMPVAS03b must put the 404 in by a fault of their own.
- `airtable-fake.test.ts` compares the expected cells of plain text fields and of empty ones only: a wrong expected price stays green here. My own check below found none wrong; the source's cases in TIMPVAS03 compare them all.

## What I ran

- All nine checks of the step in `autobuild/plan.json`, after the changes: all exit 0. `packages/server/test/intake/sources`: 771 tests, 771 passed, none skipped. The line check, the `tsc` line, typecheck with lint, and `check` are among them. No full `pnpm verify`, as the gate note says.
- A throw-away script, written from the brief of TIMPVAS03a without the builder's: columns, every hand-written cell and the notices of all four tables, compared with what the fake answers. 0 differences. Its number, date and column-name rules are my own reading, not the repository's `cellOf` and `joinFields`.
- Eleven faults planted one at a time and taken out again. Nine red: the number check for one digit only; judging stopped at the first declared name; a deleted record still in the iterator; `expireCursors` doing nothing; 404 for a missing base; a refusal of 20 s; records of `hiddenBase` open; a new record joining an iterator; a wrong count of notices. Two green: the lists not judged (repaired, item 1) and a wrong expected price (see the notes).

## What I read

- The diff, the brief, the report, the interfaces of TIMPVAS02, 03a, 03 and 03b, and the parts of `kit.ts` that use the fake.
- Airtable's pages, opened again on 2026-12-25 (documentation only):
  - whole: list-bases, errors, rate-limits, list-records, get-user-id-scopes, table-model
  - in part: field-model, get-base-schema, oauth-reference (life of tokens, refresh, Basic)
  - by search for the words of the facts: support articles 2111090641, 7735693959, 4688931572, 7330071120, 3423064340, and the developer terms
  - Apart from the refresh line above, the table agrees with what I read. The page of scopes was fetched but not compared.
