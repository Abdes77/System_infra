# Spec of track TSHO1: units on the company's website

Part 56 (`docs/design/part-56.md`; read D1 to D8, sections 3, 4.1, 5, 8, 9, 12, 13 (P1, P2, 1, 2)). Needs: TIP3 (the unit; brings TIP2, TIP8, TIP14), TIP11 (module layers), TFIN1 (`publicFinancing`), TWS1 (sites; brings TWS7, TWS18), TWS8 (forms). **It works without part 52.** Migrations 5600 to 5602 (5603 goes to TSHO8). Feature key `showroom.core`. Branch `claude/final-build-tsho1`. S01 may start `--early`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` in the acceptance step. Built-in texts come from the catalog, neutral words only. Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track. **An account that does not pay** (`restricted`, `shut`): a job writes, sends and ends nothing and takes it up when the account is open again (`account: 'waits'`, TBUY6, Q49.99; whichever of it, TSAL0 and this track comes first makes it); only a job that writes down what has already happened outside, or stands among the exceptions, is `'records'`: the table in design section 5 classes each job.

## Where the track starts

- `packages/records`: `createRecordStore` takes an `AccessPolicy` that is plain data (`src/contract.ts`). `read.when` may name a hidden field. `hidden` is a list **per type**, not per class. A row always carries system values (owner, creator). `getMany` takes 200 ids. `publishedConfig` is in `packages/server/src/role-access.ts`.
- `packages/site` (pure): `pageSchema` is strict in `src/doc.ts` and written out again in `src/changes.ts` (`addPage`, `setPage`); `judge` in `src/check/rules.ts` refuses two pages with one path; head, breadcrumbs and `src/structured.ts` know only pages of the document.
- TWS1, in `packages/server/src/sites/`: `loaders.ts` (`SiteLoader.load(site, section, language)`, no query), `register.ts`, `saveVersion`, `createSiteApp`; the sitemap lists pages of the document; every "off" is a plain 404.
- TWS8: `POST /_s/form`, `storeEntry` with a free `reference`. TWS18: `safePicture`. Part 48: `rt_unit` (it has no field `description`), `readUnitSides`, `publicUnitFields(pack, classKey)`, `packSections`.
- `listOrgUnits` (`packages/permissions/src/server`) names branches; `MODULE_SETTINGS` (`packages/server/src/settings-module/modules.ts`).

## Reuse

All of the above; Postgres searches. No new package.

## Requirements

- **Q56.101 `@erp/showroom`** (`packages/showroom`, pure). `readFilters(query, def)`, `writeFilters(filters)`: one fixed order `q, class, maker, model, year_from, year_to, price_from, price_to, usage_to, branch, f_<pack key>, sort, page`. Unknown names, unknown values and defaults are dropped; reading what was written gives the same. Limits: `q` 100 characters, a value 64, 10 values per choice, `page` 1 to 400, 24 units a page. Sorts `new`, `price_up`, `price_down`, `year_down`, `usage_up`; ties by unit id. Prices are whole units of the currency. Also slugs, facets, advice, `similarity`, `priceBefore`, and both types of Q56.104.
- **Q56.102 The pack's section** `packages/industry-packs/src/sections/showroom.ts` as design 4.1. `checkPack` refuses with `field_never_public` a class whose `publicFields` holds a field of `NEVER_PUBLIC` (identifier, holding, holders, legal entity, `expected_on`, fields tagged `unit_cost`, `sale_price`, margin), and with `field_not_public` a field of the section that is neither public in every class it is for nor one of the neutral ones.
- **Q56.103 The policy.** `showroomPolicy(schema, packs: readonly IndustryPack[])` allows `read` of `unit` under the condition of D2 and nothing else: no other type, action or write. `hidden` is **every field not on the allow list** (union of the classes), so also a new one. `NEVER_PUBLIC` is taken out again. No setting is an argument.
- **Q56.104 The mapper.** Only `ShowroomCard` and `ShowroomUnit` leave `packages/server/src/showroom/`: strict shapes, built member by member. A field shows only when it is public for **this unit's class**. No system value, no `holding`. `state` becomes `reserved: boolean`: true for the state `reserved`, and for a unit that `registerShowroomClaims(read: (db, unitIds) => Promise<ReadonlySet<string>>)` names. It is asked at every answer (200 ids), never kept; without a reader, or when it fails, the state alone counts; a second reader throws. TSHO5S01 registers part 52's live claims.
- **Q56.105 Tables.** 5600 and 5601 as design section 3, `restore`. `facets` at most 2 kB; `rev` counts writes of the row. A unit that left keeps ids, `slug` and the two times; the rest is emptied. 5602 `showroom_pictures` (`unit_id`, `file_id`, `width`, `height`, `sizes jsonb`, `made_at`; `keep`, as `site_images`).
- **Q56.106 The index's jobs.** `showroom.index { unitId }` on `record.created|updated|deleted|restored` of `unit`, `unit.state.changed`, `unit.price.changed`, `unit.sale.changed`, `unit.branch.changed`, `unit.hold.opened`, `unit.hold.decided`, and after a choice. Part 52's reservations arrive as `unit.state.changed` (`settleUnitState`); its `unit.hold.changed` is listened to once that topic exists. **The job reads the unit only through the public policy**, so nothing else can be written. It reads `rev`, then the unit, then writes `where rev` is unchanged, else begins again (5 times, then the queue). `showroom.rebuild` after a new configuration version or setting: 200 units a change, resumable. `showroom.repair` nightly per tenant with the key: wrong rows are put right.
- **Q56.107 What is shown.** A unit shows when the policy gives it, it has an asked price and a clean picture, and the rule says so: `never` hides; `always` shows, also without a picture; `rule` follows `which`; `reserved: hide` hides reserved ones, claimed ones too. Reasons, the first that holds: `on_hold`, `reserved_hidden`, `never`, `not_chosen`, `no_price`, `no_picture`. **Every answer to a visitor applies this again** to what it has just read, choices and settings too.
- **Q56.108 The list.** `showroomList` asks the index for ids, total and facets, then reads the page's units with `getMany`. A row that fails leaves the page, the total and the facets of this answer. Facet keys are cut to what the policy allows now; a facet leaves out its own filter. Counts are exact up to 10,000 hits, above that `count: null`; the total is always exact. `q` searches title, maker, model and public text facts: all words, the last as a beginning. Advice: for each filter set, how many come without it; at most 3, none with 0. A filter on a hidden field is dropped before the database is asked.
- **Q56.109 Memory.** Ids, total, facets and advice are kept 5 seconds per tenant, configuration version, settings and address in fixed form; at most 500 entries and 20 MB a process. **Units, prices and choices are never kept.**
- **Q56.110 A unit's address.** Slug: the title in `[a-z0-9-]`, at most 60 characters, `-`, 8 random characters; made at the first showing, never changed or given again. `showroomUnit`: `here`; `left` for 30 days after `gone_at`; then `gone`; `null` for a slug never given. The policy decides against the index both ways: refused is `left`, allowed is `here`. `showroomByIds`: 50 ids, in their order.
- **Q56.111 Content.** Text and order of pictures from `registerShowroomContent` (a second reader throws), else the field `text_field`, which must be a text field in the class's `publicFields`. `priceBefore(history, now)` (`packages/showroom/src/price-before.ts`): the last change is a fall at most 60 days old; the answer is the lowest price asked in the 30 days before it, never one not above the present price, never across a change of currency, never typed. The history comes from `askedPrices(ctx, unitIds)`, added to `packages/server/src/units/read.ts` (200 ids).
- **Q56.112 Condition sheet, optional.** `registerShowroomSheet(read: (db, unitId) => Promise<{ title; publishedAt; rows: { label; value }[] } | null>)`, at most 60 rows. TSAL3 registers its `publicConditionSheet` there when it is built; without a reader, with null or an error the section is absent. Nothing here imports part 52.
- **Q56.113 Pictures.** The job `showroom.pictures { unitId }` makes files 480, 960 and 1,440 wide with `safePicture` in the object store. `GET /_s/u/<unit>/<file>/<width>.webp` reads the unit through the public policy each time and is 404 unless the file is one it shows now; `private, no-store`.
- **Q56.114 A page with a source.** `SitePage.item?: { source }` in `doc.ts` and in both members of `changes.ts` (`setPage` keeps it). `ITEM_SOURCES` in `@erp/site` lists `{ key, part }`. `checkSite`: an item page shares its path with exactly one ordinary page (`item_list_missing`; `path_duplicate` stays for all else), is not at `/`, holds the source's part (`item_part_missing`), is no target of a link, menu or footer (`item_target`), and its source is known (`item_source_unknown`). `RenderPageInput` gets `item` for head, breadcrumbs, language links and structured data. An ordinary page's path wins over a slug.
- **Q56.115 On the server.** `registerItemSource(key, { find, title, description, canonical, structured })` stands in `packages/server/src/sites/items.ts`, called in `register.ts`. `left` is 200 with `noindex`; `gone` is 410; all else the site's own 404, the same bytes for every cause. `SiteLoader.load` gets `request?: { query, item }`; `query` holds only names of the part's list, where one entry may be the beginning `f_*`. TWS1's tests stay as they are.
- **Q56.116 Search engines.** The plain list and every shown unit are in the sitemap, in files of at most 50,000 addresses under an index. A filtered address is `noindex, follow` with the plain list as canonical. A unit is `Product` with `Offer`.
- **Q56.117 Parts** `stock` (`grid`, `rows`), `unit`, `stock_teaser` (3 to 12) in `packages/site/src/parts/`, also in the example sites. All work without a script; filters are a `GET` form; no `style` attribute.
- **Q56.118 The form on a unit's page** is TWS8's part. The page adds a hidden answer `item` (the slug); the route looks it up through the source and stores the unit's id as `reference`, for `left` too; an unknown slug stores none, the message is kept.
- **Q56.125 Asking for a viewing or a trial** (inventory 09.02, 21.06), when TSAL12 is in `main` and sales are on; whichever of the two tracks merges second connects it. The form on a unit's page then has a choice: a question, a viewing, a trial, with up to three wishes for day and time as text and dates. The follower of the entry, not the request, calls `askVisitInChange(c, { unitId, kind, wishes, buyer })` of part 52: a visit in the state `asked`, **which holds nothing and promises nothing**; staff confirm or decline it, and only then does the calendar know it. The page that thanks says "We have your wish and will answer you", never "booked"; we send no letter (Q45.807: a form cannot be used to write to strangers). Part 52 writes "confirmed" or "not possible", keeps name and address on the visit, and makes a customer record only when a person confirms. Protection is that of the form (Q56.118, TWS8): its door, the sum, `suspect` entries make no visit until a person lets them through; at most 3 visits asked for in 24 hours for one e-mail address and company, counted over the entries' `person_keys` in the same change (not `countDoor`: a repeated job would count twice); above that the entry is an enquiry without a visit; the visitor's answer is the same in every case. `askVisitInChange` is called in the change that sets the entry `done` (Q45.804), so a repeated job makes no second visit. When it refuses, by an answer or an error, the enquiry is kept without a visit: after an error the change runs again without the call. Without a bound record type the wish waits in the entry. Without part 52 the wish is a line in the enquiry. Tests: twice pressed, a suspect entry, a unit sold meanwhile (an enquiry without a visit), another tenant's unit.
- **Q56.119 Monthly cost** from `publicFinancing(db, { unitId, price, deposit, months, yearlyUsage })` with the setting's values, only while `financing.public` is on. `disclosure_unverified`, no plan or an error: no line. Never a figure without its texts.
- **Q56.120 Settings** (module `showroom`): `which`, `reserved`, `sort`, `facts` (4 per class), `text_field`, `monthly` (on, deposit in percent, months, yearly usage), `site` (the main one; default the oldest live site with an item page). A field that is not public is refused on saving (`field_not_public`) and skipped on reading. `showroomAddress` uses `site`; null without a page or when the unit does not show.
- **Q56.121 Procedures** of design 4.1 but campaigns, embeds, signs and designs, plus `showroom.pages.add { siteId, expectedRev }` (`customize`; always): the pure `withShowroom(doc)` adds a list page with `stock` and a form, and an item page, as a version that still needs the yes. `units.list` reads with the member's own store: reason, address, `titleHasIdentifier`. `choose` needs `update` of the unit. Optional member `showroom` of `BlockRuntime` (`packages/blocks/src/hooks.ts`).
- **Q56.122 Events and off.** `showroom.unit.shown`, `showroom.unit.left` `{ unitId }` in the change that writes the row, only when it turns. Without the key or with its stop key the parts draw nothing and item pages and pictures are 404, within 10 seconds.
- **Q56.123 The check `showroom-door`**: outside `packages/server/src/showroom/`, SQL naming `showroom_units` or an import of `showroomPolicy` fails, and so does code under `packages/server/src/sites/` or `apps/site` that names `rt_unit`. With fixtures.
- **Q56.124 Screens** P1, P2, 1, 2 in every state; the panel *Showroom* (place `unit`, order 45): shown or why not, address, the choice. Layer `templates/modules/showroom/` (rank 80) with the page *Showroom*. Screen 1 warns when a title holds the identifier.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KSHO1 speed at 100,000 units, 200 a second | p95 at most 300 ms; 0 errors | `node tools/kpi/showroom.mjs --only KSHO1 --gate` |
| KSHO2 5,000 histories, index late or dead | 0 units that may not be shown; 0 hidden fields | `… --only KSHO2 --gate` |
| KSHO3 speed, script, axe of both pages | at least 95; at most 15 kB; 0 | `… --only KSHO3 --gate` |
| KSHO14 cost to the app | 0 bytes more; at most 1.05 times | `… --only KSHO14 --gate` |
| K1, K2, K4 | pass | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the key is off. Sites without an item page stay the same byte for byte (tested).

## Independent review

S17, on **Fable at high effort** (permissions): `showroomPolicy`, the mapper, facets and counts, the pictures' route.

## Frozen clauses changed

`docs/contracts/permissions.md` 5.2, one paragraph: the showroom's index may give a total, counts and an order, as it is written only from what the public policy gave, alike for every visitor; units shown are read again; a count may be late by as long as a job is. Its line in `docs/DECISIONS.md`; reviewed in S17.

## Owns and shared files

Owns `packages/showroom/`, `packages/server/src/showroom/`, `packages/site/src/items.ts` and its three parts, `packages/server/src/sites/items.ts`, `templates/modules/showroom/`. `tools/kpi/showroom.mjs` (a file per KPI in `tools/kpi/showroom/`) and the suite `showroom` in `tools/accept/suites.json`: made by TSHO1 or TSHO13, whichever is first. Shared: the files of design section 11; in files of TWS1, TWS7, TWS8 and part 48 additions only.

## Browser time

At most 60 seconds: four files, one flow each.

## Out of scope

Campaigns, favourites, KSHO4 (TSHO2); signs (TSHO8); frames (TSHO9); views (TSHO10); orders (TSHO5).

## Decisions taken by default

- Without a price never shown.
- "Reserved" follows the state and the claims (Q56.104). Part 52's other uses (visit, rental, loan, job) are not told to visitors.
- Changed equipment has no event: the page reads it fresh, the search learns of it at night.
- `priceBefore`: a lawyer confirms it (12.TSHO-1).

## Screens

Boards: `autobuild/designs/vanyre/`; P1 and P2 are drawn by `@erp/site`.

| Screen | Procedures | Step | Test |
| --- | --- | --- | --- |
| P1 What is for sale | loader `stock` | S11 | `e2e/showroom-list.spec.ts` |
| P2 One unit | source `showroom.unit`, `/_s/form` | S12, S13 | `e2e/showroom-unit.spec.ts` |
| 1 Showroom, and the panel | `showroom.units.list`, `.choose`, `showroom.pages.add` | S15 | `e2e/showroom-admin.spec.ts` |
| 2 Settings: showroom | `showroom.settings.get`, `.set` | S15 | `e2e/showroom-settings.spec.ts` |

## Step outline

Order: S01, S02; S03; S04; S05; then side by side S06 with S07, S08, and S09 with S10; S11, S12, S13; S14, S15; S16; S17; S18. Server tests lie in `packages/server/test/showroom/`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSHO1S01 | The pure package | build | `pnpm test packages/showroom` | sonnet, medium | opus, high | Q56.101, Q56.111 |
| TSHO1S02 | Section and settings | build | Codes of `checkPack`, module settings, the key. `pnpm test packages/industry-packs` | sonnet, medium | opus, high | Q56.102, Q56.120 |
| TSHO1S03 | Tables | build | 5600 to 5602, factories, restore kinds. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q56.105 |
| TSHO1S04 | Policy and mapper | build | Every field, state and class in K2; the clause. `policy.test.ts` | opus, high | opus, high | Q56.103, Q56.104 |
| TSHO1S05 | The index's jobs | build | Three jobs, rule, events; kills, two at once. `index.test.ts` | opus, high | opus, high | Q56.106, Q56.107, Q56.122 |
| TSHO1S06 | The list | build | Search, facets, counts, advice, memory. `list.test.ts` | opus, high | opus, high | Q56.108, Q56.109 |
| TSHO1S07 | One unit | build | States, content, sheet, price before, monthly cost, address. `unit.test.ts` | opus, high | opus, high | Q56.110, Q56.111, Q56.112, Q56.119, Q56.120 |
| TSHO1S08 | Pictures | build | Job and route. `pictures.test.ts` | opus, high | opus, high | Q56.113 |
| TSHO1S09 | A page with a source, `@erp/site` | build | Schema twice, check, head, structured data. `pnpm test packages/site` | opus, high | opus, high | Q56.114, Q56.116 |
| TSHO1S10 | Sources on the server | build | Registry, query, 410, sitemap. `items.test.ts` | opus, high | opus, high | Q56.115, Q56.116, Q56.122 |
| TSHO1S11 | Screen P1: list and teaser | build | Two parts, their loaders. Browser file, `test:a11y` | opus, high | opus, high | Q56.117, Q56.124 |
| TSHO1S12 | Screen P2: a unit | build | The part, left and gone. Browser file, `test:a11y` | opus, high | opus, high | Q56.117, Q56.124 |
| TSHO1S13 | The form, adding the pages | build | Hidden answer, `withShowroom`. `form.test.ts` | opus, high | opus, high | Q56.118, Q56.121, Q56.125 |
| TSHO1S14 | Procedures and layer | build | Contract file, `can`, hook member, layer. `procedures.test.ts` | opus, high | opus, high | Q56.121, Q56.124 |
| TSHO1S15 | Screens 1 and 2, the panel | build | Block, panel, settings page, every state. Two browser files, `test:a11y` | opus, high | opus, high | Q56.120, Q56.124 |
| TSHO1S16 | Attack, failure and load | test | Case 12 of design section 5, the check. All commands of the KPI table | opus, high | opus, high | Q56.123, all |
| TSHO1S17 | Independent review | review | Findings repaired with a case each. `node tools/checks/findings.mjs --closed TSHO1S17` | opus, high | **fable, high** | all |
| TSHO1S18 | Acceptance and documents | accept | `pnpm verify`; `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,showroom --strict`; `docs/HOWTO.md` ("Add a page with a source"), `docs/RUNBOOK.md` (a unit does not show), `docs/THREAT_MODEL.md`, `docs/ARCHITECTURE.md` | sonnet, medium | sonnet, medium | all |
