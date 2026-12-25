# TADRS01b: review

Verify: exit 0

(Full run over the reviewed code: 3,077 s; 2,488 test files passed, 34 skipped; 110,693 tests passed, 63 skipped.)

No case has been played by anybody yet: there is no runner before TADRS06c. What follows was found by reading the cases against Q41.1505, 1506, 1509, 1517 and the texts of TADS and TADM behind them. The tests prove the form and the coverage, not that a case plays.

## Found and changed

**Cases that could not be played as their own rules stood**

1. **High: an attack that would always have been left out.** The head of `cases.ts` said a case with a swap is left out when no *request* names what is swapped. In `managed_id_of_another_tenant` only the *answer* names it, so a literal runner would have listed the case as left out at every platform. For `answer` the rule now looks at the answers, for `each` too.
2. **High: the two "other tenant's objects in our list" attacks lost the foreign object.** `world.lists` left out of a page whatever has "another parent". That is what the lead of tenant B is, and arguably its campaign. What belongs to another account now stays in the page, with its true owner.
3. **Medium: `marked` did not say whether objects of the world count.** `ad_group_below_another_tenants_campaign` expects 1 although the world holds an ad group of ours besides. Now said: things made in the case, and accounts of the world with `marker`.

**Cases that passed without the behaviour**

4. **Medium: `stop_while_read_only`, `stop_while_shut`.** TADS stops an unpaid workspace by itself (Q41.1143), and jobs ran after the step `billing_stage`, so the campaigns could be paused before `advertising.stop` was called. No job runs after `billing_stage` now, and both cases demand that no pause left before the stop.
5. **Medium: `one_tenant_on_again`, `platform_on_again`.** The campaign that must stay paused was a person's, not ours. A core that starts every campaign of ours again would have passed. It is ours now, paused by a person before the case (Q41.1142).
6. **Medium: starting was not attacked at Google and Microsoft.** TADS refuses to start a campaign without an ad and, in search, a keyword (`nothing_to_show`); the whole-life cases made no keywords. The start would never have left, and `each` would have skipped it without a word. A new ad group now gets its keywords where the platform sells by words, and a campaign of ours in a world can run.
7. **Low: `platform_sealed`.** The doubt about the created campaign could be settled before the seal came. The first look for it is now lost, so it is still open under the seal.

**Coverage and robustness**

8. **Medium: operations missing from "account swapped"** (Q41.1509: every operation of the wire). The whole-life cases now upload their picture and search for a place; two new cases hold `addNegativeKeywords`. 86 cases instead of 84.
9. **Low: `disconnect_waits_for_the_pause`** refused only the first pause and expected exactly one. A core that tries again at once is right and would have been red. A fate can now hold for `every` request.
10. **Low: "the stored id is the one of the platform's answer"** (Q41.1505.4) stood in no rule a runner must follow. The head now says ids are compared as whole texts.
11. **Low: the reader took a change expected at a step that makes none.** Refused now.

Tests in `cases.test.ts`: one for 4, one for 5, one spoiled case for 11, and the two new cases stand in `POINTS`. The rest are definitions and data that only the runner can prove. Three lines in `docs/DECISIONS.md`.

No frozen contract file and none of the paths the builder could not change was touched. `autobuild/reports/TADRS01b.md` still says 84 cases and 85 tests; it is 86 and 88 now.

## For the next steps

- **Corrected on 25 December 2026 by the track session: the next point is wrong.** The door notes the alarm: `sendForAccount` wraps the refusal and calls `noteWrongAccount` once for every answer `wrong_account`. The core owes nothing. TADRS01e makes the cases ask for exactly one.
- **TADRS04, TADRS06c, the alarm:** in `transport/index.ts` the refusal by `staysInAccount` answers `wrong_account` and notes no alarm itself. `managed_audience_search` and `managed_request_without_objects` expect one, so the core has to note it. Nothing leaves in either case. Not changed here: it is outside this step.
- **TADRS06c:** an operation that `each` does not meet at a platform should be printed. The case alone does not show it.
- **Still open, as the builder says:** the two `limit_reached_while_…` cases cannot tell the limit from the unpaid stop.
- **Not attacked here, by operation:** `getLead`, `subscribeLeads`, `listConversions`, `createConversion`, videos, `readSearchTerms` and the extras of one platform. No doing makes them happen yet; TADRS01e and the bindings own them.

## Compared and checked

- Three attacks written before opening `attacks.json`: the account swapped in the built request of a pause under one sign-in; an ad with another tenant's picture under one manager; another tenant's campaign in our structure list. All three were there; the third had the fault of 2.
- Every case of the four files read, with its world, steps and end; the times of the managed cases against TADM Q41.1220, 1223 to 1226, 1230, 1231 and 1234.
- `C quick PS/` (170 tests; typecheck, lint, check exit 0), `C types`, `C free`, `C scope TADRS01b`, `C verified TADRS01b`: ok.
- No secret, no id of a platform in a case, no copied file, nothing for `THIRD_PARTY.md`.
