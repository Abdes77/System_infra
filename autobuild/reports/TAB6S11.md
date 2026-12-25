STATUS: DONE

TAB6S11: the first milestone of the texts put together, on `main` alone.

Verify: exit 0 in 2976 s

(114,958 tests passed, 63 skipped, in 2,683 files, 34 of them skipped; this step skips none. One run, nothing changed after it but this report.)

## Done when

- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments packages/db/test/text-tables.test.ts packages/server/test/isolation/text-versions.test.ts packages/server/test/email packages/server/test/billing`: `Test Files 57 passed (57)`, `Tests 1347 passed (1347)`.
- `node tools/checks/frozen.mjs --reviewed`: `frozen ok: 54 frozen files match the manifest and are reviewed`, exit 0.
- `node autobuild/steps/tab6-checks.mjs phases`: `lint: exit 0`, `typecheck: exit 0`, `check: exit 0`. After it only one number in docs/DECISIONS.md was corrected. Full verify: above.
- The lines `Verify:`, `Fable:`, `Repaired:`, `Plan changes needed:` and `Settled details:` are in this report.

## The seams

`packages/server/test/experiments/text-seams.test.ts` (4 tests, rolled back, 378 ms in the full run): for both groups a wording of all six keys in two languages goes through `experiments.texts.check`, `textApply.apply`, `texts_in_use()`, `textInUse` and `billingNoticeMessage`, and `undo` brings the golden mail back. `ref`, `builtIn` and content are compared as canonical JSON at each place. Both groups in use at once keep their own words. The content of 16,384 bytes goes all the way and fits the table. No fault was found at a seam beyond those the readings name.

Fable: both files are there, so no line of autobuild/FABLE_OWED.md stands for one. `.tmp/fable/TAB6S02.md` and `.tmp/fable/TAB6S05a.md` equal `autobuild/reports/TAB6S02.fable.md` and `autobuild/reports/TAB6S05a.fable.md` byte for byte (`cmp`); nothing had to be copied.

Repaired:

I put the files of before this step back and ran the new cases: 53 cases of text-rules.test.ts failed, and 4 of `apply`, `undo` and `check`. Some new cases passed before too and only hold what must stay: refusals such as `31/31/2026`, allowed sentences, the order "2, then 1" of two returns, the values of `TEXT_LIMITS`.

`.tmp/fable/TAB6S05a.md`, Part 1 (the check, text-rules.ts):

- MUST 1, the rial and the rupee sign beside digits of another script: refused.
- MUST 2, a domain with an ending that is not Latin, in capitals: refused.
- 3, a scheme after a digit: refused, also `1slack://team`.
- 4, the eleven endings linkify lacks: listed. A throwaway test (not in the repository) tried all 1,606 top-level endings of tldts-icann in small letters, in capitals and with a capital first letter: none missed.
- 5, a mark of a script of its own on digits: taken off before the text is read.
- 6, `Call 0800 123,456`: refused. Dates count only in the years 1900 to 2199, which closes the two date examples. **Partly not repaired**: dates got no guard against digits beside them, because it would refuse a date beside a time or another date. `0045 12.12.2012` still passes.
- 7, code points Unicode has not given out: `text_characters`. An emoji newer than the Unicode of the running Node is refused with them.
- 8, `free™` and `Guaranteed℠`: the forbidden word is found.
- 9, further marks of money, percent and dots: **not repaired**; point 5 of the brief says that nothing else of the check grows. `月額49円` and `49,-` still pass; the reading names them as the ones to add first.
- 10, a time after the date mark, `(23:59 UTC)`, ` - 23:59`, ` / 23:59`, ` · 23:59`: allowed. Digits that a mark could complete stay refused (four cases).
- 11, `12/30/2026`, `30-12-2026`, `2026/12/30`, also `2026.12.30` and `30. 12. 2026`: allowed.
- 12: a content of 16,384 bytes has the same answer with and without `builtIn`; the limits are frozen, and a test holds their values. **Not repaired**: `textFacts` without `group` in `input` answers no `text_group`; that is the rule, and TAB6S05b already has a test for every call. That nobody should store the fact `words` beside each answer is advice; nothing stores it.

Part 2 (apply and undo, texts.ts):

