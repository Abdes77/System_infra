# TBLK1S10 · Documents

## Outcome

Whoever builds the next screen or names the first view finds how to do it, and the report says what the track brought.

## Read

- autobuild/SPEC.md; the reports TBLK1S01 to TBLK1S09; docs/ARCHITECTURE.md section `## Blocks first: the check and the names (track TBLK1)` (TBLK1S08)
- docs/HOWTO.md "Blocks first: before you code a screen or add a block", "Add a check", "Declare a module setting", "Add a settings page with a form drawer (track TUI06)"
- the last section of docs/BUILD_REPORT.md (form); tools/checks/blocks-first.mjs, packages/module-registry/src/{view,operation}.ts, tools/modules/catalogue.ts (names must be exact)

## Owns

- docs/HOWTO.md: two new sections after "Blocks first: …", titled exactly `## Hand-coded screens: the list and its check` and `## Name a module's view or operation`; in "Add a settings page with a form drawer" the paths that moved; in the list "Commands" the line of `pnpm modules:catalogue`
- docs/ARCHITECTURE.md (the track's section, where it no longer matches; and the line "**Shared parts** (`views/settings/parts/`)", which names `return-focus.ts`, `controls.ts` and `problem.ts` at their old place: they are in `@erp/ui/page-parts` and `@erp/ui/problem` now, and `FormDrawer` and `PageFrame` there only pass in the texts), docs/BUILD_REPORT.md (new section `## Final build, track TBLK1`), docs/DECISIONS.md (lines at the end if you decide something). What other tracks wrote is not rewritten.

## What stands in them

- **The list and its check:** what counts as hand-coded; what to do when the check is red, by sentence: make it from blocks, a `stays` line with its reason, or until TBLK12 is archived `"track": "TBLK12"` with `"added"`; the ceiling goes down with every converted screen, in the same change; what to do when a merge of main conflicts in the file
  (keep both sides' lines, count again); `--count` and `--blocks`; where the figure shows.
- **Name a view or operation:** where the file goes (tenant, staff), one short example of each, what is refused, that a name is permanent (`retired: true`), when to declare `confirm` or `quiet`, `pnpm modules:catalogue`, and that rights come from the procedure's `meta`. It says that views get their server side with TBLK2, operations with TBLK3.
- **BUILD_REPORT:** steps with their result, the KPI table of TBLK1S09, commands that prove it, what is not verified, the frozen clause changed, what changes for people using the app (nothing), `Deploy: nothing`.

Short sentences, plain words, no history of how it was built. Every command and path is tried or looked up.

## Done when

- the three titles stand exactly once in their files and every path and command named in the new text exists
- the report has `For the chain session:` with: TBLK2S11 (Fable) must also read apps/client/src/module-call.ts, apps/admin/src/module-call.ts and their wiring in apps/client/src/api.ts, because design section 5 has that review examine that no string of the configuration becomes a procedure except through the catalogue; and with what the other running tracks must do when they merge main (a line for each coded screen) and what design section 11 or docs/HOWTO.md says that no longer fits
- only lines were added to docs/DECISIONS.md, and no line of another track is changed in the other files but the "Shared parts" line of docs/ARCHITECTURE.md
- `node tools/verify.mjs --only check` exits 0 (nothing else runs here: no code changes; the full verify of TBLK1S09 is of this code, and the closing's run on GitHub has the documents too)

## For the reviewer

Follow both recipes as someone who knows nothing else, in a scratch copy: does every command work, is every name right, is a sentence of the check missing? Correct what is wrong in the text.
