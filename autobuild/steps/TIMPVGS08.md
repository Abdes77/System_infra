# TIMPVGS08 · The source `google_contacts`

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.
The repository's typecheck leaves test files out, so check yours with a command of its own, as the gate does (add every other test file you change):
`mkdir -p .tmp && printf '%s' '{"extends":"../tsconfig.base.json","compilerOptions":{"types":["node"]},"files":["../packages/server/test/intake/sources/google-contacts.test.ts"]}' > .tmp/google-ts-TIMPVGS08.json && pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS08.json`

This step's full run also covers TIMPVGS05a, TIMPVGS06 and TIMPVGS07, which had none that was green: google-connectors.test.ts, google-sheets-cells.test.ts, google-sheets.test.ts and connectors/call.test.ts must be in it, passed.
Right before it write into your report: `uptime`, `free -m`, `df -h /`, the number of databases, the tenants in erp_test, and that nothing else runs. If the run is red only in files outside the track, run those files alone up to three
times, write all of it down, end with STATUS: BLOCKED and start no second full run (this wins over the sentence about `taskset` below).
When all of that passes, run the full `pnpm verify` **once, last, in the background, to its end**, with nothing beside it: 20 to
40 minutes here, so never stop it for its time. Then `cp .tmp/verify/vitest.json .tmp/google-verify-TIMPVGS08.json` and
write `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. The gate reads the copy: the
whole suite, none failed, this step's tests in it. If only tests outside the track fail, by time or load, run
`pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `taskset -c 0-2 pnpm verify` (one CPU stays free), and name both runs. Raise no
limit and change no other test for it. Stop what you started.

**Reviewer.** Try to break it: run the step's tests yourself, follow each call to everyone who can make it, and feed each rule an input it was not written for (a throwaway test,
deleted after). Say in your report what you ran, read and tried. The full run is not repeated for that. After a change of yours: a change only under `intake/sources` (src or test):
the step's tests and the three phases. A change to `connectors/types`, features.ts, the catalogs, contract.test.ts or
registry.test.ts: also a new full run, with a new copy and a new line in the step's report.

## Outcome

A person's Google contacts and labels are read as two tables of text cells, whole the first time and by changes after
that. TIMPV1's kit proves it (KIMP20 to KIMP22).

## Read

- autobuild/SPEC.md Q40.247 to Q40.251; docs/design/part-40-sources-review.md section 1 (V1, V3, V6, V8, V9, V11)
- packages/server/src/intake/sources/define.ts, cells.ts, and run.ts lines 185 to 222 (codes), 612 to 653 (what a page must be) and 807 to 961 (waits, sizes,
  pages, marks); pipedrive.ts and google_sheets.ts as examples; docs/HOWTO.md "Add a source to read from"
- connectors/types/google.ts (the entry `google_contacts`); fakes/google-contacts.ts
- kit.ts lines 79 to 284, and of 1369 to 2176 only the case that fails; cases-extra.ts

## Owns

