# Design of part 34: languages and a translation editor (work group F14, track TF14)

The requirements are in `autobuild/specs/TF14/SPEC.md` (Q34.1 to Q34.32). Steps are `TF14S01`
to `TF14S20`. Migration numbers are 3400 to 3499; there is no online step. Words used below: a
*tag* is the standard short name of a language or of a language in a region (`sv`, `sv-SE`,
`ar`); its *base* is the part before the first hyphen. *Built-in text* is text the platform
wrote ("Save"); a *label* is text someone configured (a field name), stored as a *language
map*, an object from tag to text. A *catalogue* is the file or the data that holds all built-in
text of one language; a *source* is one English catalogue file with a name (`ui`, `emails`). A
*placeholder* is a `{{name}}` in a text that the program fills in. A *plural category* is one of
`zero`, `one`, `two`, `few`, `many`, `other`: the forms a language uses for counts (English has
two, Arabic six). The *format locale* is the tag that decides how numbers, money and dates are
written, which need not be the language of the screen.

## 1. What this part delivers, and what stays out

Staff add a language in the admin app and translate all built-in text there, with drafts by the
AI model, import and export, review marks, publish and rollback, and no new release of the
software. Builders translate labels in a new section of the builder, with a count of what is
missing per language. Each tenant chooses the languages it offers, its default language, its
format locale, its digits and its time zone. Each user chooses a language, a format locale and
a time zone. Every number, amount and date on screen goes through one formatter, and a check
refuses any other way. Emails are written in the recipient's language. The Arabic catalogue is
written and checked by Claude and ships with the code, inert until staff add and publish `ar`.
Everything sits behind two feature keys that start off, so nobody sees a change.

Out: tenants renaming built-in text; record values held in several languages; the ICU message
format; a hosted translation service; other calendars than the Gregorian one and digits per
user (decision 028, "What waits"); AI drafts for a tenant's own labels; a grant for a person who
may only translate; counting in production which missing texts users meet; API error messages in
the caller's language (the screens already translate error codes); trimming language maps out
of `config.resolved` per user; a font for Arabic in the PDF drawn in the browser; the language
of portal users.

## 2. Design decisions

**2.1 The message format stays i18next's own, not ICU.** Decision 028 chose ICU; its status
paragraph records that the MVP was built on i18next's format (`{{name}}`, plural keys ending in
`_one`, `_other`). Every catalogue key and every call in the code uses it, and i18next picks the
plural key with the browser's own plural rules, so Arabic's six forms work. The ICU parser would
add to the first download (K6) and every text would be rewritten. The editor shows the plural
keys of one text as one row with one box per category of the target language. Rejected: moving
to ICU now.

**2.2 Labels stay language maps inside their objects.** Decision 028 planned separate
translation catalogues keyed by identifier; `docs/plan/DATA_MODEL.md` says the editor works on
the maps "unless F14 decides otherwise". It does not: part 4 merges each language of a label on
its own (unit `/name/fr`), so a tenant's translation of a template label is a small stored
change that survives upgrades. A second place for the same text would need a new object kind
and a new format version. Rejected: catalogue objects.

**2.3 `en` stays required in a label** (`docs/contracts/configuration.md` §2.1, unchanged).
English is the last fallback of every label. An author who writes in the tenant's default
language and leaves English empty gets the same text stored under `en` by the builder
(`withEnglish`). Rejected: making `en` optional: every stored document and every reader assume
it, and it would need a new format version for a cosmetic gain.

**2.4 Translations of built-in text are platform data, in three tables.** Decision 028 put them
in a "platform layer" of the configuration; that layer was never built (a template is the
lowest layer). Three tables in schema `platform` hold the languages, the working copy that
staff edit, and one unchangeable copy per publish (a *snapshot*). Users are served the snapshot
the language points at; rollback points it at an older one. Rejected: a configuration object
kind (a new format version, and built-in text is the same for every tenant); files written at
publish (the build may not deploy and has no file store for this).

**2.5 The server merges; the browser asks once.** English stays a static file of the build. For
any other language the server answers with the shipped file of that tag, if the repository has
one, with the published snapshot laid over it. The address carries a version made of the
snapshot number and a hash of the shipped file, so the answer can be kept by the browser for a
year and still changes when either part changes. Rejected: two requests merged in the browser
(more code in the first download, two caches to keep in step).

**2.6 The server may import the text package, through two doors.** Today `packages/server` may
not import `@erp/i18n` (`docs/ARCHITECTURE.md` §2). The server now needs the English catalogue
(to check a translation against its source), the shipped catalogues, the language rules and the
formatter. `@erp/i18n` gets two entry points without React: `@erp/i18n/core` (pure functions)
and `@erp/i18n/catalogs` (the catalogue files). `packages/server` and `packages/server-admin`
may import these two and nothing else of the package; `.dependency-cruiser.cjs` and
ARCHITECTURE §2 say so. The catalogue files never reach the browser bundle. Rejected: a copy of
the rules in the server (two implementations of one check); passing catalogues in from the
apps' server entries (every test would have to do the same).

**2.7 A tenant's language settings are one row in the tenant's database.**
`docs/plan/DATA_MODEL.md` planned a default locale on `platform.tenants`. The settings are
tenant data: they are read with `getTenantDb`, written with `commitChange`, exported and deleted
with the tenant, and need no new function for the client role. No row means the defaults, so no
existing tenant is touched. Rejected: columns on `platform.tenants` (the functions that return
a tenant are frozen and cannot gain a column without being replaced); members of the `theme`
object (the list of languages is not something to draft and roll back, and a missing language
only falls back).

**2.8 A user's language is kept per workspace, in the tenant's database.** The data model
planned `locale` on the sign-in library's user row. A row in `tenant.user_languages` is chosen:
the sign-in tables do not change, the choice is deleted and exported with the tenant, and a
person in two companies may work in two languages. Before sign-in the device remembers the
choice (`localStorage`). Rejected: a column on `auth.user` (a change to sign-in data that parts
5 and 12 also reshape).

