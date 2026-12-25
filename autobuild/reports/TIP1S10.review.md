# Review of TIP1S10 · Packs for boats and services

No changes needed.

Checked:
- The diff against the brief: words (ten in boats, exactly four in services), prefixes, playbooks, modules, sections, no role sets; the four classes with measure, storable, icon, identifiers and `main`; `check: null` written for all three identifiers; 20 fields in tens from 210, 10 indexed, each listed by a class; 28 pieces of equipment; public fields, none of usage for the trailer; every required choice has `other`.
- The English and Swedish texts, side by side with vehicles and the neutral words. I found nothing wrong; one reading by a Swedish speaker stays open, as the brief says.
- The tests: they read the shipped files and assert the content the brief lists; nothing is skipped or mocked away. No path outside the step's own was changed (`autobuild/state.json` is the orchestrator's).
- The deviations named in the builder's report (`identifier`, `usage`, `branch`, the field `bt_sailing_type`) are reasoned and, for the words, recorded in docs/DECISIONS.md.
- The eleven checks of the step: all rc 0; 819 tests passed in `packages/industry-packs/`. The full `pnpm verify` was not run by me, as the brief tells the reviewer; the builder's log ends with `TIP1S10 verify exit 0`.

Observation, not changed: `bt_sailing_type` has order 400, so a form that sorts by order shows the type of a sailing boat last. `veh_camper_type` in vehicles does the same; if it matters, change both together.

Sources opened (with curl, 2026-12-25):
- BT-1: Directive 2013/53/EU, annex I, part A, 2.1, https://publications.europa.eu/resource/cellar/68dca22c-76d8-11e3-b889-01aa75ed71a1.0006.05/DOC_1 : lists country code, unique code of the manufacturer, unique serial number, month and year of production, model year. Implementing Regulation (EU) 2017/1, article 3 (1), https://publications.europa.eu/resource/cellar/c9d5f2dd-d25a-11e6-ad7c-01aa75ed71a1.0006.03/DOC_1 : the same elements "in the following order". Holds.
- BT-2: the two addresses of BT-1: a search of both texts finds no "check digit"; the Directive says the detailed requirements are set out in the relevant harmonised standard. 33 CFR 181.25, https://www.govinfo.gov/content/pkg/CFR-2022-title33-vol2/pdf/CFR-2022-title33-vol2-sec181-25.pdf : gives all twelve characters a meaning, none a check digit. Holds.
- BT-3: 33 CFR 181.25 and 181.27, the same file as in BT-2: twelve characters without slashes, hyphens or spaces; 1 to 3 maker, 4 to 8 serial number without I, O and Q, 9 and 10 month and year, 11 and 12 model year; "US-" is the country of origin code for the United States, named apart from the 12-character number. Holds.

Frozen contract files changed: none. Copied files: none.
