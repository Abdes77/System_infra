# Independent review: the key of a test's template holds its whole id (KEEPER18, finding TUI09-1)

Reviewer: an agent that did not see the work. Read: commit `ec461a7565`, 30 December 2026.
Changed frozen file: `packages/config/test/contract/helpers.ts` (`publishVersion`), sha256 `6fbc3ba57c30e305fc1a4133c0db0199a528f6547f3b1245c296eb709339963d`, the same in `tools/contract-frozen.json` and in the CONTRACT line of `docs/DECISIONS.md`.

**Verdict: approved. No MUST, no SHOULD, three notes.**

## What was asked

1. **The cause is right.** `platform.templates.key` is `text not null unique` (`packages/db/migrations/platform/0002_platform_tables.sql`, line 133). `on conflict do nothing` names no column, so a taken key drops the row as silently as a taken id does; the version's insert then breaks on its foreign key to `platform.templates (id)`. Shown with SQL on a temporary copy of the table with its indexes: two ids ending alike and the old key, the second row is not stored; with the new key it is. The failure on GitHub itself was not looked at.
2. **Nothing reads the old form.** No code, test, fixture, snapshot or browser suite in `packages`, `tools`, `apps`, `e2e`, `templates` or `.github` names a template key `fx_...` or its name `Fixture ...`; the other hits are exchange rates, the VAT stand-in and country packs. The key is plain text in the table and in the staff contract (`templateSummarySchema`), so its hyphens and its 39 characters are accepted. `KEY_PATTERN` is checked only in `createTemplate`, which this helper does not use. No other helper copies the pattern for `platform.templates`: the other inserts and `createTemplate` calls in tests use a key of their own, those built from a sliced id take its last 10 or 12 hex characters, and none of the raw inserts hides a conflict.
3. **Rows of earlier runs still work.** A fixed id that is already stored meets its primary key: the old row stays, with its old key, and the version hangs on the id. Shown in the same SQL. The shared test database held rows of both forms side by side during this review. A fixed id that an earlier random one had shut out is now stored.
4. **No contract is weakened.** No assertion, clause or fixture changed; only two values that no test reads. The helper now stores what it says it stores.

## Notes

| Note | What |
| --- | --- |
| N1 | `on conflict do nothing` still names no column, so any future clash of keys would be silent again. `on conflict (id) do nothing` would make it fail at the right line. Not needed now: the key is as unique as the id. |
| N2 | `autobuild/FINDINGS.md` on this branch has no entry TUI09-1. It holds the same fault as TIMPU2-F2 (25 December 2026, `last-held.test.ts`), which can be marked repaired with this commit. |
| N3 | `packages/db/test/signin-functions.test.ts` makes user names from the last 6 hex characters of an id. A much smaller chance, and not this fault; seen in passing, not followed up. |

## What was run

- `packages/config/test/server/last-held.test.ts`: 11 passed. `packages/server-admin/test/contract/apply-upgrade.test.ts`: 8 passed.
- An earlier start of these files and of `last-field-types.test.ts` from inside their package folders failed with `relation "platform.templates" does not exist`. The table was there moments later, and the two files above passed when started from the root. The reason was not established; the change does not touch it. `last-field-types.test.ts` was not started again.
- `node tools/checks/contract.mjs`: ok.

## What was not checked

- `pnpm verify`, the whole contract suites, the split databases and the browser suites were not run.
- The other callers of `publishVersion` were read by their calls only, not run.
- A database whose fixed fixtures (`a001`, `a002`) all have old keys was not used in a test run; that case was shown with SQL only.
- The failed run of pull request 304 was not opened.
