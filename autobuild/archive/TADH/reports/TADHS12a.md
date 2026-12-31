STATUS: DONE

# TADHS12a: sample requests of the five platforms and their swapped forms

`packages/server/test/advertising/transport/requests.ts` exports `SAMPLES` (one list per platform);
`requests.test.ts` proves the file. No product code changed. No full `pnpm verify` and no `Verify:`
line, as the brief says.

| Platform | Operations covered | Samples | Swapped forms |
| --- | --- | --- | --- |
| google | 32 (25 of `AdsWire`, 3 of `WireManager`, 4 side operations) | 41 | 1569 |
| meta | 31 (27, 4) | 40 | 743 |
| microsoft | 31 (22, 2, 7 side operations) | 47 | 1456 |
| tiktok | 27 (23, 4) | 46 | 974 |
| linkedin | 28 (23, 5) | 36 | 712 |

Left out: TikTok's interest search `GET /targeting/search/` (member names not given; `findTargets` has its place search); TikTok `setBudget` of an ad group, `/smart_plus/adgroup/budget/update/` (name of the list member not given); Microsoft `findAccounts` without a marker (the predicate field for our customer id is not named); LinkedIn `sendResults` with a lead id in `user.lead` (form of the value not given); LinkedIn `sendResults` with no element and `createAccount` without a page (both change and name neither account nor object; see "For TADHS12"); Google ids inside a GAQL text (not listed as objects, no swapped form); billing ids (`invoice_group_id`, `payment_portfolio_id`: the samples send none).

## Done when

1. `pnpm test packages/server/test/advertising/transport`:
   `Test Files 4 passed (4)`, `Tests 134 passed (134)`, `requests.test.ts` among them.
2. `node tools/verify.mjs --only typecheck`: exit 0 (`38 successful, 38 total`).
   `--only lint`: exit 0 (`Checked 3906 files ... verify: pnpm lint ok`).
   `--only check`: exit 0 (`selftest ok: 203 fixtures of 37 checks`, `verify: pnpm check ok`).
   `packages/server/tsconfig.json` includes `src` only, so the two new files were also typechecked
   with a temporary config that includes them (`tsc` exit 0; the config was removed).
3. The table and the line `Left out:` stand above.

## What `requests.test.ts` proves

Every sample parses, uses a host of `platforms.ts`, exactly the placeholders it names and only
secrets its platform has; every id it lists stands in the request and no other listed id of the
platform does (GAQL text apart); every operation of the list in the test and every kind per
platform occurs; every swapped form changes one place (one header, one path segment or query
member, or one body member) and takes away at most one id once; every id has the plain, encoded,
dot, slash, repeated and array forms; every sample has the method overrides. The check itself is
tested: a form that changes two places, or none, is refused.

## For TADHS12

- Pass `objects.ids = [...sample.objects, ...sample.identities]`. The row is
  `{ externalId: sample.account, parentExternalId: sample.manager }`.
- "member repeated, the other one first" hides the foreign id from `JSON.parse`. Every sample body
  is its own `JSON.stringify` text, so refusing any body that is not (or reading the raw text)
  catches it.
- A percent-encoded id in a path or value must be decoded or refused; a path segment such as
  `%39%33...` holds no run of five digits. Read numbers as well as strings ("as a number"), header
  and member names without letter case, and resource names and URN kinds that are written in
  another case.
- Constants are not objects and are not listed: `geoTargetConstants`, `urn:li:geo`, TikTok
  `location_ids`, countries, click ids, TikTok `request_id`.
- Places beside the brief's list that the samples use: `?ids=`, `ids=List(...)`, `entities` member
  names (LinkedIn batch), `roleAssignee` (`urn:li:person:<member>` is the account of LinkedIn's
  manager calls), `Predicates[].Value`, `ConversionName`, `ReportRequestId`, `web_uri`,
  `image_hash`, `productDestinationId`, `event_source_id`, `task_id`.
- **Requests that name neither account nor object, beyond the brief's two Meta GETs.** GETs:
  Google `customers:listAccessibleCustomers`, Meta `/v27.0/me/adaccounts` and `/v27.0/me/accounts`
  (the fixed list's `/v27.0/me` is not their exact path), TikTok `/bc/get/`, LinkedIn
  `/rest/adAccounts`, `/rest/organizationAcls`, `/rest/adTargetingEntities`, and the two Microsoft
  blob downloads (no secret). **Reads by POST, which the brief's "another GET" does not cover:**
  Microsoft `User/Query` and `Accounts/Search` (by user id, and by name for `findAccounts`).
- **The brief's rule 4 and `sendManager` do not fit together as written.** `sendManager` has no
  `objects`, yet Meta `requestIdentity` names a page, and LinkedIn `createAccount` (names only the
  page, and changes) and `requestIdentity` name an organization; `accountOf` is null for LinkedIn's
  manager calls and Microsoft's `findAccounts`. The fixed list of manager calls has to cover them.
- `target` (TikTok `readBalance`, `moveBalance`; LinkedIn `closeAccount`) is the tenant's account
  inside a manager call. TikTok `readBalance` carries it in `filtering.keyword`, the same path and
  member as `findAccounts`; LinkedIn's close is `POST /rest/adAccounts/<id>`, the path of
  `getAccount`, so the fixed list needs the method too.

## Deviations

- Beside the brief's forms there is one that names a second account at another place, and one that
  puts our manager's id into Microsoft's `CustomerId`.
- `Sample` has one optional member more, `target`. No sample has `accountOf: 'throws'`: no request
  of a wire spec names two accounts.
- LinkedIn's upload has `objects` but only method-override forms (its address is not searched).
- `?ids=` of Meta and the side operations of Google and Microsoft have samples although they are
  not members of `AdsWire`.
- Data Manager sends `accountType`, not the deprecated `product` TADG names.
- The vendor pages were not reachable: `page` and `read` are those the wire specs cite. Microsoft
  paths and TikTok member names were checked against `@adport/provider-microsoft` (Apache-2.0) and
  `tiktok-business-api-sdk-official` (Unlicense), found on npm, downloaded to the scratch folder to
  read. Nothing was copied and no dependency added.
- The choices stand in `docs/DECISIONS.md` (`TADHS12a`).

## Skipped

None: the step has no live check.
