STATUS: DONE

# TADRS01e: cases first (errors, the live check, leads, results)

105 new cases: `errors.json` 49, `live.json` 23, `leads/` 16 (`pages` 7, `whose` 4, `page-proof` 5), `results/` 17 (`batches` 4, `repeats` 6, `consent` 5, `targets` 2). **No case has been played**: the runners come with TADRS03 (live) and TADRS06d. What is proven here is their form and their coverage, not that any code behaves so.

## Done when

1. **`PS/cases.test.ts` reads all files, every point has a case**: `pnpm test PS/cases.test.ts`, 244 tests passed. The table `POINTS` names each point of Q41.1510, Q41.1511 and Q41.1513, one test for each, with its name; a further test finds a case of these files that no point names. "Pauses go first" is held by the order of what leaves; the word `priority: 'safety'` itself is in no case (see "Not clear").
2. **Each error case says class and outcome, and what the core does**: every class has a create, a pause (asked for by a stop) and a read, 33 cases, and 16 more. A test finds every case of `errors.json` in which a request that changes something was lost, is `unknown`, or is a `conflict` at a create: 11, and each demands a look before the next request (`end.looked`). For something new that is two whole lists by the marker, at least 60 seconds apart. In the creates among them the request leaves once when the thing is there and twice when it is not, and one thing exists in the end.
3. **Only the two corrections changed in TADRS01b's cases, nothing in TADRS01c's**: `git diff` below `PS/cases/` shows only lines with `endDay` and with the alarm's `times`, in `attacks.json` and `switching-off.json`. `managed.json` needed neither. See `Corrected:`. With the old files put back, exactly the two new tests fail (alarm, end days). A script outside the repository also asked the kernel (`guardChanges`) for status, budget and end-day changes of the corrected files: before, 15 refusals `no_end_day`; now none.
4. **`C quick PS/`**: typecheck, lint, check exit 0; 326 tests passed. **`C types`**, **`C free`**, **`C scope TADRS01e`**: ok.
5. **Full verify** (`C start`, `C wait`): exit 0 after 3,205 s, first run; 2,488 test files passed and 34 skipped, 110,849 tests passed and 63 skipped. This step skips none.

Verify: exit 0

Rule 14: nothing generic in this step

Corrected:

- **End days and the alarm**: `account_swapped_on_the_way_out`, `managed_request_without_objects` (new campaign 04-30 to 04-01, its shorter end day 04-15 to 03-28), `campaign_of_another_tenant_started`, `campaign_with_the_budget_of_another` (06-30 to 04-01)
- **End days only**: `account_swapped_in_the_answer` (as the first two); `one_tenant_on_again`, `platform_on_again` (every campaign that the start could reach), `platform_stopped_for_all` (`camp_two`, the one a change starts): 06-30 to 04-01
- **The alarm only** (`some` to `each_refused`): `account_swapped_with_lead_forms`, `account_swapped_with_negative_keywords`, `account_swapped_with_results`, `ad_group_below_another_tenants_campaign`, `identity_of_another_tenant`, `picture_of_another_tenant`, `lead_form_of_another_tenant`, `place_of_another_tenant`, `conversion_of_another_tenant`, `lead_of_another_tenant_reported`, `leads_of_another_tenants_form_read`, `id_put_together_from_two_of_ours`, `id_put_together_with_another_tenants`, `campaign_named_as_ad_group`, `lead_form_named_as_identity`, `managed_audience_search`
- **`some` kept**, because an answer is foreign and no request was refused, so the core notes it: the five `account_swapped_in_an(the)_answer…` and `…_while_connecting` cases, `campaigns_of_two_tenants_in_one_list`, `leads_of_two_tenants_in_one_list`, `managed_id_of_another_tenant` (TADM Q41.1224, step 5)
- Far end days that stay belong to campaigns that no case raises.

Provides:

