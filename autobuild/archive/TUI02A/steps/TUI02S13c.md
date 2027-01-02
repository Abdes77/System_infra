# TUI02S13c · Independent review of the first part: does any screen or procedure give access away?

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens. Rule 17, "Blocks first", holds too (section 9 of the design file).

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. First read `autobuild/steps/TUI02-DESIGN.md`, at least the sections named under "Read" (look, texts, rights, states, browser tests, how a step ends). Report: `autobuild/reports/TUI02S13c.md`, with the line `Verify: GitHub` (section 8, "The full verify runs on GitHub").

**The first part of the track lands alone** (order 1264): TUI02S01 to S10 and S13a, without the page "Check access" (`/settings/access-explain`), the list "Who can see this?" and its button on a record, which TUI02S11a and S12c build for a second pull request. The server's two procedures behind them (`access.explain`, `access.viewers`) are in the first part, behind the key `access.explain`, which is off unless granted.

## Outcome

Two agents that built none of it have read the whole first part as an attacker and as a careless admin would use it: the builder of this step answers the nine questions and repairs what it finds, with a test each; its reviewer then judges the whole first part, these repairs included. That review is the one `docs/REQUIREMENTS.md` section 12 asks for before it lands. The pages of the second part get their own (TUI02S17).

## Read

- autobuild/SPEC.md; docs/REQUIREMENTS.md sections 4.1, 12, 21; docs/design/part-12.md 2.7 to 2.15 and 5.4; docs/THREAT_MODEL.md, the parts on roles, scopes, tags, explain, network and the audit log
- docs/contracts/permissions.md 1.3 to 1.6 and 2; packages/permissions/src/{vars.ts,tags.ts,delegation.ts,policy.ts} (to judge, not to change)
- autobuild/reports/TUI02-merge-5067f0a71.md, "Permission code", autobuild/reports/TUI02-merge-13d894911.md and autobuild/reports/TUI02-merge-287ac68c8.md, "For the reviewer"; packages/server/src/{config-edit-rules.ts,procedures/publishing.ts}
- the diff of the first part, which is all of the track so far: `git diff --stat $(git merge-base HEAD origin/main) HEAD -- . ':!autobuild' ':!packages/i18n/locales/ar-XB.json'`, then without `--stat` area by area; the reports of the steps last, for `Engine changed:` and `Review items:` first

## Owns

- every file the first part changed, for repairs with a test each; docs/THREAT_MODEL.md (added lines), docs/security/findings.json for a finding that stays open (`docs/HOWTO.md`, "Close a security finding")
- **the engine and the guards, for a proven fault only**: packages/permissions/src, packages/records/src, packages/server/src/{network.ts,network-policy.ts,procedures/audit.ts,procedures/signin-network.ts,routes/audit-export.ts}. A fault there, found here or named by an earlier step under `Review items:`, is repaired here by cause: a test that fails first, the smallest change, no wider answer for anybody, then `pnpm test:contract packages/permissions packages/records`,
  `pnpm kpi:k2 --gate` and, for packages/records, `pnpm kpi:k3`. A clause of docs/contracts that must change follows `docs/HOWTO.md`, "How to change a frozen contract". The review of this step is on fable for exactly this. A fault too large for one repair becomes a finding with its owner and a line under `Left open:`; the step still ends DONE and TUI02S13d reports it as not met.

## Questions to answer, each with what was tried

