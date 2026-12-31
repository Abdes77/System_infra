# Plan review, track TIP14

Written by the planning agent. `node autobuild/ab.mjs validate`: 5 steps, 0 errors, 2 warnings (below). Three critics, one round.
The numbers are those of the joined list of findings. "Checked" says what was looked up before it was applied.

| Finding | Applied | Checked, and where it went |
| --- | --- | --- |
| 1 Steps run one after another | yes | `ab.mjs` holds one `current` step and commits with `add -A`. Every "another step may be working" sentence is gone; a failure in another package is reported with the test's name |
| 2 `lockedModules` and the builder picker in one step; opus high; no fable | yes | TIP14S03, after S02, each with its own test command; S04 needs it. `COORDINATION.md` section 13, row "across packages". Outline in SPEC.md replaced |
| 3 `main` is merged between S04 and S05 | yes | S05: the outcome says it, the report has `Main:` with both shas |
| 4 `export` falls back to `read`; other actions refused | yes | `resolve.ts:224-228`, `printPage.ts:33-46`. S01: `(access.export ?? access.read).allow`; registering throws with the reason, and the type allows only the five. S05: HOWTO, "Not solved" |
| 5 `Component` stays a loader | yes | S01: doc comment on the type; S02: a load without `default` fails with its log, tested |
| 6 One address parameter per place | yes | `panel.<on>`. `location.ts`: only `drawer`, `modal` and their prefixes are special, a page parameter has no dot, so nothing clashes. A page and a drawer of the *same* place still share it: both then open the same tab, which is harmless |
| 7 Wanted key, unknown class, pinned tab | yes | S01: the reader answers `undefined` (loading) or `null` (none). S02 point 5: the active tab is derived, nothing else loads during the wait, which ends after 3 s; the tests named |
| 8 The tabs block is not touched | yes | the branches of TUI01 and TUI09 change `tabs/Component.tsx`, TUI06 `Boundary.tsx`, TUI10 `prefetch.ts` and `contract.ts` (seen in their diffs). S02 builds on the Radix tabs of `@erp/ui`; the reviewer is told that the second strip is decided |
| 9 Focus, `role="alert"`, a panel without focusable child | yes | S02 points 4 and 6, S04's browser test. `TabsContent` has `outline-none`, so it needs a ring |
| 10 The three tables of the settings-form test | yes | `SAMPLES`, `EDITS`, `EXPECTED`; the test fails for a block missing in the first |
| 11 The canvas never shows the block | yes | `designRuntime` has `recordTypes: []`. S03 point 7: a stand-in for every definition with `shown` |
| 12 `recordPanelList`; stored rows without a panel | yes | S03 points 3, 4 and 6; `ListEditor` already switches "add" off at `max` |
| 13 Upgrade in both storages | yes | configuration.md 10.2, row 4: patch `merged`, body `kept`. S04 point 2; the database cases are a new file beside crm-upgrade.test.ts, whose "before" is about other objects |
| 14 Browser gate, title, 30 tests, seconds saved | yes | the form `pnpm test:e2e <file>` works (suites.json, puck.spec.ts). The title has no apostrophe, so that a gate can look for it. The seconds before and after are a line of the report |
| 15 Pictures | yes | `.tmp/tip14-pictures/`, four files, checked by S04's gate, listed by S05 |
| 16 `protect` lists | yes | they match the briefs; S01 has `packages/config`, `packages/server` and `standard.ts` too |
| 17 Gate reads the result of the full verify | yes | S05: `.tmp/tip14s05-verify.json`. The check also asks for all eight test files of the track, not three, and counts a merge into the branch as a change of the code. Tried in a scratch repository, good and bad cases |
| 18 K2, K5, K7 in the list; K6 once; own entries; rows of this step | yes, one change | **the entries are compared with those of the merge base, not of HEAD**: `ab.mjs` commits the build before the review, so at the review's gate HEAD has this step's own entries and the check would fail for a good run. The same precaution is served: `main`'s entries cannot satisfy it. K2 and K7 have no step variable; K5 and K6 have |
| 19 `Finding for the keeper:`, never until green | yes | S05 points 2 and 3, line looked for by the gate; the same rule in S01 to S04 |
| 20 "Not solved", `shown?`, NAMESPACES, orders by place | yes | S05 points 6 to 8; part-54.md:742-772 and part-50.md:563-569 read. `checklists` and `work_parts` both have 30 on `work_order`: ordered by key |
| 21 S01's `why` and its reviewer | yes | plan and brief |
| 22 Reading lists with lines and the grep that finds them | yes | every brief |

**Warnings answered.** *No step of kind "harden"*: the track adds no table, procedure, job, permission, sign-in or outgoing call, and sends nothing more to the browser; what a panel shows is guarded by its own procedure, and S01's reviewer confirms that from the diff. *`packages/blocks/src/panels.ts` does not exist now*: TIP14S01 creates it before the step that protects it.

**No fable.** Nothing here is on the list of `COORDINATION.md` section 13, so `models` has haiku, sonnet and opus, and the retry ladder cannot reach it.

**Not in the gates.** `pnpm verify` is no gate: recent full runs took about 1,620 to 1,810 s, over the 1,000 s of `verify_timeout_s`. The builder runs it, and S05's gate reads its result.

**For the tracks that register panels.** Part 54 asks for "the tag `cost`" on `work_unit_cost`; `needs` knows no tags, so it names the fields. Feature keys of a panel must be in `FEATURES` when it is registered.
