# Spec of track TF14: languages and a translation editor

Work group F14 of `docs/plan/ROADMAP.md`, one of the groups of `docs/plan/BUILD_ORDER.md` that
wait for a trigger; in this build it is part 34. The design is `docs/design/part-34.md`; it
holds the full shapes (the SQL, the types, the procedure tables) and this spec points at its
sections. Step ids are `TF14S01` and so on. Migrations use the numbers `3400` to `3499`; there
is no online step. Words: a *tag* names a language (`sv`, `sv-SE`); *built-in text* is text the
platform wrote; a *label* is configured text, stored as a *language map* (tag to text); a
*catalogue* holds all built-in text of one language; a *source* is one English catalogue file
with an id; the *format locale* is the tag that decides how numbers and dates are written.

## Where the track starts

Every ordered part (1 to 21) is merged, and so is track T00 (`pnpm contract:record`,
`node tools/checks/frozen.mjs --reviewed`, `pnpm kpi:k<n> --gate`,
`pnpm accept:run --only <suites> --strict`, the findings check, the GitHub job `e2e`). The
design was written on 7 December 2026 against the MVP and the design of part 4. What was true
then, and what to read again before planning:

- `packages/i18n`: `initI18n` loads `/locales/<lang>.json` at run time (`src/init.ts`);
  catalogues `locales/en.json` (eight namespaces, 935 texts then) and the generated
  right-to-left test language `ar-XB`; `text(label, lang)` and `dirOf` in `src/text.ts`; a
  development-only `LanguageSwitch`. Both apps start with `initI18n({ lang: 'en' })` and never
  change language in production.
- Screens format with `i18n.language` as the locale, in about 25 places
  (`packages/blocks/src/fields/format.ts`, the blocks, `apps/*/src/views`), and read labels
  with `text(label, i18n.language)` in about 60.
- `packages/server/src/emails/text.ts`: `emailText(key, lang = 'en', values)` over its own
  `locales/en.json`; `emails/layout.tsx` gets `dir="ltr"` from every template.
  `packages/server/src/auth/router.ts` passes allowed requests to the sign-in library;
  `auth/instance.ts` sends the code and the invitation in English.
- `packages/server` may not import `@erp/i18n` (`.dependency-cruiser.cjs`).
- `packages/builder/src/forms/LocalizedTextEditor.tsx` edits a language map and takes the
  languages it offers from a `languages` lookup that nobody fills (`['en']`).
- `docs/contracts/configuration.md` §2.1: a label is a language map and `en` is always present.
- Staff procedures carry a permission of `STAFF_PERMISSIONS`
  (`packages/api-contract-admin/src/roles.ts`) and write `platform.staff_audit`.

Before planning, list what the other parts added, because the design could not see it:

1. Every English catalogue: `git ls-files '*locales/en.json'`. Each is a source (Q34.9).
2. Every sender of text to a person: `grep -rn "emailText(\|sendEmail(" packages` and the
   notification and PDF code of parts 7 and 10 (Q34.12).
3. Every hand-made format: write the check of Q34.21 first and count its findings; the
   sweep of screen code is deferred with the screens (owner, 9 December 2026).
4. `OBJECT_KINDS` in `packages/config/src/contract.ts` (Q34.22), the model adapter's interface
   (Q34.15), how staff permissions are stored after part 12 (Q34.4), whether
   `apps/admin` still has hand-written routes after part 19 (Q34.24), and the gate in front of
   `tenantConfig.*` (Q34.16).

Where the design names a vendor detail from memory (the model adapter's limits, `Intl` week
information), the step's builder checks the vendor's documentation if it can be reached;
otherwise the stand-in stays and the line goes to `docs/HUMAN_TODO.md`.

## Requirements

Core (`@erp/i18n`)

- **Q34.1 Tags, chains and the choice of language.** `packages/i18n/src/tags.ts`
  (`canonicalTag`, `baseOf`, `dirOf` with script parts, `languageName`, `pluralCategories`),
  `text(label, langs)` taking a tag or a chain (then `en`, then the first value; one tag `x`
  means `[x, baseOf(x)]`), and `resolve.ts` with `LocaleFacts`, `DeviceFacts`,
  `ResolvedLocale`, `resolveLocale` and `DEFAULT_LOCALE_FACTS` exactly as design 4.1. The
  language is: the saved choice if offered; else the device's choice if offered; else the first
  browser language offered exactly or by base; else the tenant's default. The chain is the
  language, its base, the default, its base, `en`, without repeats. `package.json` exports
  `./core` (pure, no React) and `./catalogs` (`UI_CATALOGS`); `src/index.ts` never imports
  `catalogs.ts`. `.dependency-cruiser.cjs` lets `packages/server` and `packages/server-admin`
  import exactly these two subpaths, and `docs/ARCHITECTURE.md` §2 says so. `directionOf` of
  `packages/ui` calls `dirOf`.
