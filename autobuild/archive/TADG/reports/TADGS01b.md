STATUS: DONE

Step TADGS01b: `docs/research/advertising-wire-google.md` now covers all 33 operations and OP1 to OP21; three `- TADGS01b:` lines in `docs/DECISIONS.md`.

## Done when

1. **All 33 operations with their nine lines, OP1 to OP21 answered.** The step's three document checks were run exactly as they stand in `autobuild/plan.json`: exit 0 and no output from each. "Answered" does not always mean "confirmed": see "Left open".
2. **Every `Page:` line is an address I opened.** All pages cited in the new parts were fetched with curl on 2026-12-22 and read (HTTP 200; for the two change-history pages I checked the text, not the status). None that the document cites was unreachable, so no line says "not reachable". A script then compared the new text with both definition documents, the proto file of Data Manager's reasons and Google's field pages: every Google error code, JSON field and enum value exists. The names it could not find in the files it searched were our own words, path parts, a gRPC status, and four fields or values that I had read on their own pages (`ad_group_criterion.criterion_id`, two change-history times, `CONVERSATIONAL_AGENT`). This proves that the names exist, not that a request with them works.
3. **`- TADGS01b:` line in `docs/DECISIONS.md`.** The first of the three says what was not confirmed.
4. **Lint and check.** `pg_ctlcluster 16 main start` (already running), then
   - `node tools/verify.mjs --only lint`: `verify: pnpm lint ok in 6.0 s`, exit 0
   - `node tools/verify.mjs --only check`: `selftest ok: 201 fixtures of 36 checks`, `verify: pnpm check ok in 102.6 s`, exit 0

No full `pnpm verify`, as the brief says.

## Open points of this step

- OP10 confirmed: `accountType` alone; `product` is deprecated.
- OP13 confirmed: `events.events[0].user_data.user_identifiers[1]`, counted from 0; `destinations[0]…` names no event.
- OP16: that a lead can carry the campaign's budget and kind is confirmed. How the time is written in `WHERE` is only partly confirmed: compare with a plain day.
- OP20 confirmed: two of Google's REST samples write zero metrics (`"costMicros": "0"`), so a row without a cost stays unreadable.
- OP21 not confirmed. Safe reading: the notification is only a bell; leads are made from `listLeads` alone.

## What later steps must know (section 6 of the document, C12 to C18)

These differ from the text of briefs I may not edit:

- **TADGS11, TADGS14 (C13):** an `UPDATE` proposal needs `operation.updateMask` `proposedSpendingLimitMicros`. The TADGS11 brief shows only `{ operation: { create } }`.
- **TADGS11, TADGS14 (C14):** Google adds credits on top of a proposed limit, so `readAccountBudget` must take the credit off both `limitMinor` and `spentMinor`. The TADGS14 brief takes the plain adjusted limit and the plain amount served. This is my conclusion from Google's words; no page shows it with numbers. If it is wrong, the cap is too low, never too high.
- **TADGS11, TADGS13 (C12):** `listConversions` also filters on `conversion_action.owner_customer`.
- **TADGS11, TADGS13 (C15, C16):** a conversion only hours old gives class `rate` with six hours to wait; terms not accepted give `permission`.
- **TADGS11, TADGS14 (C17):** `managerLinkError.TOO_MANY_ACCOUNTS_AT_MANAGER` is class `quota`; today's table in `src/errors.ts` would make it `invalid`.
- **TADGS12a, TADGS15 (C18):** search terms of Performance Max are not in `search_term_view`; this belongs in `WIRE_NOTES`.
- The briefs of TADGS11 to TADGS14 all tell their builder that section 6 wins over the spec, so C12 to C18 reach them.

## Left open, for the planner

- **Length of the result key.** Google Ads Help gives 64 characters for a transaction id in a website tag. The spec allows 100, and no Data Manager page gives a length. I left the limit at 100 and put it in section 7. Keys of 64 characters or fewer would avoid the question.
- **Unknown consent.** Google's page for the Google Ads API advises sending "denied" when consent is unknown. The spec leaves the field out, and then the account's own default setting counts. I changed nothing; the owner or the planner may want to decide.
- **100 days of figures in one query.** `queryError.DATE_RANGE_TOO_WIDE` speaks of 31 days without naming a report; the pages name only 37 months.

## Existing code searched and used (rule 14)

Nothing generic was built. No SDK package was opened, because the definition documents and Google's pages gave every request shape; nothing was copied and no dependency was added.

## Deviations

- None from the brief. The classes chosen in C15 to C17 and the formula in C14 are my choices, not words of the spec; C14 to C16 are named in `docs/DECISIONS.md`, C17 only in the document.

Skipped: no live check was run (the track allows none). Section 7 of the document lists what a live check must confirm. No line was added to `docs/HUMAN_TODO.md`, because the brief names none for this step.
