# Spec of track TRNT4: stored goods, places, labels, counting

Part 55, rental and storage (`docs/design/part-55.md`; read D20 to D24, D28, sections 3.5, 5.5, 5.7, 6, 10, 11). A company keeps its customers' goods beside its own: whose they are, the pieces and their measurements, the place, labels that can be scanned, photos and counting.
Needs: TSAL1, T16C, TBUY6, and of part 48 TIP1, TIP2, TIP3, TIP8, TIP9. The screens, and with them the camera, are track TRNT7. Migrations 5555 to 5569. Step ids `TRNT4S01` and on. Branch `claude/final-build-trnt4`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from `packages/i18n/locales` in every language file
there and use neutral words; a word of one trade stands only in a pack or a test's example. New feature keys start off. Tenant data only through `getTenantDb`, writes only through `commitChange`,
ids from `newId()`. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence `CLAUDE.md` allows; the report says what was looked at.
Where a merged neighbour differs from this text, its code is right: map the name in the port file and write one `docs/DECISIONS.md` line.

**Hold.** No track of parts 49 to 57 starts before TIP2 and TIP8 (part 48) are in `main` or in the lane as code. Step S02 uses nothing of part 48.

## Where the track starts

- `docs/design/part-16.md` lines 63 to 74: no serial numbers, lots, bins, reservations or scanning; one live move per source document (section 10, `NewMove.source`). T16C counts products by a move of kind `count` with `counted_quantity` per line; `inventory.moves.fillCount` fills the lines. A warehouse is an org unit.
- Units (part 48) have classes, holdings, pictures and identifiers; a class of the pack can be `storable`; `receiveUnit` and `changeUnitHolder` write inside our change.
- `packages/print/src/blocks/barcode.ts` prints Code 128 or a square code of a field or formula of the printed record; `lines.ts` prints child records but no codes. `docs/HOWTO.md` says how a block is added.
- `autoNumber` with a `pattern` and `unique` on a text field give a code; `onDelete: 'block'` keeps a referenced record.
- T15D's `insertSystemRows`, `writeSystemColumns` work inside one `commitChange`; every method of the record store commits on its own.

## Reuse

Units, photos, holdings, number series, printing, T16C's count. New: places, stays, pieces, the count of presence, one print block. No package for a tree of places or a count was found that does not bring its own store.

## Requirements

- **Q55.80 Whose it is.** A set is a unit of a `storable` class (of the pack the class comes from; else `not_storable`). Intake for a customer needs the customer, a company or a contact, and gives the unit the holding `stored` with that party; own sets have the holding `own`. `ports/units.ts` with the names of design section 11.
  **The module.** `templates/modules/storage/module.json` as design 5.7 and D28: rank 70, `requires` empty, under `when` every object that needs `unit`, `extensible: { "storage_piece": { "class": "class_key" } }`, the roles `storage_manager` (`for: 'admins'`), `storage_keeper` and `storage_viewer` (`for: 'choose'`). Tests run on `composeStack(['unit', 'storage'], pack)` and on `composeStack(['storage'])`: without units there are places, usual places and counting products, and no page or type that points at nothing.
