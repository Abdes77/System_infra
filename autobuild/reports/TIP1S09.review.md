# TIP1S09 review · Pack for vehicles

## Found and changed

1. Minor: the option `gas` of `veh_fuel` said "Gas (CNG, LPG)" in English but "Fordonsgas" in Swedish, which is methane only; LPG is "gasol". A car on LPG had no right option in Swedish. Now "Gas (fordonsgas, gasol)" in `packages/industry-packs/packs/vehicles.json`. A label, no behaviour, so no test was added.
2. Minor: the report says the changed wording of row VEH-1 stands in `docs/DECISIONS.md`; the line named only VEH-3, VEH-4 and VEH-5. VEH-1 added to that line.

No frozen contract file, no `src`, no other forbidden path was changed. No change to a test.

## Noted, not changed

- `veh_camper` offers the fuels "Electric" and "Plug-in hybrid" but lists neither `veh_battery` nor `veh_range` (car, van and motorcycle do). The brief leaves the choice of fields open, and a later version of the pack may add them.
- The Swedish texts still need the one reading by a Swedish speaker that the brief foresees.

## Sources opened:

All opened with curl on 2026-12-25, each answered 200. Every row holds; none was set to `confirmed: false`.

- VEH-1: https://www.govinfo.gov/content/pkg/CFR-2025-title49-vol6/pdf/CFR-2025-title49-vol6-sec565-13.pdf: (b) seventeen characters, (g) the set of letters has no I, O, Q, and digits 0 to 9. https://publications.europa.eu/resource/cellar/c1a3e03d-967e-11eb-b85c-01aa75ed71a1.0006.03/DOC_1: Commission Implementing Regulation (EU) 2021/535, article 1 (1) categories M, N and O; annex II, part 2, section A: 2.2.1 three characters, 2.3 five, 2.4 the check digit, 2.5 eight, letters and digits, 2.8 the letters I, O and Q are not permitted.
- VEH-2: the same `sec565-13` address: (c) a check digit in position nine of each VIN. https://www.govinfo.gov/content/pkg/CFR-2025-title49-vol6/pdf/CFR-2025-title49-vol6-sec565-15.pdf: (c) the third section is one character in position nine, the check digit, with values, weights and remainder by 11. The same EU address: point 2.4 the ninth position is a check digit by the formula of section C; article 12 (1) from 6 July 2022 for new types, (2) from 7 July 2026 for registration, placing on the market and entry into service.
- VEH-3: https://www.govinfo.gov/content/pkg/FR-2008-04-30/html/08-1197.htm: volume 73, pages 23367-23385; the background says that from the 1981 model year all over-the-road vehicles sold must contain a 17-character VIN in a fixed format.
- VEH-4: https://www.transportstyrelsen.se/sv/vagtrafik/fordon/intressenter/nu-har-de-nya-registreringsnumrena-lanserats/: published 24 January 2019; the first plate of the new format came on 16 January, where the last digit can also be a letter; before it three letters and three digits. https://www.transportstyrelsen.se/sv/vagtrafik/fordon/aga-kopa-eller-salja-fordon/registreringsskyltar/personlig-skylt/: two to seven characters, letters and digits, all letters of the Swedish alphabet (Å, Ä, Ö named), two to six on a motorcycle plate.
- VEH-5: https://assets.publishing.service.gov.uk/media/6694e379fc8e12ac3edafc60/inf104-vehicle-registration-numbers-and-number-plates.pdf: section 03, the current format of 1 September 2001 is a two-letter memory tag, two numbers, a space and three letters.
- For the line `For TIP9:` also opened: 49 CFR 565.11 (`CFR-2025-title49-vol6-sec565-11.pdf`; the kinds of vehicles and the dates of 2008 and 2009 are as reported) and Regulation (EU) No 19/2011, annex I, part B (https://www.legislation.gov.uk/eur/2011/19/annex/I/part/B/adopted; 3 + 6 + 8 characters, no check digit named). Both hold.

## Checked

- The pack against the brief: ten words with five forms in both languages, four classes, two identifiers, modules, sections, no role set, field types, orders, options, required and public fields, 34 pieces of equipment in 6 groups; no brand, amount, address or supplier; texts in NFC; ids distinct and dated today.
- The tests assert the content the brief asks for, and nothing is skipped.
- The step's own checks after the change: all ended with rc 0 (typecheck, lint, check, 802 tests with `vehicles:` 8 and `shipped:` 1, `checkPack` in plain Node, facts table, browser bundle, report lines, log line). The full `pnpm verify` was not run again, as the brief tells the reviewer.
