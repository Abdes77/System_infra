# TADF2S04g · [after TADH, in main] The door over every request, and the text limits

Starts from a merge of `origin/main` that holds TADH (`transport/`) and TADK (`@erp/ads`), and after TADF2S04i. TADS, TADM and TADR are **not** there: nothing of them is imported, copied or guessed.

**Begin here: most of it is built.** The first run ended BLOCKED for two reasons TADF2S04i has removed. `git apply --3way autobuild/failed/TADF2S04g.patch` brings back `P/texts.ts`, `PT/texts.test.ts` and `PT/merged.test.ts`; `autobuild/reports/TADF2S04g.md` is the report of that run (read it, then write your own in its place). When the patch does not apply, build them from this brief. **What is left:**

- `merged.test.ts`: the two lines `sendResults/build-lead-id` and `sendResults/build-lead-id-value` answer `ok`; the answer `unreadable` goes, with `passing`; "is refused in these four requests only" becomes two; "makes the whole request unreadable above that" becomes: ids up to 17 digits are read, wanted and passed, and another id is refused, also one that differs only in the last digit. An id with a 9 behind it has 18 digits when the lead has 17: there the last digit is changed instead
- the lines of TADF2S04g in `docs/DECISIONS.md` stay as they are; a new one behind them says that TADF2S04i ended the first
- all checks of this brief again, and the full verify

## Outcome

A test runs the door that is in `main` over every request our wire can build, extras included, and says exactly which it refuses and which ids it wants vouched for. And one small pure file says when a text of an ad is longer than one of the two text checks in `main` allows.

## Read

- `autobuild/steps/TADF2-common.md`; `node autobuild/steps/tadf2-checks.mjs req Q41.1552`
- `packages/server/src/advertising/transport/accounts.ts` from `AccountIds` to the end of `checkDiscovery`, and `asksForPageToken`; `reach.ts` `META_PATH` to the end of `meta`, and `staysInAccount`; the signatures of `request.ts` `checkRequest` and `reduces.ts` `onlyReduces`
- `packages/server/test/advertising/platforms/meta/fixtures.ts`; `packages/ads/src/capabilities.ts`, the member `texts` of Meta; `packages/ads-text/src/rules/length.meta.json`; `packages/ads/src/model.ts`, `PlanPlace`

## Owns

- `PT/merged.test.ts`, `PT/texts.test.ts`, `P/texts.ts`

## Do not change

- The door, `@erp/ads`, `@erp/ads-text`, the wire, `PT/cases/**`, the pure files of TADF2S04c. `packages/server/package.json` and `.dependency-cruiser.cjs` get no line: TADS brings `@erp/ads` to the server. The tests read both packages by path, as they read the wire.

## Interfaces

```ts
// P/texts.ts
/** Characters as both checks count them at Meta: code points of the text as it is sent. */
export const TEXT_LIMITS = { headlines: 255, descriptions: 255, primaryTexts: 1024 } as const;
/** The kernel's PlanAd fits this shape. */
export function refuseTexts(ad: { headlines: readonly string[]; descriptions: readonly string[]; primaryTexts: readonly string[] }): 'text_too_long' | null;
```

**Settled**

- **What the door says today** (111 build fixtures of 40 operations; run on 25 December 2026, and your test proves it again):
  - `checkRequest` refuses none. `asksForPageToken` is true for `identityState`, `listIdentities` (two) and `requestIdentity`, false for all others: none of the four goes through the tenant's door, and the manager's and discovery's own looks let them pass.
  - The four operations of the manager pass at the manager's door; only `requestIdentity` names one id beside our manager (`open`, the Page; `needsTarget`). `listAccounts` and `listIdentities` pass discovery. All others pass `checkAccount` at the tenant's door when the ids they name are given and owned.
  - **`staysInAccount` refuses exactly two: `readPageInstagram` and `createPageInstagram`** (the path `page_backed_instagram_accounts`). Nothing calls them (Q41.1550, 6). `readSpendByCountry` passes, with `breakdowns=country`; so does `createAdOnInstagram`. `GET /<page>/subscribed_apps` and the POST with several fields pass when the Page is given and owned, and are refused without it or with another Page. **A `DELETE` there would pass too**; the wire has none (TADF2S04h). It goes under `The door refuses:` as a remark for the chain session.
  - `onlyReduces` is true for a pause and a removal alone; for a start, a budget and an end day never, also when they lower.
- **Which ids the door wants to hear about** is a table written out in the test, by operation: the ids of the request as roles `object` and `identity`, a picture's hash and a lead's id among them. TADF2S09a gives `objectIds` by it, each with its kind (campaign, ad set, ad, Page, Instagram account, form, picture, video, dataset, lead): the table has a column for it. **The door lets a new ad set of a goal without a Page pass without a word about its campaign** (`createAdGroup`, `visits`, `sales`: with the account in the path it asks only for identities): the binding names the campaign all the same, and the test says so in its name.
- For each request with the account in it: the row of another tenant is refused (`account_of`). For each that names only an object: another id than the given one is refused, and nothing given is refused. Managed and connected.
- A request that is refused and is not one of the two: `STATUS: BLOCKED` with the request and the look. An entry for the door is a step of its own under the door's review, never made here.
- **Text limits** (board order 577). `checkPlan` lets 2,200 characters of a main text pass, `@erp/ads-text` 1,024; until TADS settles the number the binding sends no text that **either** refuses. The headline and the description have 255 in both; the business name has 75 in both and is not sent at Meta. `texts.test.ts` compares `TEXT_LIMITS` with the smaller number of both packages, for every field both have, so it fails on the day one of them changes.
  Counted in code points, as both do: 1,024 emoji pass, 1,025 letters do not. Every text of a list is judged, also one that is refused for another reason later.
- **The shapes fit**, by type in `merged.test.ts`: `PlanPlace` of `@erp/ads` goes into `needsEuropeanNames`, and a place of the wire's `findTargets` into `isUsPlace`. What raises spending is not judged here: that is the shared rule's and the kernel's (order 616).

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S04g.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S04g <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `Provides:`, `The door refuses:` (each request with its look, for the chain session)
- `merged.test.ts`: every build fixture of the 40 operations has its line in one table (door, ids wanted, answer); a new operation or fixture without a line fails; an own copy of the request with one id swapped, one left out, the account swapped
- `texts.test.ts`: each field at its limit and one more; the comparison with both packages; a planted other number fails
- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/merged.test.ts packages/server/test/advertising/platforms/meta/texts.test.ts` and `T` pass
- `node autobuild/steps/tadf2-checks.mjs needs TADH TADK`, `untouched`, `types`, `scope TADF2S04g` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0 (a failure outside the track goes the way of `TADF2-common.md`, section 3)

## Out of scope

- Sending anything; `sendWire` itself; anything of TADS.

## Review

By an agent that did not see the work: three requests that would reach another tenant or our whole business, put before both looks. Is one let through that our own table calls safe?
