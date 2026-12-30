Review of TUI04S09b (briefs S09b and S09c) and of the joins of merge 9136c7e3c2. Six problems were found and repaired, and one claim of the merge had no test.

Verify: GitHub 71c3d4bc70df705b7a4fcea80c8433883b0303ee

Changed: `packages/builder/src/{store.ts,versions/VersionsSection.tsx,workflow-editor/HiddenNotice.tsx,workflow-editor/right-words.ts}`, three test files, the two catalogs, two lines at the end of `docs/DECISIONS.md`. No frozen contract file and no path of the "do not change" lists was touched.

# The step

Each test named here was red before its repair.

1. **Medium: a refusal nobody saw.** In "Versions" the builder leaves the cards to the section, but the section drew none where the document has no version history (the staff app's template editor). A publish refused there for a workflow said nothing at all. The section now draws them. Test: `publish-refusal.test.tsx`, "is shown in "Versions" too where the document has no version history (a template)".
2. **Medium: a stale refusal.** The cards of a refused rollback stayed in "Versions" after a publish or a discard that succeeded, because a success leaves an already empty `store.refused` as it was. They now go with a new version or a new draft. Test: "goes, its line too, with a publish or a discard that succeeds after it".
3. **Low: the same problem twice.** The general line of a refused rollback stayed beside the line of a publish refused later. Cards and line of a rollback are now one state and go together. Test: "leaves no line of its own beside the refusal of a later publish".
4. **Low: a wrong right.** `right-words.ts` had its own list of the values every record has, without `ownerId` and `version`. "Who owns the record" was therefore called "something you may not see", also to people who see it. It now uses `SYSTEM_FIELDS` of `@erp/records/model`, with two new catalog texts. Test: "says what every record has by its words, not as something hidden".
5. **Low: a notice for staff.** Staff signed in as a person (`me.support`) got the notice about the role, although the server skips that check for them. They get none now, and the preview is not asked. Cost: one `me.get` per draft revision while such a page is open. Test: `hidden-notice.test.tsx`, "asks nothing and says nothing for staff signed in as the person".

# The merge

6. **Low: a wrong note for a moment.** After a refused publish with another object's problem, a publish that succeeded emptied the refusal but not the words. Until the draft was loaded, "Workflows" announced that the draft could not be loaded. `forgetRefusal` now empties both. Test: "says nothing old while the draft is loaded after a publish that succeeds".
7. **A claim without a test:** that the builder draws the cards itself while a proposal hides "Versions". The code was right; taking it out left every test green. New test in `refusal-and-moved.test.tsx`: "the cards of the section Versions are in sight while a proposal hides that section".

Nothing of either side was found lost or doubled in the joins read: `store.ts` against main's version line by line, `Builder.tsx`, `context.tsx`, `source.ts`, `sections.ts`, `forms/context.tsx`, `BlockPanel.tsx`, `lookups.ts`, `PuckEditor.tsx`, `puck/config.tsx`, `puck/env.tsx`, `PublishRefusal.tsx`, `RefusedNote.tsx`, `Section.tsx`, `FormulaInput.tsx`.

# Faults planted

18 faults, each taken out again. 17 turned at least one test red: the key of the events section; the event scope in the visual editor; the code of a dropped change; cards lost when the draft moved; a card repeated in the line; a refusal kept after a successful publish; the word of the load lost; the way to the workflow not locked; a proposal's error said twice; the note beside the cards; the cards twice in "Versions"; the line missing in "Workflows"; draft problems listed twice; focus not taken; a notice about an older draft; cards kept after a successful rollback; the rollback's line kept. The 18th is number 7 above, red now with its new test.

The first run of the faults was cut off by the time limit of the shell with one fault still in `store.ts`. It was taken out, and the tree compared equal to the copy made before.

# Run on the final code

- `pnpm test packages/builder/test packages/i18n`: exit 0, 119 files, 3450 tests passed
- `pnpm test packages/server/test/workflows/publish-refusal-reader.test.ts`: exit 0, 8 passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each

Not run: the full verify, browser tests, the tests of `apps/client` and `apps/admin`.

# Also read

- Server: `publish-check.ts`, `publishing.ts`, the feature check of a rollback in `config-edit-rules.ts`, `tenant-store.ts` (publish, rollback), `stack.ts` and `issues.ts` of the config format (one issue per path and code, so a card has no doubled entry), `resolve.ts` (a computed field over a hidden one is left out of the answer), `me.ts`.
- Callers: the assist entry, both sources of the staff app, the client's builder page.
- Forms: the step has none that writes a workflow; the rollback form is main's and sends what it did.
- Licences: nothing was copied from elsewhere.

# Left as it is

- A refused rollback to a version with a workflow the draft no longer has is said in main's line, with its id and code: the builder does not know its name (recorded in DECISIONS by the builder).
- The cards go with the next success of any kind, as the brief says, so also with the automatic save of a page edit made just before the refusal. Read in the code, not tried.
- When a proposal of the AI help is refused and then closed, the draft is loaded, which clears the general line of an earlier refused publish; its cards stay. Main clears that line in the same way. Read in the code, not tried.
- "No sideways scroll at 390 px" is proven by classes only (no layout in happy-dom); S10 can measure it.
- From the merge report, not of this step: the workflow's formula inputs offer every field name of the draft, though section 6 of the spec asks for only what the person may read; the step forms use plain `lazy`.

## The full verify (written by the track session)

GitHub's run 52694211824 on 71c3d4bc70 (this review's code with main b7b7de539b): every job green. The job `tests (6)` was red in its first attempt in one test, `apps/client/test/shell-other-user.test.tsx` ("draws its page anew for the second when the task ends"), which the track does not touch; its one re-run was green. It stands in autobuild/FINDINGS.md.
