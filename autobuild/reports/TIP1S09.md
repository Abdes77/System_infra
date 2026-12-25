STATUS: DONE

# TIP1S09 · Pack for vehicles

Built: `packages/industry-packs/packs/vehicles.json` (entry in `packs/index.ts`), `test/packs/vehicles.test.ts`, `docs/research/dealership/pack-facts.md`, DECISIONS lines.
The pack has 4 classes, 2 identifiers, 20 fields (8 indexed), 34 pieces of equipment in 6 groups. Corrections sent by the orchestrator during the step (texts, options, a 20th field `veh_camper_type`, the VEH-1 row, the plates of the test, the gap lines) were made before the full verify; no verify run was stopped for them.

## Done when

- `shipped.test.ts` finds the pack and passes; `vehicles.test.ts` passes with 8 titles starting `vehicles:`, nothing skipped: the step's vitest check over `packages/industry-packs/` printed "802 tests passed, every label counted" (labels `vehicles:#8`, `shipped:#1`).
- `checkPack` answers `[]`: the step's plain-Node check ended with rc 0; the browser bundle check too.
- pack-facts.md has a complete row for VEH-1 to VEH-5, all `confirmed: true`, each source opened on 2026-12-25 with curl; the test compares the list and the paths; the step's table check ended with rc 0.
- The report has the four lines below.
- `pnpm verify` exits 0 (one full run, last line of `.tmp/tip1s09-verify.log`: `TIP1S09 verify exit 0`).
- typecheck, lint and `pnpm check` (`node tools/verify.mjs --only ...`) ended with rc 0.

Verify: exit 0
Verify time: 3324 s

Format gaps: the pattern of `veh_registration` leaves out other scripts and accents and a number of one character or of more than ten, because the grammar has no "any letter"; equipment cannot be tied to a class (a car is offered a shower, a motorcycle a towbar); the options of a field cannot differ by class, so a pick-up entered as a van cannot say so; the measure has no Swedish "mil"; the headings (`group`) of fields and equipment are keys without names in any language.

Not confirmed: that numbers from before the model year 1981 are shorter (the source of VEH-3 says only since when 17 characters are required); how vehicles outside the categories M, N and O (motorcycles) are numbered in the European Union; other countries for VEH-1, VEH-2 and VEH-5; that the format of VEH-5 is that of Great Britain only (section 03 of the leaflet does not name it). Not read: the standard ISO 3779 (paid, not tried); FZV § 9 (tried by the planner, not by this step).

For TIP9: the check digit is at position 9. United States: passenger cars, multipurpose passenger vehicles, trucks, buses, trailers, incomplete vehicles, low speed vehicles, motorcycles (49 CFR 565.11, which dates its own subpart from 2008 and 2009; 17 characters from the model year 1981, VEH-3). European Union, as adopted in 2021: categories M, N and O; new types from 6 July 2022, vehicles newly registered, sold or put into service from 7 July 2026 (article 12; (5) keeps types approved before). The rule before it, Regulation (EU) No 19/2011, annex I, part B (https://www.legislation.gov.uk/eur/2011/19/annex/I/part/B/adopted, opened in this step: its parts are WMI, VDS of six and VIS of eight, and no check digit is named), so a right older number can fail: a wrong digit warns and never refuses. Values, weights and remainder stand in 565.15 (c) and annex II, section C. For comparing plates: on a personal plate Transportstyrelsen treats O and 0, and I and 1, as the same character (second address of VEH-4).

Copied text: none

Rule 14: nothing generic, no search (the pack is data written by us; the sources of the facts are in pack-facts.md).

Deviations:
- `words.branch` is the neutral "branch" in English and "anläggning" in Swedish.
- Rows VEH-1, VEH-3, VEH-4 and VEH-5 differ from the brief's wording so that each says only what its source says (DECISIONS).
- Against `docs/design/part-48.md` and the sample of the spec: the wide pattern of `veh_chassis` and no forbidden move (DECISIONS).
- The Swedish texts still need one reading by a Swedish speaker.

Skipped: none.
