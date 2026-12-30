STATUS: DONE

TPO10S08b: The account guard: headers, values, names.

Verify: exit 0

(Full `pnpm verify`, run once on the final code: 2654 test files passed and 34 skipped, 119991 tests passed and 63 skipped, `verify: ok in 3167.5 s`, `TPO10-EXIT 0`. Nothing was changed after it but this report.)

## Built

- `src/account-of.ts`: the guard by the brief's table, and the closed table `FIELDS`. The builders in `src/accounts.ts`, `src/facebook/{look,reel}.ts` and `src/instagram/{look,post}.ts` take their list from it.
- `src/request.ts`: `PROOF`, `headersFor` and `checkBody` are exported, so the guard compares with what the builder writes. No request changed; no `request.json` changed.
- `src/accounts.ts` (`readGranted`), `src/errors.ts` (`is_transient` beside `sign_in`), the line on `is_transient` in the research page, seven lines in `docs/DECISIONS.md`, `test/recorded/granted/error-two-states.json`.

## Done when

Proved by `pnpm test packages/posts-wire-meta`: 14 files, 2103 tests passed (1887 before).

1. **Requests that give no account.** `test/account-of.test.ts`, groups `headers`, `fields`, `the query`, `the names in a body`: every case the brief lists, at both wires, with `account` 3001 and without, each held to null or to a `TypeError`.
2. **The lists of the person.** Group `a path of the person`: `/me/accounts` without `fields`, without `limit`, with `fields=access_token`, with one name more, with a strange header, and `/me/permissions` with a query are a `TypeError`. `accounts(null)`, `accounts('QQ==')` and `granted()` stay null.
3. **What the wires write.** Group `what the wires really write`: all 22 entries of `requests.ts` with a `build` (`accounts`, `granted`, `fb.reel.upload` null, the others their account), and 32 other forms built by hand through the two wires, with a text that holds `{{secret:oauthAccessToken}}`, `access_token` and `&method=delete;ids=4002`.
4. **20,000 generated requests** (seed 20261226), both wires each: 5,374 answers were an account. Each was the one in the address or in `account`, and headers, names and `fields` were ours, judged by `URL` and by names written out in the test (the lists for `fields` come from `FIELDS`).
   **The guard of the commit before** (`ace1b0c61`) was run beside the new one over the same requests, by a script outside the repository: none of its nulls or errors became an account, and no account became another one. In numbers: account to account 5,374, account to null 1,116, account to `TypeError` 302, null to null 27,792, null to `TypeError` 2,643, `TypeError` to `TypeError` 2,564, `TypeError` to null 209. The same held for 19 other seeds of 20,000. The script was run again after the last change to the guard.
5. **`readGranted` and `errorOf`.** `accounts.test.ts`: declined and granted, granted and declined (and two pairs with `expired`) are `unclear`, granted twice counts once; the recorded `error-two-states.json` is run by `recorded.test.ts`. `errors.test.ts`: 102, 190 and 463 with `is_transient` `true`, `"true"` and `false`, with and without a `DELETE`.
6. **Commands.** `node autobuild/steps/tpo10-checks.mjs step TPO10S08b`: `tpo10 step TPO10S08b: ok`. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.

**The 2,000 histories** of `reel.test.ts` with the real `look` and `readLook`: 9 of them run differently. The three `never` tests are unchanged and hold, and no least number was touched. Counts before and after: published 1064 / 1063, refused 259 / 261, nobody finds out 677 / 676, a second video 369 / 366, a second finish 199 / 196, a late finish and sent again 360 / 359, made anew 558 / 558, a new version 164 / 162, a lost upload again 106 / 105. The one cause: a Reel that is not public and whose upload is not complete is `not_yet` for `readLook`, while the old `lookOnce` tried to finish it again. With that one condition added to the old `lookOnce`, all 2,000 histories are the same as the new ones.

**Changes made to the code to test the tests:** 48, one after the other, in `account-of.ts`, `accounts.ts`, `errors.ts` and `request.ts`. 47 were noticed. The one that was not (`Object.hasOwn` in the comparison of headers) led to a simpler comparison, and the last three of the 48 are on that one. The files were restored each time.

Rule 14: nothing generic in this step.

Deviations:

- A body that is not written sign for sign as `JSON.stringify` writes it is null. The brief's table does not name it. Of a member that stands twice the guard would see only the last.
- A request with `bodyOf` at a path of the person is a `TypeError`. The brief says that a `bodyOf` stays null, and also that a path beginning with `me` is a `TypeError`; the second was followed, because the sender lets a null through there. At every other path `bodyOf` is null, and `uploadOf` is null always.
- `me` is also known behind dots, escapes, capitals and doubled slashes (`/m%65/accounts`, `/3001/../me/accounts`): a `TypeError`, null before. Behind another host or version it stays null, as today.
- A second `appsecret_proof`, one that is not last, or one with another value is a `TypeError`; the table can also be read as null.
- The walk of `request.ts` is used whole, so a text in a body that holds half a character is a `TypeError` in the guard too. No builder writes one.
- `FIELDS.me` stands beside the two wires and not in each, so that the list stands once. Inside an edge each list has a name (`FIELDS.facebook.feed.look`).

Skipped: none. No live check belongs to this step.
