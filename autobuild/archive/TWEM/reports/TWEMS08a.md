STATUS: DONE

TWEMS08a Documents. The texts of TWEMS08 were applied from `autobuild/failed/TWEMS08.patch` (clean, three-way), compared with the code and TINB2's routes, and three small points corrected. No statement that TWEMS08 is blocked stands in the documents.

## Done when

1. `node tools/verify.mjs --only check`: `verify: pnpm check ok in 61.0 s`, `verify: ok in 61.1 s`.
2. The sections and rows exist (`## Website chat client (track TWEM)` and the package table row in `docs/ARCHITECTURE.md`, `## Use the widget client` in `docs/HOWTO.md`, `## Final build, track TWEM` as the last section of `docs/BUILD_REPORT.md`, the `| TWEM |` row of `autobuild/UI_DEFERRED.md`): item 4 checks each and passes.
3. `THIRD_PARTY.md` has rows for `packages/inbox-widget-client/src/client.ts` and `tools/build/widget.mjs`, and for every other file under `Copied files:` in the reports; unchanged.
4. `node autobuild/steps/twem-checks.mjs code TWEMS08a`: `code TWEMS08 ok`, exit 0.

Verify (`pnpm verify`, after the last edit): exit 0; `Test Files 1535 passed | 27 skipped (1562)`, `Tests 58546 passed | 50 skipped (58596)`, `verify: ok in 1200.5 s`.

Also run: `pnpm build:widget`: `KW2: 5638 bytes gzipped of 15360`, as the build report says.

## Corrected in the texts of TWEMS08

- `docs/HOWTO.md`: not every rejected send stays in the list as `failed`; `invalid_input` and `not_started` add nothing.
- `docs/ARCHITECTURE.md`: the parts table now names `src/errors.ts` and `src/index.ts`.
- `docs/BUILD_REPORT.md`: the steps line names S08a.
- `docs/DECISIONS.md`: the TWEMS08a line of the brief, at the end of the file.

Deviations: none. The sentence "There is no embed script yet" in TINB2's section of `docs/ARCHITECTURE.md` is another track's line and was left; the new section says a script is built and no route serves it.

Deferred screen: already the `| TWEM |` row of `autobuild/UI_DEFERRED.md`.

Rule 14: nothing generic in this step

Copied files: none

Skipped: none
