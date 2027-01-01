# TBLK4S14 · Documents

## Outcome

Whoever declares the next setting or ships the next page finds how, whoever runs the product knows what to do with a wrong page, and the report says what the track brought.

## Read

- autobuild/SPEC.md; the reports of this track; docs/ARCHITECTURE.md, the track's section (TBLK4S12)
- docs/HOWTO.md "Blocks first: before you code a screen or add a block", "Declare a module setting", "Show a module's settings", "Add a settings page with a form drawer (track TUI06)"; docs/BLOCKS.md (head, one block's section, "Gallery page and browser test"); docs/RUNBOOK.md (its contents and one section on switching a feature); the last section of docs/BUILD_REPORT.md
- the code for exact names: packages/settings-registry/src/bound.ts, packages/module-registry/src/settings/*, packages/runtime/src/standard/index.ts, apps/client/src/pages/*

## Owns

- docs/HOWTO.md: two new sections, titled exactly `## Settings that already have a table` (after "Declare a module setting") and `## Add a standard page` (after "Hand-coded screens: the list and its check"); in "Show a module's settings" and "Blocks first" the sentences that no longer hold (own-pages.ts, `page`, `elsewhere`, "A module's settings are never a page of their own")
- docs/BLOCKS.md: section `## Settings of a module` and `settings` in the list of the standard set; docs/RUNBOOK.md: a section `## A page of the app that is wrong`; docs/BUILD_REPORT.md: `## Final build, track TBLK4`; docs/DECISIONS.md, lines at the end. What other tracks wrote is not rewritten.

## What stands in them

- **Settings that already have a table:** when to bind and when to declare; one short example; what is refused and where (declaration, `pnpm modules:catalogue`); `answer` and unknown members; `paths`; the commands; that rights are the procedures'
- **Add a standard page:** the file, its texts, its ids and ids.json, the line in index.ts, the route file, `back` and `links`, `loadData`; the line in blocks-first-allow.json that goes and the ceiling with it; what the test says when it is red; that names and ids are permanent
- **Runbook:** a shipped page is wrong: correct it for one customer (publish a page `x_std_<name>` in the customer's workspace) or for all (`std_<name>` in a template version), both without a deployment; a customer's own version is wrong: `?standard=1`, then back in the builder; a fault in the code: the roll-back of a deployment. The key `settings.module` must be in the plans before the first module whose values live in the registry is switched on; `blocks.general` per plan or per customer, and what happens to pages when it goes off
- **Build report:** steps with their result, the KPI table of TBLK4S13, what changes for people using the app, what is not verified, `Deploy: nothing`, that no frozen clause changed, the verdict of the review on Fable by one sentence

Short sentences, plain words, no history of how it was built. Every command and path is tried or looked up. No step to a fault of main in any document.

## Done when

- each title stands exactly once in its file, and every path, name and command in the new text exists
- only lines were added to docs/DECISIONS.md and docs/BUILD_REPORT.md
- the report has `For the chain session:` with what the lane and the other tracks must do (lines of TBLK4S12, brought up to date)
- the gate's commands exit 0 (no code changes; the closing's whole run on GitHub has the documents too)

## For the reviewer

Follow both recipes as someone who knows nothing else, in a scratch copy: a made-up bound module and a made-up page. Does every command work, is every name right? Correct the text.
