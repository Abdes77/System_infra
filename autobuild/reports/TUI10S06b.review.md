Reviewed on: fable at high (claude-fable-5-2; high is the effort the plan sets for this review, the session does not show its own effort)

# TUI10S06b review: a page left empty goes, and so does a way to a page the person does not get

Result: the step's code is right and was not changed. One existing assertion had been narrowed by the step and is put back to its full reach; one default the builder wrote into `docs/DECISIONS.md` had no test and has one now. No fault in `packages/config/src`.

Verify: exit 0 in 2396 s

(`.tmp/TUI10S06b-review-verify.log`, kind `review-verify`, tree `802690d0971f76a1` at its first and last line: 2,253 test files and 90,986 tests passed, 63 skipped, none by this step or this review. A first run was cut off by the session's pause and counts for nothing; before this one the test tenants were pruned (`prune-test-tenants.mjs --all`: 2,660 deleted) and the test databases vacuumed and analysed. One finished run, on the tree as it is.)

Frozen contract files changed by the step, each with its `- CONTRACT 2026-12-24` line in `docs/DECISIONS.md` and its hash in `tools/contract-frozen.json` (`node tools/checks/frozen.mjs`: "53 frozen files match the manifest"):
- `docs/contracts/configuration.md` (clause 5.6, the sentences added at its end; clause 5.9, "but for the actions of §5.6"). Read word by word against the brief's point 5 and against `packages/config/src/page-rest.ts`: the same three actions, the `on` emptied so, the `button` with its `click`, the page that lost a node and keeps only `tabs` or a `text` without a word, the repeating, and "stored empty stays". Nothing else in the file changed.
- `packages/config/test/contract/resolve-cases.json` (five cases, the document `emptied`, one sentence in `about`). Compared member by member with `7cb2e82a2`: the 43 earlier cases, the 4 layers and the 12 earlier documents are equal; only `about` and the added members differ. The five cases are those the brief names, each with its counter-case for the role that has the page.

No path the step may not change was changed by this review.

## Problems found

1. Low (an existing assertion narrowed), `packages/server/test/print/legal-entity.test.ts`, "gives a person the field is hidden from no name". Before the step the last line `expect(askedIds()).toEqual([])` covered every call of the test: the two refused report pages and the page with the list. The step added the admin's file of the emptied page, which rightly asks for company names, and cleared the mock after it; so the refusals (now three) were no longer held to ask for no name.
   Changed: `expect(askedIds()).toEqual([])` stands before the admin's call, so the three refusals are counted again, and the clearing stays for the page below. Proof it bites: with the line moved after the admin's call the test is red (`expected [ …(2) ] to deeply equal []`).
2. Low (a default without a test), `packages/config/src/page-rest.ts`, `holdsWords`. `docs/DECISIONS.md` says a word counts "at any depth of the setting"; with the walk cut to the first level all 2,072 tests of the step's fast files stayed green.
   Changed: `packages/config/test/resolve-emptied-pages.test.ts`, in "a text with words is content": a word below the language map keeps the page, blanks and an invisible character there do not. The plant now turns that test red.

## Plants (each alone, then the file put back to the same hash; `packages/config/test`, the matrix file and `packages/blocks/test/page-rest.test.ts`, 2,072 tests)

The nine of the brief, all red:
- a `text` with words as layout: 3 red
- a page stored empty dropped (`lost` not asked): 31
- `lost` not set for a role: 12
- only one round: a page gone by (b) closes no way 16; a button gone by (a) empties no page 21
- `openModal` forgotten: 1
- an unbound button removed: 2
- navigation and home page before the closing: 37; the home page alone: 33
- `pagesAsStored` closed: 1 without a hidden field, 1 with one
- the portal left out: 1

Of my own:
- `lost` not set for a hidden field 18; a taken button is no loss 20; content under a taken button still counts 2; an emptied `on` kept 16; a page that is not in the stack counts as left 29; the stored node changed instead of a copy 2; the pages never the same object when nothing is taken 3; invisible format characters count as words 1; a preview left out 2; "View as" left out 2
- words at the first level only: 0, then 1 (problem 2)
- a node already gone is closed again: 0, and it is no fault: such a node is gone because a node above it was taken, so its page has already lost one, and taking it again changes nothing

## Checked and found right

- `closePages`: one index from page id to the actions that name it, a worklist, no recursion; every removal only removes, so the end does not depend on the order (the fast-check case compares 400 stacks with a model written apart from the code, in another order of the objects, on frozen input, and counts that more than 100 pages went and stayed). What changes is a copy; an untouched page and every untouched part are the same object. Type and slot names like `constructor` and `__proto__` are safe (`Object.hasOwn`, `Object.fromEntries`).
- `resolve`: the closing stands after `pagesFor` and before `homePageId` and `resolveNavigation`; members, portal and both preview results take it by the one call. `pagesAsStored` gives the pages before it in both branches, the short cut too. No block type is named in `resolve.ts`.
- `trimBlocks` sets `lost` for a node left out by a role and by a hidden field alike, in `children` and in `slots`.
- Callers of `pagesAsStored`: only `findTemplate` and `listTemplates` of `packages/server/src/print/template.ts`; a report page left empty answers `print_template_missing` (the code the API gives as `NOT_FOUND`), as one that never held a report, while the admin gets the file.
- The tests assert what they say: `toStrictEqual` on what is left, the boss gets every page as stored in every case, the id, key and title of a page that went are searched in the whole answer; the API test asks twice (first and kept answer) for two members and the admin.
- `packages/blocks/test/page-rest.test.ts`: the 14 standard blocks and the 6 with events are each decided by hand against the registry; the events match the `Hand over:` line of the builder's report (list, board, calendar, detail, form).
- Golden file and the hashes of `access-rules.test.ts` untouched and green; `pnpm kpi:k2 --gate`: "100% (22672 of 22672 matrix cases pass, 0 fail".
- Nothing copied from elsewhere; `fast-check` is the workspace's catalog version as a development dependency of `@erp/config` (MIT); `THIRD_PARTY.md` needs no row. No duplicate of something that exists.

## Seen, not changed

Seen: `print.button` keeps the id of a page the person does not get in its setting `templatePageId` (the builder's finding and DECISIONS line). It was so before this step, the brief limits the step to actions, and the block shows nothing for such a page; taking it out needs a clause of the contract the brief does not name. For a later step: the id of that page is still in the member's answer.
Seen: a `text` whose only characters are Markdown signs (`#`, `---`) or a letter Unicode counts as a letter but draws as nothing (a Hangul filler) counts as words, so its page stays. The rule errs to keeping a page, never to showing more.
Seen: an action to a page that is in no layer of the stack goes for everyone, the admin too (the builder's DECISIONS line); publishing refuses such a reference, so it is met only in a draft's preview.

## Ran

- the step's fast files before and after my two changes: 2,072 passed; the two changed files alone: 51 passed; `biome check` on both: clean
- `node tools/checks/frozen.mjs`: exit 0; `pnpm kpi:k2 --gate`: exit 0 (after the verify; it changes no product file, `autobuild/kpi.json` kept its value)
- the full verify above, on the tree as it is; it holds typecheck, lint, check and every test of the brief's `beside` line

Read: the brief; the whole diff `7cb2e82a2..c4279ffc1`; `packages/config/src/page-rest.ts`; `packages/config/src/resolve.ts` from `trimBlocks` to `copyStoredPages`; the action and node types of `contract.ts`; the loader's `keepResolved`; `packages/server/src/print/template.ts`; the text block's component and the events of the block definitions; the seven test files of the step; the builder's report.

Changed by the review: `packages/server/test/print/legal-entity.test.ts` (three lines), `packages/config/test/resolve-emptied-pages.test.ts` (five lines). No source file, no frozen file, no line in `docs/DECISIONS.md`.
