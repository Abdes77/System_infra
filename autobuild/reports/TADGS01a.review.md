# Review of TADGS01a

I fetched every page the document cites again on 2026-12-22 (all HTTP 200), plus both definition documents (revisions 20261216 and 20261212) and the proto files. A script looked up every error code, JSON name and enum value in the `v26` definition, and the GAQL fields on the field pages: none is unknown. OP3, OP4, OP5, OP8, OP12, OP14, OP17, OP18 and OP19 were compared with their pages in full. The other claims were checked by searching the pages, not by reading each page whole.

All changes are in `docs/research/advertising-wire-google.md`. No code, test or frozen contract file changed.

## Found and corrected

1. **Medium: `createAd`, values of `callToActionText`.** The document gave the list for responsive display ads and said that no page names the values for the Demand Gen multi asset ad. The same page has a section "Demand Gen call-to-action text" that names it: `Install` is not taken, `Donate Now` is. List, `Confirmed:`, `Note:` and section 7 corrected. Our seven buttons are all on the list. The builder's report still calls this open; that is out of date.
2. **Medium: C5 and `setStatus`, the last asset group.** The document told callers to pause it. Google says that a campaign must always have at least one *active* asset group, and advises adding another first, or pausing or removing the campaign. Corrected. Whether the last one can be paused is now in section 7.
3. **Low: OP4, the error when texts are off and page choice is on.** Google's AI Max page names `contextError.OPERATION_NOT_PERMITTED_FOR_CONTEXT`; the document had only the `campaignError` code of the definition. Both are named now.
4. **Low: `createCampaign`, languages.** `Sent:` listed a language without saying that search gets none. Added, with the error from January 2027. Also added: on Performance Max a language does not hold on Google Search, so the wire cannot promise it there.
5. **Low: wrong or missing sources.** The smallest radius (1 km) is on Help page 1722043, not 2453995. The largest radius (800 km), the final address (2,084 bytes) and 100 asset groups come from the system limits page, which was not cited. Also added: the 2,048 characters of the Demand Gen help page.
6. **Low: missing details.** 150 KB for a Demand Gen logo under `uploadImage`; `stringLengthError.TOO_LONG`, `resourceCountLimitExceededError.RESOURCE_LIMIT` and `adError.INVALID_CALL_TO_ACTION_TEXT`; the exception to "every keyword as broad match" (search term matching off in the ad group).

## Not changed, for later steps

- OP1, OP2, OP3, OP6 and OP19 stay "not confirmed": I found no page that settles them either. Their safe readings do not spend outside the chosen places or audience.
- The summary box of Google's REST sign-in page still asks for a developer token; the definition calls it sunset. The document says so and follows the definition and design A13.

## Commands

- The three document checks of `autobuild/plan.json`: exit 0.
- `node tools/verify.mjs --only lint`: exit 0. `node tools/verify.mjs --only check`: exit 0.
- No full `pnpm verify`, no typecheck and no package tests: documents only, as the brief says.