- **Q34.2 One formatter.** `createFormats({ locale, timeZone?, digits? })` returns the
  `Formats` of design 4.1 and never throws (a refused tag falls back to `en`). `date(day)`
  never shifts a calendar day; `dateTime` and `time` use `timeZone` when given; `digits: 'latn'`
  gives Western digits in every locale. `currencyDigits` and `normalizeDigits` exist. For
  locale `en` and no time zone, `number`, `money`, `date` and `dateTime` return exactly what
  `formatNumber`, `formatMoney`, `formatDate` and `formatDateTime` of
  `packages/blocks/src/fields/format.ts` returned before the track (a test compares 200
  values).
- **Q34.3 Catalogue rules.** `packages/i18n/src/catalog.ts` and `csv.ts` as design 4.1:
  `flatten`, `unflatten`, `mergeCatalogs`, `pluralGroups`, `placeholdersOf`,
  `checkTranslation` with its six codes, the rule for a known key, `TRANSLATION_MAX` 2000,
  `toCsv`, `fromCsv`. `packages/i18n/test/catalog.test.ts` holds at least 60 bad translations
  (a dropped placeholder, an invented one, an added mark, a changed `$t(…)`, an empty and an
  overlong text), each refused with its code, and 60 good ones accepted (KT).

Data

- **Q34.4 Platform tables and functions.** `packages/db/migrations/platform/3400_languages.sql`
  creates `platform.languages`, `platform.translations` and `platform.language_versions` with
  the columns, checks and grants of design 3.1 (`erp_admin` can only `SELECT` and `INSERT` on
  `language_versions`; `erp_client` has nothing on the three), the functions
  `platform_api.languages_published()` and `platform_api.language_catalog(p_tag, p_source)`
  (definer rights, fixed search path, published data only), and the staff permissions
  `translations.read` and `translations.write` for the role `owner`, the first for `support`.
  `client-role.extras.json` gains the two `EXECUTE` lines; `platformApi()` gains the two
  wrappers; `packages/db/src/schema/platform.ts` describes the tables; the isolation registry
  has the two functions. `pnpm db:migrate`, `pnpm check:migrations` and `pnpm test packages/db`
  pass.
- **Q34.5 Tenant tables.** `packages/db/migrations/tenant/3401_language_settings.sql` creates
  `tenant.language_settings` and `tenant.user_languages` as design 3.2: primary keys start
  with `tenant_id`, both protected with `tenant_fn.protect` in the migration, no foreign key.
  Each has its Drizzle description, its row factory in `packages/db/test/tenant-rows.ts` and
  its place in every list of tenant tables that exists then (export, deletion, erasure of one
  person). No existing row of any table is changed.

Server

- **Q34.6 Feature keys and effective settings.** `FEATURES` gains `languages.multi` and
  `languages.editor`; no plan has them. `packages/server/src/languages/settings.ts`:
  `effectiveLanguageSettings(tenantId)` gives the defaults (`en`, `['en']`, null, `locale`,
  null) for a tenant without `languages.multi` or without a row, else the row; kept at most
  60 s per tenant; a write drops it in the same process. `localeFacts(tenantId, userId?)`
  builds `LocaleFacts`; `builtIn` lists the published platform languages that are an offered
  tag or the base of one, each with `version` and `machine`.
- **Q34.7 Tenant procedures.** `languages.setMine`, `languages.settingsGet` and
  `languages.settingsSet` with the features, grants, inputs, outputs, checks and error codes
  of design 4.3. Writes go through `commitChange` (actions `languages.user.set`,
  `languages.settings.set`; events `languages.user.changed`, `languages.settings.changed`).
  `setMine` writes the row of `ctx.user.id` and answers `FORBIDDEN` in a support session.
