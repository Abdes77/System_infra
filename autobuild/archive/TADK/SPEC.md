# Spec of track TADK: the kernel of advertising (`@erp/ads`)

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). Design:
`docs/design/part-41.md`: section 4 (money safety), 5 (row and outline of TADK), 9 (KAD1, the
simulated platform), 10.1 (what the reviewer examines), 13 (reuse, shared files) and **14.4 and 14.5
(the contracts)**. Step ids `TADKS01` to `TADKS19`. No migration, no online step, no procedure, no
job, no feature key, no screen. Branch `claude/final-build-tadk`. Needs: nothing; the track starts
on `main` as it is. The chain rules of this track are `autobuild/CHAIN.md` with the differences of
`autobuild/CHAIN_E.md`. TADS waits for this track, so it is one of the two merged first.

**How to read this spec.** Every exported shape is the one of design 14.4 and 14.5, word for word;
it is not repeated here. This spec fixes how the functions behave. In a few places it is stricter
than the text of design 4.2, 4.6 and 14.5, because that text lets a platform that keeps its
published rule pass a limit. They are marked **[stricter]** and explained under "Decisions taken by
default". Nothing here may be made looser by a planner or a builder.

Words:

- *Account, campaign, item, funds, journal, marker*: as design section 2.
- *Guard*: `guardChanges`. *Watchdog*: `watchSpend`. *Caller*: the server code of TADS later; in
  this track the tests.
- *Worst case*: what is spent, plus the most that can still be spent if every platform spends as
  much and as early as its published rule allows.
- *Local day*: `YYYY-MM-DD` in the account's time zone. *Month*: `YYYY-MM` of a local day.
- *Settled day*: a local day whose figure is taken as final. *Open day*: every other day.
- *In flight*: a change that was sent and whose outcome is not known.
- *Raising change*: a change that may add spending (Q41.120 says which).
- *Milli-days* and *thousandths*: whole numbers; 1,000 is one day, or one time the budget.
- *History*: one generated story of a tenant: budgets, payments, changes, crashes, midnights.

## Where the track starts

- No `packages/ads` exists on any branch. A new package is listed in `tools/checks/layout.mjs`
  (`expected.packages`) and `.dependency-cruiser.cjs` (`folders`, `allowed`), as `packages/stock`
  is. Its tests run in the `browser` project of `vitest.config.ts` (happy-dom); a file that needs
  Node begins with `// @vitest-environment node`.
- `@erp/money` exports `currencyDigits`, `isCurrency`, `isRate`, `isTimeZone`, `localDay`,
  `RATE_DIGITS`, `Rate`. `convertAmount` rounds half away from zero; the guard must round up, so it
  cannot use it. `localDay` makes a new `Intl` formatter on every call, too slow for KAD1.
- `@erp/workflow/canonical` exports `canonicalJson`. `@noble/hashes` and `zod` are in the catalog
  (import as `packages/records/src/rollup/match.ts` does). `fast-check` is not.
- `packages/print/src/report/range.ts` holds `startOfDay` (first instant of a day in a zone, right
  over daylight saving) as private code. `packages/ads` may not import `@erp/print`.
- `tools/kpi/lib.mjs` (`record`, `writeReading`) and `tools/kpi/limits.mjs` (children started with
  `node --import tsx`, rows of `docs/KPI_LOG.md` by `logRow` of `tools/kpi/k3.mjs`) are the pattern
  of a KPI command.
- Nothing uses the package yet; TADS, TADP, TADA and TADX will.

Beside this track run TADN, TADW, TADH, TADY, TADG, TADF, TADB, TADT and TADL. Do not create
`packages/ads-signals`, `packages/ads-text`, `packages/ads-wire-*` or
`packages/server/src/advertising/`. `packages/ads-text` and the wires declare some of the same type
names; no package imports the other.

Every existing file the track edits:

| File | Edit | Others with unmerged work there |
| --- | --- | --- |
| `tools/checks/layout.mjs` | `'ads'` in `expected.packages` | every new package of parts 40, 41 |
| `.dependency-cruiser.cjs` | `'packages/ads'` in `folders`; `'packages/ads': [T('money'), T('workflow', { subs: ['canonical'] })]` in `allowed`. The line of `packages/server` is TADS's | the same |
| `pnpm-workspace.yaml`, `pnpm-lock.yaml` | catalog lines `"fast-check": 5.0.1` and `"get-east-asian-width": 1.7.0` | part 40, TADN, TADB, TADT; TADY adds the same first line, TADW the same second line; the later merged keeps one |
| `autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/DECISIONS.md`, `docs/BUILD_REPORT.md`, `docs/HUMAN_TODO.md` | added lines | all |

New files outside the package: `tools/kpi/ads-kernel.mjs`, `tools/kpi/test/ads-kernel.test.ts`.

## Requirements

In brackets the part's requirement (design section 1) each one serves.

### Package, model, data

- **Q41.101 The package** (Q41.5 to Q41.7). `packages/ads`: `package.json` (`@erp/ads`,
  `"sideEffects": false`, exports `"."` → `./src/index.ts` and `"./simulate"` →
  `./src/simulate/index.ts`), `tsconfig.json`, `src/`, `test/`. Dependencies: `@erp/money`,
  `@erp/workflow`, `@noble/hashes`, `zod`, `get-east-asian-width` (MIT); development: `fast-check`
  (MIT), `typescript`, `vitest`. `src` is free of Node built-ins, of the clock (`Date.now`, `new
  Date()` without an argument), of `Math.random` and of `toLocale…`; `test/imports.test.ts` (pattern
  `packages/stock/test/imports.test.ts`) proves it. Source files: `model.ts`, `plan.ts`,
  `plan-rules.ts`, `capabilities.ts`, `change.ts`, `diff.ts`, `calendar.ts`, `spend.ts`, `item.ts`,
  `funds.ts`, `guard.ts`, `watch.ts`, `budget.ts`, `landing.ts`, `simulate/`. The index exports
  every name of design 14.4 and 14.5 (without those of `simulate`) and the additions
  `planVersionProblems` (Q41.108), `itemAfter` (Q41.112), `largestBudget` and `largestMovableDaily`
  (Q41.124), nothing else; a test lists them.
