# Review of TIMPVDS01b · The made-up monday.com

Seven problems found, all repaired in the fake; six have a test, the seventh is a comment. No request went to `api.monday.com`. No protected path and no frozen contract file was changed.

## Problems found and changed

All in `packages/server/test/intake/sources/fakes/monday.ts`, with tests in `monday-fake.test.ts`.

1. **MUST, kinder than the vendor: the budget header of a refusal.** After `COMPLEXITY_BUDGET_EXHAUSTED` the fake left `r` of `complexityMinute` at what remained, marked "assumed". The rate-limit page says "When a limit is exceeded, the remaining value drops to `0`". Now `r=0`; the switch `budgetLeftShown` gives the old form. A line `- TIMPVDS01b:` in docs/DECISIONS.md. **This touches TIMPVDS02, see below.**
2. **MUST, differs from the vendor: a link with an address and no text.** The page of the link column gives `url_text: ""` there and null only for an empty cell. The fake gave null.
3. **Should: `edit` crashed on a refused page.** An error inside a 200 has `boards: [null]` or `items: null`, and `edit` read members of null. A kit case that edits every answer would have ended in a `TypeError` instead of a verdict on the source. Such an answer is now left as it is.
4. **Should: the null of a refused group page.** The fake made the whole board null. In GraphQL the null stops at the nullable `Group`, so the vendor's board looks whole, with `one: [null]`. That is harder for a reader, and is what the fake gives now.
5. **Should: no label had the id 0.** The status page shows one in its example, and a reader that takes 0 for "empty" would have passed. The label "Asked" now has the id 0 (it was 3), on the boards Every type, Projects and Jobs. The expected cells stay the same.
6. **Minor: `deleteRow('users', id)` with an unknown id** removed the last user without a word. It now throws, as it does for items.
7. **Minor: the comment of `changeColumn`** promised a value of every type; only text and number types get one. Comment corrected.

## For TIMPVDS02 (its brief was not changed)

Its rule "`COMPLEXITY_BUDGET_EXHAUSTED` is `too_large` when `complexityMinute` is at least nine tenths full" reads `r` in the header of the refusal itself. If the page is right that `r` is 0 there, the rule never applies, and a query that never fits is waited for. Its test needs `budgetLeftShown`, and the case with `r=0` belongs beside it, or under the known limits. The builder's table still has the old row ("A query over the budget leaves `r` as it was").

## What I ran

- The step's test file: 100 passed before my changes, 101 after; none failed, skipped or todo. The gate's `tsc` line: exit 0.
- `typecheck`, `lint` and `check` through `tools/verify.mjs`: all ok, after my last change. No full `pnpm verify`, as the brief says.
- **The hand-written cells**, which no committed test compares: a throwaway reader, written from the table of TIMPVDS03a and not from the fake, compared 1,971 cells of all twelve objects. No difference. It also covers the subitem objects and the levels.
- **Documents of my own**: `subitems(limit:, page:)`, `next_items_page` nested in a board, `display_value` on the interface, `state: "active"` as text. Each is refused by `validate` and by `allows`.

Both throwaway tests are deleted.

## Planted faults

Twelve, one at a time, and the file restored after each (compared byte for byte). Eleven turned a test red:

- the list cut short without its error (the one the brief names); a null list given as `[]`; a list cut without the switch
- `url_text` null; `r` kept after a refusal; label id 0 taken as empty; a group's error that nulls the board; `edit` writing into null
- lower levels without `allItems`; an archived board by id; the settings' `index` given as the value's

The twelfth, a wrong hand-written cell (`Website_text`), turned nothing red. The builder's report says so too: the kit compares the cells in TIMPVDS03d.

## What I read

- The brief, the whole diff, the builder's report, VENDOR_FACTS.md in full, "Interfaces" of TIMPVDS02 and 03b to 03d, 03a in full, section 5 of the note, and in kit.ts the fake's interface, the faults and the cursor cases.
- 48 pages of developer.monday.com were fetched and searched for the members the fake gives, not read line by line. Three addresses I tried (`color`, `progress`, `doc`) answer 404. The empty forms agree with the pages for every type checked, except the link above.

## Left as it is

- An item moved to another board leaves its subitems on the old hidden board; the vendor's page says they move with it. No later brief uses that case.
- Refused bodies (400, 401) are not counted against the minute, though the page says failed requests count. A reader sends none.
- An error without data has no `data` member; the page's sample has `"data": []`. `switches.rewrite` can show it.
