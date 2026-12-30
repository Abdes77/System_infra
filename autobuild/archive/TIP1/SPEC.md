# Spec of track TIP1: the industry pack

Part 48, industry packs and the unit record (`docs/REQUIREMENTS.md` section 24). Design: `docs/design/part-48.md`; **read sections 2.2, 4.1, 4.3 ("neutral-words") and 10.4 of it.** Pure data and pure functions; everything of this part stands on it.

Step ids are `TIP1S01` and so on. Migrations: none. Branch `claude/final-build-tip1`.
Needs: nothing; it can start now. **This page holds all that is needed; the design is only for the reasons.** **TIP8 waits for steps 1 and 2 only**, so they come first and are pushed at once.

## Where the track starts

- There is no such package. The model is `packages/country-packs`: JSON under `packs/`, a pure validator with stable codes (`src/validate.ts`), a registry that checks once and freezes (`src/registry.ts`), broken fixtures.
- A new package needs its lines in `tools/checks/layout.mjs`, `.dependency-cruiser.cjs` and the workspace.
- `tools/checks/no-crm-code.mjs` is the model of a check on words (`tokens`, `sourceFiles`, `finish` of `lib.mjs`); a check needs an entry in `tools/checks/index.json` and a failing fixture.
- Slips that exist today and must go into the allow file: `packages/ai-evals/src/calibration/probes.ts`, `packages/ai-evals/src/testing/demo.ts`, `packages/knowledge/src/rank.ts`, `packages/server/src/adapters/pdf.ts` ("trailer"); the folder `packages/site/src/examples/` is exempt as a whole. The step searches again.

## Rules that hold for every step

- Tenant data only through `getTenantDb`, writes only through `commitChange`, records only through the record store; new tenant tables begin with `tenant_id`, are protected, and have their line in `packages/db/src/tenant-tables.ts`, a row factory in `packages/db/test/tenant-rows.ts` and a case in K1; every job has its K1 case.
- **Neutral words** in code, data, keys and procedure names; an industry's word only in `packages/industry-packs/packs/` and `fixtures/` (check `neutral-words`, TIP1). Nothing in `templates/crm`.
- New feature keys start off and are in no plan. Every procedure and block names one, has its row in K2 and, when part 46 is merged, its class of design 4.4 in the assistant's list. Staff-only code only in the four staff packages.
- Money in minor units with a currency; no tax rate is typed or guessed; times in UTC, a calendar day in the legal entity's zone.
- An event never holds an amount, a name or an identifier. Ids from `newId()`.
- Before writing a piece that is not of this product, look for an installed package, then npm, then GitHub, under MIT, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL; nothing from the projects `docs/SPEC.md` section 4 names nor from n8n; say in the step report what was searched. A copied file gets its row in `THIRD_PARTY.md`.
- The owner's two documents are not in the repository. If you meet a PDF, do not copy, quote or add it; `docs/research/dealership/` is the only source.
- Gates: `autobuild/COORDINATION.md` section 7. Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the builder of each step runs one full `pnpm verify` to its end and writes the line `Verify: exit 0` into the report, which the gate reads, and the acceptance step and the closing run it on the final tree; `pg_ctlcluster 16 main start` before a database command. Fix the code, never weaken a test.

## Requirements

