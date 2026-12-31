STATUS: DONE

# T20D: a block or a tab of a link that lost what narrows it (30 December 2026)

Commits: d851d6acb4 (merge of main 287ac68c80, alone), 9ce4c4591e (repair), then this report. Not pushed.
No independent reviewer has seen the repair: `autobuild/reports/T20Dlinkviews.review.md` is due (public access and a frozen clause).

## What was wrong

`linkConfig` left out a setting its list does not name and kept the block. Main (TUI05, TUI09) gave portal blocks settings the list did
not know: `viewId` (board, chart, figure, list), `tabs[].feature`, `showDelete`, `copyFrom`, and one the task did not name, `createLabel` (list).
So on a link's page a list or a figure of a saved view stood without the filter of that view, and a tab of a switched-off feature stood without its
gate, with its content. What was shown stayed within the link's record policy.

Two more of the same kind were found, older than main's settings, and closed:

- **First value of a variable.** The list never tells the first value of an `id` variable, nor one that names a member or a foreign id. The variable is then
  empty, and `ne` and `not` are true for an empty value (records.md §4.5): a filter "not this one" showed that one too.
- **Show-when condition of a field.** Where the condition is not told (it names a member), a form showed the field in every case.

## What changed

- `packages/config/src/link-config.ts`: what no list names, or has another form than its list knows, takes along what holds it. New rules `not shown`
  (`viewId`) and `feature` (`tabs[].feature`). A form loses the fields whose condition is not told; what reads a variable without its first value goes. The
  false comment at `views` is corrected.
- `packages/config/src/server/portal-link.ts`: hands over the tenant's features and the fields that have a condition.
- `packages/config/test/link-config.test.ts`, `packages/blocks/test/link-config.test.ts`, `packages/server/test/portal/links-data.test.ts`: cases below.
- `docs/contracts/permissions.md` §5.9 "The configuration", `tools/contract-frozen.json`, `docs/DECISIONS.md` (CONTRACT line and seven lines),
  `docs/ARCHITECTURE.md` (also "For the screens (track TUI23)"), `docs/THREAT_MODEL.md` (PL-7, new PL-15), `autobuild/kpi.json` (K1).

**Two existing cases were changed, because they held the fault as the rule:** "a member no list names goes alone, wherever it stands" (config) and "a setting no
list names goes alone" (blocks). They now ask that what holds it goes. The case on a grown show-when condition is one row of the new table.
In the blocks test a list counts as needed also when the block itself refuses it empty, because `list.columns` lost its `minItems` in main.

## Judgements

| Part | Now | Why |
| --- | --- | --- |
| Block that names a view | goes, whatever `viewId` holds (null and wrong forms too) | resolving it needs `blocks/view.ts`, which `@erp/config` cannot import |
| Unlisted setting, any depth; wrong form | the block goes | could be what narrows it. A harmless leftover drops the block too: accepted, in DECISIONS and §5.9 |
| `convertMoney`, `defaults`, `showDelete`, `copyFrom`, `createLabel` | go alone | they convert, make or delete; the block shows no more rows without them. A test holds this list |
| Tab with a feature | judged on the server by `portalFeaturesOf`, the set `portal.me` gives a session's browser; off, unknown or not a portal's: tab and content go. The key is not told | same answer as in a session. `views.core` and `files.attachments` count as off even when the tenant has them |
| Tabs with one id twice | the block goes | it cannot be told whose content the slot is |
| Member of a node (a gate, a condition) | the node goes with all under it; `visibleWhen` is kept whole, or the node goes when it names something not told | |
| Page, parameter, variable | the page goes | an unset one widens a filter |
| Action | an unlisted kind, or one with an unlisted member, goes alone; its block stays | an event that does less leaves the page as it opened |
| Record type, field, option, access, condition | the type goes, and with it the blocks that show it | |
| `roles` of a node | left out alone | the portal resolution has judged them and leaves none (`trimBlocks`) |
| `access.*.when` | left out alone | never stands in a portal resolution; it is `opaque` there, and a link only reads |
| Part of the whole configuration (`views`, `dataSources`, a new one) | left out alone | it can narrow a page only through something on the page that names it, and that goes |
| Feature of a page | nothing to do | judged in `pagesFor` (`resolve.ts`) with the portal's features |
| Feature of a block | nothing to do | the nine portal blocks are all `core` (`blocks/test/audiences.test.ts`) |

