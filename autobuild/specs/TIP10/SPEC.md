# Spec of track TIP10: the code reader

Part 48, industry packs and the unit record (`docs/REQUIREMENTS.md` section 24). Design: `docs/design/part-48.md`; **read sections 8 and 12.1 (screen 10) of it.** A part that stands alone, so that storage, checklists and units share one.

Step ids are `TIP10S01` and so on. Migrations: none. Branch `claude/final-build-tip10`.
Needs: nothing; it can start now. TRNT4, TRNT7, TIP6 and TPREP1 use it.

## Where the track starts

- `packages/ui/src/components`; the frame `Sheet`, `Dialog`, `Input`, `Button`.
- `apps/client/vercel.json` sends `Permissions-Policy: camera=()`: the camera is blocked everywhere today. The local servers and `apps/portal` have headers of their own.
- The content policy allows no `eval`; a reader in WebAssembly needs `wasm-unsafe-eval`, which is not wanted: prefer one in plain JavaScript.

## Rules that hold for every step

- Tenant data only through `getTenantDb`, writes only through `commitChange`, records only through the record store; new tenant tables begin with `tenant_id`, are protected, and have their line in `packages/db/src/tenant-tables.ts`, a row factory in `packages/db/test/tenant-rows.ts` and a case in K1; every job has its K1 case.
- **Neutral words** in code, data, keys and procedure names; an industry's word only in `packages/industry-packs/packs/` and `fixtures/` (check `neutral-words`, TIP1). Nothing in `templates/crm`.
- New feature keys start off and are in no plan. Every procedure and block names one, has its row in K2 and, when part 46 is merged, its class of design 4.4 in the assistant's list. Staff-only code only in the four staff packages.
- Money in minor units with a currency; no tax rate is typed or guessed; times in UTC, a calendar day in the legal entity's zone.
- An event never holds an amount, a name or an identifier. Ids from `newId()`.
- Before writing a piece that is not of this product, look for an installed package, then npm, then GitHub, under MIT, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL; nothing from the projects `docs/SPEC.md` section 4 names nor from n8n; say in the step report what was searched. A copied file gets its row in `THIRD_PARTY.md`.
- The owner's two documents are not in the repository. If you meet a PDF, do not copy, quote or add it; `docs/research/dealership/` is the only source.
- Gates: `autobuild/COORDINATION.md` section 7. Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track; `pg_ctlcluster 16 main start` before a database command. Fix the code, never weaken a test.
- **Screens**: from design section 12 and the parts of `autobuild/designs/vanyre/`, with loading, empty, error, locked and not-connected states, at 360 px, by keyboard and screen reader (WCAG 2.2 AA), with `start` and `end`, texts from the catalog in English and `ar-XB`, one browser test per screen and a scan in both directions. Rights come from the server's `can`; the screen works out none. The shell, the menu's code and the tokens are not changed here (design 12.3). Everyday screens are blocks, settings and staff pages are routes. A picture of each finished screen goes on the owner's page (`docs/REQUIREMENTS.md` section 23).

## Requirements

- **Q48.1001 Component.** `CodeReader` in `@erp/ui`: `{ onCode(text, format): void; formats?; continuous?; label }`. Opens the camera at the press of a button, never by itself; frame, torch where there is one, change of camera; ends the camera on close, on hiding the page and after 60 s.
- **Q48.1002 Ways in.** The browser's own `BarcodeDetector` where it exists, else a package (searched under the licence rule; loaded only when opened); typing always; a hand scanner that types fast and ends with Enter; a picture from the files.
- **Q48.1003 Formats.** QR, Data Matrix, Code 128, Code 39, EAN-13, EAN-8, PDF417 where the package can.
- **Q48.1004 The camera is allowed for our own page only.** `Permissions-Policy: camera=(self)` in `apps/client`, and in `apps/portal` only if a page there uses it; microphone and location stay as they are; a frame from another origin gets nothing; `deploy-config` check extended.
- **Q48.1005 What is read is data.** A code is text of at most 2,000 characters; an address in it is never opened by the reader; the caller decides.
- **Q48.1006 For everybody.** No camera, no permission, permission taken away: a sentence and the field to type in. What was found is said by a screen reader once. All by keyboard, 360 px, right to left.
- **Q48.1007 Test helper.** A pretended camera for browser tests (a stream drawn from a picture), used by TIP6 and part 55.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIP10: 60 pictures read; read wrongly; bytes added to the start of the app | at least 95 %; 0; 0 | `node tools/kpi/industry.mjs --only KIP10 --gate` |

## What changes for people using the app

Nothing at release: no screen uses it.

## Frozen clauses changed

None.

## Browser time

`pnpm test:e2e` is at its limit (`autobuild/CHAIN.md`). This track has at most 60 seconds of it: one flow per file, all other states by component tests. The step that writes a file measures it and records the seconds; a file over its budget is made faster, the limit is never raised and no other file is slowed.

| File | At most |
| --- | --- |
| `e2e/code-reader.spec.ts` | 15 s |
| Together | 15 s |

## Owns, and shared files

`packages/ui/src/components/code-reader/**`.

## Out of scope

What a code means (the caller), reading text from pictures (TIP6).

## Decisions taken by default

- A sound only when the device allows it; the word on the screen is what counts.
- No picture leaves the device.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. Every review is done by an agent that did not see the work. A review on Fable is done before the merge; when the account's Fable usage is above the limit of that section, it is done on Opus and written to `autobuild/FABLE_OWED.md`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIP10S01 | Search for a package, and the component's frame | build | report of the search; types; typing and hand scanner | Opus, high | Opus, high | 1001 1002 |
| TIP10S02 | Camera and browser's own reader | build | start, stop, 60 s, hidden page | Opus, high | Opus, high | 1001 1002 |
| TIP10S03 | The package as the second way | build | loaded on opening; formats | Opus, high | Opus, high | 1002 1003 1005 |
| TIP10S04 | Header for our own page | build | both apps, local servers, check; reviewed as a change of security headers | Sonnet, medium | Opus, high | 1004 |
| TIP10S05 | States, accessibility, pretended camera, 60 pictures | test | component and browser test, KIP10 | Opus, high | Opus, high | 1006 1007 |
| TIP10S06 | Integration, acceptance and documents | accept | `main` merged, `pnpm verify`, `pnpm test:e2e`, KPIs, `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, decisions | Sonnet, medium | Opus, high | 1001 |
