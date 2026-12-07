# 028. Languages, translation and right-to-left

**Status (7 December 2026): Holds, with changes.** i18next, start-and-end layout and translations as run-time data hold and are built. The owner decided: **English only at launch**, no Arabic at launch; Arabic stays a requirement for later, like any language added from the admin app (`docs/REQUIREMENTS.md` section 7). Right-to-left is proven meanwhile by the generated test language `ar-XB`, which mirrors the layout and replaces every built-in text (R26), not by Arabic. Built in the MVP (`docs/ARCHITECTURE.md` §14): built-in text in catalogues loaded at run time (`packages/i18n/locales/en.json` and `ar-XB.json`), configured labels stored as maps from language to text, and checks that refuse physical directions and text written directly in screens. Different from the design below: the catalogues use i18next's own message format, not ICU (`i18next-icu` is not installed); labels are language maps inside the configuration, not separate translation catalogues keyed by identifier. Not built: the translation editor, adding a language from the admin app, a language per user and locale formats everywhere, and the Arabic catalogue, which Claude drafts and checks, with a native reader's check only if the owner chooses one (roadmap group F14; `docs/REQUIREMENTS.md` section 1); AI drafting of translations comes with F13.

- **Status:** accepted, 5 December 2026. Written after the independent review (decision 027), which found that translation had no decision record of its own.
- **Reversibility:** moderate. Translated texts are plain data in a standard format and would move to another library unchanged; the calls in the code that fetch a text would have to be rewritten, which is mechanical but touches every screen.
- **Covers:** translation management; languages addable from the admin app; right-to-left layout; formatting of numbers, dates and currency. (`docs/REQUIREMENTS.md` section 7: English only at launch, Arabic among the later languages, any language addable from the admin app, right-to-left from the start, translations covering configured labels as well as built-in text.)

## In plain language

Every piece of text a user can see comes from one of two places. **Built-in text** ("Save", "Sign out", an error message) is written by the platform. **Configured labels** (a page title, a field name, a menu entry, a status) are written by whoever configured the app: platform staff, a template author or a tenant's admin. Both kinds must be translatable, and a new language must be addable **without a programmer and without a new release of the software**.

That last requirement decides the choice of tool. Translations here are *data that arrives while the app is running*, not text frozen into the program when it is built. The chosen library, **i18next**, is the most established one built around that idea.

Right-to-left languages (Arabic, Hebrew, Persian, Urdu) are handled by never saying "left" or "right" anywhere in the design: everything is laid out from "start" to "end", and one switch flips the whole app. The generated test language `ar-XB` is the proof language from the MVP on, so that right-to-left is tested continuously instead of being discovered broken later. Arabic itself is not offered at launch.

## Context

- Configuration is data: labels live inside configuration objects that tenants and staff edit at any time (decision 009). The set of texts is therefore open-ended and different for every tenant.
- The same texts are needed in the browser and on the server (emails, PDFs, notifications, error messages from the API).
- The front end is a single-page app whose first download has a size budget (decision 002).
- The owner is one non-developer; translators will be the owner, AI drafts and occasional native-speaker reviewers, not a translation department.

## Options considered (facts checked 5 December 2026)

Versions, dates and licences are from the public npm registry (`https://registry.npmjs.org/<package>`), read 5 December 2026.

