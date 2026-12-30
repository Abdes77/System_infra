NOT PROVEN. One narrow sequence breaks the 50 minutes of clause (2): the platform stops being confirmed after a cap of ours, and a person then raises the limit (finding 1; own model, class B, seed 102679: 72.28 above the money received for 83 minutes after the reading that showed the limit, platform answering). Everything else I tested held. Two more points need wording, and several sentences are only argued, not tested.

Text judged: rule/section12.md (sha256 7968780b...). Phase 1 was written to own/phase1.md before theirs/ was opened.

# 1. Findings, by severity

## Money at risk

**1. Not confirmed, and a person's limit after our own cap (clause (2) fails; narrow).**
Sentence: "a limit that is another than at the reading before although no cap of ours left since".
Sequence (seed 102679, class B, minutes of the day): reading 1162 (confirmed). Our raise is applied 1164, limit 574.00. The platform stops being confirmed. A person raises the limit to 647.34 at 1194. Reading 1200 (not confirmed) shows another limit than reading 1162, but a cap of ours left since: no sign. Every later reading compares with reading 1200: silent. Truth: 1,492.71 can leave against 1,420.43 received, from 1194 until a payment at 1283. The text promises 50 minutes "from the first reading or step that shows ... a person's limit".
What still stops it (argued, not run): the fourth sign pauses at the first reading after the figures pass base + our highest limit. So what is truly lost is what is spent between that crossing and the next reading, as for a person's raise nobody has seen. And it ends when the platform is confirmed again.
Proposal (changes behaviour, one more sign):
- old: "a limit that is another than at the reading before although no cap of ours left since;"
- new: "a limit that is another than the last one a reading or a step of ours read there (a step that applies a cap reads the limit back from the same object right after);"

**2. The booked country fee (README section 8; not in the frozen text).** See answer 7. With raises judged on all the money left, 303 of 500 days overspend in my model. This is a fault of the proposal, not of the frozen text: under section 11 the fee is our cost.

## Account shut wrongly

