# Spec of track TRNT7: the screens of stored goods

Part 55, rental and storage (`docs/design/part-55.md`; read "In plain language", D20 to D24, sections 5.5, 5.7, 6, 7). The people in the storeroom take in, find, move, scan and count stored goods, mostly on a phone. Needs: TRNT4 (which brings TIP2, TIP3, TSAL1, T16C, TBUY6), and of part 48 TIP8, TIP10, TIP14. No migration. Step ids `TRNT7S01` and on. Branch `claude/final-build-trnt7`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from `packages/i18n/locales` in every language file
there and use neutral words; a word of one trade stands only in a pack or a test's example. New feature keys start off. Tenant data only through `getTenantDb`, writes only through `commitChange`,
ids from `newId()`. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence `CLAUDE.md` allows; the report says what was looked at.
Where a merged neighbour differs from this text, its code is right: map the name in the port file and write one `docs/DECISIONS.md` line.

**Hold.** No track of parts 49 to 57 starts before TIP2 and TIP8 (part 48) are in `main` or in the lane as code.

## Where the track starts

- TRNT4 has every procedure and the hook `useStorage`; nothing is drawn yet.
- Blocks: `docs/BLOCKS.md`; the list, detail and form blocks are the pattern; `packages/blocks/test/standard.test.ts` holds each folder to it. Pages and menu lines are objects of the module's layer (`templates/modules/storage/objects/`; keys `storage_goods`, `storage_places`, `storage_scan`, `storage_count`). The unit's page is not ours: a block gets there as a registered panel.
- TIP10 has the camera reader: `CodeReader` of `@erp/ui`, `onCode(text)`, with a field to type in when there is no camera or no permission.
- The look: `autobuild/designs/vanyre/`, boards 13, 19, 21, 24, 25.

## Reuse

Lists, tabs, drawers, uploads, printing and the camera reader are used as they are.

## Requirements

Rules for all screens: design section 7 (states, phone, words, hidden amounts). Each block follows `docs/BLOCKS.md` (settings, lazy component, registered in `standard.ts`), reads only through its hook, uses `start/end` and tokens, and has component tests for every state, right to left and 390 pixels of width. One browser path per track; `pnpm test:a11y` covers its pages.

- **Q55.125 A stored set**: block `storage.set`, registered with `registerRecordPanel` on `unit` (feature `storage.core`, order 64, needs the type `storage_piece`; design 5.7), and shown on our page "Scan": whose, pieces with measurements side by side by group, place with the way to it, history of stays, pictures, agreement; print labels; a set that is mounted says on what. For a unit of a class that is not stored it shows the sets standing on it, or one sentence.
- **Q55.126 Take in**: a drawer in five steps (whose, what, measurements, place, pictures) for a phone; free places nearest first; a value for a group typed once; stopped in between it goes on where it was, without a second unit; at the end the labels.
- **Q55.127 Places**: block `storage.places`: tree by branch with free, reserved and taken; add, rename, holds one or many, block; move and swap: a taken place asks where the set there goes before anything changes; reserve with an end. 5,000 places stay quick (rows drawn as they come into view).
- **Q55.128 Scan**: block `storage.scan` with its page, a menu line on the phone, and the address `/s/<code>` of the printed code, which opens it after sign-in: camera or typed code, a hand scanner at a desk types into the field; shows the set (`storage.set`) and its place, then move, picture, out. No permission for the camera: the field, with one sentence how to allow it. Unknown and not allowed read the same.
- **Q55.129 Count**: block `storage.count`: choose the part and the age of the goods, scan one after the other with a sound and a mark, by hand with a reason; how many are left; stopped and gone on by another person; a scan without a connection is kept on the page and sent again, and the page says so.
- **Q55.130 Result of a count**: differences by kind with the decision and note for each, several alike at once, close; products: a T16C count draft filled by scanning.
- **Q55.131 Lists and settings**: own and customers' goods in one list and apart (`holding`), by class, place, days since they came (`received_on`), missing; an own set on its way is marked so and not counted as here; sets without a place; the menu; settings of the module (when a reservation ends, label sheet).
- **Q55.132 Rights**: every block with a role that may only read, one of another branch, and one without the module: component tests against the answers of TRNT4; nothing hidden is drawn or named.

Q55.133 and Q55.134 are free.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| From a read code to the drawn set, phone profile, 200,000 pieces | ≤ 1 s at p95 of 30 | `pnpm kpi:storage --only screen-scan --gate` |
| KRS6: start of the app | 0 kB more, 0 more requests | `pnpm kpi:k5`, `pnpm kpi:k6` |
| Browser suite | one path, inside the time limit of today | `pnpm test:e2e e2e/storage.spec.ts` |
| Accessibility | 0 findings on the seven screens | `pnpm test:a11y` |

## What changes for people using the app

With `storage.core` on: the menu "Stored goods" with its pages. Nothing else.

## Frozen clauses changed

None (TRNT4 adds the member of the block contract).

## Independent review

S08 on Opus, high: only screens over reviewed procedures; it reads what is drawn for each role, repeated sends, and the phone.

## Out of scope

Screens of agreements, exchange and fit (TRNT5); working offline beyond Q55.129 (T21C); a drawn plan of a room.

## Decisions taken by default

- The printed code opens the page in the phone's browser; no app is installed for it.
- Scanning never changes anything by itself; only in a count does a scan write.

## What this track uses of part 48

`CodeReader` (TIP10), `registerRecordPanel` (TIP14), pages in the module's layer (TIP8). The unit's data through TRNT4's procedures and the record store.

## Step outline

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TRNT7S01 | A stored set | build | block `storage.set` and its panel, absent without the right. `pnpm test packages/blocks/test/storage.set`, `pnpm test:a11y` | opus, high | opus, high | Q55.125 |
| TRNT7S02 | Take in | build | the drawer; component tests with a break after each step | opus, high | opus, high | Q55.126 |
| TRNT7S03 | Places | build | block `storage.places`. `pnpm test packages/blocks/test/storage.places`, `pnpm test:a11y` | opus, high | opus, high | Q55.127 |
| TRNT7S04 | Scan | build | block `storage.scan`, page, `/s/<code>`; tests with a camera stand-in; the KPI of the scan | opus, high | opus, high | Q55.128 |
| TRNT7S05 | Count | build | block `storage.count`. `pnpm test packages/blocks/test/storage.count` | opus, high | opus, high | Q55.129 |
| TRNT7S06 | Result of a count, products | build | the same block; `pnpm test:a11y` | sonnet, medium | opus, high | Q55.130 |
| TRNT7S07 | Lists, menu, settings, the path | build | pages and menu in the layer, with and without units; `pnpm check`; `pnpm test:e2e e2e/storage.spec.ts` (take in, scan, move to a taken place, count; it does not open the unit's page, which is TIP12's) | sonnet, medium | opus, high | Q55.131 |
| TRNT7S08 | Rights and independent review | review | findings repaired. `node tools/checks/findings.mjs --closed TRNT7S08` | opus, high | opus, high | Q55.132 |
| TRNT7S09 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/ARCHITECTURE.md`, `docs/BLOCKS.md` | sonnet, medium | sonnet, medium | documents |

Order: S01, S02; S03; S04; S05, S06; S07; S08; S09.
