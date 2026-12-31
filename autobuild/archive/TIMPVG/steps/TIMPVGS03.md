# TIMPVGS03 · The made-up Google Contacts

**This step was built once and cut off by a usage limit before its full verify.** Finished drafts of its two files and its
DECISIONS lines are in the working tree. Check them against this brief (the parts on `fixedFields`, `row-without-id` and
`too-many-rows` are newer than the drafts), complete them, and go on to the proof.

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.
The repository's typecheck leaves test files out, so check yours with a command of its own, as the gate does (add every other test file you change):
`mkdir -p .tmp && printf '%s' '{"extends":"../tsconfig.base.json","compilerOptions":{"types":["node"]},"files":["../packages/server/test/intake/sources/google-contacts-fake.test.ts"]}' > .tmp/google-ts-TIMPVGS03.json && pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS03.json`

When all of that passes, run the full `pnpm verify` **once, last, in the background, to its end**, with nothing beside it: 20 to
40 minutes here, so never stop it for its time. Then `cp .tmp/verify/vitest.json .tmp/google-verify-TIMPVGS03.json` and
write `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. The gate reads the copy: the
whole suite, none failed, this step's tests in it. If only tests outside the track fail, by time or load, run
`pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `taskset -c 0-2 pnpm verify` (one CPU stays free), and name both runs. Raise no
limit and change no other test for it. Stop what you started.

**Reviewer.** Rerun only what your own change touches. No change: no run. A change only under `intake/sources` (src or test):
the step's tests and the three phases. A change to `connectors/types`, features.ts, the catalogs, contract.test.ts or
registry.test.ts: also a new full run, with a new copy and a new line in the step's report.
The full run of this step proves the fake of TIMPVGS02 too, which had none.

## Outcome

A fake of the People API for TIMPV1's kit, written before the connector and the source, with what a complete read and
a read of changes must give written out by hand. Later steps are held to it.

## Read

- autobuild/reports/TIMPVGS01.md "Google Contacts facts"
- autobuild/steps/TIMPVGS05.md section "Interfaces" (the requests) and TIMPVGS08.md sections "Objects", "Columns" and "Reading"
- packages/server/test/intake/sources/kit.ts lines 79 to 183 (`FakeObject`, `SourceFake`), 354 to 523 (faults), and the cases `same-columns`,
  `mark`, `expired-mark`, `deleted`, `bad-text`, `never-ending`, `foreign-next`, `too-many-rows`, `row-without-id`; fakes/sample.ts and fakes/google.ts

## Owns

- packages/server/test/intake/sources/fakes/google-contacts.ts, google-contacts-fake.test.ts (new)
- additions to fakes/google.ts, only what both need; `- TIMPVGS03:` lines in docs/DECISIONS.md

## Do not change

Everything of TIMPV1; fakes/google-sheets.ts and its test.

## Interfaces

`googleContactsFake: SourceFake`. Entry `{ connector: 'google_contacts', settings: {}, secrets: {} }`; hosts `people.googleapis.com` and the
two sign-in hosts; no `params`; paths `/v1/people/me/connections`, `/v1/people/me`, `/v1/contactGroups`; no posts. Account
`{ id: 'people/1084203990011', label: 'Tuva Nyberg' }`. Everyone and every firm is invented; mail at `example.com`, phones
from the ranges kept for fiction (+46 70 174 06 xx).

**Answers.** Stricter than Google: only the query of TIMPVGS05, each constant exactly as written there, else 400
`INVALID_ARGUMENT`. No `nextPageToken` on the last page; `nextSyncToken` only there and only with `requestSyncToken=true`.
Page tokens are opaque base64url text that holds the place and the query they were given for: with any other parameter
changed (`pageSize`, `syncToken` too) the answer is 400 `INVALID_ARGUMENT`. A sync token holds the `pageSize` of the read that gave it and is refused in the same way with
another one. One taken no longer: 400 `FAILED_PRECONDITION` with the reason `EXPIRED_SYNC_TOKEN`. Numbers that are 0 and false booleans are left out. `totalItems` on every page.

