# TUP5S08 · Review: the check personal-tables

The check found every fault the brief names. It also had ten gaps that let real violations pass. All ten are repaired, each with a test. No product code hid behind them: the repaired check passes on the repository. Because a tool changed, the full verify ran again.

## Found

1. **Serious, fixed.** A division after a number was read as the start of a regular expression (`1 / n; … / 2`), so the code and strings up to the next slash on the line were not seen. I compared the check's tokens with Babel's parse of all 5,419 code files of apps, packages, tools and templates: 13 files had tokens missing or wrong. After the repair the two agree on every string and identifier. The builder's proof (the braces balance) could not show this.
2. **Serious, fixed.** `export * from './makers.ts'` in a new file of the personal folder passed, because a file without the word "personal" was not read at all. It would have opened every maker. The personal folders are now read whole.
3. **Serious, fixed.** `export { sweepUser as harmless }` in makers.ts passed, and so did the import of `harmless` anywhere. makers.ts may no longer export under a second name.
4. **Medium, fixed.** A condition replaced in one branch after `ownRows` (`if (all) own = everything`) still counted.
5. **Medium, fixed.** A name hidden by `const own: T = …` or by `for (const own of …)`, and an assignment to a property (`x.own = ownRows(…)`), counted as the condition.
6. **Medium, fixed.** `params` taken out by destructuring counted as a condition, so `limit $${params.length}` was enough. `own.params` was already refused.
7. **Medium, fixed.** Personal code that a package index exports under another name was not recognised in access code.
8. **Medium, fixed.** `export *` of personal code in a package index hid all its names. The check now refuses it.
9. **Medium, fixed.** With `import * as db`, access code could take a personal name by `const { markPersonal } = db`, `db?.markPersonal` or `db['markPersonal']`.
10. **Small, fixed.** An escape right before a table name without its schema (`from\npersonal_users`) hid the name.

The head comment did not name these limits, and does now: a topic or name taken from a constant of another file, a parameter that hides a condition, a condition changed afterwards, `personalUser` passed on under another name by @erp/db, and a comment sign in JSX text.

`docs/DECISIONS.md` has one new line, `- TUP5S08 (review):`, for points 3, 4 and 8. No existing test was changed or removed; five cases were added. No frozen contract file and no path of the protect list was changed. No file was copied from elsewhere.

Seen and left as it is:

- A statement in a template of several lines is reported at the line where the template starts, not at the line of the table name.
- The check has its own tokenizer beside `tokens` of lib.mjs, against the line "no parser is added" of the brief. The reason in the builder's report holds: `tokens` drops the punctuation these rules need.

## What was run

Ran: before my change: `node tools/checks/personal-tables.mjs` ok, 5325 files, 0.4 s; `tup5-checks.mjs cases tools/checks/test/personal-tables.test.ts 'personal tables=20'` 23 passed; `tup5-checks.mjs surface` ok; `tup5-checks.mjs verified TUP5S08` ok on the builder's run; `pnpm check:selftest` ok, 221 fixtures of 41 checks. After it: the check ok, 5325 files; tools/checks/test/personal-tables.test.ts 28 passed; `surface` ok; `pnpm check:selftest` ok in 18.6 s (limit 70 s); `node tools/verify.mjs --only lint`, `--only typecheck` and `--only check` each ok; the full `pnpm verify`, alone, after the last change of a source file: 90700 passed, 63 skipped.

Verify: exit 0 in 2695 s

Planted: in product code, with the repaired check, one at a time and each taken back, all red. The brief's: a select from `tenant.personal_users` in reports/; `personalUsers` in procedures/me.ts; `personalUser` imported by load.ts; the condition taken out of load.ts, of both statements of forget.ts and of sweep.ts; `loadPersonal` imported in context.ts and in assistant/; `db.personalUser` through a namespace; `forgetUser` imported by load.ts; a `personal.changed` event in webhooks/events.ts. My own: `forgetPersonal` imported in totals/, a condition replaced in one branch of sweep.ts, a new maker, a seventh table in the map of @erp/db. The unit test runs on small trees, so for these the check itself went red, not a test. In the check, 22 faults, each red in at least one case of personal-tables.test.ts: for example a table left out of the list (7 cases), the division rule (`a division and an escape hide no name`), the branch rule (`a name that is hidden or set anew, and the parameters, do not count`), the reading of whole folders (`a file beside makers.ts does not pass it on, nor is a maker renamed`), the map and the listed places left unchecked. The 15 small sources behind the ten gaps passed the check before the repair and fail after it.

Callers: the check exports nothing. It is started by `pnpm check` and `pnpm check:selftest` through its line in tools/checks/index.json; its test and its nine fixtures are the only others that run it. The step changed no function of lib.mjs. In product code `personalUser` is called in makers.ts alone, `sweepUser`, `sweepPage` and `stampSwept` by sweep.ts, `forgetUser` by forget.ts, `personalReader` by load.ts; `defineWebhookEvent` is used in webhooks/events.ts and tests only.

Read: whole: tools/checks/personal-tables.mjs, its test and its nine fixtures, tools/checks/lib.mjs, tools/checks/log-tables.mjs, packages/db/src/personal.ts, and makers.ts, load.ts, forget.ts, sweep.ts and batch.ts of packages/server/src/personal. In part: caller.ts, webhooks/events.ts, the index files of db, config and server, docs/design/part-47.md, autobuild/steps/tup5-checks.mjs. Not read: auth-imports.mjs, the files under personal/parts/, docs/HOWTO.md.

## Ways round it

Five were tried in product code. Four still pass, and the head comment names each:

- a table name put together from pieces: not seen;
- `or true` behind the condition of `ownRows`: not seen;
- `forgetPersonal` imported in reports/ through `../index.ts` of the server package: not seen (a file in between);
- a webhook topic taken from a constant of another file: not seen (named in the comment since this review);
- a table name behind a division on one line: passed before, refused now.
