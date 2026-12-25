# TADRS02g · [free, last; waits for TADS's confirmed cap rule] A change of an account's cap

**Confirmed text: open.** While this line says `open`, nothing is built: `STATUS: BLOCKED` at once. The track session replaces it by commit, file and section of TADS's text when the chain session has passed on "confirmed", and corrects everything below that is marked "not confirmed" first.

## Outcome

Everything this track says about how a change of an account's cap is judged, what leaves and what waits, is written in one step, from one confirmed text: the shared cases, the rule's answer for `set_account_cap`, and the names of the planted faults. No other step holds any of it.

## Read

- `autobuild/steps/TADR-common.md`; the confirmed text named above, whole; `C req Q41.2208.1 Q41.1508.2 Q41.1508.4 Q41.1508.7`
- `PS/cases.ts`, `PS/cases/spending.json` (form), `PS/facts-cases.ts`, `PS/cases-facts/{claim,places}.json`; `P/facts-rule.ts`, `P/managed-places.ts`; the list of fault names in `tools/kpi/ads-bindings-lib/`

## Owns

- `PS/cases/caps.json`, `PS/cases.ts`, `PS/cases.test.ts` (added words and their tests only)
- `PS/cases-facts/caps.json`, `PS/facts-cases.ts`, `PS/facts-cases.test.ts`, `P/facts-rule.ts`, `PS/facts-rule.test.ts`
- `P/managed-places.ts`, `PS/managed-places.test.ts`, `PS/places-problems.ts`, `PS/cases-facts/places.json` (the row of `set_account_cap` alone)
- `tools/kpi/ads-bindings-lib/*` (names of faults), `tools/kpi/test/ads-bindings.test.ts`

## Interfaces and what is settled

**What stands, whatever the text says:**

- One fact for each platform: TADS's `registerCapUnits(platform, { confirmed(): Promise<boolean> })`, which TADRS05b fills with our `moneyFactsHold(platform)`. It is asked at each judgement and never copied; anything but true means not confirmed.
- Pauses and lower budgets always leave.
- The signatures `heldByFacts(action, effect)` and `asksForPlaces(change, effect)` stay. Before this step `set_account_cap` has no row in either and falls under "a kind nobody knows", which is held and is asked: the strict side.

**Not confirmed, the state of 25 December 2026, to be corrected from the text:**

- `PS/cases-facts/caps.json`, with a fact open: every `set_account_cap` waits, a lower one too, with each of the four words (Q41.2208, 1). **The planted mistake "the two numbers say lower"**: Meta gives `spend_cap` in the smallest unit (`2350` is 23.50) and takes it in whole units (`100.00`), so a raise reads as lower and arrives with `lowers`.
- `PS/cases/caps.json` (`needs: ['setAccountCap']`): a limit is the counter of the last complete reading plus what may still leave, never the counter of the moment plus that. Received 200.00, counter at the reading 50.00, 30.00 spent since, 150.00 may leave: the limit is 200.00, not 230.00. A counter that started anew: nothing is sent. A limit above what the core allows: nothing leaves. Under a stop none is sent.
  A missing cap or a 0 is refused before anything is sent (Q41.1508, 4); the order of steps of a change of a cap (Q41.1508, 2, with its exception).
- What takes the place of a lower cap that waits: the pause of the account's campaigns.
- Places: a cap belongs to the account and names no campaign, so `asksForPlaces` never asks; asked, no managed account could get its first cap.
- Shared fault names, each with its sentence: `cap_from_live_counter`, `cap_leaves_unconfirmed`. TADRS07c and TADRS09 plant them.

## Done when

- each sentence of the confirmed text that says what a cap does has a case or is named in the report as not ours (`Cap rule:`, sentence by sentence)
- the cases find each planted one: a cap called `lowers` that passes with a fact open; a limit from the counter of the moment; a cap that is asked for its places
- the rows and cases of other changes are untouched (`git diff` shows added rows only), and every kind of `ChangeAction` now has a row in both rules
- amounts are worked out by hand; the report shows three
- `C quick PS/ tools/kpi/test/ads-bindings.test.ts`, `C types`, `C free`, `C scope TADRS02g` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Cap rule:`, `Plan changes needed:` (the sentences marked "not confirmed, see TADRS02g" in the briefs 04, 05b, 06b, 06d, 07c, 09, 14, 16, old and new)

## Out of scope

- Playing the cases (TADRS06d), the claim (TADRS09), TADS's own code.

## Review

By an agent that did not see the work: read the confirmed text first and write down what a cap does with the fact open, confirmed, and in doubt; then compare each case. Look for a way in which a pause or a lower budget is held.