- **Q55.81 Never sold, never valued.** Contract tests through the ports, run against the merged neighbours: a customer's set refused by TSAL1 for the kind "sale" and by `moveUnitState` for `for_sale`, `reserved` and `sold` (`not_ours`), not `inStock` and so absent from the sum of `cost_total` over the units in stock (an own set that is here is in it, one that is ordered is not), and without a product, so no move of T16C can name it. The cases are exported as `notOwnStock(tryIt)`, for a listing (part 51), a line added to an offer the ordinary way (TSAL2), a marketplace (part 56) and the figures of stock and age (part 57) to run in their own tracks. A neighbour of this track's needs that lets it through is a finding for its track, and this track does not close before it is repaired.
- **Q55.82 Pieces and measurements.** `5556`. Measurements are fields the pack adds to `storage_piece` and lists in its class (D20b); the section `storage` (`packages/industry-packs/src/sections/storage.ts`, read by `storage/pack.ts` with `packSection(ctx, 'storage', { classKey })`, which TIP4 builds; until it is merged the file answers the neutral value, the tests hand it the sections of the packs, and TRNT5S02 puts the call in) gives positions with groups and, per field, piece, group or set, and required or not. A field that is not on `storage_piece` is refused by the schema. `class_key` is a text field of `storage_piece`, mapped and read-only (sent by a form or an import it is dropped); the system copies it from the unit when a piece is made, and it follows a change of the unit's class (handler on `record.updated`; twice is once); what the old class measured stays stored. A value for a group is stored on each of its pieces. Neutral: one piece, no measure, for every class. A set of the pack `boats` in a company whose active pack is `vehicles` gets the positions of `boats`.
- **Q55.83 Mixed sets.** A set whose groups differ keeps both; filters find each value. The storable classes wheel set (front, rear) in the pack `vehicles` and mast and sails in `boats`, with their fields, sections and the role set `storage_keeper`, prove it; these words stand in the packs and tests only. The words `stored_set` and `storage_place` in `src/words/storage.ts`.
- **Q55.84 Places.** `5555`; branch, then up to five levels; codes. Create, rename and move through the record store; `holds` and `blocked` only by `storage.places.set`; a rename changes no stay; a place with a stay (also an ended one) or with places below it cannot be deleted, only `blocked`, and only while nothing stands there; `holds` cannot go to `one` while two sets stand there (`place_has_two`) or to `none` while one does; `places.tree` for 5,000 places of a branch in one answer.
- **Q55.85 One set per place.** `rt_storage_placement` with the foreign key `(tenant_id, place_id, holds)` `on update cascade`, the unique keys and the check of design D21: the database alone keeps one set per place. Tests as the app role in SQL, without our code: a second set in a place for one; a stay that claims `many` in a place for one; a place with one set turned to `one`, then a second set; a place with two turned to `one`; both at the same moment from two connections. All refused but the turn with one set. Writes in `storage/writes.ts`; one lock order, `places.set` included: units where one is written (intake, out to the owner), then places by id, then stays by id; under the locks the present places and `blocked` are read again. The whole change is repeated up to three times on `40P01`, then `CONFLICT`; the test under fire counts them.
- **Q55.86 Moving.** `move`; to a taken place: `place_taken` with the set there when the caller may read it; `occupant` in the same call moves both or neither; a straight swap works; a place of another branch is refused with `other_branch` (the unit changes branch first, `units.moveBranch`).
- **Q55.87 Reserving.** `reserve` until a time; a reserved place is taken for everyone else; job `storage.reservations.expire` (hourly) ends those past their time; `places.free` counts them as taken.
- **Q55.88 Out.** `checkout` to a unit (the set is mounted there, still followed, its holding goes on) or to its owner (the holding ends in the same change, `changeUnitHolder` with `to: null`, so `lockUnits` first, then place, then stay; our own set: `own_set`); a test lets 200 intakes and fetchings of the same sets and places run by 8 at once: no deadlock, no half change; the place is free at once; the history of stays answers "where was it on that day".
- **Q55.89 Codes.** Each piece and place has a code, unique in the workspace; `codes.resolve` takes the code or the printed address, answers the set, the piece, whose it is, and the present place; unknown and unreadable give the same answer; KRS10.
- **Q55.90 Labels.** Block `print.labels`: per child record one label with code (either kind), up to 6 fields, place and date of intake; sheet sizes as settings; two templates (pieces of a set, places). `pnpm ai:catalogue`.
- **Q55.91 Photos by code.** `photos.add { code, fileId }` puts a clean upload on the piece; for signed-in staff; the same file twice is one.
- **Q55.92 Intake.** `intake` by design D20a, one change: `lockIdentifiers`, `lockUnits`, places; then `receiveUnit` (unknown: `intake`; back again: `return`, the same unit and pieces; ordered by us: `arrival`), or `changeUnitHolder` for a unit of the same customer that is here already, or nothing (ours, or stored for the same customer). A unit that is here in another name than the one given: `other_holder`, nothing written, the holder stays (tests: another customer's; a customer's taken in as ours; ours taken in for a customer); then pieces and stay. The key is the command id. Killed after any statement: nothing is there; sent again: one unit, one holding, one stay. An unknown unit needs `create` on `unit`. Branch: that of the place. Sets without a place are listed.
- **Q55.93 Counting.** `5557`; `counts.start` takes the sets that should stand in the chosen part (branch or place and below; older than a day; whose), at most 5,000; two open counts of the same place are refused.
- **Q55.94 Scanning.** `counts.scan` with the place it was found at, by code or by hand (`by_hand` with a reason); the same scan twice is one; several people at once.
- **Q55.95 Differences.** `ok`, `elsewhere`, `not_expected`, `missing`; a set moved after the start is `moved_meanwhile` and no difference.
- **Q55.96 A decision with a name.** `counts.resolve`: `move_here` (a stay with reason `count`), `mark_missing` (ends the stay, the unit is shown as missing; an own set stays in stock with its cost until a person archives the unit, which the answer offers), `leave`; who, when and a note are kept for good; `counts.close` needs every difference decided.
- **Q55.97 Products.** `stockScan` finds a product by its `code` and adds to `counted_quantity` of a T16C count draft; the differences are booked by T16C's posting, never here.
- **Q55.98 Both in one view.** Lists of units with a filter by `holding`, holder, class and `received_on` (days since it came) through the record store, and by place and days in it through our stays; saved views in the module's layer, under `when: unit`.
- **Q55.99 Isolation**: inputs, cases 1, 5, 11, 12; matrix; `moduleStopped('storage')`; assistant's rows by design 5.5.
- **Q55.100 Documents**: `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Store a new class of goods"), `docs/HUMAN_TODO.md` (one real label printer and scanner), `docs/DECISIONS.md`.

- **Q55.101 The usual place of a product**: `5558`, `storage.products.setPlace` (a place of the warehouse's branch), and `productPlaces(db, pairs)` → full names of the places. When TWRK4 is merged, S10 gives it to TWRK4's `setPartPlaces`; if TWRK4 comes later, it makes that call. No amount per place, no reservation: `registerStockHolds` of T16C is not used.

Q55.102 to Q55.104 are free.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| 500 intakes, moves, swaps, reservations on 50 places by 8 at once, killed at random, while places change between one and many (KRS7) | 0 sets in two places, 0 places with two sets | `pnpm test packages/server/test/storage/places.test.ts` |
| KRS10 | ≤ 60 ms p95 with 200,000 pieces | `pnpm kpi:storage --only KRS10 --gate` |
| Count of 5,000 sets started | ≤ 5 s | `pnpm kpi:storage --only count --gate` |
| Labels of 40 pieces: every printed code read back | 40 of 40 | `pnpm test packages/print/test/labels.test.ts` |
| KRS6, KRS9, K1, K2, K4 | their gates | `pnpm kpi:k5`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing at release (`storage.core` is off). `print.labels` appears among the print blocks where `print.templates` and `storage.core` are on.

## Frozen clauses changed

`docs/contracts/permissions.md` 6.1, 6.2, the allow list (`packages/server/src/storage/writes.ts`); `docs/contracts/tenancy.md` 1.4 (six tables); `packages/blocks/src/contract.ts` (optional member `storage`, S12).

## Independent review

S13 on Fable, high (permissions): `storage/writes.ts` as a new system writer, what `codes.resolve` and `place_taken` reveal, the contract tests of Q55.81.

## Out of scope

Quantities of products per place (a product has one usual place); expiry dates and lots; plans of a room; a set lent to someone; working offline (T21C when it carries module procedures).

## Decisions taken by default

- Stored goods are units, not products (design D20).
- Counting stored goods books nothing.
- Goods can be fetched while a bill is unpaid; the answer of `checkout` says so.

## What this track uses of part 48

The unit: `unitType`, `unitHolder(s)`, `lockIdentifiers`, `lockUnits`, `receiveUnit`, `changeUnitHolder`, `moveUnitState` (only refused, in a test), its fields `class`, `branch`, `holding`, `received_on` (TIP2); `cost_total` (TIP3); `inStock` (TIP9). The module's layer and `composeStack` (TIP8). Section, words, `storable`, fields on `storage_piece`, the packs `vehicles` and `boats` (TIP1). Not the camera reader.

## Screens

None here: track TRNT7 builds them on these procedures. This track proves everything through the API and exports the hook `useStorage` with an optional member `storage` in `packages/blocks/src/contract.ts` (S12).

## Step outline

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TRNT4S01 | Neighbours compared | check | merged names of TIP1, TIP2, TIP3, TIP8, TSAL1, T16C against the ports | opus, high | opus, high | Q55.80 |
| TRNT4S02 | Tables of places and stays | build | `5555`, stays of `5556`, tests of Q55.85 as the app role. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q55.84, Q55.85 |
| TRNT4S03 | Module `storage`; places: tree, codes, names | build | `module.json`, roles, the type of places, both stacks; `…/places-tree.test.ts`, `pnpm check` | opus, high | opus, high | Q55.80, Q55.84 |
| TRNT4S04 | `writes.ts`: move, swap, reserve, out, `places.set` | build | `places.test.ts`, contract entries, `node tools/checks/frozen.mjs` | opus, high | opus, high | Q55.84 to Q55.88 |
| TRNT4S05 | Section, words, lines in the packs, measurements | build | `packages/storage`, `storage/pack.ts`. `pnpm test packages/storage packages/industry-packs` | sonnet, medium | opus, high | Q55.82, Q55.83 |
| TRNT4S06 | Pieces and intake | build | `…/intake.test.ts`, killed after each statement; the types of pieces and stays; the handler for `class_key` | opus, high | opus, high | Q55.80, Q55.82, Q55.88, Q55.92 |
| TRNT4S07 | Codes, photos | build | `…/codes.test.ts`; KRS10 | sonnet, medium | opus, high | Q55.89, Q55.91 |
| TRNT4S08 | Labels | build | the block, two templates, `labels.test.ts` | sonnet, medium | opus, high | Q55.90 |
| TRNT4S09 | Counting | build | `5557`, its types in the layer, `…/counts.test.ts` | opus, high | opus, high | Q55.93 to Q55.96 |
| TRNT4S10 | Products: counting by scan, usual place | build | `5558`, `…/stock-scan.test.ts`, `…/product-places.test.ts` | opus, high | opus, high | Q55.97, Q55.101 |
| TRNT4S11 | Never sold or valued; both in one view | test | contract tests, view | opus, high | opus, high | Q55.81, Q55.98 |
| TRNT4S12 | Isolation, rights, stop, hooks | test | cases, matrix, `stop.test.ts`, `useStorage` | opus, high | opus, high | Q55.99 |
| TRNT4S13 | Independent review | review | findings repaired. `node tools/checks/findings.mjs --closed TRNT4S13` | opus, high | **fable, high** | all |
| TRNT4S14 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | Q55.100 |

Order: S01; S02, S03, S04; S05 beside them; S06 after S04, S05; S07, S08, S09, S10; S11; S12; S13; S14.