**2.9 Which language a person sees** (decision 028, made exact). One pure function,
`resolveLocale`, used in the browser and on the server: the saved choice if the tenant still
offers it; else the choice the device remembers, if offered; else the first language of the
browser that the tenant offers, exactly or by base; else the tenant's default. The fallback
chain for labels and built-in text is: the language, its base, the tenant's default, its base,
`en`.

**2.10 Formats are separate from the language, and start equal to it.** The format locale is
the user's choice, else the tenant's, else the language. Today every format uses the language,
which is always `en`: with nothing set, every number and date reads exactly as today. The
tenant's digits setting (`locale` or `latn`) adds the standard marker `-u-nu-latn` to the format
locale. The time zone is the user's choice, else the tenant's, else the device's (on the
server: UTC). Business dates stay calendar days and are never shifted.

**2.11 One formatter, and a check that refuses the others.** `createFormats` in `@erp/i18n`
builds every number, amount, date, time, list and comparison. A new check, `locale-use`, fails
on `toLocaleString`, `new Intl.…`, `localeCompare` and `i18n.language` in screen code and email
templates. That is the proof of "locale formats everywhere", and it holds for code written
later.

**2.12 Emails are written for the recipient.** `recipientLocale` applies 2.9 with what the
server knows: the recipient's row, the tenant's settings. The sign-in code is sent before the
server knows who asks; it uses the language of the page the person was reading, sent as a
header. No user is looked up by email address for it. Rejected: looking the user up by address
(a new read of sign-in data for a text choice).

**2.13 Two feature keys, both off.** `languages.multi`: a tenant may offer more than English,
and its users choose language, formats and time zone. `languages.editor`: the translations
section of the builder (it also needs `builder`). Without `languages.multi` the stored settings
are ignored and the tenant behaves as today. The staff screens need staff permissions, not a
key.

**2.14 No new tenant permission.** Tenant language settings need the grant `customize`, like
custom domains. A translation of a label is a draft operation and passes the per-kind check of
part 4 in `builder.draftApply`. Staff get two permissions: `translations.read` and
`translations.write`.

**2.15 "Machine-translated" is a switch per language.** Decision 028 labels a language until
its review is complete. Whether a native reader checks a language is the owner's choice
(roadmap F14), so the label is a column staff switch off, not a count. Each text still has a
state (`draft`, `reviewed`) for the editor's filters.

**2.16 AI drafts: staff only, built-in text only, driven by the page.** The admin page asks for
40 missing texts at a time until none is left, so no background job is needed and a stop loses
nothing. Each answer is checked like a typed translation and stored as a draft. Only the
platform's own English text is sent to the model. Rejected: a job (nothing here needs the
worker); drafting tenants' labels (it would spend a tenant's AI allowance, which part 13 owns).

**2.17 The Arabic catalogue ships as files and is inert.** `packages/i18n/locales/ar.json` and
one `ar.json` beside every other English catalogue. Nobody sees Arabic until staff add `ar` in
the admin app and publish it, and a tenant offers it. Staff corrections are laid over the files
without a release. Two small files keep the work honest: `locales/glossary/ar.json` (each
English term with the one Arabic term used for it) and `locales/same/ar.json` (the keys whose
Arabic text may equal the English one, such as a product name). Each file is drafted by one
agent and checked by another that did not write it.

**2.18 Tags, names and direction come from the runtime.** A tag is accepted when
`Intl.getCanonicalLocales` accepts it, in its canonical spelling. The name shown is the
language's own name for itself (`Intl.DisplayNames`). Direction is `dirOf`, which now also
reads a script part (`Arab`, `Hebr`, `Thaa`, `Syrc`, `Nkoo`, `Adlm`, `Rohg`: right-to-left; any
other script: left-to-right). No name or direction is stored.

**2.19 One track.** The pure core, the catalogue files, the boot code of both apps and the
platform tables are shared by everything else. Two tracks would edit the same files.

## 3. Data

### 3.1 `packages/db/migrations/platform/3400_languages.sql`

```sql
create table platform.languages (
  tag text primary key,
  status text not null default 'draft',
  published_revision int,
  machine_label boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  constraint languages_tag_form check (tag ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$' and length(tag) <= 35),
  constraint languages_tag_reserved check (tag not in ('en', 'ar-XB')),
  constraint languages_status check (status in ('draft', 'published')),
  constraint languages_published check (status = 'draft' or published_revision is not null)
);
create table platform.translations (
  language text not null references platform.languages (tag),
  source text not null,
  key text not null,
  text text not null,
  state text not null,
  origin text not null,
  source_text text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (language, source, key),
  constraint translations_source_form check (source ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint translations_key_size check (length(key) between 1 and 200),
  constraint translations_text_size check (length(text) between 1 and 2000),
  constraint translations_state check (state in ('draft', 'reviewed')),
  constraint translations_origin check (origin in ('staff', 'ai', 'import'))
);
create table platform.language_versions (
  language text not null references platform.languages (tag),
  revision int not null,
  catalogs jsonb not null,
  counts jsonb not null,
  published_at timestamptz not null default now(),
  published_by uuid,
  primary key (language, revision),
  constraint language_versions_revision_min check (revision >= 1),
  constraint language_versions_catalogs_object check (jsonb_typeof(catalogs) = 'object')
);
revoke all on platform.language_versions from erp_admin;
grant select, insert on platform.language_versions to erp_admin;
```

- `translations.source_text` is the English text the translation was made from. A row whose
  `source_text` differs from today's English is *stale*.
- `language_versions.catalogs` is `{ "<source>": { "<key>": "<text>" } }` with flat keys (the
  path joined with dots). `counts` is `{ "<source>": { total, translated, reviewed } }`.
- `erp_admin` reads and writes `languages` and `translations` like the other `platform` tables
  (the same grants as `platform.tenant_overrides` has at that time). `erp_client` has nothing
  on the three tables (tenancy.md §1.5).

Two functions in `platform_api`, in the form of the existing ones (`SECURITY DEFINER`,
`set search_path = pg_catalog, platform`, `stable`, executable by `erp_client` and `erp_admin`,
granted by name, never overloaded):

