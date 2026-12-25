STATUS: DONE

# TADB follow-up: the findings of the three reviews of the Microsoft wire

Sources: reviews A and B (Fable, 25 December 2026, commit `b335ddd8a`) and C (Opus, commit `6de6f8bed`). Nothing was sent to a platform.

## Done when

- `pnpm test packages/ads-wire-microsoft`: exit 0, `Test Files 27 passed (27)`, `Tests 4618 passed (4618)` (4503 before).
- `pnpm test packages/server/test/advertising`: exit 0, `Test Files 19 passed (19)`, `Tests 1269 passed (1269)`.
- `node tools/verify.mjs --only typecheck`: exit 0. `--only lint`: exit 0. `--only check`: exit 0 (`check ok: layout, pins, licences, imports, ...`, 106 s).
- `node tools/checks/frozen.mjs --reviewed`: exit 0, `frozen ok: 54 frozen files match the manifest and are reviewed`.
- `src/wire.ts` equals `autobuild/specs/part-41/wire.ts.txt` byte for byte; `test/wire.test.ts` and `test/imports.test.ts` are untouched. No fixture changed, so `CORRECTIONS.md` has no new row.
- The full `pnpm verify` was not run, as asked.

## What was built

**A. Currency (review C).**
- M1: `withCurrency` takes a second argument that says which inputs hold an amount. The three reads ask for the pair only for `campaign`. Notes of `setStatus` and `setEndDay` say what is left closed.
- L1: `usable: false` outside the table; `createAccount` refuses such a currency.
- L5 of the assignment (L4 in the review): `heldContext` in `src/request.ts`. No `parse` of the 31 throws for undefined, null, `{}`, `[]`, a number, a text or a member that throws. L5 of the review too: the note of `sendResults` names the currency beside `now`.
- L3: `setBid`: send the same again. `sendResults`: send again only what has a click id; one with only hashes stays open. The sentence on JPY for a dollar account stands in all nine notes.

**B. Creating, keywords, changes (review B).**
- F1: `byIndex` gives `unknown` to an error without a usable `Index` as soon as several items were sent, for every list alike; its extra argument is gone.
- F2: sentence in the note, and `confirmed: false` (now 23 of 31 operations unconfirmed).
- F3: test over three states and three parents. F4: one sentence in the five notes; a test shows that the requests name no account without their headers.
- F5: `\p{Cc}` anywhere in the address is `bad_url`.

**C. Requests, places, telephone (review A).**
- F1: `src/call.ts` imports `libphonenumber-js/max`. The seven numbers of the review are refused; the example number of each of the 33 countries still goes out unchanged.
- F2: over 800 km (`MAX_KM`, the constant of `setTargets`) or 500 miles is `unreadable`. F3: `bad_place` for a hole or what is no object. F4: `not_supported`, field `type`. F5: done only when all ids differ. F6: test for the sign.

**D. The slow hardening case.** The cause is the amount of work: one case made 11,846 requests for all 31 operations and wrote out the stack of 5,547 errors. Now one case for each operation with its own least number of refusals, and a first case that shows that the list is whole and stands for more than 1,000.

| | alone | 16 busy loops on 4 CPUs |
| --- | --- | --- |
| before, the one case | 0.63 to 0.73 s | 5.9 s, red (timed out at 5 s) |
| after, the slowest of 31 | 0.08 to 0.11 s | 0.71 to 0.80 s (3 runs, green) |

**E. Documents.** `docs/HUMAN_TODO.md` TADB-3 and TADB-4, `NOTES-FOR-TADB2.md` section 7, `FABLE_OWED.md` (section TADB only), ten lines in `docs/DECISIONS.md`, `docs/ARCHITECTURE.md` 6m, the research document.

## The full telephone data: what it costs

| Measure | small data only | with the full data |
| --- | --- | --- |
| package bundled and minified (esbuild) | 299,682 bytes, 90,907 gzip | 455,464 bytes, 131,655 gzip (+155.8 kB, +40.7 kB) |
| loading that bundle (median of 21, twice) | 33.3 and 29.1 ms | 33.2 and 35.6 ms |
| loading the entry from `node_modules` after the small one | | 8 to 13 ms, once per process |
| memory after loading | 1,736 KiB | 2,736 KiB (+1 MB) |
| one `createPhone.build` | 0.04 to 0.05 ms | 0.03 to 0.04 ms |

A caller feels nothing: once about 10 ms and 1 MB at the start of a server process. No app imports the package, so no page grows. The import rules, the layout check and `test/imports.test.ts` allowed the entry already; none was loosened. `src/hash.ts` keeps the small data, so the hashes of customers do not change.