**3. The order inside a reading.** "first asks the platform for its counter and the limit ..., then for the figures". Spend between the two requests makes figures less counter rise. The base rises and stays until the account next stands still paused. A rise of the smallest or more is a false sign: pause about 70 minutes, tenant frozen. In my model (readings of 0 to 2 minutes) it cost about 6 % of spend (0.60 against 0.65 of the money spent) and one all-day pause (seed 346, class A, before I excused the day's places). Whether it happens depends on how fresh the platform's figures are; no binding fact says it.
Proposal (changes behaviour): ask for the figures first, then for counter and limit. Or state as a binding fact: "the figures never hold spend that a counter read before them does not hold".

**4. Paused accounts keep their limit in the sum (excused by the letter of (3), costly).** After a refund on a day whose 4 lowering places are used, every account is paused at once and stays paused until the next day, although money is there (seed 75, class B: 509.09 left, three accounts paused from minute 118). A paused account that was read cannot spend; counting its limit less counter keeps "the caps fit" false. Owner's cost question, no money risk.

**5. A sign on a platform that is not confirmed never ends** (no base is made while not confirmed). No account of the tenant on any platform is raised or started until that platform is confirmed again. Excused by (3), but it can last days.

**6. An account that sits shut at its limit is never "standing still"** (only pauses read back count). A base that rose wrongly (finding 3) stays for as long as it is on.

## Unclear text (clarifying only, no change of behaviour)

**7. The shares must sum to no more than the money left.** "So once no old limit works any more, either the caps fit or one account leaves more than its share" is true only then. With overlapping shares the caps stay unfit for ever after a refund and nobody acts (`--overlap`, seed 7, class B: 2,004.82 against 1,660.73, no end).
- old: "**share** = `shareLeft` on that, but first is taken off"
- new: "**share** = `shareLeft` on that (the shares of a tenant's accounts, with the fee, are together never more than the money left), but first is taken off"

**8. A complete reading must ask for a run.** The text says it only inside number 3 ("the completed reading asks again"). Answer 4 rests on it.
- old: "Every judgement stands on the newest complete one."
- new: "Every judgement stands on the newest complete one, and every complete reading asks for a run."

**9. "each counting what the run gives the accounts before it".** Say that a raise counts raises before it, and that an account lowered in the same run still counts with its old limit. Else a raise is written and held at every claim.

**10. Second steps and the day's places.** "At most 8 caps ... (a platform takes 10)": 8 caps with second steps can be up to 16 requests. Say whether a second step takes a place.

## Harmless

**11.** The first start waits `worksAfterMinutes` and one reading after the first cap, because "no limit" counts as a replaced limit (17 minutes in my model).
**12.** "(confirmed or not)" in the sign is needed: I first built the rule without it and lost a fall that only readings taken while not confirmed could show (seed 449, class B; planted `lastconfonly`).

# 2. Answers

**4. The mark "in doubt, above the money and not paused" (seeds 704236425, 743273958): fault of the model.** I reproduced it (`SEEDS=1 node mine6.mjs 1 704236425`: one mark, truth 95.30 below the money). In `mine6.mjs`, `run()` judges the accounts in order; `if(j.read){reading(a)...}` reads an account inside that loop. The account with the cap in doubt was judged earlier in the same loop, when the caps still fitted. The loop is repeated only after a pause, not after a reading, and the check asks right after that run. In the text a run does not read: the reading is its own step, and the next run pauses "at once". No money was at risk in either seed. The rule is right if every complete reading asks for a run: finding 8. My model reads before each run and never showed this mark.

**5. The five planted faults nobody found.** None was tested by me either; my judge cannot see them (reasons given). All are argued.
- `livewaits` ("refuses ..., with `figures` due"): **needed, for progress only.** Sequence: account paused and read (counter 100.00); a correction of 0.06 while it rests; the caps fit; the live check finds 99.94 below the reading and refuses. Without the sentence every run is refused again until the ordinary reading, up to 180 minutes: the pause outlasts its cause. No money.
- `placesonce` ("the claim asks this again"): **needless for money and for progress.** The only path is a cap written as a raise that lowers at the claim when 4 lowering caps left that day. Without the sentence a fifth lowering cap leaves: safe, and better than the pause "no place" that the sentence causes. It only keeps "at most 4 of them lowering" true. The total of 8 cannot be passed on this path (one row per account at a time).
- `nonewday` ("`end_days` is due as the account's next day begins"): **needed, for progress only.** Sequence: places used up at 22:00, account paused "no place". After midnight nothing asks again until the watch, up to 180 minutes; the exception "the day's 8 caps" of (3) has ended by then. No money: the account is paused.
- `shutlast` ("those to be lowered first, then those that are shut"): **needed, for progress only, and only when room is scarce.** Sequence: C leaves 200.00 above its share and its lowering cap is refused (60 minutes); room 20.00; A is open with 10.00 left, B is shut, both with a share of 60.00; a payment comes. Judged first, A takes the 20.00 and B stays shut until C is lowered. With true shares and no account above its share the order changes nothing. No money.
- `writtenas` ("whatever it was written as"): **needed, for money (the bound of (2), and (4)).** Sequence: minute 0, a raise of 50.00 is written and held (the job of the changes does not run). Minute 5, a reading finds a person's limit 500.00 higher. The caps do not fit and the account leaves more than its share. The same amount comes out, so the row stays, and it lowers now. Without the sentence the row is not a lowering cap for number 5: no pause at minute 12, nor later while the row lies there. My own rule had this gap and my model did not show it, because caps are never held longer than a few minutes there.

**6. The softened checks.**
- R1 (30 minutes instead of 23 after a sign): does not excuse a fault against (2), which allows 50 and is checked by itself. It lets through an excess of 23 to 30 minutes after a sign. In my model the longest excess of all was 40 minutes; I could not confirm that a sign needs "8 more". The words describe; they are no rule.
- R2 (a paused account that still runs is taken off): right only while the platform truly does not answer. As written ("for whatever reason") it also hides a pause that we failed to send. **It can excuse a fault.** Tighten: take it off only while the world says the platform cannot be reached; else 2 minutes.
- R3 (`a.dark`): right for what nobody can know. But it also lets through a rule that forgets "the one this reading shows included" at a sign. That clause is then untested in the critic's model, and R3 had no finished run.
- R4 (shut with money, 61 minutes after a refusal, and while the other account cannot be lowered): not about money. It follows the exceptions of (3), which were widened in the same round. It lets through finding 4 (all paused for the rest of the day) and an account shut for as long as another's lowering is held by our own fault. An owner's cost question; I would bound "held" by the 15 minutes after which the other account is paused.
- R5 (only higher old limits): right. The sum takes the highest limit; a lower old one changes nothing.
- R6, R7: within the 50 minutes of (2). Harmless.
- R8: right. An account that has not run for the lag cannot spend, and its figures hold everything. (My own first model had the opposite fault.)
- R9: lets nothing through if the own check of (7) runs in both models.
- R10: wider than needed. After the sign the account is paused within 2 minutes and cannot spend; 50 minutes of excuse for "that amount" is more than the pause needs. Note: R10 presumes the sign comes. In finding 1 it never comes.

**7. The booked country fee.**
- Does (2) hold? By the letter yes: a fall is treated like a refund and lowering follows within the bound (their runs: 0 marks, longest 50, nothing to spare). But their event books at most the money left by the books (`Math.min(left(), ...)`), so it never tests a fee that is larger than what is left.
- Is "a refund or any other fall of the money received" enough? **No.** A fee is no outside act: it follows from our own spend and is known in advance. Under section 11 the held-back fee is given out again by the next raises ("the rest is spent bit by bit"). Received 100.00 at 5 %: caps of 95.23, then 4.54, then 0.21; 100.00 is spent, 5.00 of fee is booked, 105.00 is out. The wording would make that a lawful fall. Run: `--fee 500 --bookfee`, class A, seeds 1..500: 303 bad days.
- Is "keep the unbooked fee reserve out of the money a raise is judged on" right? Yes and needed, but "a raise" is too narrow: shares for lowering and "the caps fit" use the same money. Smallest wording:
  - old: "**Money left** = received less all that is spent;"
  - new: "**Money left** = received less all that is spent, less the platform's fee at the dearest rate on all that is spent as far as it is not booked yet;"
  With that, booking in several small sums a day is no fall at all (the reserve falls by what is booked) and "once a day, in one sum" is not needed. Run with `--reserve`: 500 class A and 500 class B days; the only marks left are below one minor unit (rounding in my judge: 26 and 5 days, at most 0.2). This changes behaviour and section 11 (whose cost the fee is): an owner's decision.

# 3. What I ran

All with `nice -n 10 node own/model.mjs ...`, one process at a time. Outputs: own/faults1.txt, own/faults2.txt, own/base.txt, own/base2.txt (final rule), own/fee.txt.
- Rule alone: class A seeds 100000..102999 (3,000 days): 0 marks. Class B same seeds: 1 bad day, finding 1 (seed 102679). A second bad day (seed 102997) was a fault of my model, found after phase 1 was written: I had not counted "not confirmed" as "cannot be read" for the shares of the others. With the sentence built as written it is gone; own/phase1.md still says 2. Seeds 1..600 both classes: 0. Longest excess after it was shown: 40 minutes (bound 50), apart from finding 1. Longest calm shut time: 31 minutes (my bound 45).
- Checked: (1) strict on class A every minute, and at every raise and start on class B; (2) with 50 minutes; (3) and (4) "none outlasts" with 45 calm minutes; (4) "none withheld" through (2); (6); (7).
- Planted faults, 500 days each class. **Found (19):** notakeoff (weakly: 1 day in 3,000 class B days from 100000, seed 102997: a refund, lowering on old readings, then not confirmed), nowindow, noroom, nofit, basefalls, livecounter, nodoubt, nosign, nopause, nosignpause, nopersonlimit, noreadingdue, repeatraise (7), unconfsend (6), pausestays (4), lastconfonly, notthere (with `--late`), and weakly nofreeze (2 days) and noage (1 day).
- **Not found (11), so argued only:** nopausedcounts and nosignrise (my reading keeps a paused account's limit in the sum, which covers most of it); unconfreads (my model has one unit); lowerasraise, noliveraise, nosecond, noclaim, nostartread, nostartcheck, norejudge (reading, run, claim and step fall into one minute in my model: no window); nopause12 (no cap is held long).
- Not tested: (5) a repeated run writes nothing; stops; the key and its numbers; more than one day, so the new day; several currencies; a counter that is late; a platform that spends past its limit; figures corrected downwards; `restartsAt`; dying workers. The judge's excuses: a fall that no reading shows is allowed by its hidden amount for the rest of the day; nothing is asked while an account cannot be read. Their models were read only at the lines named above.

# 4. For the pure function of one account's limit (Meta binding)

- **limit = counter of the reading + moreMinor, rounded down to the unit.** Tested: with the live counter instead, 409 of 500 class A days overspend. Rounding down is safe: a lowering limit is always strictly below the one that stands, so no lowering is lost to rounding. The limit can be below the live count (12.44 counted, nothing left: 12.00). If Meta refuses that, it is "refused": pause at once, and alarm `cap_failed` each time. The function must get the counter and its id from the reading, never read them itself.
- **The second lower step of the same change.** Only when the counter read right after the first step fell or has another id; limit = that counter + moreMinor; sent only if lower than the first and not below the least limit; same change id. Tested: never higher, never raising (0 marks of (7)). Not tested: that it is needed (argued: after a counter that began anew the first limit lets out the old count once more). Open: whether it takes one of the day's places (finding 10).
- **Nothing is written below the least limit.** Tested as built: no cap is written, and the account is paused at once when the caps do not fit and it leaves more than its share. The second step needs the same test.
- **Never a raise when the live counter is lower or has another id.** Built so; a step claimed as lowering that would raise does not leave either. Not tested by my model (no window between reading and step): argued. Whether a step raises is decided against the limit read from the same object at that moment, not from the row.
- From finding 1: after a cap is applied the function's caller should read the limit back from the same object and keep the number as read, so that a reading taken while not confirmed can be compared with it.
- From finding 3: the counter and the figures of one reading are not taken at the same instant; the function must not treat a small rise of figures less counter as a sign unless the binding states that figures never run ahead.
