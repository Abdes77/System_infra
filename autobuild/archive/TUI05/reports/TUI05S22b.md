STATUS: DONE

Verify: exit 0 in 3429 s

*Orchestrator:* this is the shared full verify of S22b (board order 159), on the reviewed step and main 3ba862cac: 98,110 tests passed. Every other run named in this report is the builder's own, before the review and that merge.

Built ahead in the worktree, on top of "S21 review, laid over". The review of S22 is not taken in (the chain session lays it over).

## Built

- `assist/ProposalView.tsx` (new): in place of the open section: heading (takes the focus), badge "AI", "Discard", "Change the
  request", the summary, the list of changes from the operations (`changesOf`, with `oldName` and the added, changed and removed
  parts), the problems (server's, `settingsIssues`, `uncovers`). Plain text only. Nothing is written anywhere.
- `assist/parts.tsx`: names stand in `<bdi>` (`useSentence`; names never pass through the translation); role names, not ids; a
  problem of one block names the block too; a block type unknown here is "unknown type"; which codes have a text is taken from
  `issueGroup` (no list of its own).
- `Builder.tsx`: while a proposal is open it stands where the section or the preview was, and the sections, "Preview", "Discard
  draft" and "Publish" are disabled (QU05.80).
- `assist/entry.tsx` (not under "Owns"; it holds the answer since S22): the lazy view (with "Discard" if its chunk cannot be
  loaded), "Change the request", "Discard", and no focus on the header button when the drawer closes for a proposal.
- One new text, `builder:assist.unknownType`; `ar-XB.json` generated.

## Done when

Heavy commands through `tui05-checks.mjs heavy bash autobuild/steps/tui05-iso.sh S22b …`, on the final code.

- QU05.77 to .81 and .95 in test titles: `test/assist/proposal.test.tsx`, 17 tests; `tui05-checks.mjs titles … 77-81 95`: "6
  requirements in titles". The builder is mounted whole on the real `createORPCClient`, only its link faked.
- HTML, Markdown, links, `$t(…)` and `{{…}}` in summary, names, message and code stay text: the QU05.79 tests.
- A change the summary hides is listed; an update names what it adds, changes and removes: the QU05.78 tests.
- Loaded only when first needed: a test counts the module's loads. `pnpm bundle:report`: exit 0; client shell 322.48 kB gzip
  (target 350); lazy chunks `builder` 29.34 kB, `AssistPanel` 2.58 kB, `ProposalView` 2.45 kB.
- Nothing sent to the draft: every test ends with `expect(sent).toEqual([])`.
- QU05.95: by role and name in `en` and `ar-XB`, from the drawer to the heading, each control, the drawer and back, "Discard".
  happy-dom has no Tab key: the order of the native focusable controls stands for it.
- `pnpm test packages/builder apps/client/test/page-data-builder.test.tsx apps/client/test/builder-access.test.ts apps/admin/test packages/i18n/test`:
  66 files, 991 tests passed, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm test:e2e e2e/builder-flow.spec.ts`: 1 passed, exit 0.
- No `dangerouslySetInnerHTML` under `assist/`; no `fc.assert`, `.skip` or `.only` in the test file.

## Guards taken out one at a time (in the thrown-away copy), tests red of 17

All 22 turn tests red (`pnpm test …/proposal.test.tsx`; red count in brackets): the view in place of the section (16), "Preview"
disabled (1), "Discard draft" disabled (2), "Publish" disabled (2), section nav disabled (1), `uncovers` listed (3),
`settingsIssues` listed (1), summary as text and not markup (1), heading takes the focus (4), parts shown (4), old name shown (3),
unknown block in general words (1), names in `<bdi>` (1), codes with a text from `issues.ts` (3), role names not ids (2), block
named with its page (1), no focus on the button when the view comes (4), the answer dropped for another user (1), "Discard"
gives the focus back (1), a newer answer is a new view (1), "Discard" when the view cannot be loaded (1), view loaded only when
needed (2).

## Deviations

- No tick for what the proposal uncovers: the brief puts "Apply to the draft, its tick and the page" with S24. It stands in words
  under "Read this before you apply". (The order given to the builder also said "needs its own tick"; the brief was followed.)
- `entry.tsx` changed (see above). No change to `AssistPanel.tsx`.
- "Describe it" stays usable while a proposal is open.

Decisions: `docs/DECISIONS.md` (`- TUI05S22b:`).

## Open

- S24: "Apply", its tick (every code of the group `confirm`), the stale and refused states, the proposed page.
- 390 px and right-to-left are not looked at in a browser (logical classes only; `e2e/a11y/ai-builder.spec.ts` is a later step's).
- As with the drawer (S22): another person signing in from another tab is noticed only on the next press of "Describe it" or
  "Change the request"; in the client app the shell remounts the builder.
- `autobuild/steps/tui05-iso-inner.sh` shows as changed: not by this step (the chain session, on purpose). Leave it out of the patch.

## Skipped

None, apart from the full verify (shared run).
