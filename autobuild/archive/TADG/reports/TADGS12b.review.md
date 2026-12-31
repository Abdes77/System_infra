# Review of TADGS12b · Lead forms, leads, notifications

No defect was found in the code. One gap in a test was closed. No source file, fixture or document was changed.

## Problems found

1. **Low, a test that did not hold its rule.** `docs/DECISIONS.md` says that `verify` refuses half a character pair in the key that was sent *and in ours*. Only the sent
   side was tested: with `isKey(secret)` taken out of `verify`, all 188 tests still passed, although a sent `key\ufffd` then fits our `key\ud800`. I added that case to
   "does not take half a character pair for another one" in `packages/ads-wire-google/test/lead-hook.test.ts`. It fails without the check and passes with it.

## The points the brief names

- **Can a notification without the right key pass `verify`?** I found no way.
  - Type: only a text that is not empty is compared. Number, true, null, list and object are refused.
  - Secret: an empty one is false, also when the sent key is empty.
  - Encoding: bytes that are not UTF-8, and UTF-16, are refused. A byte order mark before right JSON is ignored; the key must still be right.
  - Place: the headers, a nested object and `__proto__` do not count. Of a key given twice the last counts.
  - I also tried every printable ASCII character in every place of the key: none was taken.
- **Does its time depend on how much of the key is right?** Not by the code: both values are hashed whole, and all 32 bytes go into one difference without an early end. The
  builder's test counts the bytes read. I measured no times. A missing, empty or malformed key does end early; that says nothing about our key.
- **Can text a visitor typed change the route or the lead id?** No. The language's parser finds the members. The pattern that puts numbers in quotes steps over whole texts,
  with their escapes, and runs only on bytes that were already read as JSON. A body of 262,086 bytes full of escapes was verified and read in 6 ms.
- **Is a lead's time right in winter and summer?** Yes, with an offset (Google's documented form) and without one, by the account's zone. Without an offset, the hour that
  comes twice in autumn gives the earlier instant, and a skipped time gives the instant of the jump.
- **Can a lead be skipped between two pages?** Not by the wire. All rows of a page are given or the page is an error; an empty page with a token goes on; the token goes back
  unchanged. Two things rest on Google or the caller:
  - The query has no `ORDER BY`, as the fixtures want, so the order over the pages is Google's.
  - A `from` older than 60 days moves with `now`. When the day changes between two pages, the query no longer belongs to the token. The builder's note for `WIRE_NOTES`
    covers it: keep `now` and `from` the same through one list.

## What else was checked

- The code against all fixtures of the four folders, Q41.605, Q41.606, Q41.620 to Q41.622, OP16, OP21 and the types of `src/wire.ts`: no difference. The full `campaignId`
  is right, because OP16 confirms that budget and kind can be selected.
- Every value that goes into a query or a resource name is checked first (`formId`, `from`, both cursors). No error message quotes a value.
- Tests: I broke the code in ten places, one at a time, and restored each. Eight made tests fail. The ninth is problem 1. The tenth, reading `google_key` without the check
  for an own member, changes nothing that JSON can cause, so it needs no test.
- Google's definition document v26 (revision 20261216), read once for the fixtures with `confirmed: false`: it has the names used for form, webhook and lead, and gives the
  time as `yyyy-mm-dd hh:mm:ss+|-hh:mm`. It does not settle what `finalUrls` does on a lead form, a time without an offset, the day in the condition, or how `form_id`
  is written. I opened no other page. These stay for the live check.
- Scope: only the owned files, `docs/DECISIONS.md` and the builder's report, besides the orchestrator's `autobuild/state.json`. Nothing was copied, so `THIRD_PARTY.md`
  needs no row. No frozen contract file and no fixture changed. No stub, no secret, no real personal data.

## Note for later steps (low, nothing to change here)

- One lead with an odd ad group or ad makes its whole page an error, and it does so again at each read until the lead is 60 days old. The step chose this so that no lead is
  lost without a word. Whoever calls `listLeads` should show such an error to a person and not only try again.

## Commands run after the change

- `pnpm test packages/ads-wire-google`: 27 files, 2508 tests passed. The new case stands in an existing test, so the number is the same.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run, as the brief says. The builder's log ends with `exit 0 in 1727 s`; only the test file above changed after it.
