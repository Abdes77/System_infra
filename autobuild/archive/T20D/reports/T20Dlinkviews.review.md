# T20Dlinkviews: independent review (30 December 2026)

Reviewed: merge d851d6acb4 (parents dde049c8a0, 287ac68c80) and repair 9ce4c4591e, on branch
claude/final-build-t20d-a at 5a3e531b6f. The reviewer did not see the work; the builder's report was read last.

Frozen contract file changed by the repair, reviewed here: `docs/contracts/permissions.md` (§5.9 "Public links",
"The configuration"). Its text was not changed by this review; `tools/contract-frozen.json` and the record line of
30 December stand as the builder wrote them.

## Verdict

The repair closes the fault it names: a block that names a saved view, a setting no list names, a part in a wrong
form and a tab of a feature that is off no longer stand on a link's page. Two holes of the same kind were left,
both where the portal resolution takes a part out before `linkConfig` sees the page. Both are fixed here, each with
a pure case and a case through `loadLinkAccess`. With them the clause of §5.9 holds as written. Nothing that was
found was outside the link's policy: every finding is about what the page shows, not about what the store gives.

## Findings

1. **SHOULD (low to medium), fixed. What reads a variable stayed when the resolution took the variable out whole.**
   `unsetIn` compared the link's page with the resolved page. A variable whose first value names a field hidden
   from the link (every `user` and `orgUnit` field, and what is computed from one, is hidden from every link) is
   removed whole by `pageHead` in the portal resolution within the link's policy, so the resolved page no longer
   had it and nothing told that a block read it. Shown by a probe: a text with `visibleWhen: empty(vars.kind)`,
   `kind` stored with a first value that is the id of a `user` field, was told to the link and not shown to a
   portal user of the same role, who keeps the variable. §5.9 says "what reads a variable whose first value it is
   not told goes". The builder's report lists this as left ("for sessions too"); for a link it is not the same as
   for a session, because a link hides fields the role does not.
   Fix: `LinkGround.stored` is the page as stored (`StoredPage`: root and variables), not its root alone;
   `unsetIn` is asked of the stored variables; `toldOn` hands over `stored.body`.
2. **SHOULD (low), fixed. Tabs with one id twice were judged on the resolved block only.** When the label of the
   tab that names a feature also names a field hidden from the link, the resolution removes that tab (an element
   of a list goes alone, configuration.md §5.9); the other tab of the same id was then alone, passed the check and
   was told with the slot of both, without the feature. A browser of the portal draws no such block at all (the
   block refuses two tabs of one id). §5.9: "of tabs with one id twice the block goes".
   Fix: `twiceIn` collects the tabs blocks of the stored page that have one id twice; `listedNode` drops them too.
3. **Information, not changed.** A member of a block's settings whose name is the id of a field hidden from the
   link is removed alone by the resolution before `linkConfig` (the same rule). No portal block reads a setting by
   such a name: every path of every portal block is a fixed name and `blocks/test/link-config.test.ts` holds
   that. A later setting that is a map by field id would be listed as one `whole` path and would lose the entry
   of a hidden field alone; whoever lists it must mind this.
4. **Information, not changed.** Page parameters other than the link's own (`page.<name>`) are empty for a link.
   A portal user chooses them in the address, so nothing an author set is lost against a session, and §5.9
   promises nothing of them.
5. **Information, not changed.** A portal browser has no `formulas.plans`, so a form of the portal applies no
   show-when condition today. The new rule (a form shows no field whose condition a link is not told) therefore
   only narrows ahead of the browser; it widens nothing.

## The six questions

1. **Closed?** Yes, with the two fixes. Checked in `packages/config/src/link-config.ts` and
   `packages/config/src/server/portal-link.ts`: the stored format is strict everywhere but in `settings`
   (`packages/config/src/format/schema.ts`), so the attack surface is settings and conditions. `null`, lists
   where an object is expected and the reverse, members named like a path, `__proto__` and `constructor`
   (`entryOf` uses `Object.hasOwn`), nested lists and unknown members at any depth all take the block along. A
   filter is one part: an expression that names something hidden goes whole (`isExpr`, `prune`), and a filter in
   another form cannot become a valid one by losing a part (`v` and `root` keep their kind). Variable names in an
   expression are exact (`VAR_NAME`), so `vars.<name>` is matched. No event fires by itself, so an action that
   goes alone widens nothing. What goes alone (`showDelete`, `copyFrom`, `defaults`, `createLabel`,
   `convertMoney`, an `id` variable's `initial`) cannot widen: read in the blocks, `copyFrom` and `defaults` are
   used only by a form that makes a record, `showDelete` and `createLabel` only add a button, `convertMoney` only
   converts totals, and what reads a variable without its first value goes.
2. **Features.** `portalFeaturesOf` of the request's tenant features (`ctx.features`, at most 30 seconds old in
   each process, as §5.9 "When it opens" allows) is what `portal.me` gives a session. The told configuration is
   kept under the resolved configuration object, whose key holds `portalConfigFeatures(features)`, of which
   `portalFeaturesOf(features)` is a function; so a change of any feature that can gate a tab gives another key.
   The server case switches `portal.domains` off and on and sees the tab go and return.