| Option | Finding | Verdict |
| --- | --- | --- |
| **i18next** with `react-i18next`, using the ICU message format through the official `i18next-icu` plug-in | i18next 27.2.11 (published 4 December 2026), MIT licence, first published in 2012, no dependencies of its own. `react-i18next` 18.0.3, MIT. Designed for texts loaded while the app runs: texts are grouped into *namespaces* that can be loaded separately, with fallback from one language to another. Runs unchanged in the browser and on the server. Plural forms follow each language's rules through the browser's `Intl.PluralRules` (https://www.i18next.com/translation-function/plurals). The `i18next-icu` plug-in (2.7.1, MIT) switches the message syntax to the ICU standard, using FormatJS's `intl-messageformat` 12.2.1 (BSD-3-Clause) (https://github.com/i18next/i18next-icu). | **Chosen** |
| **FormatJS** (`react-intl`) | `react-intl` 12.2.3 (published 1 December 2026), BSD-3-Clause, first published in 2014. Uses the ICU message format natively and is a sound, widely used library (https://formatjs.github.io/docs/react-intl/). Texts can be supplied at run time. Grouping texts so that each screen loads only its own, and falling back through a chain of languages, are left to the application to build (to be confirmed against the documentation if this option is ever revisited). | Runner-up. Would work; more to build around it. |
| **Lingui** | `@lingui/core` 6.12.0 (published 3 November 2026), MIT. Texts are written directly in the code and collected by a tool; translation files are then *compiled ahead of time* into the app, which makes the shipped library very small ("about 2 kB gzipped core" by its own description). Needs a build-time plug-in (Babel or SWC). https://github.com/lingui/js-lingui | Rejected for this product: its strength is text known when the app is built. Tenant-defined labels and languages added from the admin app are not known then, so a second mechanism would be needed beside it. |
| **Paraglide JS** | `@inlang/paraglide-js` 3.5.0 (published 5 December 2026), MIT, first published in October 2023. A compiler turns each text into a small typed function at build time, so unused texts are left out of the download and a misspelt text name is a build error. https://github.com/opral/paraglide-js | Rejected for the same reason as Lingui: compile-time by design. The youngest of the four. |
| A hosted translation service (Lokalise, Crowdin) as the system of record | Not evaluated in detail in this session. Useful when there is a team of translators; another vendor and another copy of tenants' labels before there is anyone to use it. | Deferred. Catalogues can be exported and imported in standard formats, so a service can be attached later. |

**Why i18next, in one sentence:** it is the only one of the four whose normal way of working is "texts are data fetched at run time, per language and per part of the app", which is exactly what configured labels and admin-added languages require; and one library then serves both kinds of text, in the browser and on the server.

**What would change this:**

- The size of i18next plus the ICU message parser pushes the first download over its budget (200 kB in decision 002; the MVP's target K6 is 350 kB gzipped, and its shell measured about 266 kB with i18next and without the ICU parser): built-in text could move to a compile-time library (Lingui or Paraglide) while configured labels stay on a small run-time lookup.
- i18next or the `i18next-icu` plug-in stops being maintained: move to FormatJS, which reads the same ICU messages.

## Decision

### Two sources of text, one mechanism

| | Built-in text | Configured labels |
| --- | --- | --- |
| Examples | Buttons, menus of the builder, error messages, block chrome | Page titles, field names, option lists, menu entries, validation messages, texts in email and print templates |
| Written by | The platform (Claude Code, in the repository) | Staff, template authors, tenant admins |
| Source language | English | Whatever the author writes in: the template's or the tenant's default language |
| Where the source lives | Translation files beside the code of each package and block type; English ships inside the app and is always present | Inside the configuration object itself (the label a builder types) |
| Where translations live | **Translation catalogues in the platform layer** of the configuration (decision 009), one per language. Not in the code. | **Translation catalogues** (`translation_catalogue` configuration objects) in the package layer (shipped with a template) and the tenant layer (the tenant's own) |
| How they reach the user | Compiled into the tenant's **release**, one file per language, fetched when needed and kept by the browser under the release's version | The same file |

- **A catalogue entry is keyed by a permanent identifier, never by the English text or the label itself.** For a configured label the key is the identifier of the object and of the part inside it (for example the label of field `f_amount` in record type `crm.deal`). Renaming a field therefore does not orphan its translations, and two fields that happen to share a name can be translated differently.
- **Layers apply to translations as to everything else.** A package ships translations of its own labels. A tenant's catalogue is merged on top, so a tenant can call a "Deal" an "Opportunity" in its own language without touching the package, and keeps that choice through upgrades.
- **Each block type has its own namespace** of built-in text, loaded with the block's code the first time a page needs it (decision 002), so the first download carries only the shell's text.
- **Server-side text uses the same catalogues and the same library**: emails, PDFs, notifications and push messages are written in the *recipient's* language, not the language of whoever triggered them. API errors carry a stable machine code plus a message in the language the caller asks for.

### Message format

- A text without variables is a plain string.
- A text with variables, plurals or a choice uses the **ICU message format**, an industry standard that translation tools and AI models know well. One text holds all its forms: `{count, plural, one {# open deal} other {# open deals}}`. That keeps the translation screen to one row per text, however many plural forms a language has (Arabic has six).
- **Plural forms follow each language's own rules** through the browser's built-in `Intl.PluralRules`. No plural logic is written by hand.
- **Every text is checked when saved and again at publish:** it must be valid ICU syntax; a translation must use the same variables as its source (a translation that drops `{count}` is refused); it must contain no HTML. A broken translation is therefore caught in the builder, not on a user's screen.
- **Translations are always displayed as plain text.** They are never interpreted as HTML or code, so a translated label cannot be used to inject anything into a page.

### Which language a user sees

1. The user's own choice, saved with their preferences; if they have made none, the browser's language when the tenant offers it.
2. If a text is missing in that language: the regional variant falls back to the base language (Canadian French to French), then to the **tenant's default language**, then to **English**, which always exists for built-in text.

Each tenant chooses which languages it offers and which is its default. A language the platform has not translated can still be offered by a tenant for its own labels; built-in text then appears in the next language of the chain.

### Right-to-left

- **Direction is one attribute.** The page's root carries `dir="rtl"` or `dir="ltr"`, set from the user's language. Nothing else in the code asks which direction is active.
- **Layout uses only logical properties**: "start" and "end", "inline" and "block", never "left" and "right". These are standard CSS features that follow the `dir` attribute automatically. A lint rule rejects the physical ones, so a slip fails the build (decision 002).
- **Icons that imply a direction** (arrows, "back", progress) are mirrored; icons that do not (a clock, a tick) are left alone. The design system marks which is which.
- **Mixed text** (an English product name inside an Arabic sentence, a phone number) is isolated with the browser's bidirectional-text features: values typed by users are rendered with `dir="auto"`, so each takes the direction of its own content.
- **Emails and PDFs** carry the same `dir` attribute and are rendered by a real browser engine (decision 021), which shapes Arabic script correctly.
- **The test language `ar-XB` is the proof language** (R26): an end-to-end test (`e2e/rtl.spec.ts`) and the accessibility scans run the app in it, right-to-left. Arabic itself waits for roadmap group F14, where Claude drafts and checks the catalogue; whether a native reader also checks it is the owner's choice. Right-to-left is not a later project: the logical-property rule and the wrapping of every built-in text applied from the first screen of the MVP, because retrofitting either means touching every component.

### Numbers, dates and currency

- All formatting uses the browser's built-in `Intl` functions (the same exist on the server): numbers, currency amounts, dates, times, relative times ("3 days ago"), lists and alphabetical sorting. No formatting tables are shipped or maintained by the platform.
- **Date-times** are shown in the user's time zone. **Business dates** (an invoice date, a due date) are calendar days and are never shifted by time zone (decision 024).
- **Currency** is formatted from the amount's own currency code, in the user's locale: the same amount reads `€1,234.50` for one user and `1.234,50 €` for another.
- **Digits.** Some Arabic locales default to Arabic-Indic digits (٠١٢٣). Business users often prefer Western digits in documents. A tenant setting chooses between the locale's default and Western digits; it applies to screens and PDFs alike.
- The calendar is Gregorian. Other calendars (Hijri, for example) wait for a customer who needs them; `Intl` supports them for display.

### Adding a language

| Step | Who | What happens |
| --- | --- | --- |
| 1. Add the language | Staff, in the admin app (platform-wide), or a tenant admin (for their own labels) | The language is created with its direction and plural rules taken from `Intl`. No release of the software is involved. |
| 2. Draft | AI (the high-volume model of decision 023), given the source texts, the context of each (which screen, which record type) and a glossary of terms that must stay consistent | Every missing entry is filled and marked **draft** |
| 3. Review | A native speaker, in the translation screen: source and translation side by side, filtered to drafts | Entries are corrected and marked **reviewed**. Unreviewed drafts can be published, but the language is labelled "machine-translated" to users until review is complete |
| 4. Publish | The same publish as any configuration change (decision 009) | A new release; it can be previewed first and rolled back |

- **Order of building.** The MVP: every built-in text goes through i18next; logical properties only; configured labels as language maps; English and the test language only. Roadmap group F14: the translation screen, adding a language from the admin app, a language per user and locale formats; the Arabic catalogue, drafted and checked by Claude (whether a native reader also checks it is the owner's choice). AI drafting inside the app comes with F13.
- **Export and import.** A catalogue can be exported and re-imported as a spreadsheet-friendly file (CSV) or JSON, for a translator who prefers their own tools.

### Keeping translations complete and honest

- **Missing-translation report.** Every publish lists, for each language the tenant offers, how many texts have no translation and which ones. The builder shows the coverage per language as a percentage. Missing texts do not block a publish (the fallback chain covers them); the report makes the gap visible.
- **Counting in production.** When the running app falls back for a text, it counts the event by text identifier (no content), so the report also shows which missing texts users actually meet.
- **Pseudo-localisation test.** The automated tests run the app in a made-up language generated by machine: every text is replaced by an accented, bracketed and roughly 40 % longer version of itself (`[Šàvé çĥàñĝéš···]`). Any normal-looking English left on screen is text that someone typed directly into the code instead of passing it through translation, and the test fails. The longer texts also reveal layouts that break in wordier languages such as German.
- **A lint rule** rejects visible text written directly in components, so most such mistakes fail the fast gate before the pseudo-localisation test ever sees them.

### What waits

| Item | Why it waits | What v1 already does for it |
| --- | --- | --- |
| Tenants overriding **built-in** text (calling "Save" something else, house terminology beyond their own labels) | Every platform release could then conflict with every tenant's wording; needs the upgrade-preview machinery applied to text | The tenant layer already overrides labels; built-in text sits in the platform layer of the same catalogue structure |
| **Translated data values** (a product description held in several languages on one record) | It changes search, sorting, import, export and history for those fields; no first module needs it | Records keep custom values in a JSON document keyed by field, which leaves room for a per-language value later |
| A hosted translation-management service | No translators to use it yet | Export and import in standard formats |
| Non-Gregorian calendars; per-user choice of digits | No customer yet | `Intl` supports them |

## Consequences

- One library and one message format for every text, in the browser and on the server.
- A new language is data: staff or a tenant add it, AI drafts it, a person reviews it, and it ships through the normal publish with preview and rollback.
- The ICU parser, once adopted, is shipped to the browser, which costs download size that compile-time libraries avoid. It counts against the shell's budget (K6); the MVP does not ship it yet.
- Text names are not checked by the compiler as strictly as with compile-time libraries. The lint rule, the pseudo-localisation test and the missing-translation report cover that gap.
- AI-drafted translations can be wrong in ways only a native speaker notices. Hence the draft/reviewed marking and the visible "machine-translated" label.
- Discipline from the first screen: no visible text outside translation, no "left" or "right" in layout. Both are enforced by lint rules, because retrofitting either is expensive.

## When to revisit

- The first download exceeds its budget because of the translation library (see "What would change this").
- A tenant needs product or catalogue data in several languages: design translated data values together with search (decision 022).
- Several tenants ask to rename built-in terms: build text overrides in the tenant layer with upgrade previews.
- A team of professional translators is engaged: connect a hosted translation service through export and import.
