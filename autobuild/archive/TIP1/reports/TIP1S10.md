STATUS: DONE

# TIP1S10 · Packs for boats and services

Built: `packages/industry-packs/packs/boats.json` and `packs/services.json` (entries in `packs/index.ts`, order vehicles, boats, services), `test/packs/boats.test.ts`, `test/packs/services.test.ts`, the boats table in `docs/research/dealership/pack-facts.md`, DECISIONS lines. Boats has 4 classes, 3 identifiers, 20 fields (10 indexed), 28 pieces of equipment.

After an independent reading the orchestrator asked for content corrections (items 1 to 12 of its message); all are made. Item 3: no other required field of a boat lacks a true answer without an engine (motor boat: type, length, engine type, which now has "No engine"; sailing boat: sailing type, length, hull material; fuel is required of the outboard engine only), so fuel got no "None" and nothing left `required`. The first full verify had just begun when it was stopped for these corrections (only the process tree this step started); it gave no result and does not count as one of the two runs.

## Done when

- `shipped.test.ts` finds both packs by itself; the two new test files pass, nothing skipped: the step's vitest check over `packages/industry-packs/` printed "819 tests passed, every label counted" (labels `boats:#8`, `services:#6`, `three:#1`, `shipped:#1`).
- `checkPack` answers `[]` for the three files: the step's plain-Node check ended with rc 0. `PACKS.length` is 3 (asserted in the `three:` test through `shippedPacks().all()`).
- pack-facts.md has a complete row for BT-1, BT-2 and BT-3, all `confirmed: true`, each source opened on 2026-12-25 with curl; the test compares the list and the paths; the step's table check ended with rc 0.
- The report has the four lines below.
- `pnpm verify` exits 0: one full run after the corrections, last line of `.tmp/tip1s10-verify.log` is `TIP1S10 verify exit 0` (115,281 tests passed, 63 skipped, in the last test summary).
- typecheck, lint, `pnpm check` and the browser bundle check ended with rc 0.

Verify: exit 0
Verify time: 3099 s

Format gaps: the ten words are one per pack, not per class (an engine or a trailer is also called "boat", and `identifier` had to be the neutral "serial number"); equipment cannot be tied to a class (a trailer is offered a sprayhood, an outboard engine a toilet); the options of a field cannot differ by class; the headings (`group`) of fields and equipment are keys without names in any language; a class with two identifiers of equal weight must still name one as `main`.

Not confirmed: that a hull number of the European Union has 14 characters, and the length of its parts (the Directive leaves them to a harmonised standard it does not name there); whether ISO 10087 has a check digit. Not read: the standard ISO 10087 (paid, not tried).

For TIP9: no source read in this step gives a check digit or an arithmetic for `iso10087` (read: Directive 2013/53/EU annex I, part A, 2.1; Regulation (EU) 2017/1 article 3; 33 CFR 181.25 and 181.27). `bt_hull` has `check: null`; `CHECK_NAMES` keeps both names. A European number is stored with its country code, an American one has 12 characters without "US-".

Copied text: none

Rule 14: nothing generic, no search (the packs are data written by us; the sources of the facts are in pack-facts.md).

Deviations:
- Against the brief's list of equal forms: `words.identifier` is "serial number" / `serienummer` (not a hull number), `usage` is "engine hours" / `gångtid`, `branch` is "branch" / `anläggning` as in vehicles.
- A 20th field `bt_sailing_type` (required of the sailing boat) and the options `snipa`, `hardtop`, `saildrive` and `none`, asked for by the orchestrator. The outboard engine requires fuel, power and shaft length.
- The brief's wording of BT-3 says "US-" stands outside the twelve; the row says it is the code of the country of origin and not part of the twelve.
- The Swedish texts still need one reading by a Swedish speaker.

For the chain session: none.

Skipped: none.
