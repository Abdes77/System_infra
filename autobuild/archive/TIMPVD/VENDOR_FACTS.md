# monday.com vendor facts, checked

Read: 2026-12-24 (UTC), both readings. `api.monday.com` was never called; no account, no key.

**Sources.** In the second reading `developer.monday.com` answered and its pages were read as markdown (page address + `.md`). `support.monday.com` answers 403 and was left alone. Marks:

- **[page]** read on the vendor's page. **[P]** official npm package read as text: `@mondaydotcomorg/api` 14.3.1, `@mondaydotcomorg/agent-toolkit` 5.81.0.

"Confirmed" means documented, not tried live. **"Contradicts our notes"** is said against `docs/design/part-40-vendors/monday-com.md`.

Addresses: `D` = `https://developer.monday.com/api-reference`, `A` = `https://developer.monday.com/apps/docs`.

## Address, sign-in, version

| Fact | What the page says | Status | Page |
| --- | --- | --- | --- |
| Address | `https://api.monday.com/v2` in every example; no regional host on any page read | address confirmed; **one address for EU/AU accounts: not confirmed** (no sentence says so) | [page] D/docs/getting-started |
| Region | OAuth token answer has `region` ("the monday.com region that hosts the user's account", e.g. `use1`, `euc1`) | confirmed | [page] A/oauth-2-1 |
| Personal token header | `Authorization: <token>`, no `Bearer`. OAuth tokens use `Bearer` | confirmed | [page] D/docs/authentication , A/oauth-2-1 |
| Who can use the API | admins, members, guests; guests cannot get an API token. Viewers, deactivated users, unconfirmed emails and student accounts cannot | confirmed; new | [page] D/docs/basics |
| Version header | `API-Version`, "required on every API request" | confirmed | [page] D/docs/api-versioning |
| Missing or invalid header | HTTP 400 `API_VERSION_REQUIRED`; "some existing apps and accounts" still get `2026-10` or `2026-07` with warning `API_VERSION_REQUIRED_SOON` under `extensions.warnings`, temporarily | **contradicts our notes** (an older changelog page still says it works) | [page] same , D/changelog/api-version-header-now-required |
| Versions now | `2026-07` Maintenance, `2026-10` Current (since 2026-10-26), `2027-01` Release candidate (current 2027-01-15) | confirmed | [page] D/docs/api-versioning |
| Support window | `2026-10` goes to Maintenance **2027-01-15**; deprecation "announced at least 6 months in advance", no date set; a stable version is stable "at least six months"; a deprecated version's calls use the Maintenance version | confirmed | [page] same |

## Errors

