# TPREP1S01 · The document of a checklist, pure

## Outcome

The new package `@erp/preparation` says what a checklist document is and judges answers, with the same functions in the browser and on the server. It also holds the two neutral checklists a company finds at the start. Nothing uses it yet.

## Begin here (second issue of this step)

The code was built already; only the full verify could not end, because the environment stops every process tree after 7,200 s. Put it back with `git apply autobuild/failed/TPREP1S01.patch` (leave out what it holds under `autobuild/`), then `pnpm install --offline`. Compare it with this brief, repair what is missing, do not build it anew. The full verify now runs in parts (`TPREP1-common.md`, "Proof", points 4 and 5). The first run ended with 9 red tests in 6 files, all green when run alone: `server-admin/test/export-delete/export-delete`, `server/test/intake/sources/airtable-connector`, `server/test/intake/collect`, `server/test/share/wired` (each 5.0 s, its time limit), `server-admin/test/restore/imports` and `server-admin/test/revenue/deletion` (cause not confirmed). Name them in the report. If one is red again, find its cause and write it down; a red run is never left out of the report.

## Read

- `autobuild/steps/TPREP1-common.md`; its table "What is built on" is this track's list of existing code. Check each name in it with `grep` and write into your report which of them you found changed.
- `docs/design/part-50.md` 4.1, 5.1 (the first two points under the code block), 10 (the last paragraph), 12; `autobuild/SPEC.md` Q50.101, Q50.105, Q50.123
- `packages/units/` as the pattern of a pure package (`package.json`, `tsconfig.json`), its lines in `tools/checks/layout.mjs:39` and `.dependency-cruiser.cjs` (`grep -n units`)
- How a language map is declared and limited: `grep -rn "LocalizedText" packages/config/src/contract.ts`

## Owns

- `packages/preparation/**` (new): `src/checklist.ts`, `src/defaults.ts`, `src/index.ts`, `test/`
- one line each in `tools/checks/layout.mjs`, `.dependency-cruiser.cjs` (and the lists beside them that name every package), `pnpm-lock.yaml` through `pnpm install --lockfile-only` and `pnpm install --offline` (no new package from outside)
- one entry in `docs/DECISIONS.md`: TPREP1 runs the full verify in 11 parts (typecheck, lint, check, 8 shards), every part, all green on the same code, because one whole run needs about two hours here and the environment ends a process tree after 7,200 s; no limit, test or check changed

## Do not change

- Every other package. No database, no React, no `node:` import in `src/`: the package runs in the browser.

## Interfaces

- The types of design 4.1, word for word, and `checklistDocSchema`; `parseChecklistDoc(input): ChecklistDoc` (issues with path and code, never a message with a value).
- `AnswerValue`, `Answer = { state, value, note }`; `checkAnswer(item, answer): Issue[]`: the value fits the kind, a number its limits and decimals (numbers travel as strings, no floating point), an option exists, text at most 4,000 characters, a note 2,000. `not_applicable` needs a note and is refused with `may_not_apply` where `mayNotApply` is false.
- `incomplete(doc, answers, photos, { photosPossible }): { itemKey, missing: 'answer' | 'note' | 'photo' | 'two_answers' }[]`: a photo counts while it is neither set aside nor refused by the scan (`infected`, `failed`); one still `scanning` counts. The input is `{ itemKey, setAside, scan }[]`, so that nobody filters before; with `photosPossible: false` photos ask for nothing (Q50.123). `not_applicable` with a note finishes an item of any kind, its photos included.
- `sameKeys(old, next): Issue[]` as Q50.101. It is asked against **every** published version, so an option key that was once removed may never come back with another meaning: **Decided**: an option key kept its meaning when its labels are the same, after trimming, in every language both versions have, and they have at least one in common; else it is another meaning. An item key keeps its meaning with its kind (its label may be reworded). Test each case.
- `checklistSha256Input(doc): string`: the canonical text (sorted members) that S03 hashes; the hash itself is made where `crypto` is.
- `CHECKLIST_LIMITS`: design section 12, checklists only.
- `defaults.ts`: `NEUTRAL_CHECKLISTS: { key: 'neutral.arrival' | 'neutral.before_handover'; name; doc }[]`, English and Swedish, words of no trade.

## Done when

- `pnpm test packages/preparation` passes: every item kind right and wrong, each limit at its edge and one above, `not_applicable` with and without a note and with `mayNotApply: false`, photos asked by `photoWhen`, a photo set aside, refused and still being checked, no photos possible, two answers
- a property test over generated documents: parse, serialise, parse gives the same; `sameKeys(doc, doc)` is empty; a changed kind and a reused option key are always found
- both defaults parse and are complete in both languages
- a bundle for the browser of `src/index.ts` holds no `node:` module (esbuild, as `packages/server/test/portal/shared-path.test.ts` does it)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0`

## Out of scope

- Process templates (4.2, TPREP2), tables, words of a pack, hashing addresses.