- `platform_api.languages_published()` returns `(tag text, revision int, machine boolean)`:
  the rows with `status = 'published'`, by tag.
- `platform_api.language_catalog(p_tag text, p_source text)` returns
  `(revision int, texts jsonb)`: `catalogs -> p_source` (an empty object when absent) of the
  snapshot `published_revision` of a published language; no row otherwise.

Neither takes a tenant id nor returns anything about a tenant; a draft language and the working
copy are not reachable through them. `packages/db/test/client-role.extras.json` gains
`"EXECUTE on platform_api.languages_published"` and
`"EXECUTE on platform_api.language_catalog"`; `platformApi()` gains the two typed wrappers;
`packages/server/test/isolation-inputs/platform-api.ts` gains their entries.

The same file gives the staff role `owner` the permissions `translations.read` and
`translations.write`, and `support` the first, by adding to `staff.roles.permissions` without
duplicates (or to whatever holds staff permissions after part 12).

### 3.2 `packages/db/migrations/tenant/3401_language_settings.sql`

```sql
create table tenant.language_settings (
  tenant_id uuid not null,
  default_language text not null default 'en',
  languages text[] not null default array['en'],
  format_locale text,
  digits text not null default 'locale',
  time_zone text,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id),
  constraint language_settings_default_offered check (default_language = any (languages)),
  constraint language_settings_count check (cardinality(languages) between 1 and 20),
  constraint language_settings_digits check (digits in ('locale', 'latn'))
);
select tenant_fn.protect('tenant.language_settings');

create table tenant.user_languages (
  tenant_id uuid not null,
  user_id uuid not null,
  language text,
  format_locale text,
  time_zone text,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);
select tenant_fn.protect('tenant.user_languages');
```

The default grants of a tenant data table apply. `packages/db/src/schema/tenant.ts` and
`platform.ts`, `packages/db/test/tenant-rows.ts` and the isolation registry gain the tables. If
a list of tenant tables for export, deletion or the erasure of one person exists when the track
is built (part 12), both tables are added to it; `user_languages` holds a person's choices.

### 3.3 Existing tenants

Nothing is converted. A tenant without a row has the defaults (`en`, offered `['en']`, no
format locale, digits `locale`, no time zone); a user without a row has no choice. No table or
column is dropped, renamed or rewritten, and no online step exists.

## 4. Server, API and client

### 4.1 `@erp/i18n`

New files under `packages/i18n/src/`; `package.json` exports `.`, `./core` and `./catalogs`.

- `tags.ts`: `canonicalTag(input): string | null` (canonical spelling, the pattern of 3.1, at
  most 35 characters); `baseOf(tag)`; `dirOf(tag)` (moved from `text.ts`, with 2.18);
  `languageName(tag)`; `pluralCategories(tag): string[]`. `directionOf` in
  `packages/ui/src/theme/theme-provider.tsx` calls `dirOf`.
- `text.ts`: `text(label, langs: string | readonly string[])`. A list is tried in order, then
  `en`, then the first value. One string `x` means `[x, baseOf(x)]`.
- `resolve.ts`:

  ```ts
  interface LocaleFacts {
    default: string; offered: string[];
    formatLocale: string | null; digits: 'locale' | 'latn'; timeZone: string | null;
    builtIn: Record<string, { version: string; machine: boolean }>;
    mine?: { language: string | null; formatLocale: string | null; timeZone: string | null };
  }
  interface DeviceFacts { stored?: string; browser: readonly string[] }
  interface ResolvedLocale {
    language: string; languages: string[]; dir: 'ltr' | 'rtl';
    formatLocale: string; timeZone?: string; machine: boolean;
    catalogs: { tag: string; version: string }[];
  }
  resolveLocale(facts: LocaleFacts, device: DeviceFacts): ResolvedLocale
  DEFAULT_LOCALE_FACTS: LocaleFacts   // en, ['en'], null, 'locale', null, {}
  ```

  `builtIn` lists the published platform languages whose tag is an offered tag or the base of
  one. `languages` is the chain of 2.9. `catalogs` are the tags of the chain found in
  `builtIn`, in chain order. `machine` is that of the first of them, false without one.
  `formatLocale` carries the digits marker of 2.10.