- **Q48.101 Types and package.** `packages/industry-packs` (`@erp/industry-packs`), pure: no Node built-in, no I/O, no clock; it may import `zod` and, for one section, `@erp/posts`. `IndustryPack`, `PackIssue`, `WordForms`, `Words`, `Section`, `PackRefs` exactly as design 4.1 and 10.4. Later changes of a type only add. `MODULE_KEYS` is the list in the appendix, `PURPOSES` that of suppliers, `CHECK_NAMES` `iso3779` and `iso10087` (names only; the arithmetic is TIP9's).
- **Q48.102 Words.** `defineWord`, `wordsFor(pack, language)`: total, every word has `one`, `many`, `a`, `the`, `theMany` and each with `Cap` (upper-casing with the language's own rule); a form has at most 40 characters; falls back form by form to the neutral word of that language, then to English. The ten words of design 10.4 with neutral defaults in English and Swedish. `resolveWords(text, words)` replaces `$t(words:<word>.<form>)` once and never looks at what it put in; `wordsIn(text)` lists them.
- **Q48.103 Sections.** `defineSection(key, module, schema, neutral)`; one file and one line each; a schema is made with `PackRefs`, so a class or field that does not exist is refused; the neutral value passes its own schema (tested for every section). The helpers `startingAmount`, `startingPercent`, `outsideLink` with the rules of design D11 (written in the appendix); a text that looks like an address anywhere else in a section is `address_not_allowed`; a shared test walks every schema for amounts and rates outside the helpers. First sections: `suppliers` (purpose to list of supplier keys; purposes are a list with one line each) and, when `@erp/posts` is in main, `postKinds` through `checkPostKind`.
- **Q48.104 The check of a pack.** `checkPack(input, before?, refs?)` as in the appendix: without `refs` nothing about roles and types is judged, and a module of `MODULE_KEYS` is never an issue; with `refs` (invented ones in the tests) `unknown_role`, `unknown_type`, `not_extensible`. It answers every issue with path and code, all codes of design 4.1, sorted; throws for no input, a proxy or a cycle included; the comparison with the version before (`removed_field`, `removed_class`, `removed_identifier`, `type_changed`, `key_changed`).
- **Q48.105 Patterns.** The small grammar of design 4.1 with its own matcher, linear in the length of the value; never `new RegExp` on text of a pack.
- **Q48.106 Objects of a pack.** `packObjects(pack, modules)` gives the `field` objects of the layer: same input, same output; ids from the pack; `showWhen` from the classes when the type names its field for the class; not one member the pack did not give. `publicUnitFields(pack, classKey)`.
- **Q48.107 Registry.** `PACKS`, `createPackRegistry(packs)`: keys and prefixes used once, frozen answers, everything refused at once with all issues.
- **Q48.108 Three packs.** `vehicles`, `boats`, `services`, English and Swedish, **with the ten words of this part, modules from `MODULE_KEYS`, no role set, and no section but `suppliers`**: modules that do not exist yet bring their words, sections, role sets and lines later. `services` has `unit: null` and proves itself with that. All written by us: no text, name or list taken from a product. Facts (the form of an identification number, its check digit) with source and day in `docs/research/dealership/pack-facts.md`; what could not be read is marked `confirmed: false`.
- **Q48.109 What a pack can never do.** 40 packs that try (a formula, a condition, an address outside `outsideLink`, an address with an identifier in it, `http`, a tax rate as a starting value, a feature key, a right, a rate, a price, a section `market`, `$t(` inside a word) are refused.
- **Q48.110 Neutral words.** `tools/checks/neutral-words.mjs` with its list and its allow file, as design 4.3; failing fixtures for an identifier, a string, a catalog text, a template, a table name; each word also with `s` and `es`; "carrier", "card", "scar" and "template" pass; the file of icon names in `@erp/ui` is not read; an allow entry that matches nothing fails.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIP1: broken packs accepted; good ones refused | 0 of 200; 0 of 3 | `node tools/kpi/industry.mjs --only KIP1 --gate` |
| KIP2: industry words outside packs | 0 | `node tools/checks/neutral-words.mjs` |

## What changes for people using the app

Nothing. The package is used by nobody yet.

## Frozen clauses changed

None.

## Owns, and shared files

`packages/industry-packs/**`, `tools/checks/neutral-words*`, `tools/kpi/industry.mjs`. Other parts add one file in `src/words/` or `src/sections/` and one line in its `index.ts`.

## Out of scope

Layers and pins (TIP8), putting words into the app (TIP11), the editor (TIP13), sections of other parts.

## Decisions taken by default

- Swedish words are written by us and read once by a Swedish speaker (`docs/HUMAN_TODO.md` 12.TIP-3); nothing waits for it.
- A pack holds at most 1 MB.
- The forms are the same five in every language; a language that needs more gets them as an addition.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. Every review is done by an agent that did not see the work. A review on Fable is done before the merge; when the account's Fable usage is above the limit of that section, it is done on Opus and written to `autobuild/FABLE_OWED.md`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIP1S01 | Types, package, exports | design | `src/types.ts`, layout and dependency rules; `pnpm typecheck` | Opus, high | Opus, high | 101 |
| TIP1S02 | Words | build | registry, forms, `resolveWords`; property test: every word, every form, three languages | Opus, high | Opus, high | 102 |
| TIP1S03 | Sections and purposes | build | registry, `suppliers`; a section that does not fit is refused | Opus, high | Opus, high | 103 |
| TIP1S04 | Patterns and check digits by name | build | matcher; 10,000 random patterns end in bounded time | Opus, high | Opus, high | 105 |
| TIP1S05 | The check of a pack, alone | build | every code with a case | Opus, high | Opus, high | 104 |
| TIP1S06 | The check against the version before | build | retire, never remove | Sonnet, medium | Opus, high | 104 |
| TIP1S07 | Objects of a pack | build | `packObjects`, `publicUnitFields`; the result opens with `parseConfigDoc` | Opus, high | Opus, high | 106 |
| TIP1S08 | Registry | build | three stages as in the country packs | Sonnet, medium | Opus, high | 107 |
| TIP1S09 | Pack for vehicles | build | JSON, facts with sources | Sonnet, medium | Opus, high | 108 |
| TIP1S10 | Packs for boats and services | build | JSON, facts with sources | Sonnet, medium | Opus, high | 108 |
| TIP1S11 | Attempts to do more | test | 40 packs refused | Sonnet, medium | Opus, high | 109 |
| TIP1S12 | The check neutral-words | build | check, list, allow file, fixtures; `pnpm check:selftest` | Sonnet, medium | Opus, high | 110 |
| TIP1S13 | Measuring | test | `tools/kpi/industry.mjs`, KIP1, KIP2 | Sonnet, medium | Opus, high | 104 110 |
| TIP1S14 | Integration, acceptance and documents | accept | `pnpm verify`, `pnpm test:e2e`, KPIs on the tree of the track (`main` is merged once, at the closing: `autobuild/CHAIN.md`, step 6 b), `docs/ARCHITECTURE.md`, `docs/HOWTO.md` "Add a pack", "Add a word", "Add a section to the pack", decisions | Sonnet, medium | Opus, high | all |

## Appendix: the format, as it is built

The text of the design at the time of this spec; where the two differ, this page and then `docs/design/part-48.md` in `main` are to be read together and the difference is put into the step report.

```jsonc
{ "format": 1,
  "key": "vehicles",                    // ^[a-z][a-z0-9_]{0,29}$, permanent
  "prefix": "veh",                      // 2 to 5 letters, one per pack, permanent; every key of a class and field starts with it
  "name": { "en": "Vehicles", "sv": "Fordon" },
  "description": { "en": "…", "sv": "…" },
  "words": { "unit": { "en": { "one": "car", "many": "cars", "a": "a car", "the": "the car", "theMany": "the cars" },
                       "sv": { "one": "bil", "many": "bilar", "a": "en bil", "the": "bilen", "theMany": "bilarna" } } },
  "ai": { "about": { "en": "…" },       // at most 600 characters: what companies of this industry do
          "avoid": { "en": ["…"] } },   // at most 20 terms the AI does not use
  "playbook": "car-dealer",              // `^[a-z][a-z0-9-]{0,39}$` or null: the trade whose playbook (knowledge, TKNW2) fits; proposed, see below
  "modules": ["unit", "buying", "listings", "sales", "work"],
  "roleSets": [ { "key": "seller", "name": { … }, "roles": ["crm.sales", "unit.unit_stock"] } ],
  "unit": {                             // null: this industry has no units
    "identifiers": [ { "key": "veh_chassis", "name": { … }, "pattern": "^[A-HJ-NPR-Z0-9]{17}$", "scan": true } ],
    "classes": [ { "key": "veh_car", "name": { … }, "namePlural": { … }, "icon": "car", "measure": "distance", "measureUnit": "km",
                   "identifiers": ["veh_chassis"], "main": "veh_chassis", "fields": ["veh_fuel", "veh_gearbox"],
                   "required": ["veh_fuel"], "publicFields": ["maker", "model", "veh_fuel"], "storable": false } ],
    "states": { "words": { "in_preparation": { "en": "In the workshop", "sv": "I verkstaden" } }, "hidden": [], "forbidden": [["received", "for_sale"]] },
    "equipment": [ { "key": "veh_towbar", "name": { … }, "group": "outside", "important": true } ] },
  "fields": [ { "id": "<uuid>", "on": "unit", "key": "veh_fuel", "type": "choice", "name": { … }, "order": 210, "group": "engine",
                "options": [ { "id": "petrol", "label": { … } } ], "unitOf": null, "indexed": true, "retired": false } ],
  "sections": { "suppliers": { "register": ["…"] }, "buying": { … } } }
```

**`checkPack(input, before?, refs?)`.** Without `refs` it judges what the package knows by itself: form, words, sections, module keys, icons, the version before. With `refs` (`{ modules: { key, types, extensible, roles }[] }`, read from the files by `pnpm check` and from `layer_versions` by the editor and at publishing) also roles of role sets and the types under `on` (`unknown_role`, `unknown_type`, `not_extensible`). A module that is in the list of keys but in no `refs` is no issue: its roles and types are not judged yet.

**What it refuses** (each with a path and a code): a member that is not in the schema (`unknown_member`); a word, section, module key or icon nobody defined (`unknown_word`, `unknown_section`, `unknown_module`, `unknown_icon`); a missing English or Swedish form; a key without the prefix; a class, field, identifier or equipment key named and not defined; the same key or id twice; a word's form longer than 40 characters; a field type outside `text`, `longText`, `number`, `money`, `date`, `boolean`, `choice`, `multiChoice`, `url` (no reference, no user: a pack knows no data); an `on` whose type is not `extensible` (with `refs`); hiding `expected`, `received`, `sold` or `archived` (a hidden state cannot be moved to: `moveUnitState` answers `not_allowed`); a pattern longer than 100 characters or one that is not of the small grammar below; more than 1 MB, 200 classes, 400 fields, 60 fields per class, 2,000 equipment lines; and against the version before (nothing a pack ever published is taken away) `removed_field`, `removed_class`, `removed_identifier`, `type_changed`, `key_changed`.

- **Patterns** are matched against the normalised value by a function of our own: character classes, literal characters and `{n}`, `{n,m}`; no groups, no `|`, no `*` or `+`. So a pattern can never make the server hang, and is never handed to `RegExp` unparsed (`CLAUDE.md`: filters are data, never code). For the vehicle identification number and the boat's hull number a check digit has a name (`"check": "iso3779"` and `"check": "iso10087"`); the names are a list in `@erp/industry-packs`, the arithmetic is `@erp/units`' alone.
- **`packObjects(pack, modules)`** gives one `field` object per field: `typeId` from the manifest of the module, `showWhen` made by our code from the classes that list the field, when the type has a field for the class of its own (`extensible` names it, 10.3), else none, `required` never (a required field is judged by the unit's own check at the move to `ready` and `for_sale`, so that an import with gaps is possible), `indexed` as given but at most 10 per type.
- **`playbook`** joins the pack to the industry playbooks of the knowledge base (TKNW2, in `main`): they hold what a trade's customers ask and are kept per trade in `platform.knowledge_playbooks`; a pack holds words, fields and modules. Nothing is copied from one to the other. The plan of a change of industry (12.1, screen 9) proposes this trade for the inbox setting `playbook.trade` when that is empty and never changes one that is set; `industryPrompt` gives words and what the company does, the playbook the answers.
- **The size of a screen** does not follow the size of a pack: a unit shows the fields of its class.
- The version of the pack is the version of its layer. `packs/<key>.json` are the files of the repository; `fixtures/` holds broken packs for the checks.

**The three packs** (TIP1; TIP4 proves them in a workspace). TIP1 writes them with the ten words of this part, the module keys of the list, no role set and no section but `suppliers`. **Each later module's spec has as its own work "its words, its section, its role sets and its lines in the three packs"**; the table shows what they hold then:

| Pack | For | Has | Proves |
| --- | --- | --- | --- |
| `vehicles` | a dealer with a workshop | classes car, van, motorcycle, camper; distance; chassis and registration number; register and risk purposes | the whole road |
| `boats` | a boat yard and dealer | motor boat, sailing boat, outboard engine, trailer; hours or none; hull number and engine number; storable | another measure, two identifiers of equal weight, "the boat" in Swedish, storage |
| `services` | a cleaning or installation company | `unit: null`; visit, customer's site, team; modules `work`, `billing` and `figures` | nothing about units appears anywhere |

**Icons** (`ICON_NAMES` in `src/icons.ts`, this package imports nothing of `@erp/ui`): `car`, `van`, `motorcycle`, `camper`, `boat`, `sailboat`, `engine`, `trailer`, `machine`, `bicycle`, `box`, `building`, `tool`, `key`, `tag`, `circle`; TIP12 has a test that `@erp/ui` draws each. The file is exempt from `neutral-words`. **`PackRefs`** = `{ classes: string[]; fields: { key: string; on: string; type: string }[]; identifiers: string[]; languages: string[] }`, made from the pack itself.

**This binds a module's section too, with two things a section may hold, each only through a helper of the package**, so that `checkPack` and a reader of a schema see them:

- **Starting values** (`startingAmount`, `startingPercent`): a cost per unit and day, a yearly rate and fees in a template of a financing plan. They are proposals, never figures in force. An amount has a currency and is offered only to a legal entity with that currency. The module shows it in its settings as "Starting value for your industry", and **it counts only after a person with the right for that setting has accepted or changed it**; from then on it is the company's own, and a later version of the pack changes nothing of it. Until then the module works as without a value: no plan is offered to a customer, no holding cost is in a figure or an advice. A tax rate is never a starting value. **A closed list of names is no condition**: a section may say which field of a set is compared with which of a unit and by one of four fixed words (part 55's `fits`), or name classes and fields of its pack; what our code does with it is written in our code.
- **Links a person opens** (`outsideLink`): name, an `https` address and at most `{maker}`, `{model}`, `{variant}` and `{year}` in its path or query, never in the host, each put in encoded. The browser opens it in a new tab when a person presses it, without a referrer; the screen shows the host. **The platform's servers never call it**, never check it and never preview it. No identifier, price, customer or company goes into it.

`checkPack` refuses anywhere else in a section a text that looks like an address (`address_not_allowed`), and in the schema's own test a number whose name says rate, price, amount, fee or cost outside the helpers. An address the platform calls stands in the code of a supplier's adapter, never in a pack.

**Module keys with their ranks** (`MODULE_KEYS`): `unit` 10, `buying` 20, `preparation` 30, `pictures` 35, `listings` 38, `work` 40, `billing` 45, `agreements` 48, `sales` 50, `sale_money` 55, `rental` 60, `storage` 70, `showroom` 80, `campaigns` 85, `market` 87 (by consent only, refused in a pack: `module_needs_consent`), `figures` 90, `suppliers` 95. A new module is one line. **Purposes** (`PURPOSES`): `register`, `data`, `risk`, `trade_system`, `technical_data`, `market_value`, `lender`, `cover`, `maker`.

**The ten words and their neutral forms** (`one`, `many`, `a`, `the`, `theMany`):

| Word | English | Swedish |
| --- | --- | --- |
| `unit` | unit, units, a unit, the unit, the units | enhet, enheter, en enhet, enheten, enheterna |
| `seller` | seller, sellers, a seller, the seller, the sellers | säljare, säljare, en säljare, säljaren, säljarna |
| `buyer` | buyer, buyers, a buyer, the buyer, the buyers | köpare, köpare, en köpare, köparen, köparna |
| `owner` | owner, owners, an owner, the owner, the owners | ägare, ägare, en ägare, ägaren, ägarna |
| `branch` | branch, branches, a branch, the branch, the branches | filial, filialer, en filial, filialen, filialerna |
| `identifier` | serial number, serial numbers, a serial number, the serial number, the serial numbers | serienummer, serienummer, ett serienummer, serienumret, serienumren |
| `intake` | intake, intakes, an intake, the intake, the intakes | inleverans, inleveranser, en inleverans, inleveransen, inleveranserna |
| `usage` | usage, usages, a usage, the usage, the usages | användning, användningar, en användning, användningen, användningarna |
| `price` | price, prices, a price, the price, the prices | pris, priser, ett pris, priset, priserna |
| `equipment` | equipment, equipment, a piece of equipment, the equipment, the equipment | utrustning, utrustningar, en utrustning, utrustningen, utrustningarna |

**Functions**

```ts
defineWord(key: string, neutral: { en: WordForms; sv: WordForms }): void      // src/words/<module>.ts, one line in src/words/index.ts
defineSection<T>(key: string, module: string, schema: (refs: PackRefs) => z.ZodType<T>, neutral: T): Section<T> // src/sections/<key>.ts, one line in src/sections/index.ts
MODULE_KEYS: readonly string[];                                              // the list with ranks in 10.3
checkPack(input: unknown, before?: IndustryPack, refs?: { modules: ModuleRef[] }): PackIssue[];   // [] is good
packObjects(pack: IndustryPack, modules: ModuleRef[]): ConfigObject[];       // ModuleRef = { key, types, extensible, roles }
wordsFor(pack: IndustryPack | null, language: string): Words;                 // total: every word has every form
publicUnitFields(pack, classKey): string[];
startingAmount(): ZodType<{ amount; currency }[]>;  startingPercent(): ZodType<string>;  outsideLink(): ZodType<{ name; url }>;    // D11, for schemas of sections
// server, packages/server/src/industry/index.ts
activePack(ctx): Promise<IndustryPack | null>;  packSection(ctx, key, of?: { classKey }): Promise<T>;  packSections(ctx, key): Promise<{ pack: string; value: T }[]>;  // D13; the neutral value without a pack or section
wordsOf(ctx, language): Promise<Words>;         industryPrompt(ctx): Promise<string>;  // the paragraph every AI task that writes gets
```

Of these the ones under "server" are TIP11's and TIP4's.

**`neutral-words`** (the check of rule 1 of the owner's plan; TIP1). `tools/checks/neutral-words.mjs`, run by `pnpm check`. The list is `tools/checks/neutral-words.json`: car, cars, vehicle, vehicles, automobile, boat, boats, vessel, yacht, motorcycle, moped, bike, truck, lorry, caravan, camper, trailer, tractor, excavator, tyre, tire, wheelset, chassis, vin, hull, keel, mast, sail, outboard, marina, berth, fuel, gearbox, towbar, plate, odometer, mileage, garage, workshop, dealership, dealer, showroom floor, number plate, license plate, licence plate, registration plate, test drive, trade-in car, fleet car, engine hours, and their Swedish forms (bil, bilar, fordon, båt, båtar, däck, verkstad, bilhandlare, registreringsnummer, provkörning).
Where it looks: identifiers (cut at capitals and underscores), strings and file names in `packages/*/src` and `apps/*/src`; keys and texts of the catalogs; `templates/**`; names of tables, columns and constraints in `packages/db/migrations`; feature keys; block types. Whole words, each also with `s` and `es`, so "tyres" is found and "carrier", "card" and "template" pass. The files of icon names in `@erp/ui` and `packages/industry-packs/src/icons.ts` (`ICON_NAMES`, what a class may name) are not read: an icon may be called `car`. Comments, tests, `docs/` and `autobuild/` are not read.
What is exempt: `packages/industry-packs/packs/` and `fixtures/`; `packages/site/src/examples/` (invented companies for the website engine); `packages/country-packs/packs/` (a chart of accounts has an account "Vehicles"). For what is there today and is no slip (examples in `packages/ai-evals`, a word list in `packages/knowledge/src/rank.ts`, "trailer" of a PDF in `packages/server/src/adapters/pdf.ts`), `neutral-words-allow.json` with file, word and reason; the check fails for an entry that no longer matches. A new part that needs a word for its own use adds it to the *list*, not to the exceptions.
