# Spec of track TSHO8: signs with price and code

Part 56 (`docs/design/part-56.md`; read D8, section 4.1 ("Signs"), 5, 9 and 13.3 (screen 5)). A company prints a sign for a unit: title, facts, price, and a code that leads to the unit's page. Needs: TSHO1 (`@erp/showroom` with `priceBefore`, `askedPrices`, `showroomAddress`, the pack's section `showroom` with `sign`, the layer `templates/modules/showroom/`, the setting `monthly`). Migration 5603, left free by TSHO1. Feature key `showroom.signs`. Branch `claude/final-build-tsho8`. S01 needs only `main` and may start `--early`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` in the acceptance step. Built-in texts come from the catalog, neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track. **An account that does not pay** (`restricted`, `shut`): a job writes, sends and ends nothing and takes it up when the account is open again (`account: 'waits'`, TBUY6, Q49.99; whichever of it, TSAL0 and this track comes first makes it); only a job that writes down what has already happened outside, or stands among the exceptions, is `'records'`: the table in design section 5 classes each job.

## Where the track starts

- `packages/print/src/model.ts`: `DocNode`, `PAPER_SIZES` (`A4`, `A5`, `Letter`, `Legal`; no label), `PaperSpec`, `PRINT_LIMITS` (10 MB of images a document). Text styles are fixed; the largest, `title`, is 18 pt (`src/html/css.ts`), too small for a price read from two metres.
- `buildDocument` (`packages/print/src/html/build.ts`) makes one HTML document that forbids itself scripts and outside sources and sets the paper with `@page`. `qrSvg(value, sizeMm)` (`src/svg/qr.ts`) answers null above 213 bytes.
- `loadImage`, `imageBudget` (`packages/server/src/print/images.ts`) put a picture into a document with the person's own rights.
- PDF: `renderPdf` (`packages/server/src/adapters/pdf.ts`) needs a renderer that a hosted app may not have; `tenant.print_outputs` (migration 1000) needs a page of the configuration (`page_id not null`) and knows the sources `print` and `report` only.
- `apps/client/vercel.json`: the app's own policy allows inline styles and `data:` pictures, which a frame with `srcdoc` inherits.

## Reuse

`buildDocument`, the QR code, `loadImage`, the formats of `@erp/print/format`. No PDF and no print job: **the browser prints the document**, so signs work where no renderer is set up. No new package.

## Requirements

- **Q56.801 Three layouts**, pure, in `packages/print/src/signs/`, entry `@erp/print/signs`: `signDocument(input: SignInput): DocNode` and `signPaper(layout)`. Layouts `a4` (portrait), `a5` (portrait) and `label` (100 by 150 mm). `PAPER_SIZES` gets `Label`; the set of sizes a page of the builder may choose (`packages/print/src/blocks/settings/document.ts`) stays as it is, and `packages/print/test/model.test.ts`, which names every size, gets the new one. One text style `display` is added (A4 60 pt, A5 40 pt, label 26 pt, by a size of three steps); documents without it are byte for byte as before.
- **Q56.802 What stands on a sign.** `SignInput` is `{ layout, language, title, facts: { label, value }[], price: { minor, currency }, was: same | null, monthly: { amount, texts: string[] } | null, picture: ImageData | null, address: string | null, printedAt, timeZone, company: { name, logo } }`. Order: company, picture (A4 only), title, facts, price, `was`, monthly cost with its texts, code, "Price of" with day and time. Facts: at most 10, 6 and 4 by layout, the first ones of the pack's `sign`. A title takes at most 3 lines and is cut with "…"; nothing runs onto a second page, tested with the longest values in both directions.
- **Q56.803 The price is never typed.** `was` comes only from `priceBefore`; monthly cost only from `publicFinancing` under TSHO1's rule (Q56.119): when its texts do not fit on the layout (over 400 characters on a label, 900 on A5), the monthly cost is left out, never its texts. Nobody can enter a price, a badge or a text on this screen.
- **Q56.804 The code** holds `showroomAddress` and nothing else, at least 25 mm wide (label 22 mm). No code, with one reason: `no_site` (no live site), `no_page` (the site has no page for units), `not_shown` (the unit does not show; TSHO1's reason beside it), `address_too_long` (over 213 bytes). The sign is printed all the same, and the screen says why.
- **Q56.805 Whose eyes.** Every value is read with the store of the person who prints. Title, price and the facts must also be public for the unit's class (`publicUnitFields`): a sign hangs where anybody reads it. A price the person may not see: `FORBIDDEN`. A unit without an asked price, not for sale, on hold or not own or consigned is left out with the reason. Nothing reads as the system, except `showroomAddress`, which reads for visitors.
- **Q56.806 The last sign** `5603_showroom_signs.sql`: `tenant.showroom_signs`: `unit_id` (key), `layout`, `price_minor`, `currency`, `was_minor` null, `printed_at`, `printed_by`; restore kind `restore`; one row per unit, the newest sign. No event, no history: the audit row of the change holds unit ids and layout, never an amount.
- **Q56.807 An old price.** A sign is old when the unit is still for sale and its asked price or currency differs from the row; also when `was` was printed and no longer holds. It is worked out on reading, with the person's store; who may not see the price gets neither mark nor count. A unit that left has no mark.
- **Q56.808 Procedures** in `packages/api-contract/src/contract/showroom.ts`, feature `showroom.signs`, `read` of type `unit`:
  - `showroom.signs.list { cursor?, only?: 'old' | 'none' }` (read): at most 50 a page: unit, title, price, last sign (when, layout), `old`, and `oldCount` over all, counted up to 1,000 and then "1,000 or more".
  - `showroom.signs.preview { unitIds, layout, language }` (read): 1 to 50 units; writes nothing; answers `{ html, left: { unitId, reason }[], notices }`.
  - `showroom.signs.print { …same, commandId }` (write): the same document, and the rows of 5603 in one `commitChange`; a repeated `commandId` answers the first result's units and writes nothing. Prices are read inside this call, so what is stored is what is printed.
  Refusals: `VALIDATION` `too_many`, `duplicate`, `unknown_layout`; a unit of another tenant or one the person may not read is left out as `not_found`.
- **Q56.809 One document for several units**: one page a unit, in the order chosen. Pictures share the 10 MB of a document; a picture that does not fit is left out with the notice `picture_left_out`.
- **Q56.810 Printing.** The document stands in a frame with `srcdoc`, `sandbox="allow-same-origin allow-modals"` (no scripts), and the app calls the frame's own print. *Print* first calls `signs.print`, then prints exactly the HTML it answered. The sheet's name is the title or "12 signs". When the browser refuses to print, the row stays and the screen offers *Open in a new window*.
- **Q56.811 Languages.** The sign's language is the main site's default language, or one the person chooses among the workspace's; texts from the paper catalog `packages/server/src/print/locales/en.json`, facts and labels from the pack's language maps; right to left works.
- **Q56.812 Off.** Without `showroom.signs` the procedures are refused and the block is absent. Without `financing.public` the monthly cost is absent.
- **Q56.813 Screen 5** of the design, block `showroom_signs` on the page *Showroom*, hook member `showroom.signs`: choose units (search, "old price" first) and layout, preview, print; "3 signs show an old price" with *Choose these*. A link *Print a sign* in TSHO1's panel *Showroom* opens it with the unit chosen. Every state, from 360 points: on a phone the preview is a step of its own.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| 1,000 generated units on every layout, two directions, longest values | 0 with a second page; 0 values not public; 0 codes that lead elsewhere than `showroomAddress` | `pnpm test packages/server/test/showroom/signs.test.ts` |
| 2,000 histories of price changes and prints, two printers at once | 0 old signs without a mark; 0 marks on a right one | the same |
| 50 signs with pictures | made in at most 3 s at p95 | the same |
| K1 isolation, K2 permission matrix, K4 upgrade | pass | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

The code of a sign is compared with `qrMatrix(address)`; `packages/print/test/barcode.test.ts` already holds the drawing against an independent encoder.

## What changes for people using the app

Nothing: the key is off. The app gets no byte more at first load: the block is loaded with its page.

## Independent review

S06, Opus at high effort (design section 5): fields that are not public, prices of somebody who may not see them, the frame that prints, the mark.

## Frozen clauses changed

None. The new table has its line in `packages/db/src/tenant-tables.ts` and its restore kind.

## Owns and shared files

Owns `packages/print/src/signs/`, `packages/server/src/showroom/signs/`, `packages/blocks/src/blocks/showroom-signs/`, migration 5603. Shared, additions only: `packages/print/src/model.ts` and `src/html/css.ts` (size and style), the contract file and the panel of TSHO1, `templates/modules/showroom/`, `packages/blocks/src/standard.ts`, `packages/config/src/features.ts`, the catalogs, the K1 and K2 lists.

## Browser time

At most 20 seconds: one file, one flow.

## Out of scope

A builder for sign layouts; own texts, badges and campaign prices on a sign (a campaign's badge stays on the website); sheets with several labels; label printers with a language of their own; a PDF file kept in the app (the browser saves one).

## Decisions taken by default

- A label is 100 by 150 mm.
- Printing is counted at the press of *Print*: whether paper came out cannot be known.
- A sign says "Price of" with day and time in the company's time zone.
- Whether a printed sign needs more words beside a monthly cost than the website: a lawyer confirms it (12.TSHO-1).

## Screens

Board: `BlockForm` in `autobuild/designs/vanyre/`.

| Screen | Procedures | Step | Test |
| --- | --- | --- | --- |
| 5 Signs | `showroom.signs.list`, `.preview`, `.print` | S04 | `e2e/showroom-signs.spec.ts` |

## Step outline

Seven steps instead of six: the table came in. Order: S01; S02; S03; S04; S05; S06; S07. S01 can run beside TSHO1. Every review by an agent that did not see the work.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSHO8S01 | Three layouts | build | `signDocument`, `signPaper`, size and style; old documents unchanged. `pnpm test packages/print` | sonnet, medium | opus, high | Q56.801, Q56.802 |
| TSHO8S02 | Table and what a sign holds | build | 5603, factory, restore kind, the key; reading a unit for a sign, facts, code or reason, the mark. `pnpm db:migrate` twice, `pnpm test packages/server/test/showroom/signs-data.test.ts` | opus, high | opus, high | Q56.803, Q56.804, Q56.805, Q56.806, Q56.807 |
| TSHO8S03 | Procedures | build | `list`, `preview`, `print`, pictures, languages; K1 and K2 rows. `pnpm test packages/server/test/showroom/signs.test.ts` | opus, high | opus, high | Q56.808, Q56.809, Q56.811, Q56.812 |
| TSHO8S04 | Screen 5: signs | build | Block, hook member, the frame, the panel's link, every state. `e2e/showroom-signs.spec.ts`, `pnpm test:a11y` | opus, high | opus, high | Q56.810, Q56.813 |
| TSHO8S05 | Attack and failure cases | test | Units of another tenant, hidden price, field taken out of `publicFields` after printing, two printers, site stopped between preview and print, markup in every text, the three KPIs. The commands of the KPI table | opus, high | opus, high | all |
| TSHO8S06 | Independent review | review | Findings repaired with a case each. `node tools/checks/findings.mjs --closed TSHO8S06` | opus, high | opus, high | all |
| TSHO8S07 | Acceptance and documents | accept | `pnpm verify`; `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,showroom,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Add a sign layout"), `docs/RUNBOOK.md` (a sign has no code), `docs/ARCHITECTURE.md` | sonnet, medium | sonnet, medium | all |