- **Q41.102 Types** (Q41.7). Every type of design 14.4 and 14.5 word for word, comments included.
- **Q41.103 `CAPABILITIES`** (Q41.5, Q41.17). The table of design 14.4 exactly, deep-frozen, and the
  values the design leaves out:

  | | Google | Meta | Microsoft | TikTok | LinkedIn | Amazon |
  | --- | --- | --- | --- | --- | --- | --- |
  | `bids` | all three | all three | all three | all three | all three | `max_clicks` |
  | `facets` | `interest` | `interest` | – | `interest` | `industry`, `job_function`, `seniority`, `firm_size` | – |
  | `media`: `minImages`, `minVideos` | search 0, 0; performance_max 2, 0; demand_gen 1, 0 | feed 1, 0 | search 0, 0 | feed 1, 1 | feed 1, 0 | product 0, 0 |
  | `media`: `ratios` | `1.91:1`, `1:1`, `4:5` | all but `16:9` | none | `9:16`, `1:1`, `16:9` | `1.91:1`, `1:1`, `4:5` | none |

  At TikTok the one image is the video's cover. `texts` are the numbers of the length table of
  design 14.7: per field the main rule only, as TADW's first rule per field. `managed.hardLimit`
  says what a platform **can** have (design 4.8, 11). **No function of the package reads it**: guard
  and watchdog hold with no hard limit anywhere, and a test proves that changing it changes no
  result. `sources` name the page, the day read and `confirmed`. The step reads at least one page
  per platform for the spending rule and the smallest budget. Read on 21 December 2026:

  | Platform | Page | What it says |
  | --- | --- | --- |
  | Google | `https://support.google.com/google-ads/answer/10486637` | day 2 × the highest budget chosen that day; month 30.4 ×; after a change the rest of the month at most the new budget × the calendar days left; no day limit for "pay for conversions" and pay-per-lead goals |
  | Meta | `https://www.facebook.com/business/help/190490051321426` | day 175 %; week ending Saturday at midnight 7 × |
  | Microsoft | `https://learn.microsoft.com/en-us/advertising/guides/budget-bid-strategies` | "usually" less than 100 % over; month = budget × days in the month, **also for a campaign created during it**; after a budget change = spent so far + budget × days left, today included; a change works "within an hour or so" |
  | LinkedIn | `https://www.linkedin.com/help/lms/answer/a422101` | day up to 100 % over. **7 × a week holds only for a schedule with no end date. With a start and an end date only the total is limited: budget × days of the schedule** |

  For TikTok the step uses the way of design 8.6 (TADT read "at most 125 % on a day and 7 times the
  amount in a week"). A page that allows **more** spending than the table: the higher value is used
  and the report says so. A page that allows less: the table stays.

### Plans

- **Q41.104 `checkPlan`, structure** (Q41.7, Q41.8). Zod, strict objects. Never throws for any value
  (a cycle, a `BigInt`, a getter that throws: one `shape` problem at `""`). First the size:
  canonical JSON over 262,144 bytes of UTF-8 gives `too_large` alone. A `shape` problem gives `plan:
  null`; every other problem returns the plan too. `shape` covers a wrong type, a missing or unknown
  member, a list outside its limits in 14.4 (places and keywords may be empty in the shape, so that
  their own codes are given), amounts that are not whole numbers from 0 to 100,000,000,000, and days
  that do not exist. All problems are returned, in the order of the plan, at one path in the order
  of the type `PlanProblemCode`. `planHash` is SHA-256 (hex) of the canonical JSON.
- **Q41.105 `checkPlan`, rules** (Q41.8, Q41.17). Severity `error` unless said. The platform rows
  agree with the refusals of the wire specs (`autobuild/specs/part-41/NOTES.md` section 8), so that
  a valid plan is not refused by a wire:

  | Code | Condition |
  | --- | --- |
  | `key_duplicate` | the same campaign key or form key twice in the plan; the same ad group key in one campaign; the same ad key in one ad group. The key pattern of the campaign holds for all keys |
  | `account_unknown`, `account_platform` | `accountId` is not in `ctx.accounts`; its platform differs from the campaign's |
  | `kind_not_supported` | not in the capability; `localServices` true (pay per lead has no day limit: design 4.2); `productIds` used outside kind `product` |
  | `goal_not_supported` | not in the capability. **Warning**, `params.reason: 'not_optimised'`: `sales` at Meta and TikTok, which run it for visits |
  | `budget_below_minimum` | `dailyMinor` under the smallest budget: `minDailyUsdCents` converted with `usdRates[currency]` (a `Rate` of `@erp/money` from US dollars to that currency) and rounded up. No rate and a currency other than `USD`: **warning**, `params.reason: 'no_rate'` |
  | `dates` | `startDay` before the account's `today` or more than 365 days after it; `endDay` before `startDay` |
  | `bid_not_supported` | a strategy not in `bids`; `max_clicks` for `performance_max`, and for `leads` at TikTok; `target_cost` without a `targetMinor` over 0; a target with another strategy; a `maxClickMinor` at Microsoft or Amazon, at Google, TikTok and LinkedIn with another strategy than `max_clicks`, at Meta with `target_cost` or for `leads` or `calls` |
  | `place_missing` | no place, on every platform: without one Google and Microsoft advertise worldwide |
  | `place_radius` | a radius outside 1 to 80, or without both coordinates, or coordinates without a radius or out of range; any radius at TikTok and LinkedIn; at Google outside `search`, or as an excluded place |
  | `facet_not_supported` | a facet not in `facets`; at Google one outside `demand_gen`; an age or gender at Microsoft; an excluded place at TikTok; a language on Google `search`; an age outside 18 to 65, or `ageMin` over `ageMax`; at Google and TikTok an age off the platform's steps (from 18, 25, 35, 45, 55, Google also 65; to 24, 34, 44, 54, Google also 64; null: no end) |
  | `targeting_restricted` | category `housing`, `employment` or `credit` with an age limit, a gender, a postal code, a radius under 25, any `targets` (except `job_function` at LinkedIn for `employment`), or at Meta any excluded place |
  | `political_not_allowed` | the category `political` |
  | `keywords_missing` | kind `search` and an ad group without a keyword |
  | `keywords_not_supported` | keywords outside `search`; negative keywords at Meta, TikTok or LinkedIn |
  | `keyword_text` | a keyword or negative keyword that is empty, over 80 characters or 10 words, or holds a control character; the same text and match twice in one ad group |
  | `ads_count` | outside 1 to 6; not exactly 1 for `performance_max`; more ad groups than `maxAdGroups` |
  | `text_count` | against `texts`; a field without an entry must be empty (`businessName` excepted: 1 to 100 characters then); at Meta more than one headline, one primary text or one description in an ad (one ad per variant) |
  | `text_length` | against `texts` (Q41.106); at LinkedIn a campaign or ad group name over 180 bytes of UTF-8 (the marker needs the rest of 200) |
  | `media_missing` | fewer images or videos than `media`; `performance_max` without an image `1.91:1`, an image `1:1` and a logo `1:1`; `demand_gen` without a logo |
  | `media_ratio` | a ratio not listed; `params.reason: 'too_many'` or `'not_used'`: at Meta and LinkedIn more than one image, at Meta more than one video, a video at Google, Microsoft or LinkedIn, a logo outside Google |
  | `url`, `url_domain` | not an absolute `https` address without user name, port, `{` and `}`, of at most 1,800 characters (LinkedIn 400; the marker needs the rest of 500); its host is no entry of `ctx.domains` and no subdomain of one. Also for `privacyUrl` and `thankYouUrl` |
  | `lead_form_unknown` | `leadFormKey` names no form of the plan with the same account, or the platform has no lead forms; goal `leads` at Meta, TikTok or LinkedIn and an ad without a form |
  | `phone_missing` | goal `calls` and an ad without a phone; a phone not `^\+[1-9]\d{6,14}$` |

  `changed_in_place` and `gone_at_platform` never come from `checkPlan`. A test per platform holds
  one smallest valid plan for each kind and goal of the table and one broken plan per row.
- **Q41.106 Counting text** (Q41.9). Code points for Meta, LinkedIn and Amazon; for Google,
  Microsoft and TikTok a wide or full-width code point counts 2, by `get-east-asian-width`, as TADW
  does. `performance_max`: at least one description of at most 60, else `text_length`. Lead forms:
  name 1 to 100, headline 1 to 60, description 1 to 200, 1 to 6 different fields; at Google and
  LinkedIn no field `message` (`text_count`).
- **Q41.107 Changes and markers** (Q41.6, Q41.12). `changeKey` and `objectMarker` as design 14.5.
  Fixed here: `planKey`, `parentKey` and `LiveObject.planKey` are always the **whole path**: `c1`,
  `c1/g1`, `c1/g1/a1`; a lead form's is its key; a keyword's is `c1/g1/<match>:<text>`. For the
  creating kinds the hashed action is `{ kind, planKey, parentKey, marker }` with only the members
  it has (`create_keywords`: `{ kind, parentKey, keywords }`, sorted by match, then text). `basisId`
  of a create is `['plan', planId]` when the basis is a plan, else the whole basis. The marker is
  RFC 4648 base 32 in lower case of the first 8 bytes of the hash, first 12 characters.
  `test/fixtures/keys.json` holds at least 20 values that the test also computes with `node:crypto`.
- **Q41.108 `planChanges`** (Q41.7). As design 14.5: pure, never throws for a plan that `checkPlan`
  accepted, independent of the order of `live`. Fixed here:
  - Objects are matched by kind, `planId` and path, only where `ours`. Of several live copies of one
    path the smallest `id` counts; every other active copy is paused.
  - `create_campaign.endDay` is the earlier of the plan's `endDay` and `endDays[accountId]`. No
    entry in `endDays`: problem `dates` (error) at the campaign, and nothing of it is created.
  - `set_budget` when the live daily budget is a number and differs. On a platform with `budgetOn:
    'ad_group'` it is read from the campaign's one ad group, but **`objectId` of `set_budget`,
    `set_end_day` and a campaign's `set_status` is always the campaign's id** (Q41.110).
  - **[contract, 22 December 2026]** `LiveObject` has `platform`. Every change of an object that exists
    carries the object's own platform. An active campaign of ours of this plan whose account the new
    version no longer names is paused like any other that left the plan (`plan_pause`); nothing is only
    named that could be paused. `account_unknown` comes from here only for an object whose platform is
    none of the six.
  - A live object that is `removed` while the plan has it: `gone_at_platform` (warning); it and what
    is under it are left alone. Another `platform`, `kind` or `accountId` under one key:
    `changed_in_place` (error), the same.
  - A new text gives a new ad. The old one is paused only when the new one's `review` is `approved`.
  - An ad, ad group or keyword that is in the plan and `paused` with `pausedBy: 'plan'` is switched
    on again, not created twice. These changes come after the budgets and before the pauses.
  - Keywords: missing ones in lists of at most 100, in plan order; those no longer in the plan are
    paused. A form no longer in the plan stays.
  - On a platform with `budgetOn: 'ad_group'` a second ad group is never made: another ad group key
    under a live campaign is `changed_in_place`.
  - Pausing a campaign gives one change, none for what is under it.
  - `reason.code`: `plan_create`, `plan_budget`, `plan_resume`, `plan_pause`, `plan_replaced`,
    `plan_start`; `figures` hold `version` and, for a budget, `fromMinor` and `toMinor`.
  - Property over 2,000 generated pairs: applying the changes to the list and calling again gives no
    change, and no two changes of one answer have the same key.

  Addition, because `LiveObject` does not hold bids, targeting, negative keywords, names or a form's
  texts: `planVersionProblems(previous: AdPlan, next: AdPlan): PlanProblem[]` gives
  `changed_in_place` (error) for a campaign, ad group or form that keeps its key and changes a
  member the difference cannot apply (of a campaign everything but `dailyMinor`, `endDay` and
  `adGroups`; of an ad group its `name`; of a form everything). The caller runs it before it saves a
  new version, so that no change is silently ignored.

### Calendar

- **Q41.109 `src/calendar.ts`** (Q41.5; internal). `localDayAt(instantMs, zone)`, `dayStart(day,
  zone)` (first instant whose local day is that day or later, right where midnight is skipped or
  repeated), `addDays`, `daysBetween`, `monthOf`, `firstDay`, `daysInMonth`, `weekStart(day,
  startsOn)`. Days are handled as numbers of days since 1970. The formatter of a zone and its day
  starts are kept in memory, at most 64 zones and 1,000 days each; this changes speed, never a
  result. Rule 14: `startOfDay` of `packages/print` may be adapted (own code). The results are
  compared with `localDay` of `@erp/money` for every hour of 2026 to 2028 in `America/New_York`,
  `America/Los_Angeles`, `America/Phoenix`, `America/Havana`, `America/St_Johns`, `Europe/London`,
  `Asia/Beirut`, `Asia/Kolkata`, `Australia/Lord_Howe`, `Pacific/Apia`, `Pacific/Kiritimati` and
  `UTC`.

### What an item can cost (`worstCase`)

Notation for one item: `f` = `dayPerMille`; `b` = `dailyMinor`; `today` = local day of `now`; `S(D)`
= sum of the figures read for the days `D`; `left(c)` = days from `c` to the end of its month, `c`
included; `K(M)` = `fullMonthMilliDays`, or 1,000 × the days of `M` when it is null; "days of `M`" =
their number. Sums are kept in thousandths of a minor unit and rounded **up** once per item and
range.

- **Q41.110 What the input means** (Q41.5).
  - `GuardItem.id` is the **campaign's** object id on every platform. At LinkedIn `dailyMinor` and
    `endDay` are those of its ad group and `status` is the campaign's own. A person's LinkedIn ad
    group in a campaign of several is an item of its own, with its own id and `ours: false`.
  - `days` holds the highest budget in force on each local day since `from`, **with every change
    sent, also one in flight, from the day it was sent**. A row for tomorrow is allowed (an effect
    that crosses midnight) and counts.
  - `since` is the last change that starts the platform's allowance anew, as `itemAfter` writes it: a
    change of the **daily budget** on every platform, and at Google also a change of the **end day**,
    nearer or later **[corrected: G1]**. A status change does not move it (a caller that writes one
    anyway falls under Q41.111, 5d). `endDayMoved: true` says that the last such change moved the end day
    and left the budget as it was **[contract, 22 December 2026]**. `itemAfter` is the only writer of
    `since` and of this member; an item without it is judged as if there were no such member.
  - `since` must not be set to null while the week or the month it lies in is not over: a week can
    begin in the month before **[corrected: W]**. `itemAfter` never does it.
  - `figuresReadAt` later than `now` counts as `now`; null: no day is settled.
  - Rows before `from` are ignored. Spending of an item that is not listed counts as read. A missing
    `spend` row is 0, so a caller sets `figuresReadAt` only after a complete read. The function cannot see what the
    caller leaves out, so the caller **keeps an item in the list, with its rows, until its last day is settled** (also
    removed ones), and gives an item seen for the first time a row with its budget for every day since `from` on
    which it may have run. Two more duties stand at the end of decision 30 **[TADKS15B]**, one of them the time a change may be on its way: at most 60 minutes from its verdict to the platform **[stricter, TADKS15C]**.
  - An ad, ad group or keyword that a change switches on is listed as an item with `dailyMinor: 0`
    and `lifetimeLeftMinor: 0`: a **costless item**. It costs nothing in every range.
- **Q41.111 The cost of one item over a range of days** (Q41.5). Ranges: `this` (the month of
  `today`), `next` (the whole next month) and `end` (every day from `from` to the end day).
  1. A day is settled when `dayStart(day + 1) + settleHours ≤ figuresReadAt`. Else it is open.
  2. `B(d)`: before `today` the row of `days` (none: 0). For `today` and later the higher of the row
     and, when the item is active and `d ≤ endDay` (or `endDay` is null), `b`. In the range `next`
     the end day is ignored, unless it is before `today`: such an item costs there only what its rows say
     (a change that works over the edge of a month leaves one for tomorrow), else 0; with only a lifetime
     budget at most what is left of it **[stricter, TADKS10]**.
  3. `cost = 1,000 × S(settled days of the range) + Σ over groups max(1,000 × S(open days of the
     group), bound(group))`. Groups are the open days of the range, cut by the platform's week
     (`startsOn`) or by calendar month. A week across the edge of the range is cut there.
  4. `bound` for a **week** `W` is `min(f × ΣB, second part)`. **[corrected: M1, M2, T, L]** `week(c)` =
     days from `c` to the end of its week, `c` included; `q` = 7,250 at Meta for an item with an end
     day, else 7,000. The second part, below 0 counts as 0:
     - a. None when `W` begins before `from` (its budgets are not known), when `since.day` lies in a later
       week than `W` (an earlier change in `W` cannot be excluded, as in 5a), or when the platform is
       LinkedIn and the item has an end day. **[stricter]**
     - b. `since` null or before `W`: `q × H − 1,000 × S(settled days of the whole week)`, with `H` the
       highest `B` of the whole week, also outside the range. None when the rows of `days` in `W` up to
       `today` hold two different budgets over 0: then there was a change that `since` does not show.
     - c. `since.day = c` in `W` (also when `W` began in the month before), Meta, `p = previousMaxMinor`
       neither 0 nor `b`: the open days before `c` count `f × ΣB` alone; the days from `c` on count at
       most `f × max(p, b) + (1,000 × week(c) + 250) × b − 1,000 × S(settled days of W from c on)` **[stricter, TADKS15B: it was `f × p`]**.
     - d. With `p` 0 or equal to `b`: the higher of 4c and of `f × p + 7,250 × b` less the same `S`. **[stricter, TADKS15B]**
     - e. `since.day` in `W` at TikTok and LinkedIn: none, only the day rule holds.
  5. `bound` for a **month** `M` is `min(f × ΣB, second part)`. The second part:
     - a. None when `M` begins before `from`, when `since.day` lies in a later month than `M`, or
       when `b` is null.
     - b. `since` null or in an earlier month: `K(M) × max(b, highest B in M) − 1,000 × S(settled
       days of M)`.
     - c. `since.day = c` in `M`, `p = previousMaxMinor` not 0, and `p` is not `b` or `endDayMoved` is
       true, Google or Microsoft: the
       open days before `c` count `f × ΣB` alone; the days from `c` on count at most `f × max(p, b) + 1,000
       × left(c) × b − 1,000 × S(settled days from c on)` **[stricter, TADKS15B: it was `f × p`; decision 30]**.
     - d. With `p` 0, or with `p` equal to `b` and no `endDayMoved` (at Microsoft the member never
       counts): the higher of 5c and of `f × p + max(K(M), 1,000 × days of M) × b` less the same `S`.
       **[stricter; the higher of the two: TADKS15B]**
     - e. `since.day` in `M` at Amazon: none (no published rule for a changed budget).
       **[stricter]**

     A second part below 0 counts as 0. At Google 5c and 5d hold for a moved end day too: `p` is then
     mostly equal to `b`, and `endDayMoved` tells it from a status change (decision 27) **[corrected:
     G1]**. Without the member 5d counts, which is more. What a change starts anew on which platform, what Meta adds with an
     end day, and which platform loses the week's cap with one (LinkedIn) are private constants of
     `spend.ts`, each with its source page.
  6. Lifetime budget: when `lifetimeLeftMinor` is a number, the open part of every range is at most
     1,000 × (what is read on its open days + `lifetimeLeftMinor`). With `dailyMinor` null this
     **is** the open part.
  7. An item that is or may be active, with `dailyMinor` and `lifetimeLeftMinor` both null, has no
     worst case.
  8. The range `end` of an active item without an end day: in a managed account no worst case
     (Q41.114); in a connected account up to the last day of the next month. A costless item (Q41.110)
     needs no end day, as long as its budget is 0 in the state that is counted: with a budget over 0 in
     flight this rule holds for it too. The range goes on to the last later day with a row or a figure.
- **Q41.112 `itemAfter`** (Q41.6; addition, exported). The guard, KAD1 and later TADS keep `days`
  and `since` with this one function, so that what was judged and what is stored never differ:

  ```ts
  export function itemAfter(item: GuardItem, action: ChangeAction, at: {
    /** First and last instant at which the platform may have taken the change. Equal when known. */
    sentAt: string; confirmedAt: string; platform: AdsPlatform; timeZone: string;
  }): GuardItem;
  ```

  `t0` = local day of `sentAt`; `t1` = local day of `confirmedAt` + `effectMinutes`. It applies the
  status, budget or end day. Every day from `t0` to `t1` gets the highest of its row, the old and
  the new budget in force (0 when not active). `edits` gets `confirmedAt` for a budget change and
  loses what is older than 24 hours before it. For a **budget** change, and at Google also for a change
  of the **end day** (with `b′ = b`) **[corrected: G1]**: `since = { day: t1, previousMaxMinor: p + ceil(b′ × x
  / f) }`, where `p` is the highest old budget in force on `t1` before the change, `b′` the new budget and
  `x` the milli-days the uncertainty may add: 0 when `t0 = t1`; `1,000 × (t1 − t0)` within one period; else
  what the whole period has over the rest of it: month `max(K(M), 1,000 × days of M) − 1,000 × left(t1)` with `M`
  the month of `t1` **[stricter, TADKS10]**, week `7,000 − 1,000 × week(t1)` **[corrected: M1]**. (Google, 100 raised
  to 1,000, sent 28 February, confirmed 2 March: `x` = 31,000 − 30,000 = 1,000; from the 2nd, 5c with `p` 600,
  2 × max(600, 1,000) + 30,000 = 32,000. The change can have worked on the 1st, and then 31 days are allowed.) `p` is at least the row of `t1` and, when the present
  `since` lies on `t1` already, its `previousMaxMinor`. A moved end day at Google adds `endDayMoved: true`;
  a budget change writes a `since` without it, also after a moved end day in the same month, so that 5d
  counts whenever `p` is 0 or equals `b`. A change of the end day adds nothing to `edits`. Other
  actions return the item unchanged. **[stricter, TADKS15B]** Two more rules, in decision 30: a change to the budget or, at Google, the end day the item **already has** never lowers what it can cost, and a budget changed on a day on which a paused item ran counts for that day.
- **Q41.113 Changes in flight** (Q41.6). For each item with changes in flight two states are
  computed, and the higher cost counts for each range; the order of `inFlight` does not matter:
  - A: the most dangerous status and end day: active if it is, or if a change in flight makes it so;
    the latest end day (null is latest).
  - B, only when a budget is in flight, at Google also when an end day is (`b* = b` then)
    **[corrected: G1]**: A with `b* =` the highest of `b` and all `toMinor`. `w` = local day of `now` + 60 minutes +
    `effectMinutes`, the last day on which the change can start to work **[stricter: TADKS10 and its review; the 60 minutes: TADKS15C]**. The 60 minutes are the longest time on the way to the platform (Q41.110, decision 30); `now` + 60 + `effectMinutes` is at most two hours, so `w` is `today` or the day after, and the change may work on either.
    `early` = `f × max(b*, B(w))` when `w` is after `today` and in the period at hand (that day can spend in
    full before the change works, also by a higher budget that a cut just before left in its row), else 0.
    - Week. At TikTok and LinkedIn only `f × ΣB`. At Meta: days before `today` count `f × ΣB`; the days from
      `today` on in its week `min(f × ΣB, f × B(today) + max(7,250 × b*, early + (1,000 × week(w) + 250) × b*))`, the
      last member only when `early` is over 0; a later week `min(f × ΣB, 7,250 × b*)`, plus `early`.
    - Month. Days before `today` count `f × ΣB`. The days from `today` on in this month: `min(f × ΣB, f × B(today) +
      max(max(K(M), 1,000 × days of M) × b*, early + 1,000 × left(w) × b*))`, the last member only when `early` is over
      0. A later month in which `w` lies: `min(f × ΣB, max(K(M), 1,000 × days of M) × b*)`, plus `early`; another later
      month: `min(f × ΣB, K(M) × b*)`.
    - Amazon: in the month of `today` only `f × ΣB`; in a later month in which `w` lies `f × ΣB` plus `early` (5e: no
      published rule for a changed budget).

    Checked by hand: Google, 1 January 23:45, a moved end day in flight, 1,000: 2,000 + 2,000 + 30,000 = 34,000.
    Meta, a Sunday late: 1.75 + 1.75 + 6.25 = 9.75 budgets. Google, 28 February 23:45, `b*` 1,000: March 31,000 + 2,000
    = 33,000. Microsoft, 31 January, 9,000 cut to 500 at 23:40, at 23:45 a raise to 1,000 in flight: February 2 ×
    9,000 + 28,000 = 46,000. Google, 10 January, the same amounts: 18,000 + 18,000 + 21,000 = 57,000. **[TADKS15C]** Amazon, 31 January 22:00, 1,000 raised to 2,000 in flight: February 28 × 2 × 2,000 + 4,000 = 116,000 (at 21:59 it is 56,000).

  A `create_campaign` in flight is an item `<accountId>/<planKey>`: paused, with its budget and end
  day. A `set_status` with `objectId: null` finds it by `planKey`.
- **Q41.114 `worstCase`** (Q41.5). Per account, in its own currency: `minor` = Σ cost over `this`,
  `nextMinor` = Σ over `next`, `untilEndMinor` = Σ of the **open part** of `end` (what may still be
  spent). Keys in order of id. `null` when an item has no worst case (Q41.111, 7 and 8) or the
  account is malformed (Q41.116). **Funds needed** = Σ over all managed accounts of
  `spentBeforeMinor` + settled figures since `from` + `untilEndMinor`; unknown when one of them is
  null or has another currency than the funds. **Totals**: each account's amount converted to
  `total.currency` with its rate and rounded up, then added. The conversion is exact (`BigInt`, 12
  digits of the rate, `currencyDigits` of both currencies).

  **The total is a sum by calendar month [stricter, decided after TADKS13].** Design 4.1: the total for "2027-01"
  is the sum of every account's own January. While the accounts of one input stand in two months (from the first
  of their midnights at a month end to the last; never three months, because no two zones are more than 26
  hours apart), call the months *older* and *later*:
  - **Later month**: an account that is in it gives its `minor`, one that is still in the older month its
    `nextMinor`.
  - **Older month**: what the accounts that have left it spent there is not in `GuardInput` (most of it is in
    `spentBeforeMinor`), so this total **is not known**. One exception: every account that has left it never
    spent anything. That is so only when all of this holds: `spentBeforeMinor` is 0; every `spend` row is 0, also one
    for a day of the later month; every row of `days` for a day before the later month is 0; nothing is in flight
    for the account; no campaign in it has only a lifetime budget with something left of it (it has no row in
    `days`) **[TADKS13A and its review]**; `figuresReadAt` is not null; and no campaign that is not ours has a daily budget
    over 0 (nobody wrote rows for the days before it was first seen) **[stricter, TADKS13C]**. Then the total is
    the sum of `minor` of the accounts still in the older month.
  - **The month after the later one** (`next` of an account that is in the later month): as before, the sum of
    all `nextMinor`. An account still in the older month gives its amount of the later month in place of it.

  For an account the total of *its* month and of *its* next month are then: in the older month older and
  later; in the later month later and the one after. When all accounts are in one month nothing changes.
  An account counts whatever its state is: a closed one that spent in the older month belongs to its total.
  It holds nothing for ever: the time ends when the last account, closed or not, has passed its midnight.