**People**: 1,620, and the one without a contact source below (eight full pages of 200 and one of 21), in the order of their change. `resourceName` is `people/c<decimal>`, the source
`{ type: 'CONTACT', id: '<the same number in hexadecimal>', updateTime }`, times with six decimals. By hand in `cells`:

1. everything filled: names with prefix and suffix, nickname, two of each list, all address parts, whole birthday, note, group
2. three e-mails, the second with `metadata.primary`; two phones, the second with `sourcePrimary` only; no flag on the addresses
3. a phone without `canonicalForm` (`0701-74 06 05`), and one with it
4. birthday without a year; 5. birthday only as `text`; 6. year and month only; 7. an impossible date (30 February)
8. no name, only an organisation; 9. only an e-mail; 10. one-word name; 11. nothing but the metadata
12. a note of 30,000 characters with HTML, line breaks and emoji; 13. `userDefined` with the same key twice
14. in `myContacts` only (empty cell); 15. in two groups, one with `|` in its name; 16. in a group the list does not have
17. a `PROFILE` source before the `CONTACT` one in `metadata.sources`; 18. and 19. the same `updateTime`

The first person of every page has exactly one name: `edit` writes the first name, the source reads the main one.
One more person has a `PROFILE` source only: not a row, notice `row_without_id` 1.

**Groups**: `myContacts` and `starred` (system), three of the user's: `Kunder`, `VIP|Guld`, and one without members and without
`updateTime`. Both objects have `paging: 'cursor'`; `contacts` has `changes: 'mark'`, `contact_groups` `changes: 'full'`.

**`world()`**: `change('contacts')`: person 3 has a new phone; person 4 a new `resourceName` with `previousResourceNames` and the same source id; one new
person; person 20 deleted with its source in the answer; person 21 deleted with only `resourceName` and `metadata: { deleted: true }`. `mark`
of the object names the three rows and the two ids. A sync answer holds just these. `expireMarks` and `expireCursors` end every token
given before. `addField` does nothing: Google's list of fields is fixed (say so in the file's head), so both objects
set `fixedFields: "Google's list of fields is fixed"`: `same-columns` then demands an unchanged list, and fails for a blank reason.
For TIMPVGS08's own tests the world has two more members, `addGroup()` (a new group that everyone from place 201 on joins) and `addCustomKey()` (the
same people get a `userDefined` entry with a new key); export a function `googleContactsWorld()` whose type shows them. `deleteRow` removes a person.
**`asked`**: `pageSize` of a request for people or groups, except the count and the test (`personFields=metadata`), else `null`.
**`edit`**: `next` is written into `nextPageToken`; `noRows` empties `connections` or `contactGroups`; `row` shows a person as `{ id, displayName }`, the
source's id and the first name's `displayName`, and writes both back, an `id` that is gone as gone and null as null (`row-without-id` expects `bad_answer`); a group as itself. `raw`: `{ id: 'id', text: 'displayName', textColumn:
'displayName' }` and `{ id: 'resourceName', text: 'name', textColumn: 'name' }`. The kit gives an answer of one request back to another
only for the same object here, so nothing more is needed. `too-many-rows` repeats the first list of objects of an answer: that is the rows here.
`freeText`: the names of all text Google sends (`displayName`, `givenName`, `familyName`, `value`, `name`, `title`, `formattedValue`, ...), never
`type`. `ids`: `id`, `resourceName`, `contactGroupResourceName`. `inputs`: for every operation of TIMPVGS05, together using every query name.

## Done when

- google-contacts-fake.test.ts shows each rule under "Answers", each person above, `change`, both `expire...`, the three `edit`s (`row` also without an `id`), `asked`,
  `fixedFields` on both objects
- every column of TIMPVGS08 is written in at least one row; expected cells are typed by hand
- describes `answers`, `people`, `groups`, `world`, `edit`, `asked`; the type check and the three phases pass; last, the full run of the gate note

## Out of scope

The connector, the source, running the kit's cases.
