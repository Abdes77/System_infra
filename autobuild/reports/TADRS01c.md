STATUS: DONE

# TADRS01c: cases first (a running plan, spending, figures)

131 new cases: `changes.json` 56, `spending.json` 52, `figures.json` 23. **No case has been played**: there is no runner before TADRS06d. What is proven here is their form, their coverage and part of their amounts, not that any code behaves so.

## Done when

1. **`PS/cases.test.ts` reads all files, every point has a case**: `pnpm test PS/cases.test.ts`, 168 tests passed (88 before the new tests were added, 85 of them in TADRS01b's report). The table `POINTS` names each point of Q41.1507 (1 to 7), Q41.1508 (1 to 7), Q41.1515 and Q41.1519 (2, 4, 8, 9) that the brief asks for, one test for each. A further test finds a case of the three files that no point names. Three tests are called "left to TADRS02g" (Q41.1508, 2, 4 and 7) and hold that no case speaks of `set_account_cap`.
   Two halves of Q41.1508 are no cases: that a binding imports no door (point 1) is `PS/imports.test.ts`; that `raising.ts` is complete, with the walk over 2,000 states (point 2), is a test of each binding. The cases hold what follows from them.
2. **Amounts worked out by hand.** Every amount, day and count was typed by hand into the script that wrote the files. Three of the sums:
   - `countries_in_part`: the account says 100.00. Rows: US 30.00 and CA 25.00 known, FR 15.00 not known, 10.00 without a country: 80.00. No row for 100.00 - 80.00 = 20.00. Unassigned: 15.00 + 10.00 + 20.00 = 45.00. Check: 30.00 + 25.00 + 45.00 = 100.00.
   - `corrected_day_is_booked_anew`: received 1,000.00; the day is booked with 50.00, then with 45.00, and the port takes the difference of 5.00 back. Left: 1,000.00 - 45.00 = 955.00.
   - `upper_bound_counts_in_full_each_time`: March, 31 days, two bounds of 50.00 and our raise to 24.00: 31 × (50.00 + 50.00 + 24.00) = 3,844.00, over the limit of 3,500.00. With the bound counted once: 31 × 74.00 = 2,294.00, which would fit. At Google a month is 30.4 days: 3,769.60, over it too.
   The cases that hang on a limit, on funds or on the 35 days were also asked of the kernel (`guardChanges`) for all five platforms, with a script outside the repository: it refuses and allows as they say, except `raise_in_doubt_counts` at LinkedIn (`notAt`). A test adds up the seven splits by country and the seven cases with funds.
3. **No existing case of TADRS01b changed**: `git diff --name-only` below `PS/cases/` is empty, only new files. In `cases.ts` words and optional members were added; the lines that show as removed were widened (see Deviations).
4. **`C quick PS/`**: typecheck, lint, check exit 0; 250 tests passed. **`C types`**, **`C free`**, **`C scope TADRS01c`**: ok.
5. **Full verify** (`C start`, `C wait`): exit 0 after 3,142 s, first run; 2,488 test files passed and 34 skipped, 110,773 tests passed and 63 skipped. This step skips none.

Verify: exit 0

Rule 14: nothing generic in this step

Provides:

- `PS/cases/changes.json`, `spending.json`, `figures.json`, read by `sharedCases(file)` as before
- new word lists in `PS/cases.ts`: `KILLS`, `REVIEWS`, `BUDGETS`, `ON_TOP`, `LACKS`, `READINGS`; more words in `ALARMS` (`our_mistake`, `gave_up`, `changed_outside`) and `TASKS` (`unknown_budget`)
- doings: `launch`, `launch_again`, `end_plan`, `appears`, `corrects`, `bills`; `killedAt` and `cutAfter` on `change` and `launch`; `without` on both; `reading` on `job`; `shownAt` on `spends`; `review` in `by_hand`
- world: `fates` with `{ step, eachStep: true, is, class?, outcome? }`; `refusals`, `workers`, `byCountry`; `receivedMinor` of a tenant; `budgetIs`, `maxClickMinor`, `places`, `country` of an object; `endDay: null`; `figures` as the operation of a list
- end: `running`, `figures`, `through`, `booked`, `funds`, `countries`, `order`; `names` of a task; the count `at_most_once`; `maxClickMinor` of an object
- For TADRS06d: the head of `cases.ts` says how `eachStep`, `killedAt` and `cutAfter` are played, and that a point a step does not come to is listed as left out. 16 cases have fates of `eachStep`; the two with all eleven classes will take the most runs.

For TADRS06c: a finding in TADRS01b's files, not repaired here (this step may change no existing case): the kernel refuses a raise of a campaign that ends more than 35 days ahead (`no_end_day`, `MOST_DAYS_AHEAD` in `packages/ads/src/spend.ts`). `one_tenant_on_again` and `platform_on_again` start campaigns that end 121 days ahead and expect them to run with that day. As written they will most likely fail against correct code: the world needs a nearer end day (such as 2027-04-01). `campaign_of_another_tenant_started` and `campaign_with_the_budget_of_another` have the same far end day and may be refused for it before their attack is met. `set_end_day` to 2027-04-15 in three attacks (45 days ahead) has the same problem.

Not clear in the spec:

- **How the tenant is asked about an unreadable budget.** Q41.1508, 5 gives no code. The word is the task `unknown_budget`, with the campaign it names.
- **A missing place in a change `create_campaign`.** Some platforms take places at the ad group only. I read Q41.1508, 4 to the letter: refused before anything is sent, the campaign too.
- **A missing last day.** TADS Q41.1163 gives every launched campaign an end day, so a plan without one is launched; only the change without one is refused.
- **What a launch without a place or budget is answered with.** The spec says that errors stop it, not the code: the word is `refused`.
- **A budget of 0** is a lowering change that is refused, so the campaign is paused (Q41.1519, 4). Q41.1508, 4 says only "refused before anything is sent".
- **A reading that breaks off.** Q41.1171 calls the rows "staged" and says that `figures_read_at` and `figures_through` stay. The case expects that no amount of the first page shows either.
- **`corrections`, "the last 28 days"**: with today or without is not said. The case looks 20 days back.
- **Classes without a settled end.** For `auth`, `permission`, `billing`, `notFound`, `conflict` and `unknown` the cases hold only that nothing is made twice and nothing else moves; how each ends is TADRS01e's.
- **A platform's plain refusal of a lower budget** (not our own refusal): whether a pause follows is not said, so there is no case for it.
- **The share that lead finding claimed** (Q41.1508, 7): its amount stands nowhere in these requirements, so no case has a number for it.

Deviations:

- A fate of `eachStep` names the step and no operation, so an entry of `fates` is now one of two forms. `endDay` of a world's object may be null, a list may name `figures`, and `times` has one word more. Nothing that was valid is refused now.
- `end.order` is new: the order of requests that every platform shares ("everything is made before the raise") cannot be said with `requests`, which lists whole operations. `requests` stands only where every platform must send the same.
- Not asked for by the brief and added, because each closes a way to spend or book wrongly: a stop between two runs of a launch, a stop while a start is in doubt, a person's lower budget while our raise is in doubt, a raise in doubt that counts, a day booked by two workers, an account of the customer that is never booked, ad groups abroad that are paused or removed.
- An ad group removed and one added is played for an account of the tenant only: in a managed account a change by hand stops the account.
- About 640 added lines of code and tests; the JSON comes on top. It was written with a throw-away script outside the repository.

For the screens:

- the tenant's need `unknown_budget`: which campaign has a budget nobody can read, and the two ways to end it (a fixed budget, a pause); shown to the tenant; read from the needs of TADS (`registerNeeds`)

Skipped: none
