STATUS: DONE

# TADMS02b: Expected results: which accounts, how much money

Verify: exit 0 in 1667 s (1551 test files, 59264 tests)

Attempt 1 failed at the gate only because the orchestrator changed `autobuild/steps/TADMS22.md` after the step had begun; the tool then deleted this report. In attempt 2 only this report was written again: no code, test, data or decision changed, so the recorded full run of attempt 1 still counts. The commands below were run in attempt 1.

The numbers were written by hand with their sums (`why`). Then three throw-away scripts, not in the repository, worked them out a second time: no difference in the 27 answers of `choice.json`, the 30 states or the six timelines. The scripts are mine too, so a misreading of the spec would be in both; the review must start from the spec.

## Done when

- **Form, unique ids, 12, 30 and 6 entries, safe integers, each `why` filled**: `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/expected/expected.test.ts` -> 5 tests passed, `tadm-checks tests: ok`. The test also checks that a wrong form is refused, and that each timeline's moves add up to its `outMinor` and never pass what was paid.
- **Each point named, `Open points:`**: below.
- `node autobuild/steps/tadm-checks.mjs free` -> `free: 2 files read`, ok. `... contract` -> `contract: 2 copies`, ok.
- `node tools/verify.mjs --only typecheck` -> ok in 62.7 s; `--only lint` -> ok in 5.2 s; `--only check` -> ok in 96.6 s; `node autobuild/steps/tadm-checks.mjs scope TADMS02b` -> ok. `pnpm typecheck` leaves out test folders, so I also ran `tsc` over the new ones once: exit 0.
- `node autobuild/steps/tadm-checks.mjs save TADMS02b` -> exit 0, line above, first run. During its first minutes a `verify.mjs --only check` of the TADMS02a worktree was still running beside it (not mine, not stopped).

## Which case holds which point

`choice.json` (`+n` is the n-th entry of `next`):

| Point | Case |
| --- | --- |
| Google full for a month | `google-full-for-a-month`, +1; +2 a slot comes free |
| `opening.google` set after Microsoft was opened | `google-opened-after-microsoft` +1 |
| Manager must sign in again while an account is `made` | `manager-signs-in-again-while-made`, +1 |
| A connected account | `connected-account`, +1 with a creation in doubt |
| A request that ends (`left`) instead of a second account | `ends-instead-of-a-second-account` +1, begins again in +2; `google-full-for-a-month` +2 |
| 24 hours and 7 days, before and at the limit | `tenant-silent-seven-days` +1, +2; `google-full-for-a-month`; `google-given-up-and-asked-for-again` (23 hours) |
| Both passed over | `google-and-microsoft-both-passed-over` |
| Provider that answers null, 23 and 24 hours | `provider-without-an-answer`, +1 |
| `only`, and a request that was asked for does not end | `only-one-platform-and-one-asked-for`, +1 |
| `nothingToOpen` | `nothing-can-be-opened`, +1 |
| Refused and barred | `google-given-up-and-asked-for-again` |
| Stopping, and on again | `stopping-and-on-again`, +1 |
| With a provider | `connected-account`, `ends-instead-of-a-second-account`, `only-one-platform-and-one-asked-for`, `stopping-and-on-again`; the others without |

`money.json`:

| Point | State |
| --- | --- |
| Google may still cost 100 and not 200 | `worked-paused-holds-100` |
| TikTok starts again with a worst case of 200 | `worked-starts-with-200` |
| TikTok alone with 100 | `worked-tiktok-alone` |
| A month's turn with and without a base | `month-turn-with-a-base`, `month-turn-without-a-base`; 7 days into the next month: `seven-days-into-the-next-month` |
| An old gap of tax | `old-gap-of-tax` |
| A deposit in each state | `in-ready`, `in-sending`, `in-unknown`; `done` in most, for example `worked-tiktok-alone`; `failed` in the next row |
| Each `failedHow` | `in-failed-by-answer`, `in-failed-by-silence`, `in-failed-by-staff` |
| A deposit back, done and in doubt | `back-done`, `back-in-doubt` |
| `movedMinor` differs both ways | `moved-less-in-more-back`, `moved-more-in-less-back` |
| A loss and its reversal | `loss-stands`, `loss-reversed` (with `back`) |
| A figure unknown | `cost-of-another-account-unknown`, `own-figures-unknown` |
| A balance below 0 | `balance-below-0` |
| `outside` of -60 and of +60, `transfer` false | `outside-below-0-not-a-transfer`, `outside-above-0-not-a-transfer` |
| Under the smallest amount, with and without room | `below-the-smallest-with-room`, `below-the-smallest-without-room` |
| An amount seen that no row explains | `seen-and-not-explained` (with `unexplained` 30) |
| Money back because `free` or `month` is below 0 | `refund-asks-back`, `lower-limit-asks-back` (with `maxBackMinor`) |
| Money in another account of the tenant | `new-account-after-force` |

Timelines 1 to 6 of Q41.1282 are `attacks/money-1.json` to `money-6.json`, in that order.

Open points: none of these is a case; each allows two results.

1. **The `id` of a platform that is `not_possible`**: empty (TADA's spec does so for a platform without an account) or the request's `account_id`. Left out of `states`.
2. **What `passed_over_at` becomes the first time**: `now`, or `waitingSince` plus 24 hours or 7 days. In every case with a first time the two are the same instant.
3. **Every platform that can be opened is passed over**: "none counts as passed over" makes `passedOverAt` null; "stays passed over until its own reason has ended" keeps it. When these are only Google and Microsoft, `open` is Google alone (none counts, so the first) or both ("when both are passed over, both"). TADMS13b must choose: this is a real tenant when only these two platforms are open. The case written has Meta as a third, where the answer is clear.
4. **`only` names a platform that is `not_possible`**: `open` is that platform, as the words say, and `nothingToOpen` is false; or `open` is empty and `nothingToOpen` true. By the first reading that tenant pays and waits unseen, which the rule wants to prevent.
5. **`nothingToOpen` when nothing is asked yet**: a tenant that is `off` or `stopping`, or whose provider has answered null for under 24 hours, without a request: true by the words, false by their purpose. Every such case written has an open request.
6. **A request that is `leaving`**: its account may still count as open (`ready`) or not. It is not in the list for `filled`.
7. **The order** of `states`, `begin` and `leave`. `states` is to be compared by platform. No case has two entries in `begin` or `leave`.

Rule 14: no new package and no copied code; `zod`, already in `@erp/server`, checks the form. No search: this is the product's own data.

Deviations:
- `choice.json`: an optional member `next` per tenant, for "the next answer after the change". TADMS13b and TADMS13c must run these too: 12 tenants, 27 answers.
- `choice.json`: no `id` at `not_possible` (open point 1).
- `money.json`: `in` is the whole answer of `amountIn`, `{ deltaMinor, small }`; one state has the further member `unexplained`.
- `money.json`: `otherPutIns` are the `putIns` of the tenant's other TikTok accounts; the `putIn` of this one comes first.
- Timelines: three things beyond the brief's events, `lifted`, a `list` with entry null, and an `in` where 0 goes; `putIn` is given per account, because timeline 5 has two. After `deleted` it is empty, because the tenant's rows are gone.
- Size: about 390 lines of code and tests; the data is about 4,500 lines, because the formatter puts one member on a line.
- `next`, the missing `id`, `in` and the timeline events are also in `docs/DECISIONS.md`.

Also changed: `docs/DECISIONS.md` (the heading of track TADM and four lines at the end).

Provides: `packages/server/test/advertising/managed/expected/read.ts`
- `choiceCases(): ChoiceCase[]`, `moneyStates(): MoneyState[]`, `moneyTimelines(): MoneyTimeline[]`
- types `ChoiceCase`, `MoneyState`, `MoneyTimeline`, `TimelineStep`; schemas `choiceCase`, `moneyState`, `moneyTimeline`, `timelineStep`

Skipped: none.