Left as it is: a variable whose first value holds the id of a field hidden by the role is taken out earlier, by the general rule of configuration.md §5.9,
for sessions too; a filter by such a variable is not covered here. No real use of it is known.

## The data side, and what else main brought

- **`viewId` in a call is not refused.** The task expected a refusal "as before"; there was none before either. `records.list` and `records.totals` pass over a member they do not
  know, for every caller (`packages/api-contract/src/schemas/records.ts:134` and 153, plain `z.object`, unchanged by main). A case shows that the answer is
  the same with the view's id, with an id of nothing and without either. No portal call reads a view (`packages/server/src/portal/data.ts`).
- **Procedures: none.** Main changed nothing in `packages/api-contract/src`, `packages/server/src/portal`, `packages/permissions`, `packages/records` or `packages/db`.
- **Timeline block: no.** It names no audience, so members only (`packages/blocks/src/blocks/timeline/definition.ts`), and it is in no list of a link. The history it reads is refused to
  a link (`packages/server/src/portal/link.ts:126`).
- **Calendar: no.** Members only (`packages/blocks/src/blocks/calendar/definition.ts`; `audiences.test.ts`, "leaves chat and calendar to members").
- **Logged calls and meetings, quotes: no block, procedure or template file in this merge.** `templates/` is unchanged.
- **Settings of portal blocks:** the five above; the test compares every path of every portal block both ways, `x-from-view` included.
- **`packages/config/src/resolve.ts`:** main added `resolveProposed` for the builder's browser; the function that resolves the portal is unchanged. No new member of a configuration or a policy.
- **`draftPolicy` in `packages/server/src/procedures/workflows.ts`, the assistant's screens:** member procedures, not in the portal's contract.
- **Feature keys, migrations, tables: none.**

## The merge

Six text conflicts, both sides joined, main's first. `docs/acceptance/suites.json` and `autobuild/kpi.json`: main's reading where main measured since
(`test:a11y`, K6); this track's of 30 December stays where main's was still the older one. This is not main's file whole, as the first closing merge had it. K1 and K2 were
measured again. The K6 and `test:a11y` figures of this track in `docs/BUILD_REPORT.md` are still its own. Main did not touch §5.9 nor any frozen file. `pnpm install`, `api:openapi`,
`contract:record`, `ai:catalogue` and `findings.mjs --report --write` changed nothing.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | 0 | each |
| `node tools/checks/frozen.mjs` | 0 | 54 files |
| `node tools/checks/frozen.mjs --reviewed` | 1 | misses only `autobuild/reports/T20Dlinkviews.review.md`, as expected |
| `node tools/checks/e2e-gate.mjs --reviewed`, `report.mjs --extras` | 0 | ok |
| `vitest run packages/config/test`, `blocks/test/link-config`, `server/test/portal`, `procedures/portal-links*` (final code) | 0 | 110 files, 2,456 tests |
| `vitest run packages/blocks/test` | 0 | 106 files, 1,753 |
| `vitest run packages/api-contract packages/permissions` | 0 | 67 files, 21,686 |
| `vitest run` of the eight `procedures/*portal*` files | 0 | 8 files, 153 |
| `vitest run packages/server/test/isolation/portal*` | 0 | 3 files, 142 |
| `ERP_CONTRACT=1 vitest run` of the contract tests of config, permissions, blocks | 0 | 15 files, 1,206 |
| `pnpm kpi:k2` | 0 | 26,275 of 26,275 |
| `pnpm kpi:k1` | 0 | 0 leaks in 4,678 cases; tables 158 of 158, procedures 359 of 359, jobs 79 of 79 |

With the old `link-config.ts` and `portal-link.ts` put back (and an unused parameter so that they compile), 32 of 54 cases of the three changed files failed, both request cases among them.
The case on show-when conditions was written after that run and was not tried against the old code.
The blocks, api-contract and permissions runs began before the last edit (which features gate a tab); the runs that touch that edit were repeated on the final code.

## Not verified

- No full `pnpm verify`, no `pnpm test:e2e`, no `pnpm test:a11y`: GitHub's run covers them.
- No browser has drawn a link's page: there is no screen yet (track TUI23).
- How many stored pages lose a block through a link because of a leftover setting: no real tenant exists here to count.
