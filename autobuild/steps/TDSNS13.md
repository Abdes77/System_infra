# TDSNS13 · Documents: design packs in ARCHITECTURE, "How to add a design pack" in HOWTO, the deferred pickers, decisions, Fable-owed rows

## Outcome

The next builder and the owner can find what track TDSN built and add a pack by following the
documents alone. Every fact comes from the code as TDSNS01 to TDSNS12 left it, their reports and
their `- TDSNS0n:`/`- TDSNS1n:` lines in `docs/DECISIONS.md`: copy names, paths, commands and
reasons exactly; invent nothing. Shared documents get new sections and lines only
(`autobuild/CHAIN.md` rule 4); a check counts removed lines. TDSNS14 checks these documents again.

1. **`docs/ARCHITECTURE.md`**, a new last section `## Design packs (track TDSN)`: a pack is data
   (`packages/config/src/design/packs/*.json`, schema 1 and its closed value grammar, why no value
   can carry CSS of its own); the browser entry `@erp/config/design` and the schema entry
   `@erp/config/design/schema`; `designVariables(pack, mode)` writes only what differs from
   `default`, so `styles.css` stays the source of today's look; `AppliedDesign` (with its `mode`)
   mirrored in `@erp/ui` (`ThemeProvider` `design`, `data-design`, the class `dark` and
   `colorScheme`, branding colours on top, no remount); `AppShell` `layout` and `sidebarVariant`;
   the tokens, the run-time shadow variables `--design-shadow-*`, and the `design-colors` check with
   its exception file; the selection: `platform.design_settings`, `platform_api.design_default`,
   `tenant.design_settings`, `designOf`, the feature `design.packs`, the staff permission
   `design.manage`, the procedures `design.settingsGet`, `design.settingsSet`, `design.platformGet`,
   `design.platformSet`, the `design` member of `/api/branding/colors`, the two `/api/design/default`
   routes; how each app reads it; the test helper `withPlatformDesignPack`.
2. **`docs/HOWTO.md`**, a new section `## How to add a design pack`: copy a pack file under
   `packages/config/src/design/packs/`, its key equal to the file name, every colour token in both
   sets, the value grammar; register it in `registry.ts`; its name under `common:design.packs.<key>`
   in `packages/i18n/locales/en.json`, then `pnpm i18n:test-language`; the contrast pairs of the
   second pack's test (copy that test for the new pack); `pnpm test packages/config/test/design` and
   `pnpm verify`; a new token means `DESIGN_COLOR_TOKENS`, `styles.css` (`:root`, `.dark`,
   `@theme inline`), `default.json` and the compile test together; the shadow limit: shadow
   utilities read `--design-shadow-*` whole, so a shadow colour utility (`shadow-<colour>`) has no
   effect and is not used; a hard-coded colour is refused by `design-colors` and an exception needs a
   reason in `tools/checks/design-colors-allow.json`; staff then choose it with `design.platformSet`,
   a workspace with `design.packs` with `design.settingsSet`.
3. **`autobuild/UI_DEFERRED.md`** (the trunk's list), a new block at the end in the style of the
   blocks before it: a line `Design packs (track TDSN, 11 December 2026):`, the table header
   `| Track | Step | What the screen must do | API procedures |`, and two rows:
   `| TDSN | TDSNS09 | Admin app: a Design page for staff holding design.manage …` (lists the built-in
   packs by their catalog names with a preview of their colours, shows and sets the platform
   default, applies it live) `| design.platformGet, design.platformSet |`, and
   `| TDSN | TDSNS08 | Client app: Settings, Design, for members with customize in a workspace with
   design.packs …` (choose a pack or "the platform default", optionally its light or dark mode, the
   app switches live by refetching `['branding']`) `| design.settingsGet, design.settingsSet |`.
4. **`autobuild/FABLE_OWED.md`** (the trunk's list), rows in its table and column style, with the
   commits from `git log --format=%h --grep='^TDSNS10'`: `| TDSN | TDSNS10 | Independent review,
   section 12 (design selection: settings, permission design.manage, feature key design.packs, the
   tenant table, the definer function and the public pack routes) done on Opus at high; Fable second
   look owed | … |` and `| TDSN | TDSNS10 (review) | Review of the TDSNS10 repairs (done on Opus at
   high) | … |`; and, only if `autobuild/PLAN_REVIEW.md` says a critic that would have been Fable ran
   on Opus, a row `| TDSN | plan (completeness critic) | … |`.
5. **`docs/DECISIONS.md`**: `- TDSNS13:` lines at the very end (at least: why the pickers wait for
   the owner's mockups).

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Read

- `autobuild/SPEC.md`; the `- TDSNS01:` to `- TDSNS12:` lines at the end of `docs/DECISIONS.md`
- `autobuild/reports/TDSNS01.md` to `TDSNS12.md` (Deviations, names)
- `packages/config/src/design/types.ts`, `registry.ts`; `packages/ui/src/theme/design.ts`;
  `tools/checks/design-colors.mjs` lines 1 to 30; `packages/server/src/design.ts` lines 1 to 30
- `docs/HOWTO.md` "Add a feature key" (style); the last section of `docs/ARCHITECTURE.md`; the last
  block of `autobuild/UI_DEFERRED.md`; the first 12 lines of `autobuild/FABLE_OWED.md`

## Owns

- `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/DECISIONS.md`, `autobuild/UI_DEFERRED.md`,
  `autobuild/FABLE_OWED.md`, as described above (this brief names them; builder rule 11 otherwise
  keeps builders out of `autobuild/`)

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: code, tests and checks
  (`packages/`, `apps/`, `tools/`, `e2e/`, `templates/`), `docs/contracts/**`, `docs/security/**`,
  `docs/acceptance/**`, `docs/BUILD_REPORT.md` (TDSNS14's), `CLAUDE.md`, `docs/README.md`, the
  owner's documents; any line other tracks wrote.

## Interfaces

- Consumes: the code and the reports of TDSNS01 to TDSNS12.
- Provides: the documents the acceptance (TDSNS14), the track session and later tracks read.

## Done when

- `pnpm verify` exits 0.
- Every check of this step in `autobuild/plan.json` passes: no line removed from the five documents,
  the two headings present once, the named terms present in them, the UI_DEFERRED and FABLE_OWED
  rows present, at least one `- TDSNS13:` line.

## Out of scope

- Code and tests; the build report section (TDSNS14).