- 1: `check` hands out no version that `apply` refuses, and what is in use has no fault: T24 through `check`, `apply` and `textInUse`.
- 2: `undo` takes back only the change it is given. After staff put the same words into use again by hand it answers `changed_since`; changes 1 and 2 are taken back as 2, then 1, and 1 first is refused. Also proved: two members who apply the same words, a second return after the words came back, and a record that went through `jsonb`.
- 3: `apply` makes one plain copy, and checks, hashes and stores it. The case changes the caller's object while the first statement runs.
- 4: texts-race.test.ts looks at the pointer of its group, its own two wordings and its own two sessions; texts.test.ts at the rows of its run and the pointer of its group. **Left**: `clean()` of the race file still clears both tables, as TAB6-common.md asks, so two full runs on one `erp_test` at once still disturb each other there.

`.tmp/fable/TAB6S02.md`:

- 1: the catalog line for `erp_client` on both tables.
- 2: both files compare the groups of their run only, and text-tables.test.ts changes no pointer row it did not make.
- 3: the row `CF-8 (TAB6S02)` in docs/THREAT_MODEL.md.

The review of TAB6S03a: `49 usd`, `usd 49`, `Usd 49`, and the five Arabic currency words, also with an ending (`49 دولارًا`). The codes that are common words stay allowed in small letters.

## The milestone as a whole

I read the source changes of the milestone's commits, not `git diff <commit before TAB6S01a>`: that one holds two merges of `main` (2,852 files). No text without a catalog key and no code left over was found. `experiments.texts.groups` still asks `texts_in_use()` once per group where one question would do; the reading asks for no change, and it was left.

Plan changes needed:

- TAB6-common.md, "The shapes of this track": says nothing of `before` and `after`. True: `textApply` gives and takes `{ versionId, at }`, `at` being `updated_at` of the pointer row; without `at` an `undo` is refused as `invalid`.
- TAB6S05b, "the start is refused for each fault of a version with that fault's code": not possible for `text_size`. `experiments.create` refuses such a content first, with the code `size` at the version's `content` (packages/experiments/src/check.ts), so that case needs a row written by hand.
- TAB6S05b, `current: (read, subject) => textInUse(read.platform, subject)`: `content` is the interface `TextContent`, which TypeScript does not take for `Json` (the tests cast it already), so it needs a cast.
- TAB6S06, `prepare`: refuses what `faultsOfTexts` finds. That is not enough for the size: the engine counts `builtIn` too. A wording of 16,308 to 16,384 bytes could go into use, and then no further test of its group can be created. `prepare` should also refuse when `textVersion(group, texts).content` is over 16,384 bytes.
- TAB6S09b, `text_words_never` with "a word your team does not allow": the page already has a sentence for this code, "The new wording holds a word or phrase that staff have forbidden."

I compared the names, signatures and files of TAB6's own code that the seven briefs quote; no other difference was found. What they quote of TAB2 and TAB3 is TAB6S10's to compare.

Settled details: (also in docs/DECISIONS.md)

- `undo` compares the time of the change and not `rev`, which the brief proposed. A growing `rev` breaks the order "2, then 1"; one that is set back gives a number twice. `rev` still counts every change. After a return `updated_at` is again the time at which the words now in use were put there. No migration was needed.
- The staff page meets the same size limit: `check` finds no fault in a wording of 16,308 to 16,384 bytes, and `experiments.create` then refuses it with `size`. T24 is a fixed case and the limit is the engine's, so neither was changed.
- `30 sek` (seconds) is refused as an amount, because `49 sek` is one.
- For the chain session: the four functions of TAB1, `experiments_open`, `experiment_unit_note`, `experiment_index_put` and `experiment_off` (migration 4303), are pinned under CF-8 in `client-functions.test.ts` and have no row in docs/THREAT_MODEL.md. They are not TAB6's.

Flaky: none seen.

Rule 14: no new search and no new package; linkifyjs, libphonenumber-js and `Intl` stay. The installed tldts-icann served only to check the endings outside the repository. Nothing was copied.

Deviations:

- packages/db/src/schema/platform.ts: a comment only, on what `updatedAt` means now.
- Existing expectations that changed with the behaviour: `{ versionId }` became `{ versionId, at }` in the three test files of `textApply`, and in the race file "the second changes nothing" became "two changes", because the second is now a change of its own.

Skipped: none.