- `formats.ts`: `createFormats({ locale, timeZone?, digits? }): Formats`. It never throws: a
  tag the runtime refuses falls back to `en`. Members: `locale`, `timeZone`,
  `number(n, options?)`, `compact(n)`, `percent(n)`, `money(amountMinor, currency)`,
  `date(day)` (a `YYYY-MM-DD` day, never shifted), `dateTime(iso)`, `time(iso)`,
  `relative(iso, now?)`, `list(items)`, `compare(a, b)`, `monthName(month)`,
  `weekdayName(day)`, `firstWeekday()` (from the runtime's week information; Monday when it
  has none). Also `currencyDigits(currency)` (today's `minorDigits`) and
  `normalizeDigits(text)`: Arabic-Indic and Persian digits become `0` to `9`, `٫` becomes `.`,
  `٬` is removed.
- `catalog.ts`: `flatten`, `unflatten`, `mergeCatalogs(base, over)`, `pluralGroups(flat, tag)`,
  `placeholdersOf(text)`, `TRANSLATION_MAX = 2000`, and
  `checkTranslation(sources: readonly string[], text): code | null`. `sources` are the English
  texts of the key (all plural forms of its group). Codes: `empty`; `too_long`;
  `placeholder_unknown` (a placeholder no source has); `placeholder_missing` (one that every
  source has is absent; `count` may be absent); `nesting_changed` (the `$t(…)` references differ
  from the first source's); `markup_changed` (the `<name>` marks differ from the first
  source's, or any other `<` followed by a letter or `/`). A key is *known* when the English
  catalogue has it, or has a plural key with the same stem and the key ends in a category of
  the target tag.
- `csv.ts`: `toCsv(rows)`, `fromCsv(text)` (RFC 4180, UTF-8, a leading byte-order mark
  accepted).
- `locale.tsx`: `LocaleProvider` (props: a `ResolvedLocale`) and `useLocale()`, which returns
  `{ language, languages, dir, formats, label(map), machine }`. Without a provider `useLocale`
  works from the i18next instance (`language`, `languages`, formats in that language), so every
  existing test and the development language switch keep working.
- `language-menu.tsx`: `LanguageMenu` (`{ languages: { tag, machine }[], value, onChange }`): a
  select showing each language's own name, with the catalog text `common:languageMachine`
  beside a machine-translated one.
- `init.ts`: `initI18n` gains `remote?: (tag: string) => string | null`. The loader reads `en`
  and `ar-XB` from the static path as today, any other tag from `remote(tag)`, and answers an
  empty catalogue without a request when that is null. `load: 'currentOnly'`. New
  `applyLocale(instance, resolved)`: sets the fallback list to the chain, then changes the
  language.
- `core.ts` re-exports `tags`, `text`, `resolve`, `formats`, `catalog`, `csv`. `catalogs.ts`
  exports `UI_CATALOGS` (`en`, `ar`), imported as JSON. `index.ts` never imports `catalogs.ts`.
- The `locales()` plug-in of both `vite.config.ts` files emits only `en.json` and `ar-XB.json`.

### 4.2 Feature keys and settings on the server

`packages/config/src/features.ts` gains `languages.multi` and `languages.editor`.

New folder `packages/server/src/languages/`:

- `sources.ts`: `CATALOG_SOURCES`: per source id, the English catalogue and the shipped ones.
  `ui` is `UI_CATALOGS`; `emails` is `packages/server/src/emails/locales/*.json`; every other
  English catalogue file in the repository when the track is built gets an id here.
- `platform.ts`: `publishedLanguages()` (the first function of 3.1, kept 60 s per process);
  `builtInCatalog(tag, source)`: the shipped catalogue of the tag with the published texts laid
  over it, kept per tag, source and version; `versionOf(tag, source)`:
  `<revision>.<first 8 hex characters of the SHA-256 of the shipped catalogue's JSON, or 0>`.
- `settings.ts`: `effectiveLanguageSettings(tenantId)`: the defaults when the tenant lacks
  `languages.multi`, else the row or the defaults; kept 60 s per tenant, dropped in this
  process by a write. `localeFacts(tenantId, userId?)` builds `LocaleFacts`.
  `writeLanguageSettings(ctx, input)`: one `commitChange`, action `languages.settings.set`,
  audit detail the new values, event `languages.settings.changed`.
- `mine.ts`: `readUserLanguage`, `writeUserLanguage(ctx, input)`: one `commitChange`, action
  `languages.user.set`, event `languages.user.changed`; the row's `user_id` is `ctx.user.id`.
- `scope.ts`: `languageScope`, an `AsyncLocalStorage` (Node's way to keep a value for the
  length of one request) holding the tag a request named.
- `recipient.ts`: `recipientLocale({ tenantId?, userId?, hint? })` returns
  `{ language, languages, dir, formats }` by 2.9 (the hint in the place of the device's choice;
  UTC without a time zone) and loads the published `emails` texts of the chain's tags.

### 4.3 Tenant API

`packages/api-contract/src/contract/languages.ts`, handlers in
`packages/server/src/procedures/languages.ts`. All are scope `tenant`.

| Procedure | Feature, grant | Input | Output |
| --- | --- | --- | --- |
| `languages.setMine` | `languages.multi` | `{ language, formatLocale, timeZone }`, each a string or null | `LocaleFacts` |
| `languages.settingsGet` | `languages.multi`, `customize` | none | `{ settings, platform: { tag, machine }[] }` |
| `languages.settingsSet` | `languages.multi`, `customize` | `{ defaultLanguage, languages, formatLocale, digits, timeZone }` | `{ settings }` |

- `setMine`: `language` must be offered; `formatLocale` must be canonical and one the runtime
  formats (`Intl.NumberFormat.supportedLocalesOf`); `timeZone` must be one of
  `Intl.supportedValuesOf('timeZone')` or `UTC`. Otherwise `VALIDATION` with the member as path
  and code `not_offered`, `invalid_locale` or `invalid_time_zone`. In a support session
  (`ctx.session.supportStaffId`) it answers `FORBIDDEN`.
- `settingsSet`: 1 to 20 different canonical tags; the default among them; the same checks for
  `formatLocale` and `timeZone`; `digits` is `locale` or `latn`. A tag need not be a platform
  language: built-in text then follows the chain.
- `me.get` gains the optional member `locale` (`LocaleFacts` with `mine`), present when the
  tenant has `languages.multi`. `branding.get` gains the optional member `locale`
  (`LocaleFacts` without `mine`), present when the tenant has `languages.multi` and a settings
  row. Both are additions; old pages ignore them.
- New route module `packages/server/src/routes/languages.ts`, stage `host`, listed in
  `routes/index.ts`:
  - `GET /api/languages`: `LocaleFacts` without `mine`. On a tenant's host: the tenant's. On
    `app.<domain>`: default `en`, offered `en` and every published platform language.
    `cache-control: public, max-age=60`.
  - `GET /api/locales/<tag>.json`: `builtInCatalog(tag, 'ui')` as nested JSON. `404` unless the
    tag has the form of 3.1 and is published. With `?v=<the current version>`:
    `cache-control: public, max-age=31536000, immutable`; otherwise `public, max-age=60`.
    `x-content-type-options: nosniff`.
- `packages/server-admin` mounts the same two routes for the admin app (functions exported by
  `@erp/server`, called with the admin role), before its session gate.
- Jobs: none. Events: the two of 4.2.

### 4.4 Server text

- `packages/server/src/emails/text.ts`: `emailText(key, langs, values)`; `langs` is required
  and is a tag or a chain. Per tag: the published text loaded by `recipientLocale`, then the
  shipped catalogue; then English.
- `emails/layout.tsx`: `dir` comes from `dirOf` of the language; dates and amounts in a template
  come from the `formats` it is given.
- `packages/server/src/auth/router.ts`: `routerOver` runs `auth().handler(request)` inside
  `languageScope` with the header `x-erp-language` (else the first tag of `accept-language`),
  kept only when `canonicalTag` accepts it. The default `sendCode` and the invitation sender in
  `auth/instance.ts` call `recipientLocale` (the code: `{ tenantId, hint: the scope's tag }`;
  an invitation: `{ tenantId }`) and pass the chain on. The staff instance passes `'en'`.
- Every other place that renders text for a person when the track is built (notifications,
  billing notices, the staff-access notice, PDFs made on the server if their renderer takes a
  language) gets its language and formats from `recipientLocale`. `pnpm typecheck` finds the
  email ones: `langs` has no default any more.

### 4.5 Staff API

`packages/api-contract-admin/src/contract.ts` gains `languages`, `translations` and
`tenantLanguages`; `roles.ts` gains the two permissions; handlers in
`packages/server-admin/src/procedures/languages.ts`, `translations.ts` and
`tenant-languages.ts`. Every write leaves a `platform.staff_audit` row in its own transaction
(action = the procedure name; the detail holds counts and tags, never texts).

| Procedure | Permission | Input | Does |
| --- | --- | --- | --- |
| `languages.list` | `translations.read` | none | every language: tag, status, published revision, machine label, whether shipped, and per source `{ total, translated, reviewed, stale }` |
| `languages.add` | `translations.write` | `{ tag }` | creates a draft language; refuses `en`, `ar-XB`, a tag `canonicalTag` refuses (`invalid_tag`) and an existing one (`CONFLICT`) |
| `languages.publish` | `translations.write` | `{ tag }` | checks every working row again; writes snapshot `revision + 1` with its counts, leaving out each row that fails; sets `published`; answers `{ revision, counts, skipped: { source, key, code }[] }` |
| `languages.unpublish` | `translations.write` | `{ tag }` | sets `draft`; snapshots stay |
| `languages.rollback` | `translations.write` | `{ tag, revision }` | points `published_revision` at an existing snapshot |
| `languages.setMachineLabel` | `translations.write` | `{ tag, machine }` | switches the label |
| `languages.versions` | `translations.read` | `{ tag }` | the snapshots: revision, counts, time, author |
| `translations.rows` | `translations.read` | `{ tag, source, namespace }` | the rows of one namespace (the first part of the key): `{ key, en, shipped?, text?, state?, origin?, stale }`, and the plural categories of the tag |
| `translations.save` | `translations.write` | `{ tag, source, entries: { key, text, state }[] }`, at most 200 | writes or, with `text: null`, deletes rows; all or nothing; `VALIDATION` lists `{ path: 'entries.<i>', code }` |
| `translations.export` | `translations.read` | `{ tag, source, format: 'json' | 'csv' }` | `{ fileName, content }`: columns `key`, `en`, `text`, `state` |
| `translations.import` | `translations.write` | `{ tag, source, format, content, state, apply }`, content at most 2 MB | with `apply: false` only reports; answers `{ accepted, unchanged, refused: { key, code }[] }`; origin `import` |
| `translations.draft` | `translations.write` | `{ tag, source, namespace? }` | drafts up to 40 missing texts with the model; answers `{ drafted, refused, remaining }` |
| `translations.preview` | `translations.read` | `{ tag }` | the shipped `ui` catalogue with the working copy laid over it |
| `tenantLanguages.get`, `tenantLanguages.set` | `config.edit` | `{ tenantId }`, and the input of `languages.settingsSet` | one tenant's settings, through the functions of 4.2, behind whatever gate `tenantConfig.*` has at that time |

- A row is *translated* when the working copy or the shipped catalogue has a text for it; a
  plural group when every category of the tag has one. A shipped text without a row counts as
  `draft`.
- `translations.save` and `import` refuse a key that is not known (`unknown_key`) and a text
  that fails `checkTranslation`. `source_text` is today's English.
- `translations.draft`: one model turn without tools through the model adapter as it is then
  (`packages/server/src/adapters/model.ts` today). The system text gives the target language
  and the rules (keep every placeholder, `$t(…)` and mark; answer one JSON object from key to
  text; one text per plural category asked for). The user message holds the keys with their
  English texts and up to 40 reviewed pairs of the same namespace as examples. An answer that
  is not such a JSON object drafts nothing; each text is checked and stored with state `draft`
  and origin `ai`. If the adapter caps the answer below what 40 texts need, it gets an optional
  larger cap or the batch is made smaller.

### 4.6 Client app

- `apps/client/src/locale/boot.ts`: `bootLocale(i18n)`. The device's choice is
  `localStorage['erp.language']`. On `app.<domain>`: when the device's choice or the first
  browser language has a base other than `en`, fetch `GET /api/languages` and apply
  `resolveLocale`; otherwise nothing is fetched. On a tenant's host the facts come from
  `branding.get`, which the page already waits for, and after sign-in from `me.get`.
- `apps/client/src/locale/LocaleGate.tsx`, placed in `views/root.tsx` around the theme: it
  resolves the locale from the newest facts, calls `applyLocale`, shows nothing while a
  non-English catalogue loads for the first time, and provides `LocaleProvider`. `remote(tag)`
  is `/api/locales/<tag>.json?v=<version>` for the tags of `catalogs`.
- A choice made in a menu is stored on the device with `localStorage['erp.language.chosen']`.
  After sign-in, when `mine.language` is null and the device has such a choice that is offered,
  the page saves it once with `languages.setMine`.
- `views/login.tsx`, `views/picker.tsx`, `views/signup/*`: `LanguageMenu` when more than one
  language is offered. The development `LanguageSwitch` stays as it is.
- `views/settings/locale.tsx`, route `/settings/locale`: my language, format locale and time
  zone, with a sample line showing a number, an amount and a date. `views/settings/languages.tsx`,
  route `/settings/languages`: the tenant's settings. `views/shell.tsx` gains the two menu
  entries (the first with `languages.multi`; the second also with `customize`).
- `src/api.ts`: the sign-in posts carry `x-erp-language`.

### 4.7 Formats everywhere

Every use the check of 2.11 finds is replaced by `useLocale()` or by a `Formats` value passed
in. Known today: `packages/blocks/src/fields/format.ts` (`formatNumber`, `formatMoney`,
`formatDate`, `formatDateTime` take a `Formats`; `minorDigits` becomes a re-export of
`currencyDigits`; `majorToMinor` and the number input call `normalizeDigits`), the blocks
`figure`, `board`, `chart`, `list`, `detail`, `form`, `text`, `tabs`, `chat`, `button`,
`packages/blocks/src/fields/*`, `packages/runtime/src/{render,nav,print}`,
`packages/builder/src/**`, `packages/ui/src/components/ui/calendar.tsx` (month and weekday
names, the first weekday and the direction from `useLocale`), `apps/client/src/views/**` and
`apps/admin/src/**`. `PrintContext` (`packages/blocks/src/contract.ts`) gains the optional
members `languages` and `formats`; `lang` stays. The check `tools/checks/locale-use.mjs` (entry
`locale-use` of `tools/checks/index.json`, fixtures under `tools/checks/fixtures/locale-use/`)
scans `apps/*/src`, `packages/{ui,blocks,runtime,builder}/src` and
`packages/server/src/emails`, tests left out, and has no way to excuse a line.

### 4.8 The builder

New folder `packages/builder/src/translations/`:

- `members.ts`: `LABEL_MEMBERS`: per object kind, the paths of its language maps:
  `record_type`: `/name`, `/pluralName`; `field`: `/name` and each option's `label`;
  `nav_item`: `/label`; `page`: `/title`; `role`: `/name`; `theme`: none; every other kind that
  exists then gets its entry. A test fails for a kind of `OBJECT_KINDS` without an entry.
- `collect.ts`: `collectLabels(objects, blockSchemas): LabelRow[]`,
  `LabelRow = { id, objectId, kind, path, context, map, markdown }`. Besides the members above
  it walks each block node of a page with the settings schema of its block type and takes every
  language map (`isLanguageMap`); a node of an unknown type is skipped. `path` is a JSON pointer
  into the body, or `option:<id>/label`, or `node:<id>/settings<pointer>`; `id` is
  `<objectId>#<path>`; `context` says where the text sits ("Field · Deal › Amount").
- `ops.ts`: `labelOps(objects, changes): DraftOp[]`: one `update` per changed object with its
  whole new body, in batches of at most 200. An emptied text removes that language from the
  map; `en` cannot be removed.
- `coverage.ts`: `labelCoverage(rows, languages)`: per language `{ total, missing }`.
- `file.ts`: `labelsToFile(rows, source, target, format)` and `fileToChanges(rows, text,
  format)`: columns `object`, `path`, `kind`, `context`, `source`, `target`. A row whose path
  no longer holds a language map is reported as `path_gone`; a text longer than its limit as
  `too_long`.
- `TranslationGrid.tsx`: a table of rows (context, source text, an input per target text,
  state, issue), with keyboard movement between rows; exported from `@erp/builder` for the
  admin page.
- `TranslationsSection.tsx`: a source language (the default) and a target language (one of the
  offered), filters (missing only, kind, a search box), the grid, the missing count per
  language, save, export and import. A row of a kind the user has no grant for is read-only.
- `sections.ts` gains `{ key: 'translations', … }`, shown with the feature `languages.editor`.
  `DraftSource` gains `languages?: { default: string; offered: string[] }`; the tenant source
  fills it from `me.get`, the admin's template source with `en` and every platform language.
  The builder gives `offered` to the `languages` lookup that `LocalizedTextEditor` already
  reads; the editor shows the default language first and applies `withEnglish`.
- The publish dialog lists, per offered language, how many labels have no text in it. It never
  blocks a publish.

### 4.9 Admin app

- `apps/admin/src/routes/languages/page.tsx` (`/languages`): the list with counts, add,
  publish, unpublish, the machine label, versions and rollback.
- `apps/admin/src/routes/languages/detail.tsx` (`/languages/$tag`): source and namespace
  pickers, filters (all, missing, draft, stale), `TranslationGrid` with one box per plural
  category, "reviewed" per row and for the whole namespace, "Draft the missing texts" (calls
  `translations.draft` until `remaining` is 0, with a stop button), export, import with a dry
  run first, "Preview" (loads `translations.preview` into this app), publish.
- `apps/admin/src/views/tenants/languages.tsx`: a tenant's settings.
- `apps/admin/src/locale.ts`: the staff member's own language from `localStorage` and
  `GET /api/languages`; `LanguageMenu` in `views/shell.tsx` and `views/login.tsx`.
- `router.tsx` and the navigation of `views/shell.tsx` gain the entry, shown with
  `translations.read`.

Staff-only code stays in `api-contract-admin`, `server-admin` and `apps/admin`. Texts are
catalog keys (namespaces `common`, `shell`, `builder`, `admin`); directions are logical.

## 5. Isolation, sign-in and permissions

What changes: two tenant tables; two functions the client role may run; three tenant
procedures; two public routes; two optional members of `branding.get` and `me.get`; a cache per
tenant; a header read in the sign-in router; three staff procedure groups and two staff
permissions; three platform tables. No sign-in method, session rule, grant key or role rule
changes.

Attack cases for the isolation suite (K1; registry
`packages/server/test/isolation-inputs/languages.ts`, cases in
`packages/server/test/isolation/part-34.test.ts`):

1. Tenant B reads, inserts, updates or deletes rows of `language_settings` and `user_languages`
   of tenant A: nothing, through the client role and through the API.
2. `languages.setMine` writes only the caller's row; no input names a user. In a support
   session it is refused.
3. `branding.get`, `me.get` and `GET /api/languages` on A's host never carry B's settings,
   also right after a request on B's host in the same process (the cache key).
4. The client role cannot read the three platform tables. The two functions return nothing of
   a draft language, of the working copy, or of a snapshot that is not the published one.
5. `GET /api/locales/<tag>.json` answers `404` for a draft language, an unknown tag and a tag
   with `/`, `..`, `%2e` or a null byte; the answer never depends on the host's tenant.
6. A text with markup (`<img src=x onerror=…>`, `<script>`) is refused by `translations.save`,
   by `import` and by the model path; put into the table by hand it is left out of the snapshot
   by `languages.publish`; put into a snapshot by hand it is drawn as plain text on screen and
   escaped in an email.
7. `x-erp-language` with a wrong form, an unpublished tag or 10 kB of text: the code email is
   sent in the tenant's default, to the same address, with the same rate limit.
8. `tenantLanguages.set` writes only the tenant it names.

Cases for K2 (`packages/server/test/permissions/languages-grants.test.ts`, added to the suites
`tools/kpi/k2.mjs` runs, and `packages/server-admin/test/languages/permissions.test.ts`):

1. Each `languages.*` tenant procedure against: no grant, `manageMembers` only, each `config.*`
   grant alone, `customize`; with `languages.multi` on and off (off: `404`).
2. A user with only `config.edit.pages` saves a translation of a field label through
   `builder.draftApply`: `FORBIDDEN`, nothing applied; with `config.edit.data`: applied.
3. Every staff procedure of 4.5 against each staff role and against a role without the
   permission: `FORBIDDEN`; `support` reads and cannot write.

What the independent reviewer must examine:

- TF14S02: the two tenant tables (primary key, `tenant_fn.protect`, grants); the two functions
  (definer rights, fixed search path, no dynamic SQL, only published data, granted by name);
  the grants on the platform tables; the role update.
- TF14S03: every query of `settings.ts` and `mine.ts` (tenant handle only, writes through
  `commitChange`, the user id from the session); the cache key and its drop; that `branding.get`
  and the two routes answer only for the host's tenant; tag checks on the route.
- TF14S04: the sign-in router (the header chooses a text and nothing else; no new route, no
  user lookup, the allow-list untouched); that overrides reach an email only as text.
- TF14S05: the permission of each staff procedure; the audit rows; `languages.publish` (the
  second check, the unchangeable snapshot); `tenantLanguages.*` (one tenant, the gate of
  `tenantConfig.*`); the import parser on hostile files.
- TF14S06: the suites themselves, against the combined diff.

## 6. Frozen contract clauses changed

None. No file under `packages/*/test/contract/` and no `docs/contracts/*.md` changes:

- configuration.md §2.1 stays (2.3). Labels, kinds and the format version are untouched.
- tenancy.md §1.2 already provides `client-role.extras.json` for added functions, the way the
  custom-domain functions were added; §7.1's allow-list is untouched.
- permissions.md: no grant is added (2.14).

A step that finds a frozen test failing stops and reports; it does not edit the file.

## 7. What people using the app notice, and how it is kept small

Nothing, until staff switch a key on. Both keys start off; no settings row exists; the
formatter gives today's output for today's settings; an English page makes no new request; no
table is rewritten; no refresh is forced. Two details differ at once and are invisible in
English: a label falls back from a regional tag to its base before English, and emails take
their direction from their language. When a tenant gets `languages.multi`, its admins find
"Languages" and every user finds "Language and region" in the user menu. A language published
by staff reaches users at their next page load, within about a minute.

## 8. Stand-ins and `docs/HUMAN_TODO.md`

The AI drafts run against the model adapter's scripted stand-in when no key is set
(`packages/server-admin/test/languages/fixtures/`). Nothing else is stood in for. Lines to add,
each marked "(from TF14)":

- Section 6 (deployment): "After the release with languages: `pnpm db:migrate` (migrations
  3400 and 3401), then `pnpm seed:platform` so the feature keys `languages.multi` and
  `languages.editor` exist."
- Section 9 (live checks skipped): "With `ANTHROPIC_API_KEY` set: admin app, Languages, add a
  test language, 'Draft the missing texts' for one namespace; every text gets a draft and the
  placeholders are kept. Command: `pnpm test:live translations-draft`."
- Section 9: "Read a page of the app in Arabic on a phone and on a desktop; send yourself a
  sign-in code from an Arabic page; print a record to PDF in Arabic once PDFs are made on the
  server (the PDF drawn in the browser cannot print Arabic script)."
- Section 12 (before the first paying customer who needs a language): "Admin app, Languages:
  add `ar` (or the language needed), read the texts, publish. Give the tenant's plan or the
  tenant `languages.multi` and `languages.editor`. Decide whether a native reader checks the
  language: export it from the same page as CSV, import the corrected file, then switch the
  'machine-translated' label off."

## 9. Tests and measurements

- Pure: `packages/i18n/test/{tags,resolve,formats,catalog,csv,shipped}.test.ts`.
  `catalog.test.ts` holds at least 60 bad translations, each refused with its code (KT).
  `shipped.test.ts`: every shipped catalogue has every English key, no unknown key, every
  plural category of its tag, passes `checkTranslation`, and has no text equal to its English
  one outside `locales/same/<tag>.json` (KA).
- Database: `packages/db/test/platform/languages.test.ts` (the functions, the grants, a
  snapshot cannot be updated or deleted by `erp_admin`).
- Server: `packages/server/test/languages/` (settings, mine, facts, routes, recipient, emails
  in two languages and both directions, the sign-in header).
- Staff: `packages/server-admin/test/languages/` (every procedure, import files, the model
  path with fixtures, publish and rollback).
- Builder: `packages/builder/test/translations/` (collect over every gallery page and the CRM
  template, ops, coverage, file round trip, `withEnglish`).
- Check: `pnpm check:selftest` proves `locale-use` on its fixtures.
- Browser (`pnpm test:e2e`): `e2e/languages-added.spec.ts` (staff add the language `eo`, import
  a marked copy of English made with `pseudoCatalog`, publish; a tenant offers it; a user
  chooses it; on the screens of `e2e/rtl.spec.ts` no built-in text is unmarked; reload and the
  login page keep it: the whole path without a release, KD), `e2e/languages-arabic.spec.ts`
  (`ar` added and published; `dir` is `rtl`; no visible text equals an English catalogue text
  other than those equal in both files; a money cell and a date cell follow the format locale;
  with digits `latn` no Arabic-Indic digit is on screen), `e2e/languages-user.spec.ts` (choice,
  format locale `de-DE`, time zone, a second user unaffected), `e2e/builder-translations.spec.ts`
  (translate, the count in the publish dialog, export and import, the label seen by a user),
  `e2e/admin/languages.spec.ts` (add, edit a plural row, draft with the stand-in, review,
  import, publish, rollback, a tenant's settings); `e2e/a11y` scans the five new screens in
  `en` and `ar-XB`. `pnpm test:pwa`: an English tenant's first load makes no request to
  `/api/languages` or `/api/locales/` (KE).
- KPIs: K1 and K2 gated; K4 (two migrations); K6 gated, the shell at most `main`'s plus 4 kB;
  K3, K5, K7 not worse. Track KPIs: KA Arabic coverage 100 %; KT bad translations refused
  100 %; KU format calls outside the formatter 0 (`node tools/checks/locale-use.mjs`); KD
  unmarked built-in texts in an added language 0; KE extra requests for an English tenant 0.
- Acceptance: `pnpm verify`; `pnpm test:e2e`; `pnpm test:a11y`; `pnpm test:pwa`;
  `pnpm check:migrations`; `pnpm check:contract`;
  `pnpm test packages/i18n packages/server/test/languages packages/server-admin/test/languages
  packages/builder/test/translations`;
  `pnpm accept:run --only verify,test:e2e,test:a11y,test:pwa,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`.

## 10. Interfaces other parts rely on, and assumptions

Stable from this part on:

- `@erp/i18n`: `useLocale`, `LocaleProvider`, `Formats`, `createFormats`, `resolveLocale`,
  `LocaleFacts`, `text(label, langs)`, `canonicalTag`, `dirOf`, `checkTranslation`,
  `LanguageMenu`; the entry points `@erp/i18n/core` and `@erp/i18n/catalogs` for server code.
- Screens never format by hand: the check `locale-use` fails otherwise.
- Server: `recipientLocale`, `emailText(key, langs, values)`, `effectiveLanguageSettings`,
  `localeFacts`, `CATALOG_SOURCES` (a new English catalogue file is added there and gets its
  shipped translations beside it).
- Tables `tenant.language_settings`, `tenant.user_languages`, `platform.languages`,
  `platform.translations`, `platform.language_versions`; functions
  `platform_api.languages_published`, `platform_api.language_catalog`.
- Procedures `languages.setMine`, `languages.settingsGet`, `languages.settingsSet`; routes
  `GET /api/languages`, `GET /api/locales/<tag>.json`; `locale` in `me.get` and `branding.get`;
  header `x-erp-language`; feature keys `languages.multi`, `languages.editor`; staff
  permissions `translations.read`, `translations.write`.

Assumed about parts built before this one (every ordered part is merged when it starts):

- Part 4: a tenant's `update` of a template object is stored as changes, one unit per language
  of a label; `builder.draftApply` checks the grant of each object's kind; `DraftSource` has
  `grants` and `features`. Used: `update` operations with whole bodies, nothing else. Not
  assumed: that a language map inside block settings merges per language (it merges per
  top-level settings key).
- The object kinds and the configuration format version are whatever they are then. This part
  adds no kind and no version; `LABEL_MEMBERS` gets an entry per kind found.
- English catalogue files and email senders added by parts 1 to 21 are found by listing them
  (`git ls-files '*locales/en.json'`, `grep -rn "emailText(" packages`), not from this design.
- The model adapter (part 13 moves it to the vendor's own library) still gives one text answer
  for one system text and one user message. If its shape differs, `translations.draft` adapts
  and nothing else changes.
- Staff permissions are still names checked per procedure (part 12 makes staff roles data; the
  two names are then added to that data by migration 3400).
- The admin app still has routes written by hand. If part 19 rebuilt the console from staff
  blocks, the two languages screens become two staff blocks in `packages/blocks-staff` with the
  same components and procedures, placed in the default console layout.
- Parts 13 and 21 may keep answers on the device. `GET /api/locales/<tag>.json?v=…` never
  changes for one version, so it is safe to keep; this part does not touch the service worker.
- The job worker is not needed.

## 11. Corrections

- `autobuild/tracks.json`, TF14: `steps_estimate` 4 is too low; the outline has 20 steps (three
  of them may merge or split with the size of the catalogue). `needs: ["T04"]` is true for the
  builder section alone. The track also edits the sign-in router, the email senders, the model
  adapter's caller, the staff permissions and the staff console, which parts 5, 7, 12, 13 and
  19 change. The chain builds it after part 21 anyway; `needs` should say so:
  `["T04", "T05", "T07A", "T12", "T13B", "T19"]`. No split (2.19).
- `docs/plan/BUILD_ORDER.md`, the F14 row: 2.0 / 1.0 thousand lines and 4 steps counted the two
  editors only. With the formatter sweep, the recipient's language on the server, the platform
  tables and the suites it is about 7 / 4.5 thousand lines, plus the Arabic files.
- `docs/plan/ROADMAP.md`, F14: "about 1,100 lines of data" is the MVP's catalogue. The Arabic
  catalogue covers every English catalogue file that exists when the track is built.
- `docs/plan/decisions/028-languages-and-translation.md`: built-in translations live in
  platform tables, not in a platform layer of the configuration; labels stay language maps;
  the format stays i18next's; "machine-translated" is a switch; the AI drafts are for staff and
  built-in text (it says "with F13", and F13's roadmap text does not list them).
- `docs/plan/DATA_MODEL.md`: the tenant's default locale is in `tenant.language_settings`, not
  on `tenant`; a person's locale is in `tenant.user_languages` per workspace, not on `person`.
- `docs/ARCHITECTURE.md` §2: `server` and `server-admin` may import `@erp/i18n/core` and
  `@erp/i18n/catalogs`.
- `autobuild/audit/code-facts-and-contracts.md`, row F14 ("Additive", no frozen clause): holds.
- Later, in no track: per-language merging of language maps inside block settings (a change to
  part 4's unit table); AI drafts for tenants' labels; a font for Arabic in the browser PDF
  (the allowed licences exclude the usual open fonts).