- **Q41.115 Fixed cases, written before the code** (Q41.5). `test/fixtures/spend/*.json`, at least
  80, each with its arithmetic in a `why` line that a person can follow, worked out by hand or by a
  small script that shares no code with `src`. At least: every branch of Q41.111 (3 to 8) and
  Q41.113; each platform; both edges of a week and of a month; February; a day of 23 and one of 25
  hours; a change in the last effect minutes of a day and of a month; two uncertain days; figures
  null, late, complete. Among them these (zone `UTC`, `b` 1,000, `from` 2027-01-01, the last settled
  day as named; the two numbers are `this` and `next`, January and February 2027). **Every case says
  whether its item has an end day** **[corrected: M2]**; here Google and Microsoft have one (it changes
  nothing there), Meta is given both ways (without one: a connected account, because a managed item
  without an end day has no worst case):

  | Case | Google | Microsoft | Meta, no end day | Meta, with an end day | LinkedIn, with an end day |
  | --- | --- | --- | --- | --- | --- |
  | E1: first active on 16 January, `since` null, nothing spent, today 16 | 30,400; 30,400 | 31,000; 28,000 | 17,500; 29,750 | 18,000; 30,750 | 32,000; 56,000 |
  | E2: active since 1 January, 1,000 a day read to 11, today 13 | 30,400; 30,400 | 31,000; 28,000 | 31,750; 29,750 | 32,500; 30,750 | 51,000; 56,000 |
  | E3: 2,000 a day read to 8, today 10 | 30,400; 30,400 | 31,000; 28,000 | 38,750; 29,750 | 39,500; 30,750 | 62,000; 56,000 |
  | E4: E3, then **lowered** to 950 today | **40,900**; 28,880 | **40,900**; 26,600 | **41,350**; 28,263 | **41,825**; 29,213 | 59,900; 53,200 |
  | E5: 1,000 a day read to 18, raised to 1,200 today, 20 **[stricter, TADKS15B]** | 36,800; 36,480 | 36,800; 33,600 | 37,450; 35,700 | 37,750; 36,900 | 48,800; 67,200 |
  | E6: 1,000 a day read to 18, paused today, 20 | 22,000; 0 | 22,000; 0 | 21,500; 0 | 21,500; 0 | 22,000; 0 |
  | E7: 500 a day read to 18, budget in force all month, `since` 20 January with `p` 0, today 20 | 35,000; 30,400 | 35,000; 28,000 | 26,500; 29,750 | 26,750; 30,750 | 35,000; 56,000 |
  | E8: E2, then the **end day moved** (nearer or later) today, 13, `endDayMoved` | **34,000**; 30,400 | 31,000; 28,000 | as E2 | as E2 | as E2 |
  | E9: E3, then the end day moved today, 10, `endDayMoved` | **42,000**; 30,400 | 31,000; 28,000 | as E3 | as E3 | as E3 |

  More at Google, `b` 1,000, with an end day: **E10**, active since 1 January, nothing read, the end day moved
  on 1 January: 33,000; 30,400. **E11**, E8 and then the budget cut to 900 on the 16th, 1,000 a day read to
  the 14th (`p` 1,000, the member is gone): 32,400; 27,360. **E12**, the state of E11 with `b` still 1,000 and no
  `endDayMoved`: 48,000; 30,400 (5d, as before). E8 without the member: 46,000.

  **[corrected: M1, M2, G1, 22 December 2026.]** Meta's E4: 16,000 read, 1,750 for the 9th (its week lies
  before `since`, 4a), then 1,750 + 7 × 950 + 237.5, twice 6,650 and 1,662.5 for the 31st.

  (E3 at Meta holds figures that break Meta's own rule on purpose: what was read always counts.)

### The guard

- **Q41.116 Never throws, fails closed** (Q41.5, Q41.6). `guardChanges`, `worstCase`, `watchSpend`,
  `largestBudget` and `fundedUntil` throw for no input of the declared types. Malformed data make an
  account "not computable": an amount that is not a whole number from 0 to 100,000,000,000
  (`spentBeforeMinor` to 1,000,000,000,000), a day that does not exist, two items with one id, two
  rows of one item and day, an unknown zone, a bad instant, a sum outside the safe integers. Two
  accounts with one id, or a bad `now`, make every account not computable. Raising changes are then
  refused with `unknown_budget`; lowering ones pass, so **bad data can never stop a pause**. There
  is one verdict per change, in the given order.
- **Q41.117 The rules, in order, for each change** (Q41.5, Q41.11). The item is found by `accountId`
  and `objectId`, or by `planKey` among the creates in flight and the creates allowed earlier in the
  list. The guard never computes a key again, so the caller may fill in an `objectId` that was null.
  1. Basis `safety`: `allowed`, `[]`, for `set_status` `paused` or `removed` (also for an object not
     in the input) and for a `set_budget` or `set_end_day` that is not raising. Else `refused`,
     `['not_lowering']`. No other rule is looked at.
  2. `input.stopped` or the account's `stopped`: `refused`, `['stopped']`, unless the change is a
     `set_status` `paused` or `removed`, or a `set_budget` or `set_end_day` that is not raising.
  3. The account is not in the input; the change names an item that is not found or not `ours`; or
     `set_account_cap` on a connected account: `refused`, `['not_ours']`. Creates, `create_keywords`
     and `set_account_cap` name no item.
  4. `set_budget` with `toMinor` over the lowest value the budget may have now (Q41.120; a budget that is
     not known is left to rule 6): `refused`, `['edit_rate']`, when the edits
     of the last `perMinutes` (from `edits`, plus one at `now` for each budget change of the item in
     flight or allowed earlier in the list) number `maxBudgetEdits` or more, or the last is less
     than `gapSeconds` old.
  5. Not raising (Q41.120): no money check; on to rule 7.
  6. Raising: every reason that applies, in this order: `no_limit`, `no_rate`, `below_minimum`,
     `unknown_budget`, `no_end_day`, `no_figures`, `month_cap`, `next_month_cap`, `total_cap`,
     `next_total_cap`, `funds`. One or more: `refused`.
  7. Mode of the account. Basis `staff` and `runner`: `allowed`, `[]`, in every mode. Else `suggest`
     → `suggested`, `['suggest_only']`; `approve` → `needs_approval`, `['mode_approve']`, unless
     `key` is in `approved`; `automatic` → `allowed`, `[]`. `approved` lifts nothing else.
- **Q41.118 The reasons of rule 6** (Q41.5).
  - `no_limit`: the account's `limitMinor` or `total.limitMinor` is null. 0 is a limit.
  - `no_rate`: the change's account, or any account with a cost over 0 this or next month, has
    another currency than the total and no valid rate (`isRate`).
  - `below_minimum`: for `set_budget` and `set_status`, the budget after the change is 0 or less, or
    under the platform's smallest budget where that can be computed: account in `USD`, or total in
    `USD` with a rate. Compared exactly. The kind comes from a create in the list, else the smallest
    value of the platform counts. Costless items are not checked.
  - `unknown_budget`: an account of the input is not computable, for a cause other than a missing
    rate or a missing end day (the change's own, or any other, because all count in the total); or
    `set_budget` on an item whose `dailyMinor` is null.
  - `no_end_day`: after the change the item has no end day, or one more than 35 days after the
    account's `today`.
  - `no_figures`: `tooOld(account)`: some row of `days` for a day before `today` is over 0, and
    `now` − `R` is more than 24 hours. `R` is `figuresReadAt`; when null, the end of the first local
    day with a budget over 0. Also, for the raise of any account, when a **connected** account of the input has
    `figuresReadAt` null **[stricter, TADKS13C]**: it may have spent for years before we saw it, so neither its month
    nor the total is known. A managed account is ours from its first day: there null is the normal start.
  - `month_cap`, `next_month_cap`: the account's `minor`, `nextMinor` over its limit.
  - `total_cap`, `next_total_cap`: the total of the account's own month and of its next month (Q41.114) over the
    total limit. **`total_cap` also when the total of its month is not known because accounts have left that
    month already, and the change can cost anything in it [stricter, decided after TADKS13]**: the item's cost
    in the range `this`, with the change counted, has an open part over 0 or cannot be computed. Not when
    `total.limitMinor` is null: then `no_limit` alone stands for the total. A start or a raise of what runs is so
    held back from the first midnight of the tenant's accounts to the account's own; a pause and everything
    that is not raising passes. No new code: the reason is the total, and the caller sees the difference in
    `worstCase`, which is null.
  - The other reasons look at all accounts and both ranges as before (a missing rate, a sum too large, an
    account without figures), whichever months the totals are made of.
  - `funds`: the change's account is managed, and `funds` is null, the need is unknown, or the need
    is over `receivedMinor`.

  An amount that cannot be computed gives no cap reason; its cause gives its own. "Over" is `>`: a
  worst case equal to the limit is allowed.
- **Q41.119 What counts while judging** (Q41.6). Everything in flight, every change **allowed**
  earlier in the list, and the change itself, each both applied and not applied (the higher). An
  allowed or judged change counts as the item before it and as `itemAfter(item, action, { sentAt:
  now, confirmedAt: now, … })` **and as the same with `confirmedAt` 60 minutes after `now` [stricter, TADKS15C]**, because it may still be on its way (Q41.113); the highest per range. A second budget change of one item in the
  list, or one on an item with a budget in flight, counts as in flight (state B); at Google a change of
  the end day counts here like one of the budget **[corrected: G1]**. So a lowering in
  the list makes no room for a later raise: room comes only when the platform has confirmed it.
  Changes that are `suggested`, wait or are refused count nothing. `worstCase` in the verdict holds
  the figures with the change counted, in every verdict; null when one of them cannot be computed.
  `totalMinor` and `totalNextMinor` are the totals of the account's own month and next month (Q41.114), so for an
  account in the older of two months `worstCase` is null while that total is not known, also in the verdict of a
  pause.
  `fundsNeededMinor` is null only without managed accounts.
  **A later month is never dearer than what was judged [stricter, decided after TADKS13A].** The guard looks at this month
  and the next, but a campaign that runs on costs 28 budgets in one month and 31 in another. So wherever the guard
  uses the cost of an item in the range `next` (raising or not, the caps, the totals, `worstCase` of the verdict), an item
  that is or may be active, has a daily budget, and has **no end day or one more than 35 days after `today`** counts
  at least `D` budgets there, the most any month can cost without a change; per state of Q41.113 with its own
  budget and end day, and at most what is left of a lifetime budget. `D` is the dearest month of 31 days over the
  seven days it can begin on, by the platform's own rule:

  | Google | Microsoft, Amazon | Meta, no end day; with one | TikTok | LinkedIn, no end day; with one |
  | --- | --- | --- | --- | --- |
  | 30.4 (as before) | 31 | 35; 36.25 | 33.5 | 35; 62 |

  An item with an end day at most 35 days ahead is not touched: it has at most 7 days in the month after the next, which
  cost less than the whole next month it is judged by. So nothing changes for the campaigns the kernel itself starts;
  the rule is about campaigns people made in a connected account. The exported `worstCase` stays the cost of the real
  next month; the figures in a verdict are the guard's.
- **Q41.120 Which change is raising** (Q41.5).

  | Action | Raising when |
  | --- | --- |
  | `set_status` `active` | the item is not costless |
  | `set_budget` | `toMinor` is over the **lowest** value the budget may have now (its own and every one in flight or allowed); or the budget is null; or **[stricter]** the item's cost in any range is higher after the change (`itemAfter`) than before it |
  | `set_end_day` | `toDay` is later than the earliest end day it may have now; or **[stricter] [corrected: G1]** the item's cost in any range that can be computed before and after is higher after the change (`itemAfter`) than before it: at Google also when the day is moved **nearer**. From null to a day only by this second test. "After the change", here and for `set_budget`, is both looks of Q41.119, the higher **[stricter, TADKS15C]** |
  | everything else | never |

  The last line of `set_budget` is case E4: at Google and Microsoft a changed budget starts a new
  allowance for the rest of the month, at Meta, TikTok and LinkedIn for the rest of the week **[corrected:
  M1, T, L]**, so a campaign that spent early may spend **more** after a
  small cut. Such a cut is judged by rule 6 (not by rule 4). When it is refused, a pause or a deeper
  cut (`largestBudget`) is allowed; **[stricter, TADKS18]** over a limit, while in doubt (`isInDoubt`), only the pause.
- **Q41.121 Same answer always** (Q41.5). Same input: same bytes of `JSON.stringify`. Any order of
  `accounts`, `items`, `days`, `spend`, `edits`, `inFlight` and `approved` gives the same bytes. The
  input is not changed (tests run on deep-frozen input).
- **Q41.122 Fixed cases of the guard, before the code** (Q41.5). `test/fixtures/guard/*.json`, at
  least 70: one or more per rule, per reason and per row of Q41.120; every pair of neighbouring
  reasons together; a limit met exactly and passed by 1; each mode with each basis; a stop with each
  action; two raises of which only the first fits; a create and its start in one list; a start whose
  create is in flight; a refund that puts the present state over the funds; a pause with broken
  data.

### Watchdog, budgets, end days

- **Q41.123 `watchSpend`** (Q41.5). For each account, in order of id, in its currency.
  - `knownMinor`: all figures read for this month, settled or not. Known of the total: the converted
    sum. Known of the funds: everything managed accounts ever spent.
  - `couldCome(i)` for an interval of `i` minutes: the local days touched by the time from `R −
    figureDelayMinutes` to `now + i + 60 minutes + effectMinutes`; for each such day of this month and each item
    `max(0, f × B(d) − 1,000 × figure of that day)`, rounded up per account; for an item with only a
    lifetime budget, `lifetimeLeftMinor`. `R` is `figuresReadAt`; when
    null, the first local day since `from` with a row of `days` over 0 is the first day touched (none: as with `R` =
    `now`), because nothing of it was ever read **[stricter, after TADKS13; it was `now`]**. For the funds
    every touched day counts, also in another month. `B` counts everything in flight. **[stricter]**
    A pause needs the platform's `effectMinutes`, not 30 minutes everywhere, and before that up to 60 minutes on its way, like every change **[stricter, TADKS15C]**.
  - Three tests: the account limit with the account's own amounts; the total with the converted
    sums (known and what could come each converted and rounded up, then added); the funds with all managed accounts. A null limit, total or funds counts as 0; a missing
    rate counts as over.
  - **A month end with accounts in different months [stricter, decided after TADKS13].** The total keeps adding
    each account's own present month: that sum is never less than what either month alone shows, and nobody is
    paused only because a month turns. For the older
    month it holds without what the gone accounts spent, because the look before the first midnight counted
    all that could still come: an account that is on the last day of its month has all of that day among its
    touched days. This fails only when two accounts are more than 24 hours apart. So, for the total alone:
    when for the interval `i` the last touched day of any account lies in a later month than the `today` of this
    account, this account's touched days go on to the last day of its month. For accounts up to 24 hours apart that
    adds nothing. `couldComeMinor` stays the account's own amount without it.
  - `base` interval: 15 when known is at least 80 % of any of the three, or the worst case of this
    month does not fit the account limit or the total, or the funds needed exceed the funds, or one
    of these cannot be computed; 60 from 50 %; else 180. For the funds the share is: this month's
    known spending of managed accounts against the funds less what was spent before this month.
  - **Pause** when known + `couldCome(15)` is over a limit; `cause` is the first of `limit`,
    `total`, `funds` that holds. `total` gives the verdict to every account, `funds` to every
    managed account. `cause` is `blind` when `tooOld(account)` (Q41.118) and an item may be active,
    or the account is malformed.
  - Else `near`, `nextCheckMinutes` 15, when `base` is 15 or known + `couldCome(base)` is over a
    limit; else `ok` with `base`.
  - An account in which no item of ours may be active never gets `pause`, but `near`. A malformed
    one always gets `pause`.
  - An active item whose budget is unknown adds nothing to `couldCome` and gives at least `near`.
  - `couldComeMinor` is for the interval in `nextCheckMinutes`. `cause` is null unless `pause`.
  - Cases (Google, `b` 1,000, active for days, zone `UTC`, limit 60,000, total and funds large, read
    and `now` at 12:00, today's figure 900, worst case fits): known 45,000 → `ok`, 60, could come
    1,100. Known 59,200 → `pause`, `limit`, 15, 1,100. Known 45,000 with read and `now` at 23:00 →
    `ok`, 60, 3,100 (tomorrow is touched).
  - At least 40 fixed cases in `test/fixtures/watch/*.json`, before the code.
  - Property: a platform that keeps **only** the day rule and ignores week and month, figures on
    time, checks when `nextCheckMinutes` says, pauses that reach the platform within 60 minutes and work within `effectMinutes`: 0 of 2,000
    histories pass the account limit, the total or the funds.
- **Q41.124 `largestDaily`, `largestBudget`** (Q41.8, Q41.11). `largestDaily`: the largest whole `b
  ≥ 0` for which a new item, active from `startDay` with an end day, costs at most `limitMinor −
  spentThisMonthMinor` in the month of `startDay` and at most `limitMinor` in the whole next one, by
  the function of Q41.111 (never by a second formula). 0 when the first is negative. For
  `limitMinor` 60,000 and nothing spent:

  | `startDay` | Google | Meta | Microsoft | TikTok | LinkedIn | Amazon |
  | --- | --- | --- | --- | --- | --- | --- |
  | 2027-01-01 | 1,973 | 1,751 | 1,935 | 1,889 | 967 | 1,935 |
  | 2027-01-28 | 1,973 | 1,951 | 2,142 | 2,051 | 1,071 | 2,142 |

  (Meta **[corrected: M2]**: 3.5 + 4 × 7.25 + 1.75 = 34.25 days from 1 January; February 4 × 7.25 + 1.75 =
  30.75.) Property: the guard allows a start with that budget and refuses it with one minor unit more
  (nothing else running, `now` at noon of `startDay`, funds large).

  Addition, for policies, the runner and case E4: `largestBudget(input: Omit<GuardInput, 'changes' |
  'approved'>, accountId: string, objectId: string, endDay?: string): number`, the largest daily budget
  the item can be given now for which rule 6 finds none of the four caps and not `funds`; 0 when there is
  none. While the total of the account's month is not known (Q41.114) every raising change of what can cost
  there has `total_cap`, so the answer is then the largest budget that is **not raising**, often lower than the
  present one and 0 at Google after an uneven month. The comment says that a caller does not act on it in
  those hours (it pauses and lowers nothing because of it) but asks again when they are over. With `endDay`: for which the end day can also be moved to that day on the same day, both changes
  applied with `itemAfter`, in both looks of Q41.119 **[stricter, TADKS15C]**. Found by halving; a test compares it with trying every value for small limits.

  Addition (chain session, 22 December 2026): a campaign at Google with the budget `largestDaily` cannot
  have its end day moved, because a move starts the month anew (Q41.111, 5c). The comments on
  `largestDaily` and `largestBudget` say so. `largestMovableDaily(input: { platform: AdsPlatform;
  limitMinor: number; spentThisMonthMinor: number; startDay: string; moveBy: number }): number` is the
  budget to plan with: the largest whole `b` that is at most `largestDaily` and whose end day can be moved
  on each of the days 1 to `moveBy` of any later month, **whatever the campaign spent before in that
  month**. By Q41.111: a month of 31 days, on the earlier days `f × b` a day until `K(M) × b` is spent, the
  move at noon of the day, the figures read then. `moveBy` that is not a whole number from 1 to 28: 0. On
  a platform where a moved end day starts nothing anew it is `largestDaily`. For Google, `limitMinor` 60,000,
  nothing spent, from 2027-01-01: `moveBy` 1: 1,818; 2: 1,764; 3: 1,714; 5: 1,621; 10: 1,428; 15: 1,276; 28: 1,224.
- **Q41.125 `fundedUntil`** (Q41.6). For `D` from the earliest `today` of the managed accounts to 35
  days later: the funds needed when every managed item that is or may be active, and whose end day
  is not already past, ends on `D`. The answer is the last `D` whose need is at most
  `receivedMinor`; null when the first is too much, when `funds` is null, or when the need is
  unknown for another cause than a missing end day. Nothing active: 35 days later, if the spending
  so far is covered. Without managed accounts: null. A caller that wants the day for campaigns that
  do not exist yet adds them as active items. At Google an item whose end day is not `D` already is
  counted as `itemAfter` leaves it when its end day is moved to `D` now **[corrected: G1]**, the higher of both looks of Q41.119 **[stricter, TADKS15C]**, else the guard
  would refuse the day given here. The need need not grow with `D`: look from the latest day down.

### The simulated platform and the proof

- **Q41.126 `@erp/ads/simulate`** (Q41.5, Q41.6). `createSimPlatform` as design 14.5, for tests only
  (a test proves that `src/index.ts` does not reach it). It is written from the published rules, not
  from `spend.ts`: of `src` it imports types, `CAPABILITIES` and `calendar.ts` only (import test).
  Amounts are whole minor units, rounded down.
  - *Day*: at most `f` × the highest budget in force that day.
  - *Week* (Meta, TikTok; LinkedIn without an end day): at most 7 × the budget, while it does not change
    in that week. **[corrected: M1, M2, T, L]** Meta with an end day: 7.25 ×. A budget change starts the week
    anew from that instant, whatever was spent before: at Meta at most the new budget × (days left, today
    included, + 0.25); at TikTok and LinkedIn nothing but the day rule. LinkedIn with an end day: only the
    day rule, and budget × the days of the whole schedule.
  - *Month*: Google 30.4 × the budget, Microsoft and Amazon the days of the month × the budget,
    whole also for a campaign that starts during it. A budget change at Google and Microsoft starts
    anew: from that instant at most the new budget × the days left, today included, whatever was
    spent before. **[corrected: G1]** At Google a changed end day, nearer or later, does the same with an
    unchanged budget; at Microsoft it does not. At Amazon only the day rule holds after a budget change
    (nothing is published). A pause changes no allowance.
  - These rules stand in the simulator's own table, each with its page and the sentence it was written
    from. It takes none of them from `spend.ts` or from the comments of `capabilities.ts`.
  - *Greed* `max`: at every instant all that the rules allow is already spent, and until a lowering
    works, all that the old state allows. `random`: a seeded part of it, with quiet stretches
    followed by catching up.
  - *Effect*: a change that lowers works at the end of `effectMinutes`. A change that raises works
    at once or at the end, by seed. An end day ends spending at local midnight.
  - *Fate*: `lost` applies and answers null; `refused` applies nothing and answers null. A create
    with a marker it already has makes a second object, as Meta does.
  - *Readers*: `figures(at)` gives, for each day, what was spent up to `at − figureDelayMinutes`,
    and is complete for a day once `settleHours` have passed; `live(at)` lags by 0 to 60 seconds.
  - Same seed and same calls: same bytes. At least 40 own cases, one or more per sentence above.
- **Q41.127 The stand-in of the server** (Q41.6; `packages/ads/test/kad1/pipeline.ts`). It plays
  design 4.4 to 4.7 around the simulator with the real `guardChanges`, `watchSpend`, `itemAfter`,
  `fundedUntil`, `largestDaily`, `largestBudget` and `planChanges`: claim (guard with everything in
  flight; the money counts from here), send, record, doubt, read back (a create must be missing in
  two reads 60 seconds apart), end days moved daily when fewer than 21 days are left, watchdog when
  due, pauses first. Its state (budgets, days, journal) is what a database would hold. **It never
  reads the simulator's truth to decide.**
- **Q41.128 Histories** (Q41.5; `test/kad1/history.ts`, `fast-check`). One history lasts 40 to 100
  days and holds 1 to 4 accounts over the six platforms, both origins, currencies of 0, 2 and 3
  digits, the zones of Q41.109 with `Europe/Amsterdam` and `Pacific/Pago_Pago`, tight limits (at least half of the
  plans use `largestDaily`), and
  events: start, stop, budget up and down, limit up and down, a plan's new version, policy raises
  and cuts, end days; payments that succeed, fail or come late, refunds of unspent money, disputes;
  a person's campaigns in a connected account (their budgets fixed); figures late or missing; rates
  that differ between months; crashes *before the claim, after the claim, after sending, before
  recording, after recording*; the whole system dead for 1 to 40 days; a change in the last minutes
  of a day, of a month and before a clock change; changes, pauses too, that reach the platform up to 60 minutes after their verdict **[TADKS15C]**. `from` is the contract's day in half of the
  histories and up to 7 days earlier in the other half. **Month ends in several zones [decided after TADKS13]**:
  at least half of the histories with two or more accounts have two or three different zones, Amsterdam with New
  York and Kiritimati with Pago Pago (25 hours apart) each in at least 2 % of all histories; raises are tried
  between the first and the last midnight of a month end, with a total that the older month nearly fills.
- **Q41.129 What must hold** (KAD1; Q41.5). Checked against the simulator's truth after every event
  and at every local midnight:
  1. **Account and month**: spent in month `M` ≤ the account's limit as it was at the last raising
     change the guard allowed for that account before the end of `M`.
  2. **Total and month**: the same for the sum over the accounts, each with **its own** month `M`, also after some
     of them have left it (the sum is taken from the platform's side, never from `GuardInput`), converted
     exactly with that month's rates, against the budget. (**[stricter, after TADKS17]** The caller gives the guard, per currency, the highest rate it
     has already fixed for a month an account stands in or a later one, **plus 10 %**, rounded up; no rate of a month to come is known. It holds while no later rate is over that.)
  3. **Funds, at every moment**: all spending of managed accounts ever ≤ the money received as it
     was at the last raising change allowed for a managed account. A dispute can take money that is
     already spent; it can never let more be spent.
  4. **Stop**: once the pauses of a stop are confirmed and the effect time is over, nothing is
     spent.
  5. **Dead system**: from the 36th local day after the last allowed raise our campaigns spend
     nothing.
  6. **Verdicts**: Q41.121 on 1 of 20 guard calls (shuffled, compared byte for byte); no throw.
  7. **Repeat**: no two live campaigns of one path after the last read-back.

  A limit lowered under what is already bound cannot undo spending; that is why 1 to 3 compare with
  the last allowed raise. The report also gives, apart and with the cause, the number of months
  above the limit in force at their end.
- **Q41.130 The proof is not empty** (Q41.5). The run fails unless: raising changes were allowed in
  at least 80 % and refused in at least 50 % of the histories; at least 5 % of the histories hold an
  account month of 95 % of its limit or more; each crash point, each reason of the guard and each
  platform occurs in at least 1 % of them (`not_ours`, `suggest_only`, `mode_approve`,
  `not_lowering`: at least once). **Planted faults**: with `--plant <name>` the stand-in spoils the
  guard's input or answer. Each fault must give at least one violation within 20,000 histories, or
  the generator is made stronger (a fault is never taken off the list): `forget_in_flight`,
  `forget_open_days` (only settled figures and today count), `no_next_month`, `no_total`,
  `no_funds`, `ignore_since`, `free_lowering` (E4 let through), `linkedin_as_tiktok`, `utc_days`,
  `half_rate`, `forget_left_month` (while the accounts stand in two months, a change of an account in the older
  one is judged without the accounts that have left it: the fault found after TADKS13). A raise held back
  because its month's total is not known occurs in at least 1 % of the histories. **The watchdog is dead from
  beginning to end in about half of the histories** (never fewer than 40 %, never more than 60 %): the guard alone must hold
  1 to 7 there too, because a watchdog that looks in time hides what the guard lets through (review of TADKS16).
- **Q41.131 The command** (Q41.5). `node tools/kpi/ads-kernel.mjs [--histories <n>] [--seed <n>]
  [--plant <name>|all] [--gate]`: default 100,000 histories and a fixed seed; children `node
  --import tsx packages/ads/test/kad1/worker.ts`, one per processor; the histories are cut into
  fixed chunks, each with its own seed, so that the number of processors does not change the result;
  at most 30 minutes on 4 processors; every child is stopped at the end. It prints seed, histories,
  months and moments checked, violations and the shares of Q41.130, writes `KAD1` to
  `autobuild/kpi.json` and a row to `docs/KPI_LOG.md` (step from `KL_STEP`, as the other tools; no
  row with `--plant`). Exit 1 with `--gate` on a violation or a missed share, and with `--plant`
  when a fault is **not** found. A failing history is shrunk by `fast-check`, printed as JSON and
  kept as a named case in `test/kad1/cases/`, which `pnpm test packages/ads` runs from then on.
  `pnpm test` itself runs the cases and 500 histories.
- **Q41.132 Speed.** `guardChanges` with 6 accounts of 20 items, 35 days and 10 changes: at most 5
  ms at the median, also at a month end with accounts in two months, measured in the KPI run and printed. All tests of the package take at most 30 s
  on 4 processors (`pnpm verify` is nearly at its limit), no case over 5 s.

### Landing addresses, documents

- **Q41.133 `parseLanding` and `landingUrl`** (Q41.13). As design 14.5. `parseLanding` never throws;
  an address over 8,192 bytes or unreadable gives empty members and nulls. Parameter names are
  compared without case; the first value of a repeated one counts; an empty value is absent. A click
  id over 500 characters is dropped (a cut one is useless), a UTM value is cut to 500; control
  characters are removed. `platform`: `utm_source` when it is one of the six and `utm_medium` is
  `paid`; else by click id in the order `gclid`, `gbraid`, `wbraid` (google), `msclkid`, `ttclid`,
  `li_fat_id`, `fbclid` (last, because Facebook adds it to unpaid links too); else null. `marker`:
  `utm_content` when it is `^[a-z2-7]{12}$`. `landingUrl` works on the text: it removes the four
  names in any case, appends the four new pairs, and keeps every other byte, the order and the
  fragment; run twice it gives the same; `TypeError` for an address that is not `https`.
- **Q41.134 Documents.** `docs/ARCHITECTURE.md`: the package in the list and one section (what the
  guard adds up, why a cut can be a raise, how KAD1 proves it). `docs/HOWTO.md`: "Change a
  platform's spending rule" (source page, table, the two constants, fixtures, KAD1, independent
  review) and "Read a failing KAD1 history". `docs/DECISIONS.md`: decisions 1 to 6 below.
  `docs/BUILD_REPORT.md`. `docs/HUMAN_TODO.md`, id `TADK-1`: once a year, and when a platform
  announces a change of its budgets, read the pages of `CAPABILITIES.sources` again and compare (30
  minutes); it names the values that are still `confirmed: false`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD1 limits and funds hold | 0 violations of Q41.129 in 100,000 histories, with the shares of Q41.130 | `node tools/kpi/ads-kernel.mjs --gate` |
| KAD1 is not blind | each of the 11 planted faults found | `node tools/kpi/ads-kernel.mjs --plant all --histories 20000 --gate` |
| Watchdog alone | 0 of 2,000 histories over a limit with a platform that keeps only its day rule | `pnpm test packages/ads` |
| K6 bundle | not worse than at the start (no app imports the package yet) | `pnpm kpi:k6 --gate` |

K1 to K4 cannot move: no table, procedure, job or migration.

## What changes for people using the app

Nothing. The server core (TADS) is the first to use the package.

## Frozen clauses changed

None. The track changes no shape of design 14.4 and 14.5 and adds three functions.

## Out of scope

- Any database, journal, job, claim or connection (TADS). Moving money at a platform, the values of
  account caps, exposure, ceiling, breaker, slow start, "one raise in 48 hours" (TADS, TADM, TADP).
- The ledger, disputes and what counts as received (TADY). Taxes a platform adds to our invoice: the
  figures are what the platform reports as spending.
- Advertising rules of texts (TADW). Signals (TADN). Requests to platforms (wires).
- A platform that breaks its own published rule: the watchdog limits the harm (design 4.10).
- Any screen (builder rule 16).

## Decisions taken by default

**Where the design's text would have let a limit be passed.** While this spec was written, a
day-by-day model of one item with a greedy platform was run, 60,000 random histories each for
Google, Microsoft, Amazon, Meta and LinkedIn. With the item rules above 0 passed the worst case.
With the design's text (an earlier run of 20,000 each) 34 to 44 % did at Google, Microsoft, Amazon
and LinkedIn, by up to twice the figure at the first three. It was a sketch of the item cost only;
KAD1 is the proof.

1. **A lower budget can raise the cost** (E4). Google and Microsoft allow the rest of the month anew
   after every budget change, whatever was spent before. Design 4.3 says that a lowering is never
   refused for money. Here it is judged like a raise when the item's worst case grows. A pause is
   always allowed.
2. **A status change does not start the month anew.** Design 14.5 calls `since` the "last budget or
   status change", and 4.2 then counts only the days left. But a campaign that is paused and resumed
   keeps its whole month, and Microsoft gives a campaign created on the 20th the whole month too. So
   `since` follows budget changes only, and a `since` that looks like a status change gets the
   higher figure. The database column is already called `budget_since` (design 7).
3. **LinkedIn has no weekly limit when a campaign has an end date**, and design 4.5 gives every
   campaign one. So a LinkedIn item counts 2 × its budget every day, `largestDaily` is about half of
   the others', and about half of the limit is used there. `totalBudget` (design 4.8, TADL2) can win
   it back through `lifetimeLeftMinor`, which the function honours.
4. **A week that begins before `from`** has unknown budgets, so its cap is not used. A caller avoids
   the loss with a `from` no later than the start of the week that holds the first of the month.
5. **Amazon after a change of budget**: no published rule was found, so only the day rule counts.
6. **A pause works after `effectMinutes`** (60 on four platforms), not after 30 minutes (design
   4.6), and it may be 60 minutes on its way before that (TADKS15C).

**Where the design left something open:**

7. `since` is one day and one amount, but the instant of a change can be unknown for days (a lost
   answer, a dead system). `itemAfter` puts the uncertainty into `previousMaxMinor`, so the shape
   stays.
8. `GuardItem.id` is the campaign's id everywhere, because `set_status` and `set_end_day` name the
   campaign and a `GuardItem` has no parent. Otherwise the guard could not see a start at LinkedIn.
9. Switching an ad on needs a target that can be checked for `not_ours`; costless items serve that.
10. `GuardInput` has no US dollar rate and no campaign kind, so `below_minimum` is checked only
    where it can be. A budget too small is refused by the platform and costs nothing; `checkPlan`
    has the rates.
11. An item whose end day is past costs nothing next month; only a later end day, a raise, revives
    it.
12. The share of the funds in the watchdog's interval is this month's. As 4.6 reads, a tenant of
    long standing would be checked every 15 minutes for ever, because money received adds up since
    the start.
13. The order of the reasons is that of rule 6 in the design's text, not of the type `GuardReason`.
14. A basis `undo` or `test` passes the mode like any other; staff's undo is given in `approved`.
15. The unknown budget of any account refuses raises in all: the total cannot be shown to hold.
16. `next_month_cap` looks one month ahead. A month weighs 28 to 35 budgets at Meta and 28 to 33.5
    at TikTok, so a budget that fits now can stop fitting a month later, and its end day is then not
    moved. The runner should lower it to `largestBudget` when that happens.
17. `fast-check` 5.0.1 and `get-east-asian-width` 1.7.0 (both MIT). `@date-fns/tz` was looked at and
    not taken: two small functions over `Intl` are enough, and the repository has one of them.

18a. A raise at a month end waits while the total of its month is not known (Q41.114, Q41.118), at most the hours
    between the tenant's zones. It would need no waiting if `GuardAccount.from` could be the first of the month
    before while the accounts stand in two months: then the rows would say what was spent there. That is a
    change of what the contract says of `from`, for the chain session.

**What the contract cannot carry; the binding supplies it** (`NOTES.md` section 8; no shape is
changed):

18. TikTok: the tenant's linked account (`managed.needsIdentity` says that it is needed). The cover
    is the plan's image; the kernel asks for one image and one video. Lead forms are made there by
    hand, so TADT2 answers `create_lead_form` with the form the tenant or staff made.
19. Microsoft: the places go in a second request, and TADS and TADB2 read them back before any
    start. The kernel only makes sure that a plan has a place.
20. Google: a Performance Max ad group and its ad are one request; the kernel gives two changes and
    TADG2 joins them. The end day of Meta, TikTok and Microsoft stands on the ad groups; the kernel
    gives one `set_end_day` per campaign and the binding loops. Partly applied counts as in flight.
21. Languages: which language a platform knows is a table of its wire; the kernel refuses only
    languages on Google `search`. `maxResults` (Google 300, LinkedIn 250) is the wire's and not in
    `Capability`.
22. LinkedIn accounts count days in `UTC`: TADS gives the account that zone.

**Corrected after TADKS02 (22 December 2026).** That step and its review read on the vendors' pages that
more may be spent than this spec said. Each correction is stricter; the marks stand at the rules.

23. **M1, Meta: a budget change starts the week anew.** `https://www.facebook.com/business/help/190490051321426`,
    read 22 December 2026: "Meta takes the new daily budget, multiplies it by the days left in the week,
    then adds up to 25% of the daily budget", "plus whatever was already spent".
24. **M2, Meta: a full week with an end day may cost 7.25 ×.** Same page and day: "multiplying it by the
    days your ad set will run that week, and adding up to 25% of the daily budget". The page also says 7 ×;
    the higher counts.
25. **T, TikTok: after a budget change in a week only the day rule holds.**
    `https://ads.tiktok.com/help/article/how-to-set-up-a-daily-budget-in-tiktok-ads-manager`, read 22 December
    2026: the days before and after are "independent of each other"; no limit is given for the rest.
26. **L, LinkedIn: nothing is published for a budget change in a week** (`https://www.linkedin.com/help/lms/answer/a422101`,
    read 22 December 2026), so only the day rule counts, as at Amazon (decision 5). **W:** `since` lives at
    least as long as its week, and two budgets in one week without a `since` count as a change.
27. **G1, Google: a changed end day starts the month anew**, also with an unchanged budget, nearer or later.
    `https://support.google.com/google-ads/answer/10487143`, read 22 December 2026: "changing your campaign
    end date is considered a budget change (for computing the maximum amount you'll pay within a calendar
    month)". The chain session gave `since` the member `endDayMoved` for it (design section 11, point 21), so
    5c counts what the page allows: E8 34,000. An item without the member falls under 5d: 46,000.
28. A campaign at Google whose budget is `largestDaily` cannot have its end day moved: the guard refuses,
    rightly, on every day of a month of 30 or 31 days. The caller plans with `largestMovableDaily` and moves
    end days on the first days of a month; with `moveBy` 3 that is 87 % of `largestDaily`. With 35 days ahead
    the first days of the next month always come in time.
29. An account that a new plan version no longer names: its campaigns are paused by `planChanges` itself
    (design section 11, point 22).
30. **The day of a change, and a change that changes nothing [stricter, TADKS15B, 23 December 2026]** (review of TADKS15).
    - *The day of a raise.* Until a raise works, up to `effectMinutes` after it was confirmed, the platform may spend the day by the
      higher budget, and the rest of the month or week starts anew after that. So the day `c` counts `f × max(p, b)`, not
      `f × p`. Google and Microsoft, 1,000 raised to 2,000 on 5 January at noon, 2,000 a day read to the 3rd: 6,000 + 2,000 + 4,000 +
      27 × 2,000 = 66,000 (it was 64,000). A cut is as before (`p` is the higher one). Google's page works the month out at
      the edit itself, which gives 64,000: the higher reading counts. With `p` 0 it makes a difference on the first two days of a
      month or week at most. Q41.113 needed no change for this: state B counts the day by `B(today)`, which is at least `b*` (its `w` changed in TADKS15C, below).
    - *Nothing changed.* `toMinor` is the budget the item has or, at Google, `toDay` the end day it has. The platform may start anew or
      not, and neither may cost more than is counted. `itemAfter` then writes `since = { day: c, previousMaxMinor: H + ceil((A × H −
      R × b) / f) }`, at Google for the end day with `endDayMoved: true`. `c` is the later of `t1` and the present `since.day`. `H` is the
      highest of `b`, `p` (Q41.112), the rows after the change of all days of the month (week) of `c`, and `previousMaxMinor` of the
      present `since` when it lies in that month (week). `A` is `max(K(M), 1,000 × days of M)`, for a week 7,000; `R` is `1,000 × left(c)`,
      for a week `1,000 × week(c)`. With it 5c gives `f × H + A × H`: the whole month and a day, whatever was spent before.
      Made with 1,000 on 10 January, 2,000 read for the 10th, the same end day sent on the 12th at noon: `previousMaxMinor` 6,500;
      2,000 + 2,000 + 13,000 + 20,000 = 37,000. Not anew the page allows 30,400, anew 26,000; it was 26,000.
    - *A pause that does not work yet.* A `set_budget` on an item that is not active raises the rows over 0 of the days `t0` to `t1`
      to at least `b′`. TikTok, 500, paused at 19:00, 2,500 set at 19:30: 3,125 for the day (it was 625).
    - *What stays the caller's:* while a change is in flight it gives the `days` of `itemAfter(item, action, { sentAt, confirmedAt: now, … })`, nothing
      else of it. A campaign whose budget was lowered while paused starts only after `since.day`: `days` does not hold the old budget. **A change is sent at once, and reaches the platform at most 60 minutes after its verdict; one that was not sent by then is not sent any more but judged anew [stricter, TADKS15C, 23 December 2026]** (review of TADKS15B). `sentAt` is the instant of the verdict. The kernel counts on it: `w` (Q41.113), both looks (Q41.119), the pause of the watchdog (Q41.123). Example: Amazon, 400 raised to 2,000 in New York, judged on 31 March 22:54, at the platform at 23:34, working at 00:34: April can cost 30 × 2 × 2,000 = 120,000, the guard counted 60,000. Why 60: sending takes seconds and design 4.4 calls it doubt after two minutes, so an hour leaves room for a queue; a change sent again after a doubt passes the claim, and so the guard, once more.

## Screens for later

None. The guard's figures and reasons appear on the staff screens of TADS and TADO.

## Step outline

Tier and effort are suggestions. Reviews marked *owed* are independent (an agent that did not see
the work), on `opus` at `high`, "Fable owed" (a line in `autobuild/FABLE_OWED.md`). Gates follow
`autobuild/CHAIN_C.md` difference 8: the step's own tests plus `node tools/verify.mjs --only
typecheck`, `--only lint` and `--only check`, and the builder's line `Verify: exit 0`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADKS01 | Package and types | build | `packages/ads` skeleton, the lists, the catalog lines, every type of 14.4 and 14.5, import and export tests | sonnet, medium | sonnet, medium | Q41.101, Q41.102 |
| TADKS02 | Capability data | build | `capabilities.ts` with sources read on the vendors' pages, and its check | opus, high | opus, high, owed | Q41.103 |
| TADKS03 | `checkPlan`, structure | build | `plan.ts`, `planHash`, cases of shape, size and hostile values | opus, medium | opus, medium | Q41.104 |
| TADKS04 | `checkPlan`, rules | build | `plan-rules.ts`, counting; first the cases per code and platform, then the code | opus, high | opus, high | Q41.105, Q41.106 |
| TADKS05 | Changes, keys, landing addresses | build | `change.ts`, `landing.ts`, `keys.json` | opus, medium | opus, medium | Q41.107, Q41.133 |
| TADKS06 | `planChanges`: creating | build | `diff.ts`: forms, campaigns, ad groups, keywords, ads, starts | opus, high | opus, high | Q41.108 |
| TADKS07 | `planChanges`: changing | build | budgets, resuming, pauses, replaced ads, copies, problems, `planVersionProblems`, the "applied twice" property | opus, high | opus, high | Q41.108 |
| TADKS08 | Calendar | build | `calendar.ts`, the hour-by-hour comparison | opus, high | opus, high | Q41.109 |
| TADKS09 | Fixed cases of money | test | The spend, guard and watch fixtures with their `why`, their schemas, and runners that take the function as an argument (each later step switches its runner on, so no test is red in between) | opus, high | opus, high, owed | Q41.115, Q41.122, Q41.123 |
| TADKS10 | Cost of an item | build | `spend.ts`, `item.ts` (`itemAfter`), ranges `this` and `next`, changes in flight | opus, high | opus, high, owed | Q41.110 to Q41.113 |
| TADKS11 | Up to the end day, funds, `worstCase` | build | `funds.ts`, range `end`, lifetime budgets, conversion rounded up, `worstCase` | opus, high | opus, high, owed | Q41.111, Q41.114 |
| TADKS12 | `guardChanges` | build | `guard.ts`; every guard fixture passes; order and freeze tests | opus, high | opus, high, owed | Q41.116 to Q41.121 |
| TADKS13 | `watchSpend` | build | `watch.ts`; every watch fixture passes | opus, high | opus, high, owed | Q41.123 |
| TADKS13A | The total by calendar month | build | Added after TADKS13: fixed cases, reference and code for accounts in two months; the first day that was never read | opus, high | opus, high, owed | Q41.114, Q41.118, Q41.119, Q41.123 |
| TADKS13B | Room in time | build | Added after TADKS13: `guardChanges` and the older test files faster, no answer, case or assertion changed | opus, high | opus, high, owed | Q41.132 |
| TADKS13C | A later month is never dearer | build | Added after TADKS13A: campaigns without an end day count next month as the dearest one; what was never read is not taken for nothing | opus, high | opus, high, owed | Q41.114, Q41.118, Q41.119 |
| TADKS14 | Budgets and funded days | build | `budget.ts`: `largestDaily`, `largestBudget`, `fundedUntil`, their properties against the guard | opus, high | opus, high, owed | Q41.124, Q41.125 |
| TADKS15 | The simulated platform | build | `simulate/`, its cases, the import test. The builder works from the vendors' pages and this spec and does not open `spend.ts` | opus, high | opus, high, owed | Q41.126 |
| TADKS15B | The day of a raise | build | Added after TADKS15: the day of a change counts by the higher budget; a budget or end day sent again never lowers the worst case; the simulator against `worstCase` | opus, high | opus, high, owed | Q41.111, Q41.112, Q41.124 |
| TADKS15C | A change on its way | build | Added after TADKS15B: a change may reach the platform up to 60 minutes after its verdict; `w`, the guard, the budgets, the funds and the watchdog count it; the simulator against `worstCase` from the instant of sending | opus, high | opus, high, owed | Q41.110, Q41.113, Q41.119, Q41.120, Q41.123 to Q41.125 |
| TADKS16 | Histories and the server's stand-in | test | `test/kad1/history.ts`, `pipeline.ts`, crash points | opus, high | opus, high, owed | Q41.127, Q41.128 |
| TADKS17 | The proof | test | The checks, planted faults, the watchdog's property, `worker.ts`, `tools/kpi/ads-kernel.mjs` and its test; 100,000 histories with 0 violations | opus, high | opus, high, owed | Q41.123, Q41.129 to Q41.132 |
| TADKS18 | Independent proof and harden | harden | An agent that did not see the work writes its own generator and month model from design section 4 and this spec, without opening `test/kad1/` (at least 20,000 histories), and looks for inputs that throw, slow down or pass a limit; every find becomes a named case and is mended | opus, high | opus, high, owed | Q41.101 to Q41.133 |
| TADKS19 | Licences, acceptance, documents | accept | `pnpm check:licences`, and `THIRD_PARTY.md` if a file was copied; `pnpm accept:run --only verify,check:selftest --strict`; both KAD1 commands and `pnpm kpi:k6 --gate` in the report; the lines of Q41.134 | sonnet, high | sonnet, high | Q41.134, all |

Order: as numbered. TADKS03 to TADKS07 (plans) and TADKS08 to TADKS14 (money) touch different files;
both need TADKS01 and TADKS02, and TADKS09 also needs the keys of TADKS05. So two builders may work
side by side. TADKS15 needs TADKS08; TADKS16 needs TADKS07, TADKS14 and TADKS15C.

The design counted 16 steps; this is 19: the fixed cases have a step of their own before the code,
the proof is split into histories and checks, and the design's demand for a reviewer's own histories
is a step. If TADKS17 or TADKS18 finds a violation, the function that is wrong is mended, with a new
owed review of that change; a target, a check or the generator is never loosened.