- **Q34.8 Facts reach the page.** `me.get` has the optional `locale` (with `mine`) for a
  tenant with `languages.multi`; `branding.get` has the optional `locale` (without `mine`) for
  such a tenant with a settings row. `GET /api/languages` (stage `host`) answers the facts of
  the host's tenant, or on `app.<domain>` the default `en` with `en` and every published
  platform language offered. `packages/server-admin` serves `GET /api/languages` and the route
  of Q34.9 for the admin app, before its session gate. `pnpm check:contract` passes without a
  change to the check.
- **Q34.9 Built-in text is served merged and versioned.** `CATALOG_SOURCES`
  (`packages/server/src/languages/sources.ts`) names every English catalogue of the repository
  with its shipped translations; a test fails when `git ls-files '*locales/en.json'` lists a
  file that is no source. `GET /api/locales/<tag>.json` answers the shipped `ui` catalogue of
  the tag with the published snapshot laid over it; `404` for a tag that is not published or
  not of the form of design 3.1. With `?v=<current version>` the answer is cacheable for a
  year and immutable; otherwise for 60 s. The version is
  `<revision>.<8 hex characters of the shipped file's SHA-256, or 0>`.
- **Q34.10 Emails in the recipient's language.** `recipientLocale({ tenantId?, userId?, hint? })`
  applies the rule of Q34.1 with the recipient's row and the tenant's settings and gives
  `{ language, languages, dir, formats }`. `emailText(key, langs, values)` has no default
  language: per tag of the chain it takes the published text, then the shipped one, then
  English. The layout's `dir` and `lang` come from the language. A test renders the sign-in
  code and the invitation for an `ar` recipient (`dir="rtl"`, Arabic text, the code intact)
  and for a tenant whose default is a language with only three published texts (those three
  translated, the rest English).
- **Q34.11 The sign-in code follows the page.** `routerOver`
  (`packages/server/src/auth/router.ts`) runs the library inside `languageScope` with the tag
  of the header `x-erp-language`, else the first tag of `accept-language`, kept only when
  `canonicalTag` accepts it. The code email uses it as the hint. `AUTH_ALLOWED`, the routes,
  the rate limits and the recipient do not change; no user is looked up by address. The
  client's sign-in posts send the header. The staff instance sends English.
- **Q34.12 Other text for a person.** Every sender found by item 2 of "Where the track starts"
  takes its language and its formats from `recipientLocale`; a PDF made on the server does so
  if its renderer takes a language. The step's report lists each sender and what was done.

Staff

- **Q34.13 Languages are added and published from the admin app.** Procedures `languages.list`,
  `add`, `publish`, `unpublish`, `rollback`, `setMachineLabel` and `versions` of design 4.5,
  with the permissions named there. `publish` writes an unchangeable snapshot with the next
  revision and leaves out, and reports, every row that fails `checkTranslation` against
  today's English. No release, deploy or restart is involved: a test adds a language, saves
  texts, publishes, and reads them through `GET /api/locales/<tag>.json` in the same process
  after the 60 s cache is cleared. Every write leaves a `platform.staff_audit` row without
  texts.
- **Q34.14 Built-in text is edited, exported and imported.** `translations.rows`, `save`,
  `export`, `import` and `preview` of design 4.5. A text is stored only for a known key and
  only if `checkTranslation` passes; `save` is all or nothing with one issue per bad entry;
  `import` with `apply: false` changes nothing and reports the same counts as the real run. A
  row whose English changed since it was translated is reported as stale. An export imported
  again changes nothing (`unchanged` equals the row count), in JSON and in CSV.
- **Q34.15 Drafts by the model.** `translations.draft` drafts up to 40 missing texts of a
  language, source and optional namespace in one model turn without tools, stores each checked
  text as `draft` with origin `ai`, and answers `{ drafted, refused, remaining }`. An answer
  that is no JSON object from key to text stores nothing. Only English catalogue text and up
  to 40 reviewed pairs of the same language go to the model. Tests use the adapter's scripted
  stand-in; `packages/server-admin/test/live/translations-draft.live.test.ts` exists and is
  skipped without `ANTHROPIC_API_KEY`.
- **Q34.16 Staff set a tenant's languages.** `tenantLanguages.get` and `tenantLanguages.set`
  (permission `config.edit`) read and write one tenant's settings through the functions of
  Q34.6 and Q34.7, behind the same gate as `tenantConfig.*`.