3. **`viewId` in a call.** True. `records.list` and `records.totals` take plain `z.object` inputs, the member is
   stripped before the store, no portal procedure reads a view, and nothing in `packages/api-contract/src`,
   `packages/server/src/portal` or `packages/records/src` names `viewId`. The visitor gets the answer of the
   query without it, within the link's policy. §5.9 and the threat model (PL-4, PL-15) bound the visitor by the
   policy, not by the page, and say so.
4. **The merge.** `git show --remerge-diff d851d6acb4` shows six files, all text or readings: `autobuild/kpi.json`,
   `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `docs/THREAT_MODEL.md`,
   `docs/acceptance/suites.json`. Compared line by line with both parents: every line of either parent that is
   not in the merge is a line the other side changed since the merge base 79c123d8e2 (three TUI05 lines of
   DECISIONS, the `kpi:k1` and `kpi:k2` rows, one threat-model row). No side lost, no limit or list loosened;
   no code file had a conflict.
5. **Tests.** The two changed cases held the old rule ("goes alone") as the rule; the contract changed it, and
   the new cases ask for less to be told, never more. The blocks test now pins the needed lists by name. Ten
   mutations of the repaired code were each caught by a case (below), the show-when one included. `x-from-view`
   is taught strictly: an unknown value and an unknown keyword both throw, and a block with such a setting must
   have exactly one view setting marked `not shown`.
6. **Texts.** The CONTRACT line of 30 December, PL-7 and PL-15 of `docs/THREAT_MODEL.md` and the paragraphs of
   `docs/ARCHITECTURE.md` are true. One sentence was added to ARCHITECTURE for the two fixes.

## What I changed

- `packages/config/src/link-config.ts`: `StoredPage`, `LinkGround.stored` is the stored page; `unsetIn` by the
  stored variables; `hasTwice`, `twiceIn`, `Ground.twice`.
- `packages/config/src/server/portal-link.ts`: `toldOn` hands over `stored.body`.
- `packages/config/test/link-config.test.ts`: `ask` takes the stored page (its unused `features` argument went);
  two new cases.
- `packages/config/test/server/portal-link.test.ts`: two new cases through `loadLinkAccess`.
- `packages/blocks/test/link-config.test.ts`: the helper hands over the page instead of its root.
- `docs/ARCHITECTURE.md` (one sentence), `docs/DECISIONS.md` (one line at the end).

No test, check or limit was weakened. No frozen file was changed by this review. Nothing was copied from elsewhere.

## What I ran

| Command | Exit | Result |
| --- | --- | --- |
| `vitest run` of the four link files (config, blocks, api-contract `link-config`, `config/test/server/portal-link`) before any change | 0 | 4 files, 86 tests |
| the same after the fixes | 0 | 4 files, 90 tests |
| `vitest run packages/config packages/blocks/test/link-config.test.ts packages/api-contract/test/link-config.test.ts` | 0 | 84 files, 1,997 tests |
| `vitest run packages/server/test/portal` | 0 | 25 files, 405 tests |
| `vitest run packages/server/test/procedures/portal-links` | 0 | 2 files, 60 tests |
| `vitest run packages/server/test/isolation/portal` | 0 | 3 files, 142 tests |
| `pnpm typecheck` | 0 | 57 tasks |
| `pnpm lint` | 0 | 11,125 files, no error |
| `node tools/verify.mjs --only check` | 0 | 47 checks, selftest of 256 fixtures |
| `node tools/checks/frozen.mjs --reviewed`, before this report | 1 | only this report was missing |

Mutations of `link-config.ts`, each run against the config and blocks cases and then undone; every one failed a case:
`viewId` goes alone (4 cases failed); an unknown setting goes alone (3); the feature key is dropped and the tab
stays (1); a form keeps a field without its condition (1, the case the builder did not try); what reads an unset
variable stays (1); an unknown member goes alone in `part` (12); two tabs of one id pass (1); a name written like a
path passes (1); a feature that is no string passes (1); a wrong form passes in `part` (1). Each of my four new
cases fails with its fix taken out (2 and 2).

`node tools/checks/frozen.mjs --reviewed` is run once more after this report is written; its result is in the
reviewer's hand-back.

## Not verified

- No full `pnpm verify`, `pnpm test:e2e` or `pnpm test:a11y`, as the task says.
- `pnpm kpi:k1` and `pnpm kpi:k2` were not run: the figures in `autobuild/kpi.json` (4,678 cases, 158 tables, 359
  procedures) are the builder's reading.
- No browser drew a link's page; what a block does with a setting was read in its code.
- The parts of the merge that git joined without a conflict were not read line by line.