- `PS/cases/errors.json`, `live.json`, `leads/{pages,whose,page-proof}.json`, `results/{batches,repeats,consent,targets}.json`, read by `sharedCases(file)` as before
- `PS/cases.ts`: `isLiveCase(one: SharedCase): boolean`; `casesFor(kit)` no longer gives live cases, and lists `trait <name>` for a trait the kit does not know
- new word lists: `FIELDS`, `READERS`, `TRAITS`, `CONSENT`, `KNOWN_BY`, `RESULT_KINDS`, `RESULT_STATES`, `FORBIDDEN`, `PRINTS`, `POINT_STATES`; more words in `CHANGE_STATES` (`waits`), `ALARMS` (`billing`, `policy`, `lost_access`, `results_target`), `TASKS` (`sign_in`, `wrong_input`, `choose_target`)
- a fate: `retryAfterSeconds`, `field`, `limitOf`, `there`, `gone`, `received`, `until`; the operations `figures` and `any`
- world: `traits`, `badResults`, `proofs`, `live`; `heldSince` of an account; `at`, `sameIdAs`, `consent`, `livesIn`, `knownBy` of a lead; `confirmed` of a form; `counts` of a conversion
- doings: `sale`, `live`; `thing` in `staff_answer`
- end: `looked`, `hidden`, `leads`, `results`, `live`, `liveFile`; `field` of a task; the counts `{ atMost }`, and for alarms `each_refused` and `any`

Not clear in the spec:

- **A pause in doubt.** TADS Q41.1154 reads a status back before it is sent again (`value`); the contract of TADS (section 15) calls a pause `repeat`, sent again without a look. The brief allows no lost answer to be sent again without a look, so `pause_transient` and `pause_unknown` ask for one, but only that it was asked for: a look that fails holds no pause back. TADRS04 has to compare.
- **`priority: 'safety'`** is not in what the planned send observer tells. The cases hold what follows from it: every pause is answered before anything else of the tenant leaves.
- **The platform's own name of a field.** A case says `budget`, the speaker needs the platform's name, and no member of the kit translates it. TADRS06d needs an optional one, and a platform code for `limitOf: 'object'`.
- **`auth` and `permission` in a managed account.** Q41.1123 asks the tenant to sign in, which it cannot do for our manager. Need and `lost_access` are expected in connected accounts only.
- **Whom the need `wrong_input` is shown to**, and its code: no spec gives one. The case says that it is open and which field it names.
- **"At most 24"** hours of `quota`: read as the first request and 24 more.
- **When a change that waits for `billing` goes on** is not said, so no case expects it.
- **An ad marked `rejected` in our mirror** after `policy` has no word in `end`; the cases hold failed, alarm, never sent again.
- **The alarm for a lead of a foreign form.** TADI calls it `lead_foreign`, TADRS01b's list case expects `wrong_account`. The new case judges only that nothing is stored and allows `wrong_account`.
- **Kinds and places** (`place_of_another_tenant`, `campaign_named_as_ad_group`, `lead_form_named_as_identity`): `each_refused` counts on the core handing these ids to the door, whose `owned` then says no, as Q41.1519, 1 plans. A core that refuses them before the door would need another word there.
- **The exit code** of a live check with a point that differs: the cases say failed, also for a point that is not about money.

Deviations:

- About 725 added lines of code and tests, close to the limit of 770; the JSON comes on top. It was written with a throw-away script outside the repository; every amount, time and count in it was typed by hand.
- One expectation of an existing test changed: played and left out together are now all cases **but the live ones**. A new test holds that these are exactly `live.json`.
- `campaign_with_the_budget_of_another` lowers a budget, which the kernel did not refuse; its end days were brought nearer because the brief names it.
- `live_forbidden_operations` tries `cap` (a limit of the account), because Q41.1511 forbids it to the tool. It says nothing about how a cap is judged (TADRS02g).
- The five cases about the proof of a Page are played at Meta only (`notAt`): elsewhere a lead belongs to the account (TADI Q41.1601). For those `lead_from_before_the_account_was_ours` holds the same.
- `repeat_that_would_count_twice` is not played at Google, Meta and TikTok, where Q41.1717 takes a repeat as safe.

For the screens:

- the needs `sign_in` (tenant) and `wrong_input` (which value the platform did not take, in our words), and the staff's task `choose_target` (which conversion the results go to); read from the needs of TADS (`registerNeeds`) and TADM's task list

Skipped: none
