# TIMPUS01b · Limit, setting, and the port of the outside reader

## Outcome

The port through which a document is read exists and nothing fills it; a test proves that no running server can reach the parsers. The
workspace has its setting and its limit.

## Read

- autobuild/steps/TIMPU-common.md; autobuild/CORRECTIONS.md 1 to 6; autobuild/SPEC.md Q40.475; docs/design/part-40.md 15.1, 15.2, 15.4; docs/design/part-40-documents.md D16
- docs/HOWTO.md: "Add a limit key", "Declare a module setting"; packages/server/src/intake/settings.ts; `ownSends`, `inheritedSends`, `keepSends` in packages/server-admin/src/restore/intake.ts
- packages/intake-docs/src/{types,limits,read}.ts, packages/intake-docs/test/node-runner.ts; the rules on `intake-docs` in .dependency-cruiser.cjs

## Owns

- packages/server/src/intake/document-reader.ts (new), `settings.ts`; packages/server-admin/src/restore/intake.ts (the setting) and its test
- packages/config/src/intake-limits.ts and its test; packages/i18n/locales/{en,ar-XB}.json, packages/server/src/assistant/locales/en.json; docs/SETTINGS.md
- packages/server/test/intake/{document-stand-in.ts,document-reader.test.ts} (new), settings.test.ts; .dependency-cruiser.cjs (one rule that forbids)
- docs/DECISIONS.md (one line: Q40.482 falls away for this track, parsers and canvas go into the reader's image, 15.9 and TIMPUR Q40.709)

## Do not change

- As TIMPU-common.md says. No `document-reader.ts` under `adapters/` (TIMPUR's)

## Interfaces

**The limit** `documentPages: { key: 'intake.document_pages', default: 50 }` in `INTAKE_LIMITS`: pages of one document the model may read; 0 is none; a value above 500 counts as 500.

**The setting** `documents.sends` of the module `intake`: choice `all`, `text`, `none`, default `all`, `tenantEditable`, scopes preset and tenant. One function
`documentSends(aiSends, documentSends): SendSetting` beside `mayLeave`: `none` unless `mayLeave(aiSends, 'document')`. The help text says that `ai.sends` rules over it, and that with `none` also the tables
found in a document stay out of the questions about the mapping (CORRECTIONS 17). The restore hook keeps the stricter side of `ai.sends`; it does the same for this one.

**The port**, types only of `@erp/intake-docs`. `DrawInput` and `DrawnCuts` are those of `drawCuts`
(TIMPUR's Q40.700: `{ bytes, page, width?, turn?, cut: 'none' | 'bands' | 'whole' | { strips }, places?: { box, margin? }[], signal? }` and
`{ page, turn, width, height, pieces: Band[], places: { jpeg, width, height }[] }`), written here until the package exports them (TIMPUS10):
```ts
/** `readDocument` and `drawCuts` of `@erp/intake-docs` with TIMPUR's runner already given. A rejected call: no machine now. */
export interface OutsideReader {
  read(input: { bytes: Uint8Array; hint?: 'text' | 'html' | 'eml'; resume?: DocResume; signal?: AbortSignal }): Promise<DocResult>;
  draw(input: DrawInput): Promise<DrawnCuts>;
}
export function setOutsideReader(reader: OutsideReader | null): () => void; // answers how to undo it
export function hasOutsideReader(): boolean;
export async function readWithReader(…): Promise<{ ok: true; … } | { ok: false; code } | { away: true }>;
```
`readWithReader` is the only way server code asks for a reading: no reader, or a rejected `read`, is `away`; codes outside the known list become `corrupt`; `detail` is
dropped everywhere; page, line and table numbers, counts and `format` are checked against `DOC_LIMITS`' figures (copied as own constants with a test that
holds them alike); what does not fit is `corrupt`. It throws nothing a stranger wrote. The comment on the port says who fills it and that there is no fallback.

**The stand-in** (tests only), `document-stand-in.ts`: `realReader()` whose `read` is `readDocument` with
`nodeRunner()` and whose `draw` answers prepared JPEGs (no `cropPlace`: it leaves the package); `scriptedReader(…)` that answers given results, late,
twice, rejects, or never settles until its signal ends it.

**Nothing reaches the parsers**: `document-reader.test.ts` walks the production code as `timpu-gate.mjs outside` does, and `.dependency-cruiser.cjs`
gets one rule that forbids every folder but `packages/intake-docs` (tests excepted) `packages/intake-docs/src/process/` and `@erp/intake-docs/process`. Nothing is allowed by it.

## Done when

- `timpu-gate.mjs tests packages/server/test/intake/document-reader.test.ts packages/server/test/intake/settings.test.ts packages/server/test/settings-module/registry.test.ts packages/config/test/intake-limits.test.ts` passes
- `timpu-gate.mjs tests packages/server-admin/test/restore/intake.test.ts` passes: a restore never loosens either setting
- `node autobuild/steps/timpu-gate.mjs outside`, `fences` and `phases` exit 0
- The report holds `Screens owed:` (the plan tab of the staff app lists none of the import's limits today)

## Out of scope

- Filling the port; the turn of the mapping (TIMPUS04).
