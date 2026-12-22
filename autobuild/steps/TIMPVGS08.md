# TIMPVGS08 · The source `google_contacts`

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.

When all of that passes, run the full `pnpm verify` **once, last, in the background, to its end**, with nothing beside it: 20 to
40 minutes here, so never stop it for its time. Then `cp .tmp/verify/vitest.json .tmp/google-verify-TIMPVGS08.json` and
write `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. The gate reads the copy: the
whole suite, none failed, this step's tests in it. If only tests outside the track fail, by time or load, run
`pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `taskset -c 0-2 pnpm verify` (one CPU stays free), and name both runs. Raise no
limit and change no other test for it. Stop what you started.

**Reviewer.** Rerun only what your own change touches. No change: no run. A change only under `intake/sources` (src or test):
the step's tests and the three phases. A change to `connectors/types`, features.ts, the catalogs, contract.test.ts or
registry.test.ts: also a new full run, with a new copy and a new line in the step's report.

## Outcome

A person's Google contacts and labels are read as two tables of text cells, whole the first time and by changes after
that. TIMPV1's kit proves it (KIMP20 to KIMP22).

## Needs of TIMPV1

The member `fixedFields: '<reason>'` of `FakeObject` in kit.ts: with it the case `same-columns` still reads the whole object, changes the data after page 1, and
then demands that the list of fields is **unchanged**. The orchestrator merges it here before this step. Set it on both objects of fakes/google-contacts.ts ("Google's
list of fields is fixed") and call plain `sourceCases(...)`. No case is left out.

**Only if kit.ts has no `fixedFields`** (the orchestrator says so): in a describe `source cases: google_contacts` run every other `SOURCE_CASES` id through `runCase`
with `prepareKit`, `Figures` and `writeFigures` as `sourceCases` does it. Then in a test `[same-columns]` run `runCase('same-columns', ...)` once per object, with the fake
reduced to that object, and assert that it fails with exactly `the list of fields of <object> does not show the added field`: everything before that line then still ran. Report
Q40.251 as not fully met, with a line in docs/DECISIONS.md.

## Read

- autobuild/SPEC.md Q40.247 to Q40.251; docs/design/part-40-sources-review.md section 1 (V1, V3, V6, V8, V9, V11)
- packages/server/src/intake/sources/define.ts, cells.ts, and run.ts lines 200 to 230 (codes) and 742 to 880 (sizes, pages, marks); google_sheets.ts, if it is
  there, as an example
- connectors/types/google.ts (the entry `google_contacts`); fakes/google-contacts.ts
- kit.ts lines 78 to 250, 505 to 520 and 2115 to 2177, and of 1343 to 2100 only the case that fails

## Owns

- packages/server/src/intake/sources/google_contacts.ts (new); its import line in index.ts
- packages/server/test/intake/sources/google-contacts.test.ts (new); `- TIMPVGS08:` lines in docs/DECISIONS.md
- repairs in connectors/types/google.ts (`Connector changes:`) and the fake (`Fake changes:`, beside `fixedFields`), each with a test and a line in the report

## Do not change

TIMPV1's files (kit, cases, runner, cells); google_sheets.ts.

## Interfaces

Key `google_contacts`, kind `address_book`, no params, operations `import_page`, `import_groups`, `import_account`, `import_count`. Pace: one call a page,
10,000 ms, `minIntervalMs` 700 (90 a minute), `pageSize` 200 (a page of many full people could pass 4 MiB, and a size lowered in the middle of a read may be refused).
`account`: `import_account`; a 403 there gives `{ id: null, label: null }`, since `people/me` may need another scope than the contacts do.

**Objects** (one page, one call, `import_count`): `contacts`, label `Contacts`, `idField` `contact_source_id`, `count` the number, `changes` `mark`;
`contact_groups`, label `Labels`, `idField` `resourceName`, `count` null, `changes` `full`. Another key is `not_found` without a request.
In src the bare word contact is refused by `pnpm check` (`no-crm-code`), in strings too: find the source by leaving out the other types.

**Reading `contacts`.** Google says that every other parameter must be the same as in the first call, with a page token and with a sync token. So the cursor is JSON
`{ v: 1, p: <page token>, s: <size of the first call> }` and the mark `1.<that size>.<sync token>`, both checked; anything else is `cursor_expired` without a request. The 1
is the version of the constant parameters of `import_page`. The size sent is the stored one, or `q.size` if that is smaller; the first page of a read of changes takes it from the mark.
With `since.mark` its token goes with every page beside the page token. `since` without a mark reads everything. A 400 or 410 to a call with a page or sync
token is `cursor_expired`; without one it stays as it is. The last page gives the mark if `sync` came. If a page in the middle is
`too_large`, the smaller size may be refused (400, so `cursor_expired`, and the caller starts again): a known limit, a decisions line.

**Who.** The row's id is the `id` of the first entry of `metadata.sources` whose `type` is not one of `ACCOUNT`, `PROFILE`, `DOMAIN_PROFILE`, `OTHER_CONTACT`,
`DOMAIN_CONTACT`, `SOURCE_TYPE_UNSPECIFIED`; `resourceName` can change and is a column. No such entry: left out, notice `row_without_id`. An id that is empty
after `cleanText` is `bad_answer`. `changedAt` is that entry's `updateTime` through `isoTime`.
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

- `sourceCases(googleContacts, googleContactsFake)` passes with every case id, `fixedFields` on both objects
- `.tmp/intake-sources/google_contacts.json` has `missing`, `repeated`, `badRequests`, `badBuilds`, `found` 0; the report quotes KIMP20 to KIMP22
- own describes: `columns` (each person of the fake by hand), `main entry`, `birthdays`, `groups`, `changes` (mark, changed `resourceName`, both ways of deletion, a
  mark of another version, 400 and 410, a sync of two pages sends the sync token twice), `sizes` (a changes read after a full read that was lowered to 100 works; lowered in the middle of a read), `columns stay` (pages after a new group and
  after a new custom key, `addGroup` and `addCustomKey` of the fake, have the saved columns and lose nothing), `hostile answers` (next and sync that are addresses)
- the three phases pass; last, the full run of the gate note

## Out of scope

One column per custom field: Google has no list of them, so all contacts would have to be read first; they stay in `userDefined`. Other contacts, the directory, photos, chat names, matching duplicates, what becomes a person or a firm.
