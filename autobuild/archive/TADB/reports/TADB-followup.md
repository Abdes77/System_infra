STATUS: DONE

# TADB follow-up: the findings of the three reviews of the Microsoft wire

Sources: reviews A and B (Fable, 25 December 2026, commit `b335ddd8a`) and C (Opus, commit `6de6f8bed`). Nothing was sent to a platform.

## Done when

- `pnpm test packages/ads-wire-microsoft`: exit 0, `Test Files 27 passed (27)`, `Tests 4617 passed (4617)` (4503 before).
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
- The notes of `setBudget` and `setEndDay` do not name the two open questions of E; they stand in the documents. TADB2 may want them there.
- Two other cases of `hardening.test.ts` ("stops soon after 64 MiB", zip and GZip) took 2.8 to 4.3 s with 16 busy loops. That is the product's own unpacking.
- A few rare valid numbers have no national form in the data (`+49382633`) and go out without the leading 0.

Reuse (rule 14): no search; `libphonenumber-js` was installed, and its `max` entry is part of it.

Skipped: the two live checks, `docs/HUMAN_TODO.md` TADB-3 and TADB-4.
