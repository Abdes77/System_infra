STATUS: DONE

# TUI10S06a: a calendar, list, detail or form that lost its whole list to hidden fields goes

Verify: exit 0 in 2768 s
Deploy: no migration, no new key, no new variable, no new dependency.

The step's own work is commit `6efd06208` (the first half) and the working tree. The first half was read against the brief point by point; its code was right and only one comment of `resolve.ts` was re-wrapped. Added now: the three files of expectations, the case of the portal, two contract cases, the records.

Built:
- `packages/config/src/setting-ties.ts`: rows `calendar`: `sources`, `list`: `columns`, `detail` and `form`: `sections`, nothing tied; `PATH_SETTINGS` for `via` of `print.field` and of each element of `fields` of `print.fields`.
- `packages/config/src/resolve.ts`: `prune` takes a path as one part (`pathsIn`); `withoutTied` reads a string in the place of a tied object as the value it would hold.
- `docs/contracts/configuration.md` 5.9, second exception; `packages/config/test/contract/resolve-cases.json`. Both have their `- CONTRACT` line in `docs/DECISIONS.md`; `tools/contract-frozen.json` is by `pnpm contract:record`.

## Done when

1. The `beside` command of the brief: exit 0, "Test Files 90 passed (90), Tests 2359 passed (2359)", "typecheck, lint, check and the tests passed". The four files without a database alone: 355 passed in 6 s.
2. Cases per block, in `packages/config/test/resolve-setting-ties.test.ts`: one of two hidden, all hidden at the root (page, menu entry, home page), a second role's home page, under a stack and in a slot of tabs, stored empty, the admin (asked in every case by `forClerk`), a person of the portal; the sections (one emptied, both, one stored empty beside one emptied, a title with a formula); the calendar (start, end, filter, a type the person may not read). Points 2 and 3 are in the same file: "a string where the object of a tied setting should stand" and "a path through references is one part".
3. `packages/blocks/test/setting-ties.test.ts`: each row against its schema, the rows are exactly the registered blocks with such a list, and every subset of three hidden fields gives no block or one whose settings its schema parses.
4. Through the API: `packages/server/test/isolation/config-resolved-pages.test.ts`, "TUI10 lists page". The matrix: nine new places in `packages/permissions/test/matrix/part-ts10a-pages.test.ts` (28 to 37, number in the head). Both check ids, keys, section titles and headings, and the admin's page as stored.
5. `pnpm kpi:k2 --gate`: exit 0, "100% (22647 of 22647 matrix cases pass, 0 fail". `node tools/checks/frozen.mjs`: exit 0, "53 frozen files match the manifest".
6. The tests fail on broken code. Ten changes, one at a time, each put back; number of red tests over the contract cases and the four files: role key order turned 5, role `order` turned 1, no row for calendar 20, list 22, detail 17, form 22, paths cut as before 8, strings not read 7, a string formula over a hidden field's key not read 4, a list stored empty taken too 6. The first two each turn a contract case red.
7. Full verify: `.tmp/TUI10S06a-verify.log`, exit 0 in 2768 s, 90,863 tests passed, 63 skipped (none by this step). One run was enough.

## The three files of expectations

Finding: every case of the three files was resolved by the code without the step and by the code now; every difference is one the brief allows, none is left over. `packages/config/test/contract/resolve-cases.json`: 38 cases that give a result (before the two added), 8 differ: 8 lists at the root, 8 pages `deal_list`, 8 menu entries `deals`, 8 emptied parents `sales`, 1 home page passed to the next role. `packages/config/test/access-rules.test.ts`: 151 results, 81 differ, 82 lists inside a page, no page or menu entry. `packages/config/test/golden/resolve-before-audience.json`: 507 results in the file, 300 differ, only in `pages`, only lists inside a page.
Finding: 4 of the 8 changed contract cases were red; the other 4 do not look at what changed.
Finding: the script (not kept) built the expected result from the old one by its own rule (nodes with an empty list that was not empty as stored, then page, menu, home page) and compared the whole result, so any other change would have shown.

- Contract cases, expected values only: "without a role: no record type, and the pages and navigation that are limited to no role", "nobody signed in holds no role", "without a held role only the blocks without roles are kept", "held roles of equal order are decided by key, not by id".
- Hashes: 21 of 23 computed again with the code of this step; the comment above them says so.
- Golden file: written by the packages of commit `e9774ec1a`, whose `setting-ties.ts` is byte for byte the final one and whose `resolve.ts` holds the step's functions (only the comment differs). They know no `audience`. The diff only takes lists out; every other member is as in main's file. The head of `packages/config/test/resolve-golden.test.ts` says so.

## Tests that changed, from the first half

- `packages/config/test/resolve-preview.test.ts`, "name no field of a type the published policy closes": expected a list with `columns: []`; now the node is not there.
- `packages/server/test/isolation/config-resolved-pages.test.ts`: the companies list of `limitedRoot` and the list on the draft's new type in the admin's own preview, the same reason.
- `packages/print/test/setting-ties.test.ts`: keeps the whole table, proves the types it knows and says that the rest is exactly the four.

Deviation: two contract cases were added, not one, on a new document `homereaders`. "The home page of the held role that comes first by order" had silently lost its point too: with the other role's page gone its value holds in either order. Its input and value are unchanged, a case stands beside it.
Deviation: a tied setting stored as a string goes by the key of a hidden field too, not only by the key of a hidden measure (reason in `docs/DECISIONS.md`, stated in 5.9).

Seen: templates/crm: no page and no menu entry goes for any role. `resolveConfig` before and after is equal for admin (24 pages), sales (23), viewer (23) and for no role (0 pages), each with all features and with none.
Seen: `packages/server/test/procedures/audit-export-limits.test.ts`, red once in the track session's run, was green in this full verify.

Hand over: TUI09 (chain D, order 306) can test on branch `claude/final-build-tui10-d`: a calendar whose every source has a hidden start, end or filter field is not in the member's page, and as the page's root it takes the page, its menu entry and its place as home page along; with one readable source it stays with that source.

For the reviewer: the three places of the merge named in the brief were neither changed nor tested by this step, but for the portal case above.
Existing code: nothing searched; this is the platform's own permission logic (rule 14).
Skipped: nothing.