- packages/server/src/intake/sources/google_contacts.ts (new); its line `import './google_contacts.ts';` in index.ts, which registers it; its one line in
  the list of registered keys in packages/server/test/intake/sources/registry.test.ts, in the same commit (TIMPV1's file, merged by the orchestrator before TIMPVGS07)
- packages/server/test/intake/sources/google-contacts.test.ts (new); `- TIMPVGS08:` lines in docs/DECISIONS.md
- repairs in connectors/types/google.ts (`Connector changes:`) and the fake (`Fake changes:`), each with a test and a line in the report

## Do not change

TIMPV1's files (kit, cases, runner, cells, pipedrive), but for that one line; google_sheets.ts.

## Interfaces

Key `google_contacts`, kind `address_book`, no params, operations `import_page`, `import_groups`, `import_account`, `import_count`. Pace: one call a page,
10,000 ms, `minIntervalMs` 700 (90 a minute), `pageSize` 200 (a page of many full people could pass 4 MiB, and a size lowered in the middle of a read may be refused).
`account`: `import_account`; a 403 there gives `{ id: null, label: null }`, since `people/me` may need another scope than the contacts do.
The source reaches Google by `ctx.call` only. The lists `objects` and `fields` are one call each, so the missing pace between pages of a list does not matter here;
Google sends no header about what is left, so no `waitMs`: the runner waits by itself after a 429.

**Objects** (one page, one call, `import_count`): `contacts`, label `Contacts`, `idField` `contact_source_id`, `count` the number, `changes` `mark`;
`contact_groups`, label `Labels`, `idField` `resourceName`, `count` null, `changes` `full`. Another key is `not_found` without a request.
In src the bare word contact is refused by `pnpm check` (`no-crm-code`), in strings too: find the source by leaving out the other types.

**Reading `contacts`.** Google says that every other parameter must be the same as in the first call, with a page token and with a sync token. So the cursor is JSON
`{ v: 1, p: <page token>, s: <size of the first call> }` and the mark `1.<that size>.<sync token>`, both checked; anything else is `cursor_expired` without a request. Both hold
Google's token and numbers only, never a text of the customer's. A token may hold any printable ASCII sign but space and braces (TIMPVGS05a), a dot and a quote too: split the mark at its
first two dots only, and try both forms with the odd tokens of the fake. The 1
is the version of the constant parameters of `import_page`. The size sent is the stored one, or `q.size` if that is smaller; the first page of a read of changes takes it from the mark.
With `since.mark` its token goes with every page beside the page token. `since` without a mark reads everything. A 400 or 410 to a call with a page or sync
token is `cursor_expired`; without one it stays as it is. The last page gives the mark if `sync` came.
Between a row and a `deleted` of one id in one read of changes the later one counts (TIMPVM-F2), and a page with deletions only is no empty page for the runner
(TIMPV1's repair of TIMPVM-F1), though it counts among the 500,000 pages without rows of a whole read: say both in the head of the file.
An empty 204 or 304 (`empty`) to a call with a page token is `bad_answer`, never the end; to a first call it is no rows. More than 1,000 rows in an answer are
`bad_answer` before a row is looked at (`too-many-rows`). If a page in the middle is
`too_large`, the smaller size may be refused (400, so `cursor_expired`, and the caller starts again): a known limit, a decisions line.

**Who.** The row's id is the `id` of the first entry of `metadata.sources` whose `type` is not one of `ACCOUNT`, `PROFILE`, `DOMAIN_PROFILE`, `OTHER_CONTACT`,
`DOMAIN_CONTACT`, `SOURCE_TYPE_UNSPECIFIED`; `resourceName` can change and is a column. No such entry: left out, notice `row_without_id`. An entry whose `id` is missing,
null or empty after `cleanText` is `bad_answer`, never left out (`row-without-id`); so is a group without `resourceName`. `changedAt` is that entry's `updateTime` through `isoTime`.
A person with `metadata.deleted` true is never a row: its id goes to `deleted`. Without the source its `people/c<digits>` gives the digits as hexadecimal through `BigInt`, never `Number` (the id passes 2^53)
(from memory, not confirmed); else the notice `deleted_without_id`. The same id as row and as deleted on one page: the row wins.

**Columns** (key = column = label, fixed, in this order; `custom` false). A list's main entry: `metadata.primary`, else `sourcePrimary`, else the first with a value.
A list column holds JSON text of all entries, each with only the members named that are present, in that order; no entries: null.

| Column | From, type |
| --- | --- |
| `contact_source_id`, `resourceName` | text |
| `displayName`, `honorificPrefix`, `givenName`, `middleName`, `familyName`, `honorificSuffix` | main of `names`, text |
| `nickname` | main of `nicknames`, `value`, text |
| `email`; `emailAddresses` | main `value`, email; list of `type`, `value`, other |
| `phone`; `phoneNumbers` | main `canonicalForm` else `value`, phone; list of `type`, `value`, `canonicalForm`, other |
| `organization`, `jobTitle`, `department`; `organizations` | main `name`, `title`, `department`, text; list of `type`, `name`, `title`, `department`, `current`, other |
| `address`, `streetAddress`, `extendedAddress`, `poBox`, `postalCode`, `city`, `region`, `country`; `addresses` | main, `address` its `formattedValue` (longText), text; list of `type` and these members by Google's names, other |
| `birthday`; `birthdayText` | `YYYY-MM-DD` of the main one, date, only for a whole, real date; else null, and the text column holds `--MM-DD`, `YYYY-MM`, `YYYY` or Google's `text` |
| `note` | main of `biographies`, `value` as it is, longText |
| `url`; `urls` | main `value`, url; list of `type`, `value`, other |
| `events`, `relations`, `userDefined` | lists of `type`, `date` (written as the birthday); `type`, `person`; `key`, `value`; other |
| `memberships` | `multiChoice`, `refersTo` `contact_groups`: `choiceCell` of the `contactGroupResourceName`s with the saved options, without `contactGroups/myContacts` |
| `updateTime` | `isoTime`, dateTime |

`fields` of `contacts` makes one call, `import_groups` with size 1000: the options are `resourceName` and `name` (a `|` as `/`), without `myContacts`; more pages of
groups: the notice `too_many_options`. A group without an option shows its `resourceName`.
**`contact_groups`**: `resourceName`, `name`, `groupType` (text), `memberCount` (number; Google leaves 0 out, so null), `updateTime`; id `resourceName`, `changedAt`
its `updateTime`. System groups are rows too; no call for fields. The same cursor form.

## Done when

- `sourceCases(googleContacts, googleContactsFake)` passes with every case id of `SOURCE_CASES` (38) and `EXTRA_CASES` (2), `fixedFields` on both objects of the fake
- `.tmp/intake-sources/google_contacts.json` has `missing`, `repeated`, `badRequests`, `badBuilds`, `found` 0; the report quotes KIMP20 to KIMP22
- own describes: `columns` (each person of the fake by hand), `main entry`, `birthdays`, `groups`, `changes` (mark, changed `resourceName`, both ways of deletion, a
  mark of another version, 400 and 410, a sync of two pages sends the sync token twice), `sizes` (a changes read after a full read that was lowered to 100 works; lowered in the middle of a read), `columns stay` (pages after a new group and
  after a new custom key, `addGroup` and `addCustomKey` of the fake, have the saved columns and lose nothing), `hostile answers` (next and sync that are addresses; an
  empty 204 and 304 on a first and on a later page)
- the three phases pass; last, the full run of the gate note

## Out of scope

One column per custom field: Google has no list of them, so all contacts would have to be read first; they stay in `userDefined`. Other contacts, the directory, photos, chat names, matching duplicates, what becomes a person or a firm.
