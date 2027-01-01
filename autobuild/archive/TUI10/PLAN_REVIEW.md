# Review of the plan of TUI10

23 December 2026. Three critics on Opus at high who had not written the plan: A completeness and architecture, B step design, C model, effort and cost. 43 findings; each was checked against the code. 41 applied, A11 fell away with A4, C10 rejected by the track session. Step ids below are those of the plan after this round (20 steps; before: 18).

## A: completeness and architecture

- **A1** (MUST) Applied: DU10.7, TUI10S02, reviewed on Fable. Confirmed: `outputs.ts:439`, `render.ts:114`, `export.ts:154`, `procedures/print.ts:392`, `procedures/reports.ts:175` leave `attributesHash` out, `me.ts:75` passes it.
- **A2** (MUST) Applied by cause: TUI10S04 builds a report file from the person's `config.pages` instead of `pagesAsStored`, so filter and sort follow the page. Cases named.
- **A3** (MUST) Applied by the same change; TUI10S04 makes the oracle of part 10B stricter (block absent), under Fable review, and writes the change of rule into `docs/design/part-10.md` section 11, the oracle's head and `docs/DECISIONS.md`. Row 76 is quoted in the SPEC; the chain session strikes the row.
- **A4** (MUST) Applied: TUI10S03 cleans the configuration (data `setting-ties.ts`, configuration.md 5.9 with its record line, Fable review). `trimmed` is dropped everywhere. The print lists (`print.lines`, `print.fields`, `print.totals`) have the same trace and are covered too.
- **A5** (MUST) Applied: DU10.8 in TUI10S04 (`sent` names); TUI10S13 tests that page and file agree.
- **A6** (MUST) Applied: SPEC "Rows 73 and 76", row by row; `packages/server/test/print/starters.test.ts` in TUI10S17 proves starter, publish and print.
- **A7** (MUST) Applied: only `outputs.tsx` stands in `screens/`, with `default`, `loadData`, `access`; dialog and entry in `apps/client/src/outputs/`. The list of features is order 134 on the board; nothing waits for it.
- **A8** (SHOULD) Applied: TUI10S05 gives `data` the record types and the zone in the prefetch; TUI10S12 tests the keys on a date-time range.
- **A9** (SHOULD) Applied: TUI10S06 checks the final text and draws exactly it; `<style>`, `@import` and the four picture types are named.
- **A10** (SHOULD) Applied: the body scrolls in a named region, one line says the PDF divides it, a two-page case in gallery and pictures.
- **A11** (SHOULD) Falls away with A4: no `trimmed`, a builder's own mistake still shows the placeholder.
- **A12** (SHOULD) Applied: `FORBIDDEN` has its text in TUI10S01; "Attach" needs `files.attachments` and the update right in TUI10S08; the gallery gets the feature in TUI10S06.
- **A13** (SHOULD) Applied: DU10.9 in TUI10S04; the equality test of TUI10S12 covers it.
- **A14** (SHOULD) Applied: the sentence is gone; the field's error says which period still applies (TUI10S13).

## B: step design

- **B1** (MUST) Applied: a cut-off run counts only with both halves of the suite, exit 0, own totals, same code (`e2e-1`, `e2e-2`); TUI10S19 says plainly when one run does not fit. No limit raised.
- **B2** (MUST) Applied: TUI10S18 runs both whole browser suites, where it can repair; TUI10S19 uses the readings when the code is the same.
- **B3** (MUST) Applied: `e2e/print/document-frame.spec.ts` runs the corpus in Chromium (TUI10S06, S18), counted in the 60 s.
- **B4** (MUST) Applied: TUI10S11 (models without parser, one package) and TUI10S12 (frame and table). Boundary and prefetch need no change for `trimmed` any more.
- **B5** (MUST) Applied: gate note, the three rows with their form, the K1 line and every command stand in TUI10S19.
- **B6** (MUST) Applied: `tui10-checks.mjs shell` builds, compares with the start and looks for the two markers; in the gates of S06, S07, S09, S12 to S15, S19.
- **B7** (MUST) Applied: a gallery page with `print.button`, the e-mail page in walk 1, `print-button` among the pictures.
- **B8** (MUST) Applied: the script walks up to `pnpm-workspace.yaml` and finds archived reports.
- **B9** (SHOULD) Applied: TUI10S11 depends on S04 (and so on S02 and S03), S13 on S08.
- **B10** (SHOULD) Applied: SPEC "Seconds", 51.9 of 60 s, per surface; walk 2 stays in the draft and discards it.
- **B11** (SHOULD) Applied: `verified` and `lines` first in every gate.
- **B12** (SHOULD) Applied: `Hand over:` in TUI10S01; the track session sends it on.
- **B13** (SHOULD) Applied: `lines` with `review:` asks the review report once there is one.
- **B14** (SHOULD) Applied: `verified` also takes the same verify in parts, all six with exit 0 on the same code. No list of known failures.
- **B15** (SHOULD) Applied: greps over ARCHITECTURE, HOWTO and RUNBOOK in TUI10S20; `seeds` in the gate of TUI10S17.

## C: model, effort and cost

- **C1** (MUST) Applied: SPEC "For the track session only"; `rights` in the gate of TUI10S19 is red without a Fable review or its owed line.
- **C2** (MUST) Applied in TUI04's form: `fable` stays in `plan.models` (the plan check asks for it), and the section says which four agents may run on it. TUI02's form would need a replan before each of three reviews.
- **C3** (MUST) Applied: `Rights changed:` in S17 and S18, checked by `rights`.
- **C4** (MUST) Applied: the builder's registry moved to TUI10S09; TUI10S07 stays in one package on Sonnet.
- **C5** (MUST) Applied: TUI10S10 (draft preview) on Sonnet at medium. The document block names its row of the table: across packages.
- **C6** (SHOULD) Applied: parameters and export are one step, TUI10S13.
- **C7** (SHOULD) Applied, see B11: cheap checks first, browser runs last.
- **C8** (SHOULD) Applied: `beside`, one static lane beside the tests (81 s in a trial). K2, browser, seed and full verify run alone; no limit raised for the load.
- **C9** (SHOULD) Applied: the full verify is the last item of "Done when", and nothing runs after a green one on an unchanged tree.
- **C10** (SHOULD) **Rejected** (track session): no check is skipped in the review gate because an earlier gate passed. Every check runs as often as planned; the time it costs is accepted.
- **C11** (SHOULD) Applied: `wait` returns after four and a half minutes.
- **C12** (SHOULD) Applied: SPEC "Sizes, read from the mock-ups"; the briefs name the table.
- **C13** (SHOULD) Applied: greps in place of whole reports, the heading for HUMAN_TODO, a "For the reviewer" list in S02 to S04.
- **C14** (SHOULD) Applied: `shoot` with `autobuild/steps/tui10-shoot.ts`; each brief names its pictures.

## Warnings of the plan check

- "the last step should be kind accept": the documents come last because `autobuild/CHAIN.md`, "A track session", step 3, asks for the acceptance run and then the refresh of the documents. The last step changes documents only.

## Tried on this machine

`verified` (whole and in parts, complete and with a missing part), `lines` with and without a review, `beside`, `shell` (321.26 kB), `suite` with two halves (green, without the line, with a red test), `floors`, `seeds`, and `shoot` against the running stack. Not run: a real `verify`, `journeys`, `k1`, `fresh`, `rights` and `shots` beyond their refusals, because there is no step to measure yet.
