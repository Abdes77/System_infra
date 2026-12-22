# TADLS03: review

No changes needed.

Pages opened: (all with `?view=li-lms-2026-11`, 22 December 2026, each answered 200)

- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-accounts?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaign-groups?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-campaigns?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads/account-structure/create-and-manage-creatives?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/error-handling?view=li-lms-2026-11
- https://learn.microsoft.com/en-us/linkedin/shared/api-guide/concepts/rate-limits?view=li-lms-2026-11

## Checked

- **Fixtures against the pages** (all 22): method, address, search and paging parameters, header `X-RestLi-Method: FINDER` on creatives only, field names, and the words for status, serving status, review and rejection. The groups page writes `CANCELLED` in its field table and `CANCELED` in its search, as the fixtures do. The 401 body and the 429 text are the page's own. "Not Found." with 404 is shown only in the batch get of LinkedIn campaigns, which the notes of the two fixtures say.
- **Fixtures against the spec** (Q41.1007 to Q41.1013) and the briefs of TADLS05 and TADLS06: `usable`, `payable`, status, review, amounts, `endDay` from an exclusive end, 14 hours to midnight UTC for `quota`, error classes and `outcome`. Every case the brief lists is there.
- **`confirmed: false`** stands on `listObjects/error-quota.json` and `getObject/error.json` only, and the builder's report names both. I found no page text for either.
- **The harness**: read in full, then given about 27 more cases in a temporary copy of the test, since removed. It takes the later shapes I tried: a 6,291,456-byte upload with its limit, a 201 without a body, text that is not JSON, bytes that are not UTF-8, a batch address, a compound key in a path. It refuses the wrong ones: the same upload without the limit, `Host`, `connection`, `TE`, `Upgrade`, `%2e%2e` and a backslash in the path, both `body` and `bodyText`, a rounded number in a request, a `build` that throws, an extra undefined member in an answer.
- No name of a person, no token, nothing copied from elsewhere (no row in `THIRD_PARTY.md` needed). No frozen contract file changed. The fixture hashes in the builder's report match the files.

## Known limits, not changed

- Until an operation has code, the harness does not check the words inside a fixture: a misspelt `class`, `outcome` or `method`, a `status` written as text, `headers: null` or a `ctx` value of the wrong type passes. The comparison with `build` and `parse` is what can show it, from the step that adds the code. I read the 22 fixtures of this step for this and found none.
- A number above the safe integer in `input` is not refused; in a request and in an answer's `body` it is.
- No fixture settles `RUNNABLE` in `reviewReasons`. The brief of TADLS06 does (it is left out), so its own test must hold it.

## Commands run

- `node autobuild/steps/tadl-checks.mjs fixtures listAccounts getAccount listObjects getObject findByMarker`: ok
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts`: `KAD14 0 of 28`, 116 tests passed
- `node autobuild/steps/tadl-checks.mjs scope`, `contract`, `verified TADLS03`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- Not run: the full `pnpm verify`, as section 1 of the contract tells a reviewer. No file of the package changed, so the builder's full run still covers the code.
