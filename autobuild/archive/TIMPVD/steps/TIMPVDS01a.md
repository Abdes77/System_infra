# TIMPVDS01a · What exists, and the facts settled at planning

## Gate note

The gate reads the report, autobuild/VENDOR_FACTS.md and docs/DECISIONS.md, and runs `node tools/verify.mjs --only check`. No code and no test changes in this
step, so no other run. **Reviewer.** Open the page behind each added fact and the file behind each row of "What exists"; the report says which you opened.

## Outcome

The later steps find in one place what the repository already has and which values of the vendor they are built on. **No request to `api.monday.com`** (its schema file included), no account, no key: the vendor's terms wait for a lawyer (autobuild/VENDOR_TERMS.md). Its public documentation may be read.

## Read

- autobuild/VENDOR_FACTS.md; docs/design/part-40-vendors/monday-com.md sections 3 and 5
- packages/server/src/intake/sources/define.ts, cells.ts, answer.ts, wait.ts, pipedrive.ts, the heads and exports of run.ts; packages/server/src/connectors/registry.ts, text.ts, types/pipedrive.ts
- packages/server/test/intake/sources/kit.ts lines 78 to 185 and 355 to 520, and the names in cases.ts and cases-extra.ts

## Owns

- a new last section of autobuild/VENDOR_FACTS.md, `## Added at planning, 24 December 2026`; added lines only
- a new last section of docs/DECISIONS.md, `## Final build, track TIMPVD`, with the lines below

## Do not change

Anything else. autobuild/RULES.md "Environment" says no host but the npm registry and GitHub is reachable; for this track one more was, on 24 December 2026: `developer.monday.com` (a page's address and `.md`
gives it as text). `support.monday.com` answers 403: leave it. If a page does not open for you, say so in the report; the facts below stand.

## Interfaces

**Added facts** (read on the vendor's pages on 24 December 2026; D and A as in that file). Copy the table, with your correction where a page says otherwise:

| Fact | Page |
| --- | --- |
| `Group` has a field `items_page`, and `items_page` may be nested in `boards` or in `groups`; `groups(ids: [String])`. So one group can be paged by itself, each with its own cursor | D/reference/groups , D/reference/items-page |
| Root `items(ids:)` answers for "items, subitems, or parent items", at most 100 ids; its `limit` is 25 unless asked, at most 100, so always ask `limit: 100`; `exclude_nonactive` leaves out inactive and deleted ones | D/reference/items |
| `BatteryValue`: `battery_value { key count }`, `is_leaf`. "For leaf items, the `battery_value` array contains a single entry representing the item's own status"; `key` is the index of the label | D/reference/status |
| `column_values(capabilities: [CALCULATED])` gives calculated **and** static values; without it a column with rollup is an empty list "even for leaf items with static values" | D/docs/working-with-multi-level-boards |
| Rollup can stand on number, date, timeline and status columns (from `2027-01` also dropdown, people) and is on by default there on multi-level boards; the first three keep their types; `is_leaf` false means calculated | D/docs/working-with-multi-level-boards |
| `Column.capabilities { calculated { function } }`; the function `NONE` means no calculation | D/reference/columns-other-types |
| "Returns empty result" for the subitems of a deleted board; an item's nested `subitems` has no paging argument on its page, though the migration page says "Use the `page` argument" | D/docs/migrating-to-version-2025-04 , D/reference/subitems |
| The example of `InvalidArgumentException` for a subitem board is `create_webhook`. No page shows or forbids `boards(ids:)` for one; the vendor's own toolkit asks it for the columns (npm:@mondaydotcomorg/agent-toolkit). `type` can be `sub_items_board` | D/docs/migrating-to-version-2025-04 , D/reference/boards |
| A date column's `value` "contains `date` and `time` in UTC"; its `text` and `time` are in the time zone of the caller | D/reference/date |
| `items_count` is "The number of items on the board"; nothing about subitems, levels or archived items | D/reference/boards |
| `RateLimit-Policy` (`q` the quota) and `RateLimit` (`r` left, `t` seconds) for `minuteRate`, `concurrency`, `complexityMinute`; nothing for the day | D/docs/rate-limits |
| A connect column's `settings.boardIds` is a list, so it can point to several boards; the subitems column's is one too | D/reference/connect , D/reference/subitems-column |
| From `2027-04` "the monday API accepts only OAuth 2.1 tokens"; the pages do not say whether a personal token still works then | A/oauth-2-1 (autobuild/VENDOR_TERMS.md entry 15) |

**Report**, headings exactly:

- `## What exists`: a table (thing, file, used by which step), at least 15 rows, for all the track needs: `defineIntakeSource` and its types, `SOURCE_LIMITS`, `readAnswer`, `cellOf`, `choiceCell`, `hasOption`, `isoTime`, `joinFields`, the runner,
  `defineConnector`, `connectorText`, the kit, its faults and figures. Say what pipedrive.ts keeps private and this source writes itself (`fieldPage`, `notTooMany`, `DESCRIBED`, `PAGE_CHARS`, `readLines`), and whether `ConnectorOperation` has a member `sources` (at planning: no)
- `## Not confirmed`: what no page shows, with the value built and how the live test settles it: the largest page of boards (100 is asked), the error of an expired cursor, the default order, whether a cursor takes another `limit` than the one that made it, whether `boards(ids:)` answers for a sub-item board, whether nested `subitems` is ever cut, what `items_count` counts, the one address for EU accounts, the form of an item's `updated_at`, the size of an answer
- `## Plan changes needed`: a contradiction between code or page and a later brief, with the wording that should replace it, or `none`

**Lines in docs/DECISIONS.md**, each starting `- TIMPVDS01a: `, in your own simple words but with this content:

1. Full runs: TIMPVDS02, 04 and 05a make one each. TIMPVDS01a and 01b are covered by the run of 02; 03a, 03b and 03c by that of 04, because each owns files of its own, is reviewed, and order 159 of the board lets such steps share one run on the commit that holds them all. A run takes 55 to 75 minutes here
2. Screens: none in this track, because the platform picker is shared by all vendors and nothing in the app can start a read before TIMPVW, to which orders 471 and 507 give the connect, choose and start screens. The owed screens are listed in the closing report
3. The first request of a board asks for 100 rows, later ones for 500. The first answer tells what the board costs before a large one is asked for, and the kit repeats the first answer 3,001 times (330 million characters, 3 s and 1.2 GB with 500 rows; 65 million, 0.5 s and 0.25 GB with 100). Cost: one more call for a board of over 100 rows. The kit is not changed
4. What changed is read by `full`: no page confirms a whole-day filter on the last update
5. A cell the vendor calculated from the levels below (`is_leaf` false in a column with rollup) is empty, with a counted notice: its parts are read as rows, and a sum kept as a value would count twice
6. Archived boards and items are left out and not counted: `items_page` gives active items only, and counting boards would mean listing deleted and archived ones too, calls the customer pays for from the day's limit
7. `intake.monday` is the key of the way in by a pasted token only (order 507); a sign-in (TIMPVO) gets its own
8. A board that needs over 100 calls is read group by group; one that cannot be read within a cursor's 60 minutes is refused after its first call, with a notice (TIMPVDS03b)

## Done when

- the section of VENDOR_FACTS.md has the table, each row with its page; no line above it changed
- docs/DECISIONS.md has the eight lines; the report has its three headings

## Out of scope

The fake, any code, docs/HUMAN_TODO.md.