## Seen red first

Tests written before `src` changed, run against the old `src`. Some of the output:

```
× listObjects ... ad_group: every pair builds the same and reads the same   TypeError: bad_currency: The currency does not have these digits.
× getAccount never throws and answers in the form of the contract           TypeError: Cannot read properties of undefined (reading 'accountId')
× setBudget never throws and answers in the form of the contract            TypeError: Cannot read properties of undefined (reading 'currency')
× is not usable in a currency we do not know, and keeps its code
× what is no currency is refused, and an id beside an error leaves the outcome open
× says "not applied" only for an error at the Index of the keyword          expected [ 'null conflict not_applied', …(2) ] to deeply equal [ 'null conflict unknown', …(2) ]
× never says of a word that it is there when the error does not name it     expected [ '4335 conflict not_applied', …(2) ] to deeply equal [ '4335 conflict unknown', …(2) ]
× confirms addNegativeKeywords only where the research document does
× says where the account stands in the header alone
× refuses the address "https://a\u0000b.example/AB12CD34EF56" (and four more)
× of NZ that no line can have is refused: +6491234567 (and AR, DE, AT, CO, BR, IE)
× refuses a hole and what is no place, and builds nothing of them
× nor when one id stands for two rows
× takes no radius for a limit that nobody can have set
× asks only for a type it can read
```

The notes were red too. Three tests cover code that was right already, so they were seen red with a planted fault: B F3 (`AccountId` from `parentId`: 3 failed), C F6 (`|| minor < 0` taken out: 1 failed), and the reading of B F2 (an empty list of ids read as a refusal: 10 failed). Nine more faults were planted in the new code, one at a time; each turned at least one test red.

## Existing tests changed

- `currency.test.ts`: the refusals run over inputs that hold an amount. The old case wanted ad groups, ads and keywords refused, which M1 takes back; they now have cases of their own that want the same request and the same reading with every pair.
- `keywords.test.ts`: an error without an `Index` for two keywords: second outcome `unknown`, was `not_applied` (B F1).
- `hardening.test.ts`: the split of D. `manager.test.ts`: four more refused codes. `call.test.ts`: the 33 countries stand in a constant. `conformance.test.ts`: `addNegativeKeywords` is in the list of open parts.

Deviations:

- B F1: with **one** item sent, an error without an `Index` keeps its outcome, as for every other change and as the review's repair says: there is no other item it could mean.
- C F2: 500 miles (804.672 km) still read. It is Microsoft's own limit, and an existing test holds it. So miles have their own constant, `MAX_MILES`.
- C F5: "all ids differ" also when the input names the same place twice; the answer is then read back.
- `createConversion` keeps its check of three capital letters; review C named it, the assignment did not. No usable account can have another currency.
- `heldContext` reads the context once for `parse` only. A getter that gives another value the second time still passes `build` (review C, L4, contrived).

Left, for whoever comes next:

- Added after this report was written: the notes of `setTargets`, `readTargets` and `setIntent` say too that the account stands in the header only; `setTargets` says that only places in the United States are sent for a campaign we pay for; `setBudget` and `setEndDay` name the two open live checks.
- Two other cases of `hardening.test.ts` ("stops soon after 64 MiB", zip and GZip) took 2.8 to 4.3 s with 16 busy loops. That is the product's own unpacking.
- A few rare valid numbers have no national form in the data (`+49382633`) and go out without the leading 0.

Reuse (rule 14): no search; `libphonenumber-js` was installed, and its `max` entry is part of it.

Skipped: the two live checks, `docs/HUMAN_TODO.md` TADB-3 and TADB-4.

## Repairs after the final reviews

Sources: reviews E (Opus, everything but money, E1 to E8) and F (Fable, money, F1 to F7), both of commit `4026f4057`. Nothing was sent to a platform. `src/wire.ts`, `test/wire.test.ts`, `test/imports.test.ts` and all fixtures are untouched.