Client

- **Q34.17 The page starts in the right language at no cost to English.** `bootLocale` and
  `LocaleGate` (`apps/client/src/locale/`) as design 4.6: on a tenant's host the facts come
  from `branding.get` and, after sign-in, `me.get`; on `app.<domain>` `GET /api/languages` is
  fetched only when the device's choice or the first browser language is not English.
  `initI18n` takes `remote`, loads `en` and `ar-XB` as before, any other tag from
  `/api/locales/<tag>.json?v=<version>`, and nothing for a tag without a catalogue.
  `applyLocale` sets the fallback chain. `html[lang]` and `html[dir]` follow the language. The
  first load of a tenant without `languages.multi` makes no request to `/api/languages` or
  `/api/locales/` (KE, asserted in `pnpm test:pwa`). The `locales()` plug-ins emit only
  `en.json` and `ar-XB.json`. The development `LanguageSwitch` and `e2e/rtl.spec.ts` work
  unchanged.
- **Q34.18 A language per user.** Signed in, a choice of language is saved with
  `languages.setMine` and applied without a reload; a choice made before sign-in is saved once
  after it (logic in `apps/client/src/locale/`, tested without a screen). Another user of the
  same tenant is not affected. A choice the tenant no longer offers is ignored. The
  `LanguageMenu` (each language under its own name, a note beside a machine-translated one) on
  the login, picker and signup pages is deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q34.19 Settings pages.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `/settings/locale` (my language, format locale, time zone, with a sample
  number, amount and date) for every user of a tenant with `languages.multi`;
  `/settings/languages` (default, offered, format locale, digits, time zone) for holders of
  `customize`; both entries in the user menu of `apps/client/src/views/shell.tsx`.
- **Q34.20 Locale formats everywhere.** Every number, amount, date, time and list in email
  templates comes from a `Formats` value; `PrintContext` gains the optional `languages` and
  `formats` and the print renderer uses them; `useLocale()` exists for screen code. With the
  default settings every existing test passes with unchanged expectations. The sweep of screen
  code (the blocks, field widgets, the calendar of `packages/ui` taking names, first weekday and
  direction from the locale, number and money inputs accepting Arabic-Indic and Persian digits,
  the builder and the apps) is deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q34.21 The check `locale-use`.** `tools/checks/locale-use.mjs` fails on `.toLocaleString(`,
  `.toLocaleDateString(`, `.toLocaleTimeString(`, `Intl.` constructors and calls,
  `.localeCompare(` and `i18n.language`; it has no way to excuse a line; fixtures under
  `tools/checks/fixtures/locale-use/` make `pnpm check:selftest` prove each finding and a clean
  file. It reports 0 findings in `packages/server/src/emails` and the print renderer. Its entry
  in `tools/checks/index.json` over `apps/*/src` and `packages/{ui,blocks,runtime,builder}/src`
  waits for the deferred sweep of screen code (UI_DEFERRED.md (owner, 9 December 2026)).
