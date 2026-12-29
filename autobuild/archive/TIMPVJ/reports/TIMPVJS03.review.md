# TIMPVJS03 · Review

Six faults or gaps in the fake repaired, each with a test: one wrong expectation, five places where the fake was too kind or could not show a case that a later step tries. Nothing was checked against Jobber.

## Found and changed

1. **Medium, wrong expectation.** The three notices `list_cut` had no `column`. TIMPVJS04 counts "with `column` for a standard field", and `tags`, `assignedUsers` and `jobs` are standard columns; the kit compares code, object and column, so a right source would have failed its case `notices`. They now name `tags`, `assignedUsers`, `jobs`.
2. **Minor, too kind.** Cursors were base64url without padding, so a connector whose pattern refuses `+`, `/` or `=` would have passed every read. Cursors, also that of `repeatLine`, are now plain base64 that always holds `+` and `/`, often `=`. The form Jobber uses is not known (F29).
3. **Minor, too kind.** `hide('User', 'silent')` wrote `nodes` and `pageInfo` into `assignedUsers` although the document had not asked for them, and left a `totalCount` as it was. Now only what was asked for is there, and the count is 0.
4. **Minor, gap.** `hide` knew neither the account nor the definitions of custom fields, which TIMPVJS05 (`current_account`) and TIMPVJS06 (a hidden `team` call) try. Added: `Account`, `CustomFieldConfiguration`.
5. **Minor, gap.** No client had a list that is there and empty. Client 53 has `emails: []` and `phones: []`; all four cells are null, as `pipedrive.ts` treats such a list. The brief of TIMPVJS04 does not say this ("the whole list as JSON"), so it is a line in `docs/DECISIONS.md`.
6. **Minor, gap.** TIMPVJS07b wants "a filter that takes the moment and one that does not"; the fake had only the strict one. `inclusive()` switches; the default stays strict (F15).

1, 4, 5 and 6 were proposed by the orchestrator while this review ran (from a second reader). I held each against the briefs and the kit and took all four. 2 and 3 are my own.

Code files changed:
- `/home/user/System_infra/packages/server/test/intake/sources/fakes/jobber.ts`
- `/home/user/System_infra/packages/server/test/intake/sources/jobber-fake.test.ts`

Also changed: `docs/DECISIONS.md` (two `- TIMPVJS03 review:` lines at the end). `fakes/jobber-schema.ts` is unchanged. No frozen contract file was changed by the step or by this review.

## Checked, nothing to change

With a throwaway test, since deleted, that ran the documents of the report of TIMPVJS02 against the fake. It ran before the changes above and was not repeated after them; the step's own tests were.
- All ten objects read to their ends: the ids, `changedAt` and the hand-written standard cells agree with what the fake answers. The custom field cells were not part of that comparison. The step's own tests do not compare cells with answers, as the builder's report says.
- Every key of an answer that holds text is in `freeText`, or is an id, a time, a status, a kind, `__typename` or `jobberWebUri`.
- The first page flooded to over 3,000 rows stays under 4 MiB for every object (largest 2.84 MB, `quote_lines`).
- `hide` with each of the ten types it then had, both loud ways, on the documents without `since`: the right wording, rows null or no `data`.
- Clients, jobs in both orders and parents of lines read at sizes 1, 2, 7, 20 and 40, with and without `shift()`: each id once. `repeatLine` at sizes 1, 2, 3 and 20: 48 lines, 47 distinct, no page longer than asked.

By reading: the order 404, 405, 401, 400; the pool; the order of jobs without a time and at equal times; that worlds share no data that changes; the kit's cases the brief names, against `edit`, `asked` and `raw`. The kit's cases were not run: there is no source yet.

Nothing was copied, so `THIRD_PARTY.md` needs no row.

## For later steps

- A version header of any text is taken and given back as the version served, since what Jobber does with an unknown one is not known (F2). TIMPVJS05 has to hold its constant against `2026-09-25` typed by hand; the fake would not notice a wrong one.
- A document that is refused, or cannot be parsed, answers `requestedQueryCost` 0, not a figure of `costOf`.

## Commands, after the last change of code

- `node tools/db/ensure.mjs`: `db ok` (run before the changes)
- `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS03`, `types TIMPVJS03`: `ok` each
- `pnpm test packages/server/test/intake/sources`: 13 files, 816 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- No full `pnpm verify`, as the brief says: the run of TIMPVJS07b covers this step.