| Finding | What was done | Red first, in short |
| --- | --- | --- |
| E1 | `instant` in `src/results.ts` reads texts only. `sendResults.parse` with a `now` that is no instant gives every entry `bad_time`, field `now`, `unknown`; `build` refuses with its cause. 18 values of `now`, four answers. A result's own `at` that is no text is `bad_time` too. | `expected [ { class: 'invalid', …(5) }, …(3) ] to deeply equal …`; `TypeError: Cannot convert a Symbol value to a string` |
| E2 | A code of class `conflict` at the campaign is `unknown` when several words were sent. The note takes "done" only where the error names the word, or one word was sent. | `expected [ '4335 conflict not_applied', …(2) ] to deeply equal [ '4335 conflict unknown', …(2) ]` |
| E3, F6 | One id for two keywords or two words: `unreadable`, `unknown` at each. F6 also: two lists of ids for the one campaign are `unreadable`. | `expected [ '1', '1', '3' ] …`; `expected [ 'done', 'done', 'done' ] …` |
| E4 | `createAd` also asks `URL.canParse`; the address goes out as given. No type, import rule or purity check had to change. The note names the soft hyphen. | five of the review's addresses: `expected [ Array(1) ] to deeply equal []` |
| E5 | A sentence in the note of `createPhone`; the comment on the small data is corrected. No area code is named. | the note test |
| E6 | Ten addresses that go out exactly as given (percent signs, `%zz`, five international hosts), a host that begins with a percent sign refused, five toll-free numbers of three countries, a context whose `accountId` or `now` throws. | the code was right: planted faults, below |
| E7 | A report row whose account cannot be read is refused, also when the context has none. | `expected { ok: true, value: [ { …(8) } ] } to match object { ok: false, … }` |
| E8 | The four corrections: the double "TADB flake" line is out, the report above (4,618 tests, one false line out), `NOTES-FOR-TADB2.md` section 1, and the `createAccount` line of "TADB digits". | |
| F1 | `build` reads the context once, through `heldContext`: `withCurrency`, `sendResults`, and `createConversion`, which sends the currency code. This replaces the last line of "Deviations" above. | nine of the ten operations: `… builds what it checked` (the request of `downloadReport` takes nothing from the context) |
| F2 | One case for `build` and one for `parse` with a context whose members all answer otherwise the second time. | planted faults M06 and M39, below |
| F3 | The note said it already; it now says plainly that another `now` or currency that can be read makes a sent result look refused (`not_applied`). | |
| F4 | A kind that is no text of the four: `build` refuses, `parse` answers `not_supported`, field `kind`. 15 kinds, three operations, two contexts. | `TypeError: Cannot destructure property 'list' of 'KINDS[input.kind]' as it is undefined.` |
| F5 | "for example HUF, IDR, COP, PKR and IQD" in the nine notes, `src/money.ts`, the research document and `NOTES-FOR-TADB2.md`. The TADB lines of `docs/DECISIONS.md` and `docs/ARCHITECTURE.md` name none of them. | the note test, nine times |
| F7 | One line in `NOTES-FOR-TADB2.md` section 1. Not in the wire. | |

The new tests against the old `src`: `Tests 33 failed | 4642 passed (4675)`; after the repairs `Tests 4675 passed (4675)`.

22 faults planted one at a time against the whole package, each put back; all red. Of the reviews: M06 (4 failed), M39, which is F5 of review E (20), F6 `getAccount` (1), F10 toll-free (5), F14 percent signs (3), F15 host in ASCII (3), F16 address in ASCII (5), G5 (1). The other 14 undo a part of the code repaired here, one at a time.

Deviations:

- E1: a `now` that throws when it is read is a context without members, as decided before, so it answers `bad_currency`, outcome `unknown`, and not `bad_time`. It never throws.
- E3: an entry that has an error of its own beside the shared id keeps that error, with the outcome `unknown`; it says more than `unreadable`.

Seen and left: `level` of a report has the gap of F4 (`['campaign']` passes the check of `submitReport` and `downloadReport`). No review named it as a finding, and no amount goes wrong.

## After the check of the repairs

The Fable review of the money parts read the repairs again on 25 December 2026: they hold; of 22 faults in the
new lines 21 turned a test red. Repaired after it: the missing case with two negative words (that fault is red
now), and `createKeywords.parse`, which threw for a hole in the list it was asked with. Left: a context whose
`currency` throws when it is read is refused also where no amount is read; and a report's `level` that is no text
(`['campaign']`) passes `submitReport`, by reading without a wrong amount.

An independent read of `d7a39dcfd` found that the repair of the hole dropped what Microsoft said at that place.
Repaired: both keyword builds refuse a hole and an entry without a text (`missing_field`), and `parse` keeps such an
entry with its id or error and an empty text. Two tests, both red before.

Order 679: `URL.canParse` of Node 22.24.0 answers false for good for a host with an umlaut after some 5,000 calls in
one process (run again here: first at call 5,253). `createAd` asks `new URL` in a `try` instead; a test with 10,000
calls was red before. The other line of this package, `request.ts`, is older and is repaired in main by chain F.