- **Q34.22 Labels are translated in the builder.** In `packages/builder/src/translations/`
  (logic only, design 4.8): `LABEL_MEMBERS` has an entry for every kind of `OBJECT_KINDS` (a
  test fails otherwise); `collectLabels` finds every language map of the object members and of
  block settings (by the block's settings schema); a save is `update` operations with whole
  bodies in batches of at most 200; a row of a kind the user holds no grant for is read-only,
  and the server refuses it anyway; coverage counts per offered language. A tenant's translation
  of a template label survives a template upgrade that changes another language of the same
  label (a test with `planUpgrade`). The section `translations` (feature `languages.editor`),
  its grid and the count in the publish dialog are deferred to UI_DEFERRED.md (owner, 9 December
  2026).
- **Q34.23 Label files and the editor of one label.** `labelsToFile` and `fileToChanges` for
  JSON and CSV: an export imported again gives no change; a row whose path is gone is reported,
  not applied. `DraftSource.languages` feeds the `languages` lookup (tenant: the offered
  languages; a template: `en` and every platform language); `withEnglish` stores the default
  language's text under `en` when the author left English empty. Export and import in the
  section and the changes to `LocalizedTextEditor` are deferred to UI_DEFERRED.md (owner, 9
  December 2026).
- **Q34.24 The admin screens.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for
  the screens built later: `/languages` and `/languages/$tag` in `apps/admin` as design 4.9:
  list with counts, add, publish, unpublish, machine label, versions and rollback; the editor
  with source, namespace and filter pickers, one box per plural category of the target language,
  review marks, "Draft the missing texts" (repeats until none is left, can be stopped), export,
  import with a dry run, preview, publish; a "Languages" tab on a tenant. If the console is
  built from staff blocks by then, the two screens are staff blocks in `packages/blocks-staff`
  with the same content.
- **Q34.25 The admin app's own language.** Deferred to UI_DEFERRED.md (owner, 9 December 2026);
  kept for the screens built later: The admin app starts in the staff member's stored language
  when it is published, offers `LanguageMenu` in its shell and on its login page, and uses
  `useLocale` like the client.

The Arabic catalogue

- **Q34.26 Arabic ships complete and checked.** `packages/i18n/locales/ar.json` and one
  `ar.json` beside every other English catalogue hold a translation of every English key, with
  all six plural categories for every plural text, written in Modern Standard Arabic for
  business software, with one glossary (`packages/i18n/locales/glossary/ar.json`: the English
  term and the one Arabic term used for it) followed throughout. Each file is drafted by one
  agent and checked by another that did not write it; the check's findings are fixed.
  `packages/i18n/test/shipped.test.ts` proves, for every shipped language: every key present,
  no unknown key, every plural category, `checkTranslation` passes, no text equal to its
  English unless listed in `packages/i18n/locales/same/<tag>.json` (KA). Arabic is not
  offered to anyone by the build.

Safety and close

- **Q34.27 Isolation.** `pnpm kpi:k1 --gate`: 0 leaks, with the two tenant tables, the three
  tenant procedures and the two functions covered (`isolation-inputs/languages.ts`,
  `isolation-inputs/platform-api.ts`) and the eight attack cases of design section 5 in
  `packages/server/test/isolation/part-34.test.ts`.
- **Q34.28 Permissions.** `packages/server/test/permissions/languages-grants.test.ts` and
  `packages/server-admin/test/languages/permissions.test.ts` hold the cases of design section
  5; the first is among the suites `tools/kpi/k2.mjs` measures. `pnpm kpi:k2 --gate`: 100 %.
- **Q34.29 Independent review; no frozen file changes.** TF14S02 to TF14S06 are each reviewed
  by an agent that did not see the work, with the checklist of design section 5. No file under
  `packages/*/test/contract/` and no `docs/contracts/*.md` changes;
  `pnpm accept:run --only frozen:reviewed --strict` passes.
- **Q34.30 In the browser.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `e2e/languages-added.spec.ts`, `e2e/languages-arabic.spec.ts`,
  `e2e/languages-user.spec.ts`, `e2e/builder-translations.spec.ts` and
  `e2e/admin/languages.spec.ts` with the content of design section 9 pass in `pnpm test:e2e`;
  `e2e/a11y` scans the five new screens in `en` and `ar-XB` with no serious finding.
- **Q34.31 Speed and size.** `pnpm kpi:k4 --gate` passes with migrations 3400 and 3401.
  `pnpm kpi:k6 --gate` passes with a shell no larger than `main`'s plus 4 kB. K3, K5 and K7
  are not worse than on `main`.
- **Q34.32 Documents.** `docs/ARCHITECTURE.md` (sections 2, 3, 10, 13, 14), `docs/HOWTO.md`
  ("add a language", "add a catalogue file", "format a value"), `docs/RUNBOOK.md` and
  `docs/BUILD_REPORT.md` describe what is built, in sections of this track; `docs/DECISIONS.md`
  has one line per decision of design section 2 that departs from a plan document;
  `docs/HUMAN_TODO.md` has the four lines of design section 8, each marked "(from TF14)".

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation leaks | 0; two tables, three procedures, two functions covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, the new suite included | `pnpm kpi:k2 --gate` |
| K4 upgrade rehearsal | 0 failed, with migrations 3400 and 3401 | `pnpm kpi:k4 --gate` |
| K6 navigation and shell size | pass; shell at most `main` + 4 kB | `pnpm kpi:k6 --gate` |
| K3, K5, K7 | not worse than `main` | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k7` |
| KA Arabic coverage of every English catalogue | 100 % of keys, every plural category | `pnpm test packages/i18n/test/shipped.test.ts` |
| KT bad translations refused | 100 % of at least 60 | `pnpm test packages/i18n/test/catalog.test.ts` |
| KU formats made outside the formatter | 0 in the email templates and the print renderer (screen code waits for the deferred sweep) | `node tools/checks/locale-use.mjs` |
| KD unmarked built-in texts in a language added without a release | 0 | `pnpm test packages/server-admin/test/languages` (the served catalogue; the browser check is deferred with the screens) |
| KE extra requests on the first load of an English tenant | 0 | `pnpm test:pwa` |
| Browser and accessibility suites | 100 % pass, none skipped (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e`, `pnpm test:a11y` |

## What changes for people using the app

- Nothing until staff give a tenant a key: both keys start off, no settings row exists, every
  number and date reads as before, an English page makes no new request, no refresh is forced
  and no existing row is changed.
- With `languages.multi`: admins find "Languages", every user finds "Language and region", and
  the login page offers the tenant's languages. With `languages.editor`: builders find
  "Translations".
- A language that staff publish reaches users at their next page load, within about a minute.
- Staff find "Languages" in the admin app.

## Frozen clauses changed

None. A step that finds a frozen test failing stops and reports; it does not edit the file.
The nearest clauses, and why they stand: configuration.md §2.1 (`en` stays required);
tenancy.md §1.2 (the two functions are added through `client-role.extras.json`, as the
custom-domain functions were) and §7.1 (no sign-in route is added); permissions.md (no grant
is added).

## Out of scope

- Tenants renaming built-in text; record values in several languages; other calendars; digits
  per user; a hosted translation service (decision 028, "What waits").
- The ICU message format: catalogues keep i18next's format.
- AI drafts for a tenant's labels; a grant for translating only; counting missing texts met in
  production; API error messages in the caller's language.
- A new configuration object kind or format version; any change to how a patch merges
  (language maps inside block settings merge per top-level settings key, as part 4 built it).
- Trimming language maps out of `config.resolved`; the service worker; CSV exports of records
  (they keep machine formats).
- A font for Arabic in the PDF drawn in the browser; the language of portal users.
- Offering Arabic or any language to a tenant, giving a plan the keys, deploys and hosted
  databases: lines of `docs/HUMAN_TODO.md`.
- Work of other tracks found broken: it is reported, not repaired.

## Decisions taken by default

Reasons are in design section 2.

- One track: the core, the catalogue files, the boot code and the platform tables are shared.
- i18next's message format stays; plural keys of one text are one row in the editor.
- Labels stay language maps; `en` stays required and is filled from the default language.
- Built-in translations: a working copy, unchangeable snapshots, a pointer; rollback moves the
  pointer. The server merges shipped files and snapshots; English stays a static file.
- A tenant's settings and a user's choice are rows in the tenant's database; the user's choice
  is per workspace; before sign-in the device remembers.
- The format locale defaults to the language, so nothing changes until someone sets it.
- The sign-in code uses the page's language from a header; no lookup by address.
- Tenant settings need `customize`; no new grant. Staff: `translations.read`,
  `translations.write`.
- "Machine-translated" is a switch per language, on at first.
- AI drafts are driven by the admin page, 40 texts a call; no job.
- A failing row is left out of a publish and reported; it never blocks one.
- Constants: 20 offered languages per tenant, 2000 characters per translation, 200 entries per
  save, 2 MB per import, 40 texts per draft call, caches of 60 s.
- Track KPIs are named KA, KT, KU, KD and KE within this track only.
- New text is catalog text in every shipped language file; directions are logical.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old TF14S08 (part) | `LanguageMenu` (each language under its own name, a note beside a machine-translated one) on the login, picker and signup pages; client `/settings/locale` (my language, format locale, time zone, with samples) and `/settings/languages` (default, offered, format locale, digits, time zone) with user-menu entries; the admin app starting in the staff member's stored language with `LanguageMenu` in its shell and login page | `GET /api/languages`, `branding.get`, `me.get` (`locale`), `languages.setMine`, `languages.settingsGet`, `languages.settingsSet` |
| old TF14S09 (part), TF14S10 | Formats sweep of screen code: `fields/format.ts`, the blocks, field widgets, the calendar of `packages/ui` (names, first weekday, direction), digit input (Arabic-Indic and Persian), the builder and the apps through `useLocale()`; then `locale-use` in `tools/checks/index.json` | none (client formatting through `createFormats`) |
| old TF14S11 (part), TF14S12 (part) | Builder section `translations` (feature `languages.editor`): grid editing a target language beside a source language, read-only rows without grant, missing-label counts in the section and the publish dialog, export and import of rows as JSON and CSV; `LocalizedTextEditor` showing the default language first | builder draft source (`update` batches of at most 200), `DraftSource.languages` |
| old TF14S13 | Admin `/languages` and `/languages/$tag` (design 4.9): list with counts, add, publish, unpublish, machine label, versions and rollback; editor with source, namespace and filter pickers, one box per plural category, review marks, "Draft the missing texts"; the tenant's languages tab | admin `languages.list`, `add`, `publish`, `unpublish`, `rollback`, `setMachineLabel`, `versions`; `translations.rows`, `save`, `export`, `import`, `preview`, `draft`; `tenantLanguages.get`, `tenantLanguages.set` |
| old TF14S17 | Browser suites `e2e/languages-added.spec.ts`, `e2e/languages-arabic.spec.ts`, `e2e/languages-user.spec.ts`, `e2e/builder-translations.spec.ts`, `e2e/admin/languages.spec.ts`; accessibility scans of the five new screens in `en` and `ar-XB` | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): TF14S11 → TF14S10, TF14S12 → TF14S11, TF14S14 → TF14S12, TF14S15 → TF14S13, TF14S16 → TF14S14, TF14S18 → TF14S15, TF14S19 → TF14S16, TF14S20 → TF14S17; removed: TF14S10, TF14S13, TF14S17.

