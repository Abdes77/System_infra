# Review of TLFCS02

The code is right. The data had wrong categories and some wrong names; both are corrected. 197 taxonomy values with 473,130 places
(1.4% of all) change their category.

## Found and changed

1. **Medium: `home_service` (104,615 places) gave `construction`**, although the list has `home_services` ("Services for homes and premises"),
   which no value reached. It also pulled packing, house sitting, furniture rental and the like into construction. It now gives
   `home_services`; the building trades beneath it are mapped one by one.
2. **Medium: values took the category of their hierarchy although a fitting key exists, or the inherited one was wrong.** Examples:
   `television_station` was `publisher` (now `broadcaster`), `jail_or_prison` `police` (`public_sector`), `logging_service` and
   `logging_contractor` `environmental_services` (`forestry`), `translating_and_interpreting_service` `professional_office` (`translator`),
   `greengrocer` `wholesaler` (`greengrocer`), `roadside_assistance` `automotive` (`towing`), `structural_engineer` `construction` (`engineering`),
   `homeowner_association` `estate_agent` (`housing_provider`), `fertility_clinic` and `cancer_treatment_center` `surgeon` (`womens_health`,
   `specialist_doctor`), `airport_shuttle` `airport_airline` (`taxi`), Filipino and Indonesian restaurants "Thai and Vietnamese"
   (`asian_restaurant`), `custom_cakes_shop` `grocery_store` (`bakery`). `wellness_service` (17,742) was "Health and life coaching" and is now
   `beauty_wellness`. The mapping has 913 values (768 before).
3. **Medium: `senior_living` stood under `property`.** A search for care missed 126,000 care homes and one for property found them. It now
   stands under `care_social`.
4. **Minor: `nature_reserve` and `botanical_garden` (17,350 places) were `other`**, while national parks give `park_trail`. They now do too.
   The share is 95.2% of all places (32,415,744 of 34,053,021) and 98.9% of those with a value; `## Mapped` and `docs/DECISIONS.md` say so.
5. **Minor: names a person of the country would not use**, or that mean something else: nb `Oppdretter` (read as fish farmer), `Kebabsjappe`
   (slang), `Notarius`; sv `Notarie` (a court clerk), `Slakteri och charkbutik` (a slaughterhouse), `Uppfödare`, `Boende för resande`;
   fi `Kasvattaja`, `Kolari- ja maalaamokorjaamo`, `Seurakerho`; fr `Centre de pneus`.

New tests: a value with the name of a key gives that key; 17 values with their category; care homes are found under care, not property.

Files changed: `packages/server/src/finder/catalogue/categories.json`, `packages/server/test/finder/catalogue/categories.test.ts`,
`tools/finder/categories.json`, `tools/finder/test/categories.test.ts`, `docs/research/finder-places.md` (`## Mapped`), `docs/DECISIONS.md` (one line).

## Checked, no change needed

- **Names.** I read all 333 in the five languages. This is a model's reading, not a native speaker's.
- **Mapping.** I read the category of all 2,106 values, with attention to those of 1,500 places or more. Some rare values still have a wide or
  loose category (for example `taxidermist` in `technical_services`).
- **`categories.ts` and `categories.mjs`.** Order of lookup, unknown and inherited names (`constructor`), null values, frozen data, no `node:` module.
- **Tests.** Each "Done when" item has a test that can fail; the share is computed, and the page is compared with it.
- **Frozen contract files:** none changed. **`THIRD_PARTY.md`:** no file was copied; the row for the taxonomy values is planned in TLFCS16.

## Commands run after the change

- `pnpm test tools/finder packages/server/test/finder`: 4 files, 56 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again, as the brief says; TLFCS17 runs it. The builder's log ends with `VERIFY-END exit 0 in 1487 s`,
  from before my change.