1. **Widening by accident.** Is there any order of clicks, typing, undo, language change, refused save, reload, two open windows or a slow answer after which a role in the draft allows more than the admin saw on screen when they last read it? Conditions half typed, a removed last line, a replaced kept rule, a copied role, a tag taken off a field, "Not allowed" for export dropped by a save, a unit field deleted while a rule names it.
2. **What is shown is what holds.** Does each sentence say what `buildAccessPolicy` does with that rule? `when` with `via`, a link that asks for `update`, `not`, an empty list of units, a null primary unit, several roles together, a tag and an explicit entry, a computed field.
3. **Kept rules.** Take twenty stored rules of your own, not those of `KEPT_CASES` and `KEPT_RULES`, through the role editor.
4. **What the asking admin may not see.** `access.viewers` and `access.explain`, called directly (no page draws them yet), under a lesser admin: names, ids, counts, order, page size, timing in the order of magnitude, error texts, `null` against `false`, the difference between two calls after changing the hidden field.
5. **A person without the right.** Every page by address, every call, the device copy, the browser's cache after a sign-out, a member who loses the grant while the page is open, the builder's preview, a support session, the portal. And the way round: does anything lead anybody to "Check access" or "Who can see this?", which are not there (`tui02-checks.mjs absent`, the test in `e2e/access-closed.spec.ts`)?
6. **Network.** Can the page save what the server refuses, or say "saved" when it was not? Does it hide the consequence for the admin? The conflict path, the stale sign-in, a list that holds without the key (does the page say that it applies?), the key going off while somebody types, a support session, a read-only workspace.
7. **Audit log.** Does the page or the file show, or betray by its words, anything `audit.list` masks? Links, markup and long text in details; the filter in the address.
8. **The key `access.tags`.** Every way to change a tag or a tag rule: `draftApply` by hand, a rollback, a copied role, builder help (since main 287ac68c80 also its screen: `applyProposal` of the store, `ProposalView`), a field form open while somebody else sets a tag (`rebasedTags`), an import of a configuration, a template upgrade. TUI02-F1, F2 and F3 are repaired in main. The merge of main 5067f0a71 (commit bf88ec572) joined this track's key to that one rule in `config-edit-rules.ts`, `procedures/builder.ts`, `packages/config/src/server/contract.ts` and `tenant-store.ts`, and **no agent that did not see the work has judged the join**: that review is owed and is done here. Does each of the three rules hold for `access.tags` as for `access.rules`, for members, staff and support, in both storages, and does nothing of `access.rules` hold less than in main? Judge also what a publish of a draft made while the key was on may still change. The ways of a fault that is not repaired in main stay out of every file (order 685): the chain session has them. Judge one text too: when a formula is taken out of a field, the tags the field inherited from what it read go with it, and the form says nothing about that (`FieldForm.tsx`, `everComputed` and `tagTouches`). Is what it says true and enough for the admin, or does it need a sentence?
9. **Honest tests.** Do the tests of KU2a, KU2b and KU2c fail when the rule they prove is broken? Break each once and put it back.

## Done when

- the report `autobuild/reports/TUI02S13c.md` answers each question: what was tried, what was found, how serious, what was changed; `Repaired:`, `Left open:` ("none" or the finding with its owner) and `Broken on purpose:` (question 9) are lines of it, and `Engine changed:` ("none" or the files)
- every repair has a test that failed before
- `pnpm test packages/builder packages/blocks apps/client/test packages/server/test/procedures packages/server/test/isolation/access-viewers.test.ts packages/server/test/isolation/access-explain.test.ts` passes
- the specs of what a repair touches pass; when any code changed the gate runs the whole `pnpm test:e2e` and takes the pictures again
- the report has the line `Join of the merge:` (question 8: what was compared with main, and the verdict)
- `pnpm bundle:report` and `node autobuild/steps/tui02-checks.mjs shell 3` pass (at most main's first load plus 3 kB, as the check works it out)
- `node autobuild/steps/tui02-checks.mjs absent` passes
- `Verify: GitHub` stands alone on a line of the report (section 8)

## Out of scope

- Taste, new features, the acceptance run, the screens of the second part. Do not read the step reports before you have formed your own list.

## For the reviewer

Your subject is **the whole first part, not this step's diff**: the diff your prompt names shows only the last repairs. Read
`git diff --stat $(git merge-base HEAD origin/main) HEAD -- . ':!autobuild' ':!packages/i18n/locales/ar-XB.json'` and then, without `--stat`, in this order:

1. TUI02S10 and TUI02S05, which had no review on fable of their own: packages/server/src/access-explain.ts, access-viewers.ts, procedures/access.ts, packages/api-contract/src/contract/access.ts and their tests; packages/server/src/config-edit-rules.ts and procedures/publishing.ts (the join of the merge, question 8), packages/config/src/access-rules.ts, docs/contracts/configuration.md 2.3 and 2.8; every file under `Engine changed:` of the reports.
2. What writes rights: packages/builder/src/roles-editor, packages/builder/src/condition, packages/builder/src/store.ts, packages/builder/src/schema-editor.
3. What shows them: apps/client/src/screens, apps/client/src/views/access, members.tsx, packages/runtime, the plan tab of apps/admin. Then the rest.

Form your own list before you read the builder's report. Answer the questions 1, 2, 4, 5 and 8 yourself; for the others judge what was tried. The report `autobuild/reports/TUI02S13c.review.md` begins with `No changes needed.` or the line `Verify: GitHub`, names the commit range you read, lists each changed frozen file by its full path, and says plainly whether the first part may ship alone.

## Working

**When a permission check refuses a command, stop and report it. Do not make the same change by another tool** (order 1256; builder and reviewer).
Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: a frozen contract file without its record line, `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs. The shell's registry is in main: how a page gets its address and its entry stands in section 3 of the design file, and no route is written.
No new dependency, workspace packages included: it changes the protected pnpm-lock.yaml and the whole attempt is lost.
Tailwind classes used in packages/builder are built like those of every package the app draws with (`packages/ui/tailwind.ts`), and the stylesheet is part of the first load: use classes that exist where one does the job, and leave both `tailwind.ts` files alone.
Reviewer: changed nothing, run only what a doubt needs; changed files, run the tests they touch and write `Verify: GitHub` (section 8, "For the reviewer").
