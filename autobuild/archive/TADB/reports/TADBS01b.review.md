# TADBS01b review

The document is accurate: every address, method, field name, type and limit I compared agrees with Microsoft's pages.
Six gaps were found and corrected in `docs/research/advertising-wire-microsoft.md`. No code or test belongs to this step.

## Found and changed

1. **Money, medium. Excluded places alone.** The document said only that a campaign without any row is shown in the whole
   world. A campaign with only excluded places is, by our reading, open to the rest of the world too, and Q41.814 refuses
   only "no row at all". Added at `setTargets`, with a note for TADBS08: a wanted place or radius must be seen in
   `readTargets` before the campaign is switched on.
2. **Medium. The switch for Microsoft's own ad texts has two spellings.** Its page gives `ResponsiveSearchAdsSetting` in the
   JSON tab and `ResponsiveSearchAds` in the text, the same conflict as for the bid strategies. `createCampaign` said that
   all else was confirmed. If the name is passed over, the texts are on without an error. Now marked
   unconfirmed, with what the live check must read back.
3. **Low. Status `Pending Deprecation` of a place.** Two pages disagree on whether it still works; the document gave one
   blurred sentence. Now both statements stand there, and that a row added earlier can lose its effect while it is still returned.
4. **Low. `sendResults`, code 5609.** It was tied to the limit of 90 days as a fact. The error page speaks only of
   "the conversion window". Corrected.
5. **Low. Statements without a source, or incomplete.** "Removing it again gives a not found code" is now marked as our
   reading. An ad's `Type` in a `PUT`: the template has it, the object's page calls it read-only; both are now named.
6. **Low. Two open points lacked evidence.** `report time zone`: code 2004 speaks of the campaigns' own time zones.
   `location intent`: the page of the criterion allows an explicit intent when adding. The answers and
   `Confirmed: no` stay.

The lists of confirmed and unconfirmed names in the step's report stay right: `createCampaign` was already on it.

## Checked

- Downloaded again: the pages of `createCampaign`, `createAdGroup`, `setStatus` (all eight addresses), `setBudget`,
  `setEndDay`, `setBid`, `setTargets`, `readTargets`, `setIntent` and `sendResults`, with their objects, and the main pages of the
  open points. Two of them, compared in full, differ from the builder's copies only in line endings. The remaining pages were read
  in the builder's copies from the same day: error codes, the report columns, call extension associations, bulk pages.
- The numeric codes named in the new sections: about 120 looked up on the error page; names and meanings fit, except 5609 (above).
- The three hashes were computed again. The five different names of `ReportTimeZone` were compared by script.
- The new open points and "Sensitive categories" against their pages. No page read names a download host.
- The rows of TADBS01a marked `Confirmed: no` (`listObjects`, `getObject`, `findByMarker`, `createAccount`, `findAccounts`, `fault body`,
  `partial errors`, `status of refusals`) were not opened again: this step did not change them and they had their own review.
- `BingAds/BingAds-Python-SDK` on GitHub was refused here too, so the spellings in 2 and of the bid strategies stay open.

## Commands

- `node autobuild/checks/tadb-checks.mjs research all`: `tadb research ok`
- `node autobuild/checks/tadb-checks.mjs scope`: `tadb scope ok`
- `pnpm check`: `check ok`
- All 74 JSON examples of the document parse.
- `pnpm verify` was not run: only a document changed, and the brief asks for `pnpm check` alone.

No frozen contract file was changed. No file was copied, so `THIRD_PARTY.md` needs no row.