| Fact | What the page says | Status | Page |
| --- | --- | --- | --- |
| Shape | HTTP `200` for application errors; `429`, `400`, `500` for transport. `errors[]`: `message`, `locations`, `path`, `extensions` { `code`, `status_code`, `error_data` }; `data` may be partial; `request_id` in extensions | confirmed | [page] D/docs/error-handling |
| 401 | `Unauthorized`; also `Your ip is restricted` (account admin's IP rule) | confirmed; second is new | [page] same |
| 403 | `UserUnauthorizedException`; `USER_ACCESS_DENIED` (user inactive, view-only or email unconfirmed) | confirmed; new | [page] same |
| Other | `API_TEMPORARILY_BLOCKED` (200), `ResourceNotFoundException`, `InvalidArgumentException` (bad argument, pagination limit, **"you're querying a subitem board ID"**, board not found), `missingRequiredPermissions` | confirmed; new | [page] same |
| Waiting | `Retry-After` header; rate-limit errors carry `retry_in_seconds` | confirmed | [page] same , D/docs/rate-limits |

## Boards

| Fact | What the page says | Status | Page |
| --- | --- | --- | --- |
| Largest `limit` | "The default is 25." **No maximum is stated** | **not confirmed** | [page] D/reference/boards |
| `page` | starts at 1 | confirmed | [page] same |
| `order_by` | `created_at` (desc.), `used_at` (desc.) | confirmed | [page] same |
| `state` | `active` (default), `all`, `archived`, `deleted` | confirmed | [page] same |
| `board_kind` | `private`, `public`, `share` | confirmed. A token sees only what its user sees | [page] same , D/docs/authentication |
| `type` | `board`, `custom_object`, `document`, `sub_items_board` | confirmed | [page] D/reference/boards |
| `hierarchy_type` (field) | `classic`, `multi_level` | confirmed | [page] same |
| Argument name | the arguments table says `hierarchy_type`; the page's example and the multi-level guide write `hierarchy_types: [classic, multi_level]` | use `hierarchy_types` (every example) | [page] D/reference/boards , D/docs/working-with-multi-level-boards |
| Multi-level in default list | Guide: excluded by default until `2026-04`, **included by default from `2026-04`**. Reference: "If omitted, only `classic` boards will be returned unless specific board IDs are provided" | **not confirmed** (the two pages disagree); always pass both values | [page] same two |

## Items and paging

| Fact | What the page says | Status | Page |
| --- | --- | --- | --- |
| `items_page` limit | nested: default 25, maximum 500. `next_items_page`: maximum 500. Root `items_page` (`2027-01`+): default 25, maximum 2000 | confirmed | [page] D/reference/items-page , D/reference/next-items-page |
| Arguments | `limit`, `cursor`, `query_params`, `hierarchy_scope_config`; "you can't use `query_params` and `cursor` in the same request" | confirmed | [page] D/reference/items-page |
| Cursor life | "Each cursor will expire **60 minutes after the first request**" | confirmed | [page] D/reference/next-items-page |
| End | `cursor` `null` | confirmed | [page] same |
| Expired cursor error code | no page read names one | **not confirmed** | D/reference/next-items-page , D/docs/error-handling |
| Archived, deleted | "`items_page` returns **active** items only", no `state` filter. Root `items(ids:, state:)`, `limit` default 25, max 100; "cannot browse all archived items on a board" | confirmed | [page] D/reference/items-page , D/reference/items |
| Order | no default order or stability promise. With `order_by`, the example says items are ordered **"within each group"**; `direction` `asc` (default) / `desc` | default order **not confirmed**. Grouped ordering **contradicts our notes'** "stop at the first older item" | [page] D/reference/items-page , D/reference/items-page-other-types |
| `hierarchy_scope_config` | Guide: by default only top-level items; `"allItems"` gives items and subitems in a flat list; matching subitems come with their parents. Reference: `parentItems` (default) includes parents of a match, `allItems` returns "only items that directly match the filter" | argument confirmed; **the two wordings differ** on whether parents are added: de-duplicate by id | [page] D/docs/working-with-multi-level-boards , D/reference/items-page |
| `next_items_page` together with the board's id and state | `next_items_page` is root only. "You can also send multiple queries in one request" (executed one after the other), so `next_items_page(...)` and `boards(ids:) { id state }` can be two root fields | allowed by the general rule; **this pair is not shown** anywhere. `items { board { id state } }` is an alternative | [page] D/reference/next-items-page , D/docs/introduction-to-graphql |

## Subitems

| Fact | What the page says | Status | Page |
| --- | --- | --- | --- |
| Classic | on a separate hidden subitems board with its own columns | confirmed | [page] D/docs/working-with-multi-level-boards |
| Multi-level | same board, up to five levels; `subitems` returns **all** descendants flattened; rebuild with `parent_item` | confirmed | [page] same |
| Nested `subitems` | no `limit` or `page` argument documented. `subitems_ids`, `subitems`, `display_value` on `SubtasksValue`; `text`, `value` `null`; `is_leaf` | no paging on the field: confirmed as undocumented | [page] D/reference/subitems , D/reference/subitems-column |
| Field concurrency limit | `FIELD_LIMIT_EXCEEDED`, `status_code` 429, `retry_in_seconds`; the answer is **partial: `"subitems": null`** | confirmed; a null must be retried, never read as "none". That page says "Use the `page` argument" without saying which | [page] D/docs/migrating-to-version-2025-04 |
| Complete read, classic and multi-level | page the parent board with `items_page`, ask `subitems { ... }` inside each item (vendor examples do exactly this) | usable; no page promises the nested list is never cut: **not confirmed** | [page] same , D/docs/working-with-multi-level-boards |
| Complete read, multi-level | `hierarchy_scope_config: "allItems"` pages everything | confirmed | [page] D/docs/working-with-multi-level-boards |
| Reading the sub-item board itself | error page lists "you're querying a subitem board ID" as a cause of `InvalidArgumentException` | **not confirmed that it works; our notes plan on it** | [page] D/docs/error-handling |

## Columns and values

`Column`: `id`, `title`, `type`, `description`, `archived`, `width`, `settings` (typed JSON), `revision`, `capabilities`. `settings_str` "is deprecated as of API version **2025-10**"; defaults give `{}`. Status: at most 40 labels; `label`, `color`, `index`, `is_done`. Confirmed: [page] D/reference/columns , D/reference/status , D/reference/last-updated. `subitem_columns` on `Board`: `2027-01`+ only ([page] D/reference/boards).

Typed fragments, each on its own reference page under `D/reference/` (`status`, `dropdown`, `people`, `date`, `timeline`, `number`, `email`, `phone`, `link`, `checkbox`, `connect`, `dependency`, `mirror`, `formula`, `files-1`, `location`, `country`, `rating`, `tags`, `last-updated`, `creation-log`, `subitems-column`). All **confirmed** [page]:

| Fragment | Fields (besides `column`, `id`, `text`, `type`, `value`) |
| --- | --- |
| `StatusValue` | `label`, `index`, `is_done`, `label_style`, `update_id`, `updated_at` |
| `DropdownValue` | `values` |
| `PeopleValue` | `persons_and_teams { id kind }`, `updated_at` |
| `DateValue` | `date`, `time`, `icon`, `updated_at` |
| `TimelineValue` | `from`, `to`, `visualization_type`, `updated_at` |
| `NumbersValue` | `number`, `symbol`, `direction` |
| `EmailValue` | `email`, `label`, `updated_at` |
| `PhoneValue` | `phone`, `country_short_name`, `updated_at` |
| `LinkValue` | `url`, `url_text`, `updated_at` |
| `CheckboxValue` | `checked`, `updated_at` |
| `BoardRelationValue` | `linked_item_ids` `[ID!]!`, `linked_items`, `display_value`, `updated_at` |
| `DependencyValue` | `linked_item_ids` `[ID!]!` (a list: the 14.3.1 package type is wrong), `linked_items`, `display_value`, `updated_at` |
| `MirrorValue` | `display_value`, `mirrored_items { linked_item linked_board linked_board_id mirrored_value }` |
| `FormulaValue` | `display_value` |
| `FileValue` | `files` |
| `LocationValue` | `lat`, `lng`, `address`, `street`, `street_number`, `city`, `country`, `country_short`, `place_id`, `updated_at` |
| `CountryValue` | `country` (`code`), `updated_at` |
| `RatingValue` | `rating`, `updated_at` |
| `TagsValue` | `tag_ids`, `tags` |
| `LastUpdatedValue` | `updated_at`, `updater_id`, `updater` |
| `CreationLogValue` | `created_at`, `creator_id`, `creator` |
| `SubtasksValue` | `subitems_ids`, `subitems`, `display_value` |

- Connect, dependency, mirror, subitems: `text` and `value` are `null`. Formula: `text` is an **empty string**, `value` null. Confirmed [page].
- Formula limits: 10,000 values a minute, 5 formula columns a request, no formulas over mirror or connect columns; over the limit `display_value` "may return an empty string or an error" [page] D/reference/formula.
- Multi-level boards: rollup cells are empty unless `column_values(capabilities: [CALCULATED])`; a status column with rollup answers as `BatteryValue`, not `StatusValue` (leaf items too). New to us. [page] D/docs/working-with-multi-level-boards
- Groups: `id`, `title`, `color`, `position`, `archived`, `deleted` [page] D/reference/groups.

## Users

| Fact | What the page says | Status | Page |
| --- | --- | --- | --- |
| Paging | `limit` default 200, maximum 1000 (from `2026-07`), `page` | confirmed | [page] D/reference/users |
| Who is returned | `status` "Defaults to `[ACTIVE, PENDING]` when omitted"; values `ACTIVE`, `INACTIVE`, `PENDING`: deactivated users must be asked for | confirmed; missing from our notes | [page] same , D/reference/users-other-types |
| Kinds | `user_kind` replaces `kind`; `kind`, `non_active`, `newest_first` deprecated, still accepted | confirmed | [page] same |
| Fields | `2026-10` removed `is_guest`, `is_admin`, `is_view_only`, `is_pending`, `enabled`, `join_date`, `photo_*`; use `kind`, `status`, `became_active_at`. The `me` page still lists old fields | confirmed | [page] D/docs/release-notes , D/docs/migrating-user-entity-to-2026-10 |

## What changed

| Fact | What the page says | Status | Page |
| --- | --- | --- | --- |
| Column id | `__last_updated__`, "even if the last updated column is not visible" | confirmed | [page] D/reference/last-updated |
| Rule | `column_id`, `compare_value`, `operator` (default `any_of`), `compare_attribute: "UPDATED_AT"` | confirmed | [page] same , D/reference/items-page-other-types |
| Operators and values | `any_of`/`not_any_of` with `TODAY`, `YESTERDAY`, `THIS_WEEK`, `LAST_WEEK`, `THIS_MONTH`, `LAST_MONTH`; `PAST_DATETIME` with `any_of`; also who updated | confirmed | [page] D/reference/last-updated |
| `between`, `within_the_last` | in the general operator list only; the Last Updated page shows neither | for this column **not confirmed** by a page; toolkit only | [page] D/reference/items-page-other-types ; [P] |
| `LAST_WEEK`, `LAST_MONTH` | toolkit: they "match no items" for this filter | pages and toolkit disagree | [P] agent-toolkit |
| Day granularity | every documented value is a day or longer; no sentence about clock time | **not confirmed** as a rule | [page] D/reference/last-updated |
| Time zone | "results depend on the timezone, date format, and first day of the week settings" of the calling user's profile | confirmed; missing from our notes | [page] same |
| `updated_at` format | items: type `Date`. Examples across pages: `...T08:47:10Z`, `...+00:00`, `...14.000Z` | exact item format **not confirmed**; parse any ISO 8601 with offset | [page] D/reference/items , D/reference/last-updated |

## Limits

| Fact | What the page says | Status | Page |
| --- | --- | --- | --- |
| Query complexity | 5M; `REQUEST_MAX_COMPLEXITY_EXCEEDED` (`maxComplexityExceeded` up to `2025-07`) | confirmed | [page] D/docs/rate-limits |
| Per minute | personal token: 10M reads and writes together, 1M trial/NGO/free. App token: 5M reads and 5M writes. Sliding window, reset 60 s after the first call. `COMPLEXITY_BUDGET_EXHAUSTED` | confirmed | [page] same |
| `complexity` field | `before`, `after`, `query`, `reset_in_x_seconds` | confirmed | [page] D/reference/complexity |
| Daily calls, reset **midnight UTC** | Free 200, Standard/Basic 1,000, Pro/Trial 10,000, Enterprise 25,000; `DAILY_LIMIT_EXCEEDED`; an API add-on can be bought | confirmed (HTTP status of the error not stated) | [page] D/docs/rate-limits |
| What counts | personal tokens, private and public apps; not marketplace or monday's own apps. Rate-limited calls count 0.1; heavy queries can count more than 1 | confirmed; "more than 1" is new | [page] same |
| Calls per minute | Enterprise 5,000, Pro 2,500, other 1,000; message `Minute limit rate exceeded` (error page: `Rate Limit Exceeded`, 429) | confirmed | [page] same , D/docs/error-handling |
| Concurrency | Enterprise 250, Pro 100, other 40; `maxConcurrencyExceeded` 429 ("Concurrency limit exceeded") | confirmed | [page] same two |
| Per IP | 5,000 requests per 10 seconds; `IP_RATE_LIMIT_EXCEEDED` 429 | confirmed | [page] D/docs/rate-limits |
| Headers | `RateLimit-Policy` and `RateLimit` on every response: `minuteRate`, `concurrency`, `complexityMinute`; `r` left, `t` seconds to reset | confirmed | [page] same |
| Scope of limits | "per account, per app"; a personal token counts toward the same | confirmed | [page] same |
| Response size | no limit found on the rate-limit or error pages | **not confirmed** | same two |

## Token, connection test

| Fact | What the page says | Status | Page |
| --- | --- | --- | --- |
| Personal token rights | "mirror all permission levels set in the monday.com UI"; "personal tokens have all permission scopes": **no read-only token by scope** | confirmed | [page] D/docs/authentication |
| Token life | regenerating "will immediately invalidate your current token" | confirmed | [page] same |
| Scopes (apps only) | `me:read` (me), `boards:read`, `users:read`, `account:read` (account) | confirmed; other names not re-read | [page] D/reference/me , boards, users, account |
| `me` | root only; `id`, `name`, `kind`, `status`, `account { ... }` | confirmed | [page] D/reference/me ; [P] toolkit |
| `account` | `id`, `name`, `slug`, `tier`, `country_code`, `first_day_of_the_week`, `active_members_count`, `is_during_trial`, `is_trial_expired`, `products`, `plan { max_users period tier version }` | confirmed | [page] D/reference/account |
| `plan` | `null` for multi-product accounts and for users on trial accounts; `max_users` deprecated | confirmed; our notes rely on `plan` | [page] D/reference/account , D/reference/plan |

## Differs from our notes

1. No or invalid `API-Version` is rejected (400), except a temporary group with a warning.
2. `2026-10` leaves "current" on 2027-01-15.
3. `items_page` gives top-level items only; multi-level needs `hierarchy_scope_config: "allItems"`.
4. Reading the classic sub-item board directly may be refused (`InvalidArgumentException`); nest `subitems` under parent items.
5. `subitems` can come back `null` with `FIELD_LIMIT_EXCEEDED` in a partial answer.
6. `order_by` sorts within each group, so stopping at the first older item is unsafe.
7. `users` omits deactivated users unless `status` asks.
8. `account.plan` can be `null`; use `tier` and accept `null`.
9. The last-updated filter follows the caller's profile time zone.
10. Multi-level rollups need `capabilities: [CALCULATED]`; rollup status is `BatteryValue`.

## Changed in the second reading

- All [search extract] marks are replaced by pages read, except what `support.monday.com` alone would show.
- Now confirmed: support window dates; expired-header behaviour; daily limits with Free = 200 (first reading: disputed); IP limit 5,000 per 10 s; `DependencyValue.linked_item_ids` is a list; `plan` null cases.
- New: items 4, 5, 6, 10 above and 2; formula `text` is `""`; `Your ip is restricted`; who cannot use the API.
- Corrected: the first reading said `LAST_WEEK`/`LAST_MONTH` "contradicts the docs" as settled; it is a disagreement between page and toolkit, untested. Version header: the old changelog page is stale.
- Still not confirmed: largest `boards` limit; multi-level boards in the default list; EU/AU on the one address; expired-cursor code; default item order; that nested `subitems` is complete; `between`/`within_the_last` and whole-day rule for `__last_updated__`; item `updated_at` format; response size.

## Added at planning, 24 December 2026

Read on the vendor's pages on 24 December 2026 (step TIMPVDS01a opened each again); `D` and `A` as above. "Confirmed" still means documented, not tried live.

| Fact | Page |
| --- | --- |
| `Group` has a field `items_page`, and `items_page` may be nested in `boards` or in `groups`; `groups(ids: [String])`. So one group can be paged by itself, each with its own cursor | D/reference/groups , D/reference/items-page |
| Root `items(ids:)` answers for "items, subitems, or parent items", at most 100 ids; its `limit` is 25 unless asked, at most 100, so always ask `limit: 100`; `exclude_nonactive` leaves out inactive and deleted ones | D/reference/items |
| `BatteryValue`: `battery_value { key count }`, `is_leaf`. "For leaf items, the `battery_value` array contains a single entry representing the item's own status". Of `key` the page says only "The column's indices"; that it is the same number as a status value's `index`, so the label's `id` in the settings (next row), is our reading | D/reference/status |
| A status label has two numbers. The value's typed `index` is "The status label's ID" and `value` is `{"index": N}` "where N is the label ID". In the column settings that number is the label's `id`; the settings' `index` is "The label's display order position (0–39)". The toolkit says the same: "index is an existing label's id, not its position" | D/reference/status , D/reference/get-column-type-schema ; npm:@mondaydotcomorg/agent-toolkit 5.81.0 |
| `column_values(capabilities: [CALCULATED])` gives calculated **and** static values; without it a column with rollup is an empty list "even for leaf items with static values" | D/docs/working-with-multi-level-boards |
| Rollup can stand on number, date, timeline and status columns, where it is on by default on multi-level boards; from `2027-01` also on dropdown and people, where it must be switched on. All but status keep their types. In a column with rollup `is_leaf` false means calculated; elsewhere it only means that the item has subitems, on classic boards too, and the value is its own | D/docs/working-with-multi-level-boards , D/reference/status |
| `Column.capabilities { calculated { function } }`; the function `NONE` means no calculation | D/reference/columns-other-types , D/docs/working-with-multi-level-boards |
| "Returns empty result" for the subitems of a deleted board; an item's nested `subitems` has no paging argument on its page, though the migration page says "Use the `page` argument" | D/docs/migrating-to-version-2025-04 , D/reference/subitems |
| Querying a subitem board ID is named as one cause of `InvalidArgumentException`, without saying which query; the only example is `create_webhook`. No page shows `boards(ids:)` for one or forbids it by name; the vendor's own toolkit asks it for the columns (npm:@mondaydotcomorg/agent-toolkit 5.81.0). `type` can be `sub_items_board` | D/docs/error-handling , D/docs/migrating-to-version-2025-04 , D/reference/boards |
| A date column's `value` "contains `date` and `time` in UTC"; its `text` and `time` are in the time zone of the caller | D/reference/date |
| `items_count` is "The number of items on the board"; nothing about subitems, levels or archived items | D/reference/boards |
| `RateLimit-Policy` (`q` the quota) and `RateLimit` (`r` left, `t` seconds) for `minuteRate`, `concurrency`, `complexityMinute`; nothing for the day. For `minuteRate` and `concurrency` `t` is "only present when the limit is exceeded"; for `complexityMinute` "when available". The window's length is `w` in `RateLimit-Policy` | D/docs/rate-limits |
| The error table gives HTTP `429`, not `200`, to `maxConcurrencyExceeded`, `Rate Limit Exceeded`, `COMPLEXITY_BUDGET_EXHAUSTED` and `IP_RATE_LIMIT_EXCEEDED`; it states no HTTP status for `FIELD_LIMIT_EXCEEDED` or `DAILY_LIMIT_EXCEEDED` | D/docs/error-handling |
| A connect column's `settings.boardIds` is a list, so it can point to several boards; the subitems column's is one too | D/reference/connect , D/reference/subitems-column |
| From `2027-04` "the monday API accepts only OAuth 2.1 tokens"; the pages do not say whether a personal token still works then | A/migrating-to-the-new-oauth-flow (autobuild/VENDOR_TERMS.md entry 15) |
