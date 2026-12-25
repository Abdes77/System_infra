# Review of TADGS15b

The builder's repairs are right and small. My own attacks found five problems, most of them where a repair of this step stopped short. All five
are repaired, each with a test that failed on the builder's code. Nothing of medium or high is open.

## Found and changed

| # | Problem | How serious | Change | Test in `test/attacks.test.ts` |
| --- | --- | --- | --- | --- |
| 1 | Finding 4 was half closed: an e-mail address or phone number as a click id still went out plain when encoded twice (`%2540`, `%252B1…`), with a wide `＠` or wide digits, with other hyphens, as `tel:…`, `202/555/0123` or `%28202%29…` | medium | `results.ts`: `isPersonal` undoes percent signs and wide letters before it looks. What is sent stays as it came | `attack: an e-mail address or a phone number in the address of a visitor, as a click id` (10 more forms, and 4 click ids that must go out unchanged) |
| 2 | The test "fewer or more results than were asked for" tried only fewer. With more, `setBudget`, `createCampaign` and the others said "done", also when the extra result was of another account | low | `failureOf` in `create/links.ts`: a result that names something beyond what was sent gives `unknown`. `onlyAt` in `read.ts`: the same for `uploadImage`, `createLeadForm` and `createConversion`, which took the first of several | `attack: fewer or more results than were asked for` |
| 3 | `setBudget`, `setStatus`, `setEndDay` and `setBid` still used `failureOf`, not `failureIn`: an object of another account beside ours in one result counted as done | low | `change.ts` uses `failureIn` | `attack: a second object of another account beside the changed budget` |
| 4 | Finding 9 was half closed: `accountOf` let through `customers/555-555-5555/…` (how Google shows a number) and an invisible character inside the number, inside the word or before it | low | `accountNamed` in `ids.ts` | `attack: accountOf and names of another account in digits of another script or with more between` (5 more forms) |
| 5 | The repair of finding 3 made `parse` of `createLeadForm` able to throw: it read input and status outside the `try` | low | `leads.ts`: inside it | ``attack: `parse` of a lead form throws when input or answer cannot be read`` |

Two lines in `docs/DECISIONS.md` say what now holds. A keyword like
`customers/24-7` is now refused by itself with `keyword_not_valid`.

No frozen contract file, no fixture, not `src/wire.ts` and not `src/index.ts` was changed.

## The points the brief names

**Are the repairs right, and does each test fail without its repair?**
- With the `src` from before the step, the builder's file gives 19 failed and 17 passed, as the report says.
- I also took out 14 single repairs, one at a time (parts of findings 1, 3, 5, 7 to 10, 13 to 17 and 19). Each time the named test failed.
  Findings 2, 4, 6, 11, 12 and 18 were checked only by the run against the old `src`.
- With my tests on the builder's `src`, 5 tests fail; with my repairs all 38 pass.
- The new time reader (finding 6) was compared with the old one on 45,072 times in nine difficult zones (Apia, Lord Howe, Casablanca and
  others): no difference.
- The 200 ms test also passed with all four processors kept busy by other programs.
- The changed `test/create-campaign.test.ts` lost no expectation; its made-up answer now has a result for each operation, as the fixture has.

**Three attacks of my own on each**
- `accountOf`: other spellings of the name (problem 4); another account in a `linked-customer-id` header and in members of a Data Manager
  event; a `loginAccount` of another type. These three still pass: Q41.608 asks only for the
  operating account, and the wire builds none of them.
- `setBudget`: results in the wrong order (`unknown`, right); extra results and a second object in one result (problems 2 and 3); amounts as
  `Object(5)`, `5n`, `true`, `-0`, `1e21` and 2^53, and an id with budget 0 (all `TypeError`, right).
- `sendResults`: click ids (problem 1); violations with odd numbers (`events[00000001]`, `events[1e0]`: the error is given on the whole
  answer, no single result is blamed, right); a list as the answer (`unknown`, right).

**Every "none"**
- The notification: tried, and the tests assert. Reading `form_id` as a number, leaving out the check of the secret, and searching the key in
  the plain text each made at least one test fail.
- Of what else found nothing I broke seven things: the quoting, the backslash and the brackets of a query, the digits of a currency, the
  cutting of tokens, the clock, and own members. The first six each made a test fail. Reading members that are not own
  (`Object.hasOwn` in `read.ts`) made none fail here, because every name that is read is fixed.
- `test/vendor-words.test.ts` runs the real check and `test/imports.test.ts` only got stricter.

## Open, low, not changed

- A lead form key of a few characters, such as `5` or `:`, breaks the JSON when it is cut out of an error, so only the HTTP status is left. With
  status 400 that says `not_applied` even if Google named an internal error. A long random key, as our server should make it, cannot do this.
- `sendResults` takes any JSON object with status 200 as accepted, also `{}` without `requestId`. Q41.624 says 200 means accepted, so it stays.
- For the chain session: one lead whose form belongs to another account (for example a form shared from a manager account, if Google allows
  that) makes the whole page of `listLeads` unreadable. Whether that can happen was not checked.

## Commands

- `pnpm test packages/ads-wire-google`: 35 files, 3,014 tests passed.
- `pnpm test packages/ads-wire-google/test/conformance.test.ts --reporter=default`: `KAD14 33 of 33 operations (100 %)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run, as the brief says; the next builder's run covers these changes.
- Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
