# Review of TADRS01c: cases first (a running plan, spending, figures)

Six points found and changed, two of them serious: a case that claimed something it did not hold. No case has been played (there is no runner before TADRS06d), so this review judges what the cases say, not that any code behaves so.

Verify: exit 0

(Run by me over the changed files: 2,847 s, first run; 2,488 test files passed and 34 skipped, 110,777 tests passed and 63 skipped.)

## Found and changed

1. **Serious. `raise_right_after_connecting` did not hold its own sentence.** It says that a new account is read before the first raise leaves, but it only asked that some reading of figures and one start happen up to step 3, in any order. Code that starts first and reads afterwards would have passed. Now the order is in the case: no raise before a reading of figures was answered.
2. **Serious. `start_cut_after_each_look` did not hold Q41.1519, point 8.** It asked only that some read comes before the raise, so code that goes on with the looks of the earlier run would have passed; and a platform that looks at nothing before a start could have failed for no reason. There is a new optional word in `end`, `looksAgain: [{ step }]`: the run that sends the raise asks everything again. The reader refuses it for a step that is no cut change. One line in `docs/DECISIONS.md`.
3. **Medium. Nothing held that a raise which arrived is sent once when time goes on.** The cases with a fate at each request say `some`, because a lost request must be sent again. New case `raises_that_arrived_are_not_sent_again`: a start, a budget and an end day, each answer lost after it arrived; each request leaves exactly once, and all three changes end applied.
4. **Medium. The two cases of Q41.1519, point 9** did not say that an ad group which has its new end day is not sent it again in the next run. Each of the four ad groups is now named at most once in `setEndDay`.
5. **Medium. `unreadable_budget_stops_raises`** tried a budget and an end day, but no start. A start of a second, paused campaign is now in it and is held.
6. **Small. A booked day was corrected downwards only.** New case `corrected_day_up_is_booked_anew`: 50.00 becomes 56.00, booked as 50.00 and then 56.00, and 1,000.00 - 56.00 = 944.00 is left. Without it nobody would see that we pay the 6.00 ourselves.

Also a comment in `cases.ts`: where a platform keeps end day and budget at one level only, the world puts them there and the end reads them there. Points 1 to 4 have tests of their own in `cases.test.ts`, point 6 is in the table of points and in the test that adds up what is left; point 5 is in the data only.

The three files now have 133 cases (57, 52, 24); the builder's report still says 131 (56, 52, 23) and does not name `looksAgain`.

## Worked out from the requirement alone

| Case | By hand | In the case |
| --- | --- | --- |
| `limit_holds_what_was_spent` | 16 to 31 March are 16 days; 16 x 30.00 = 480.00; + 1,500.00 = 1,980.00, over 1,900.00 | the same |
| `upper_bound_counts_in_full_each_time` | 31 x (50.00 + 50.00 + 24.00) = 3,844.00, over 3,500.00 | the same |
| `fee_on_top_is_not_the_customers` | 100.00 booked; 500.00 - 100.00 = 400.00 | the same |
| `days_booked_once_and_in_order` | 1,000.00 - 50.00 - 0 - 7.00 = 943.00 | the same |
| `countries_in_part` | 15.00 + 10.00 + (100.00 - 80.00) = 45.00 without a country | the same |
| `launch_without_a_last_day_gets_one` | 1 March + 35 days = 5 April | the same |

I ran the builder's own script that asks the kernel (`guardChanges`) again and read its output for the five platforms: limit, funds, bounds, unreadable budget, missing end day and doubt come out as the cases say. LinkedIn differs in `raise_in_doubt_counts` alone, which leaves it out. That is a second look at his script, not a script of my own.

## Checked, nothing to change

- Every point the brief asks for has a case, and a case no point names is found by a test. What Q41.1508 says about a cap stands as "left to TADRS02g"; no case names `set_account_cap`.
- No case of TADRS01b changed, by the builder or by me; none of the paths frozen for the builder was touched. No frozen contract file changed.
- No case expects `raises` to be absent where a lower amount, an earlier end day or a bid leaves (a platform's list may call those `raises`).
- Nothing copied from elsewhere; `THIRD_PARTY.md` needs no row.
- `C quick PS/` (254 tests), `C types`, `C free`, `C scope TADRS01c`: ok, run after my last change of code.

## For later steps

- TADRS06d plays `looksAgain`: it compares the reads of the run that raises with those of the play without a cut.
- TADRS06c: the builder's finding about end days 121 days ahead in four cases of TADRS01b is still open; it was not this step's to change.
- TADRS04: in the two cases of Q41.1519, point 9, an ad group is removed by hand while the change is under way. Whether the core sees that in one reading of the structure or needs a second one 60 seconds later (TADS Q41.1160) decides whether it still asks for the removed one; the cases allow both, but expect `applied`.
