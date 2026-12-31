STATUS: DONE

# TUI10S06b · A page left empty goes, and so does a way to a page the person does not get

New: `packages/config/src/page-rest.ts` (`LAYOUT_BLOCKS`, `ONE_WAY_BLOCKS`, `isLayout`, `closePages`). `packages/config/src/resolve.ts`: `trimBlocks` says whether it left a node out, `pagesFor` hands that on, `resolve` calls `closePages` once, before home page and navigation; `pagesAsStored` gives the pages before it.

## Done when

- `node autobuild/steps/tui10-checks.mjs beside packages/config/test packages/blocks/test/page-rest.test.ts packages/blocks/test/setting-ties.test.ts packages/permissions/test/matrix/part-ts10a-pages.test.ts packages/server/test/isolation/config-resolved-pages.test.ts packages/server/test/permissions packages/server/test/print/legal-entity.test.ts packages/runtime/test/device`: exit 0, `Test Files 91 passed (91)`, `Tests 2434 passed (2434)`, "typecheck, lint, check and the tests passed". This was the second run; the first was red, see `Finding:` one.
- (b) and (a): `packages/config/test/resolve-emptied-pages.test.ts`, 43 tests, with every case the brief names. The last holds `resolveConfig` against a slow model of the two rules on 400 made stacks, with the objects in another order (fast-check, awaited, fixed seed); it also asserts that more than 100 pages went and more than 100 stayed.
- Portal: a case in `portal-resolve.test.ts` (button to a page of members only, a page that was only that way, an emptied page). Preview: three cases in `resolve-preview.test.ts` ("View as", a page only the draft has, a target the draft took away). `pagesAsStored`: with and without a hidden field in `resolve-emptied-pages.test.ts`. The input of every case is frozen.
- `packages/blocks/test/page-rest.test.ts`: all 14 standard blocks are decided as layout or content (all, because `tabs` does not declare its slots), all 6 with events as one-way or not; `LAYOUT_BLOCKS.text` fits the schema of `text`.
- Matrix: `part-ts10a-pages.test.ts`, 24 cases more (4 ways × 3 ways to hide × 2 readers), the number in the head. API: `config-resolved-pages.test.ts`, id, key, title, menu label and button labels of three pages that went are nowhere in the answers of two members, the admin's is as stored, first and cached answer. Print: `legal-entity.test.ts`, a report page left empty is refused with `print_template_missing`, as one that never held a report.
- `pnpm kpi:k2 --gate`: exit 0, `K2: 100% (22672 of 22672 matrix cases pass, 0 fail`.
- `node tools/checks/frozen.mjs`: exit 0, `53 frozen files match the manifest`. Changed frozen files: `docs/contracts/configuration.md` (§5.6 at its end, §5.9 one clause) and `packages/config/test/contract/resolve-cases.json` (five cases, the document `emptied`, one sentence in `about`; no expected value of an earlier case changed).

Verify: exit 0 in 2772 s

Test tenants in `erp_test` before and after pruning (then `vacuumdb --analyze`): K2 gate 321 and 321 (none past the five-minute cutoff; a run some minutes earlier had deleted 176), full verify 368 and 324.

Seen: templates/crm: nothing changes. Old and new `resolveConfig` gave the same JSON for admin, sales, viewer, all roles and no role, each with all features, none and `core` alone, as members and as portal.
Seen: the golden file: nothing changes, `resolve-golden.test.ts` is green with the file untouched; so are the hashes of `access-rules.test.ts`.
Seen: time of `resolveConfig` on templates/crm, viewer, 300 calls in turn, four rounds: 2.8 to 3.7 ms before, 2.8 to 3.9 ms after.
Seen: twelve faults planted one at a time each turned at least one test red, among them the nine of the brief: text with words as layout 3 red, page stored empty dropped 22, `lost` not set for a role 12, one round only 21, `openModal` forgotten 1, unbound button removed 1, home page and navigation before the closing 37, `pagesAsStored` closed 1 (each of its two branches), portal left out 1; besides: preview left out 2, an emptied `on` kept 16. The files were restored to the same hash.

Hand over: for TUI10S06c, events that can now arrive unbound although the page stored an action: `list` `rowClick` and `create`; `board` `cardClick`; `calendar` `open` and `create`; `detail` `edit`; `form` `saved` and `cancelled`. The `on` member is absent when its last event went. A `button` never arrives without its `click` by this rule; one stored without an action still does.

## Findings

Finding: the first `beside` run was red on one untouched test, `packages/server/test/permissions/harden-t12d.test.ts`, "cannot strip or raise anybody, in no preview of a draft that would allow it either": `Test timed out in 5000ms`. After pruning it took 2.2 s alone, and it passed in the second `beside` run and in the full verify. It ran beside typecheck, lint and check on an unpruned database; I did not establish the cause beyond that.
Finding: by reading, not run: when the label of a tab holds a formula over a hidden field, §5.9 takes the tab out of `settings.tabs` but its blocks stay in `slots`. They are content by the contract's sentence, so such a page stays although the browser draws no tab for them. Not in this step's rules.
Finding: `print.button` keeps the id of a page the person does not get in its setting `templatePageId`; the brief covers actions only, and the block shows nothing then (TUI10S01).

## Deviations

Deviation: `packages/config/package.json` and `pnpm-lock.yaml` changed: `fast-check` (`catalog:`, 5.0.1, already in the workspace) is a development dependency of `@erp/config`, for the test the brief asks for.
Deviation: `resolve` keeps the list of pages from before the closing when nothing was taken, so that `pagesAsStored(result)` stays the same object as `result.pages` for whoever has no hidden field, as an existing matrix test asks.

Existing code (rules 14, 15): nothing searched, the step is platform-specific configuration code. Five default choices are in `docs/DECISIONS.md` under TUI10S06b.

Skipped: none.