## Step outline

Steps run in this order. "Review" is the step's independent review: `fable` marks a change to
isolation, sign-in or permissions; `opus` is a standard review. No step builds on Fable. The
five steps with a Fable review (TF14S02 to TF14S06) come directly after the core they need.
Each step leaves `pnpm verify` green; a step that adds a procedure or a tenant table adds its
entry to the isolation registry in the same step.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TF14S01 | The pure core | build | `packages/i18n/src/{tags,resolve,formats,catalog,csv,core,catalogs}.ts`, `text.ts`, the exports, `.dependency-cruiser.cjs`, `directionOf`; tests `packages/i18n/test/{tags,resolve,formats,catalog,csv}.test.ts`. Proven by `pnpm test packages/i18n`, `pnpm check:imports` | opus, high | opus, high | Q34.1, Q34.2, Q34.3 |
| TF14S02 | Tables and the two functions | build | Migrations `3400`, `3401`; Drizzle descriptions; row factories; `client-role.extras.json`; `platformApi()` wrappers; registry entries; the staff permissions. Proven by `pnpm db:migrate`, `pnpm check:migrations`, `pnpm test packages/db`, `pnpm kpi:k1 --gate` | sonnet, high | fable, high | Q34.4, Q34.5 |
| TF14S03 | Settings, facts, tenant procedures and the two routes | build | `packages/server/src/languages/{sources,platform,settings,mine}.ts`, `procedures/languages.ts`, `contract/languages.ts`, `routes/languages.ts`, `locale` in `me.get` and `branding.get`, the feature keys, the routes in `packages/server-admin`, `isolation-inputs/languages.ts`. Proven by `pnpm test packages/server/test/languages`, `pnpm check:contract`, `pnpm kpi:k1 --gate` | opus, high | fable, high | Q34.6, Q34.7, Q34.8, Q34.9 |
| TF14S04 | Text for the recipient | build | `languages/{recipient,scope}.ts`, `emails/text.ts`, `emails/layout.tsx`, `auth/router.ts`, the senders of `auth/instance.ts` and every other sender found; the header in `apps/client/src/api.ts`. Proven by `pnpm test packages/server/test/languages packages/server/test/auth`, `pnpm typecheck` | opus, high | fable, high | Q34.10, Q34.11, Q34.12 |
| TF14S05 | Staff API: languages, translations, a tenant's settings | build | `packages/api-contract-admin/src/{contract,roles}.ts`, `packages/server-admin/src/procedures/{languages,translations,tenant-languages}.ts`; tests under `packages/server-admin/test/languages/`. Proven by `pnpm test packages/server-admin` | opus, high | fable, high | Q34.13, Q34.14, Q34.16 |
| TF14S06 | Isolation and permission suites | integrate | `isolation/part-34.test.ts` (eight cases), `permissions/languages-grants.test.ts` with its entry in `tools/kpi/k2.mjs`, `packages/server-admin/test/languages/permissions.test.ts`. Reads the combined diff of TF14S02 to TF14S05. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q34.27, Q34.28, Q34.29 |
| TF14S07 | Drafts by the model | build | `translations.draft`, its fixtures, the live test, the adapter's optional larger answer cap if needed. Proven by `pnpm test packages/server-admin/test/languages` | opus, high | opus, high | Q34.15 |
| TF14S08 | Start and gate | build | `packages/i18n/src/{init.ts,locale.tsx}`, `apps/client/src/locale/` (`bootLocale`, `LocaleGate`, `applyLocale`, saving a choice with `languages.setMine`), its wiring in `views/root.tsx` (no visual change), the `locales()` plug-ins, the KE assertion in `e2e/pwa/pwa.spec.ts`. Proven by `pnpm test packages/i18n apps/client`, `pnpm test:pwa`, `pnpm test:e2e e2e/rtl.spec.ts` | opus, high | opus, high | Q34.17, Q34.18 |
| TF14S09 | The check; formats in print and emails | build | `tools/checks/locale-use.mjs` with fixtures (not yet in `index.json`); `PrintContext`, the print renderer, the email templates. Proven by `pnpm test packages/server/test/languages`, `pnpm check:selftest`, `node tools/checks/locale-use.mjs` reporting 0 in the email templates and the print renderer | sonnet, high | opus, high | Q34.20, Q34.21 |
| TF14S10 | Translation logic of the builder | build | `packages/builder/src/translations/{members,collect,ops,coverage}.ts`; tests under `packages/builder/test/translations/`, the upgrade case. Proven by `pnpm test packages/builder` | opus, high | opus, high | Q34.22 |
| TF14S11 | Label files, the lookup and `withEnglish` | build | `translations/file.ts`, `DraftSource.languages` in the tenant and template sources, `withEnglish`. Proven by `pnpm test packages/builder` | sonnet, high | opus, high | Q34.23 |
| TF14S12 | Arabic: the glossary and the first half of `ui` | build | `locales/glossary/ar.json`, `locales/ar.json` for the namespaces in the first half by key count, `shipped.test.ts` (run on the namespaces present). Proven by `pnpm test packages/i18n/test/shipped.test.ts` | opus, high | opus, high | Q34.26 |
| TF14S13 | Arabic: the second half of `ui` | build | The rest of `locales/ar.json`; `UI_CATALOGS.ar`. Proven by the same test on the whole file | opus, high | opus, high | Q34.26 |
| TF14S14 | Arabic: every other catalogue | build | `ar.json` beside each other source, `locales/same/ar.json`, `shipped.test.ts` over every source (KA). Proven by `pnpm test packages/i18n/test/shipped.test.ts packages/server/test/languages` | opus, high | opus, high | Q34.26 |
| TF14S15 | Speed and size against `main` | test | Readings of K3 to K7 after the whole track and the repair if one is worse. Proven by `pnpm kpi:k4 --gate`, `pnpm kpi:k6 --gate`, `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k7` | opus, high | none | Q34.31 |
| TF14S16 | Acceptance run | test | The commands of "A track is finished when" (`autobuild/CHAIN.md`) and of design section 9, ending with `pnpm accept:run --only verify,test:e2e,test:a11y,test:pwa,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict` | sonnet, medium | none | all |
| TF14S17 | Document refresh | build | The documents and lines of Q34.32. Proven by `pnpm check` | sonnet, medium | opus, high | Q34.32 |

Order and dependencies: TF14S02 to TF14S06 in that order after TF14S01; TF14S07 after TF14S05;
TF14S08 after TF14S03; TF14S09 after TF14S08; TF14S10 after TF14S01, TF14S11 after TF14S10; TF14S12 to TF14S14 after TF14S01, in that order. The Arabic steps
are cut by key count: no step translates more than about 1,500 texts, so the planner adds or
merges Arabic steps once it has counted the English catalogues. Each Arabic step's review is
the check by an agent that did not write the text: it reads English and Arabic side by side
and reports wrong meanings, broken placeholders, terms that depart from the glossary and
plural forms that do not fit their category.
