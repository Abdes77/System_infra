STATUS: DONE

Step TADGS01a: `docs/research/advertising-wire-google.md` (new) and three `- TADGS01a:` lines in `docs/DECISIONS.md` under the new heading `## Final build, track TADG`.

## Done when

1. **Every heading, the 18 operations with their nine lines, the 16 open points.** The step's three document checks were run exactly as they stand in `autobuild/plan.json`: exit 0 and no output from each (headings, operations, lines and open points; an end day in section 1; the DECISIONS line). "Answered" does not always mean "confirmed": see "Left open" below.
2. **Every `Page:` line is an address I opened.** A script compared every page address in the document with the pages fetched with curl on 2026-12-22 (HTTP 200, text over 100 bytes): none missing. No page the document cites was unreachable. The definition documents and the proto files were also fetched.
   The same script looked up every error code (`group.CODE`), JSON field and enum value in the `v26` definition, and every GAQL field on Google's field pages: no unknown Google Ads name. This proves the names exist, not that a request with them works.
3. **DECISIONS line naming what is reused.** First of the three lines.
4. **Lint and check.** `pg_ctlcluster 16 main start` (already running), then
   - `node tools/verify.mjs --only lint`: `verify: pnpm lint ok in 3.5 s`, exit 0
   - `node tools/verify.mjs --only check`: `selftest ok: 201 fixtures of 36 checks`, `verify: pnpm check ok in 62.9 s`, exit 0

No full `pnpm verify`, as the brief says.

## What later steps must know (section 6 of the document, C1 to C11)

- Lead forms cannot be linked to Demand Gen (`contextError.OPERATION_NOT_PERMITTED_FOR_CONTEXT`), and a call asset is not in Google's list for it: `createAd` refuses both there.
- Demand Gen's own videos and pictures are switched off on the ad, not on the campaign.
- `setBid` must name the field inside the strategy in `updateMask`, also when it has no value.
- `listObjects` must filter by the status of the parents: children of removed campaigns can still say `ENABLED`.
- The last asset group of a campaign cannot be removed.
- Google warns that putting a campaign back on another budget ignores what it spent that day (setBudget, Note). This touches the guard of TADK and TADS.

## Left open

- Not confirmed by any page: OP1, OP2, OP3, OP6, OP19. Partly confirmed: OP9 (search), OP14, OP18. OP5 is confirmed by Google Ads Help only, and OP7 follows from Google's sample queries. Each has a safe reading.
- OP18: in the proto file `optimized_targeting_enabled` has no presence, so `false` and "not sent" are the same request. Whether Google then really keeps to the chosen audience needs a live check.
- The values of `callToActionText` are Google's list for ads that take this text; no page names the Demand Gen multi asset ad.
- The JSON examples of a Google Ads failure and of a partial failure are put together from two sources each; no page shows them whole over REST. Section 4 says so.

## Existing code searched and used (rule 14)

Named in section 2 of the document: `packages/stock`, `@noble/hashes`, `libphonenumber-js`, `packages/egress`, the seeded generator of `packages/tax/test`, `Intl`. In the npm registry I read only version and licence of `google-ads-api` (MIT) and `@google-ads/datamanager` (Apache-2.0); no SDK code was opened, nothing was copied, no dependency was added.

## Deviations

- C7 (a gender limit also excludes people of unknown gender) and the refusal codes `lead_form_not_supported` and `phone_not_supported` are my choices, not words of the spec. They are in `docs/DECISIONS.md`.
- One cited address, `developers.google.com/protocol-buffers/docs/reference/google.protobuf`, forwards to `protobuf.dev`, which is not in the brief's list of hosts. It is documentation only.

Skipped: no live check was run (the track allows none). Section 7 of the document lists what a live check must confirm. No line was added to `docs/HUMAN_TODO.md`, because the brief names none for this step.
