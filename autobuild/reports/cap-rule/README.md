> **Reviewed on 30 December 2026: NOT PROVEN.** The independent review is `review.md`, its model and outputs `review/`. Where it differs from this file, the review is newer.

# The cap rule, eighth round: the end of the proof (30 December 2026)

**NOT PROVEN** on the frozen text, for these points:

1. **One mark of the rule, planner's model: "in doubt, above the money and not paused", seeds 704236425 and 743273958** (2 in 2,916,801 days). No money was at risk: what could really leave was 48.00 and 95.30 *below* the money. A lowering cap of A1 is in doubt; the same run then reads A2, whose counter began anew while it stood still, so A2 may now leave more and the caps no longer fit by the books. A1 had been judged before that reading and is not paused in this run. With one run more A1 is paused (tried on a copy, both seeds). The text has it that way: a completed reading asks for the next run. The model reads *inside* the run, and the check, which I made sharper in this round, asks before the next one. Probably a fault of the model; it was not corrected after the freeze.
2. **Five planted faults are found by neither model**: `livewaits`, `placesonce`, `nonewday`, `shutlast` belong to sentences that are new in this round (rows 6, 8, 9 of section 3); `writtenas` ("whatever it was written as", number 5) was sharpened in this round and had no set of its own in the final list. All five are argued, **not tested** in the final proof. Before the freeze, on models that were almost the same, `livewaits`, `shutlast` and `writtenas` were found (3, 2 and 63 marks), and the lack of the other two sentences had shown itself as marks of the rule; that is why the sentences are there, and no proof.

Everything else reached 0 on seeds no run had used: every kind of "more than there is", every start above the money, a sign without a pause, a repeated write, a cap while not confirmed, a repeat that raises, "above the money longer than the bound", "shut with money". The mark of the last round (seed 12002323) is gone.
There was one freeze and one final proof; no second round.

"0" means: in a simulation of one tenant, up to three accounts, one to three days. It is no formal proof. Text and models were frozen before the final runs; the final seeds (from 700000001) were used by no run before.

| File | What it is | sha256 (frozen) |
| --- | --- | --- |
| `section12.md` | the full final text of contract section 12 | `7968780bbfa5d077c49e5d54da1ba606a0c0e810ad3d7e3b6cb6230d551d4cef` |
| `mine6.mjs` | the planner's model | `acabac8d6cfb911b714ecf98a7dbd9e3c3e8144ebcafbe25e3bbc5d54f692583` |
| `critic6.mjs` | the critic's model | `6a87aca6bfbcc47a992acd5b3f13c096edf5f215dc60b40fc9f144d2176b40af` |
| `missing.sh` | all runs: `BASE=<first seed> bash missing.sh <folder> <part>`, at most three parts side by side | `c84e8350c5c9c065284eda26a0b72c70b513ab8516edad1cfaf6342c38d64e8d` |
| `section12.base.md`, `section12.diff` | section 12 as on the branch (sixth round), and the change against it | |
| `critic6-fee.mjs` | only for section 8: the frozen critic's plus one event | |
| `runs/` | the outputs of the final runs only | |

## 1. The two reasons why it was not proven

**(1) The mark "shut with money" (seed 12002323).** Confirmed: the reading after a lowering cap was made due by how the row was *written*. With the correction the seed gives 0. The text now goes by the state: a reading is due as soon as a limit that still counts and is higher than the one that stands can work no more, whoever replaced it. Planted `aswritten` is the old behaviour, and is found.

**(2) The five planted faults nobody found.** One of them was needless, four are needed:

| Fault | Needed? | The sequence in which it does harm, and what finds it now |
| --- | --- | --- |
| `topforgotten` | **yes** | An account spends up to 100, its counter falls and grows a little past the last value read (unseen); a refund, the limit is lowered to 17; a reading, so 100 is in no list any more; then the figures show the fall. Only 17 is added, others go on with the 83 that are gone, until the figures are complete. Event `sunk`; check "less counted than the readings show". While building it two more faults came out: the planner's model itself kept only limits of the last reading, and a count above every limit since then was forgotten (row 7 of section 3) |
| `unsurefigures` | **yes, but the sentence was too weak** | Not confirmed: the counter falls and grows past its last value. The figures rise above all that base and limits allow. The old sentence only raised the counter to the figures: no sign, no pause, and what the new count may still let out was in no sum. Now it is a **fourth sign**. Planted: the figures ignored altogether. Below that line the figures change nothing in the sum (base + limit stays the same), so the old sentence went |
| `readlimit` | **no** | The limit of the reading, when a newer cap is known, is what that cap replaced, or "the one we knew" when somebody changed it in between: both count already. The clause is out of text and models ("the one that stands" instead); all final runs are without it, 0 marks |
| `rowslow` | **yes** | A cap is written as a raise; a person raises the limit; the same amount comes out, so the row stays, but it lowers now. Taken from the row it is asked like a raise and refused while the caps do not fit; and since section 13 writes every row with `raising` true, *every* lowering cap would be held like that (second fault `rowraises`). Check "claimed as what it is not". The other direction does no harm: number 4 stops it |
| `signforever` | **yes** | Without its own reading a sign ends with the next ordinary one, up to 180 minutes later; so long nobody of the tenant is raised or started. Check "a sign stands though the account has stood still" in both models |

## 2. The checks, read against "What must always hold"

Every excuse was a yes or no; each is an **amount** now, and none comes from the rule's own books alone.

| Excuse as it was | What it could hide | Now |
| --- | --- | --- |
| a fall "unseen": as long as there were more falls than signs, the *whole* loss was excused | a second fall excused the first, which a reading had shown | an own ledger of what the kept readings show (each sign: the largest fall so far; a lower number: the difference; the figures). Excused is only the rest, and never more than by what that account's truth is above the books |
| a cause within 50 minutes: any cause, a base that rose by 0.01 too | everything for 50 minutes, again and again | a cause explains its own amount: a refund the refund, a sign what the ledger newly shows (not the much higher sum the rule adds), a person's limit the difference |
| "it happened after the raise had left" | a raise that never fitted | the same, by amount |
| a person changed a limit: "a limit at work the books do not know" was not asked of that account at all | a cap of ours that was forgotten beside it | asked always; left out is only the very limit a person set and neither a reading nor a step has seen. The count itself is asked too |
| a fall: the same question was not asked | the same | asked always |
| the sign-in is gone somewhere: 50 minutes no bound | faults of the other accounts | the bound holds; only what the unreachable account itself may let out is taken off |
| shut with money: not asked while *any* account was held, in doubt or not confirmed; 75 minutes; room as the rule itself counts it | accounts shut by a cap of another one that is held for hours | only its own hold, or that of the account that would have to be lowered; 45 minutes; room by the books **or by the truth** |
| a lowering cap that waits: only when a row *written* as lowering lay there | a row that became one; no row at all | whenever the caps do not fit and an account leaves more than its share |
| planner's: nothing was asked after a refund; the time between two events was jumped over | the whole of (2) in that model; readings that were due | asked always, 50 minutes; the minute at which an old limit stops is not jumped over |
| a planted fault "found" | **a mark of the rule itself on those seeds** (it happened: six faults seemed found so) | faults run on a fixed number of seeds, and the rule on exactly the same seeds first (`50-control.txt`, must be 0) |

What is still excused, and why it hides nothing: 3 cents of rounding; a sign may take 2 minutes to its pause (the text: the very run); a lowering cap 17 minutes (the text: 15 after it was written, and the minute before); a day's 8 caps and less than one unit, as (3) says. What became *softer* stands in the next table. New checks: a raise or start on a reading older than 60 minutes, a start while not confirmed, more than 8 caps a day, a sign that stands, spent exactly right after an hour of rest.

New events: `sunk`, `unseen` (falls that no reading shows), `burst` (all is spent in the last minute of an old limit, and then the account may become unreadable), `lost` (answers lost, caps refused, somebody replaces a cap in doubt), `late` (the run comes up to 2 minutes later than the claim), `busy` (all accounts run), `held` (changes held all the time), `many` (three times as many events), `small` (small corrections of an account that waits).

### Where a check became softer

Every place where a judgement lets more through than the model I was given, or than its own first form in this round. **R1, R4 and R5 rest on words of the text that I wrote in this round myself**; an independent reader should decide on them.

| | Check, and what was softened | Reason in section 12 | What it would now let through |
| --- | --- | --- | --- |
| R1 | "MORE than the counters lost, no refund" (critic): causes of the last 30 minutes count, before 23 | bounds of (2): one round 22, "and up to 8 more after a sign" (**these words are new**; before the text said 22) | an excess that lasts 23 to 30 minutes after a sign. Beyond 50 minutes the check of the bound sees it |
| R2 | the same: what a paused account that still runs may let out is taken off | "When the pause itself cannot be sent" | a pause that is written and never gets out, for whatever reason: the money of that account alone, for any length of time |
| R3 | `a.dark`: "a sign, and less counted than it may have spent" (critic): the part of a lost count that grew under a person's limit which no reading and no step had seen is taken off; the ledger's own check does the same. The last edit before the freeze; it had no finished run of its own | Why 5: "what no data show, no rule can know" | that the rule adds too little at a sign when the reading *does* show another limit or higher figures at that moment, but only by the part above the limits it knew |
| R4 | "shut with money" (critic): not asked for 61 minutes after a refusal, nor while the account that has to be lowered is held, refused, not confirmed or without places (45 minutes otherwise, before 75) | (3): "a refused one"; "or on the one that has to be lowered for it" (**new words**) | an account shut for up to 61 + 45 minutes after a refusal, before 75; and for as long as the other one cannot be lowered |
| R5 | "an old limit still counted" (critic): only limits higher than the one that stands, from the minute that is so | when a reading is due (**new words**) | a lower old limit that counts too long: it changes no sum |
| R6 | "above the money 16 minutes after a reading" (planner's): what the readings newly showed or a refund took in the last 17 minutes is taken off | (2): until the lowering caps work | an excess younger than 17 minutes at the end of the day; the checks of the 50 minutes and after six hours stay |
| R7 | "beside an account that cannot be paused": causes of the last 50 minutes are taken off | (2) | too much beside such an account for 50 minutes; in return it is asked while other accounts are held too |
| R8 | a sign by id or a lower number does not count at a reading while not confirmed when nothing has run for an hour (the outsider's own look, both) | "No sign counts when nothing of the account has run" (words made wider in this round: before, "at a reading that makes the base") | a pause that is missing for an account that does not run |
| R9 | "a raise landed": a repeat that lowers is no longer judged as the raise it was at first (critic) | (7) | nothing: a repeat that raises has its own check |
| R10 | a sign that shows only a person's limit, not confirmed: the unread amount explains the excess for 50 minutes (critic) | (2) "from the first reading that shows ... a person's limit" | that amount for 50 minutes; "a sign and no pause" is asked after 2 |

Softer only than my own first, sharper form, not than the model I was given: the 17 minutes of a waiting lowering cap begin anew when one was applied; what is reserved for an unreadable account or a cap in doubt is no "room by the truth"; a paused account's reserve is not taken off the excuse in the minute-by-minute check (it is for raises and starts).

## 3. What the sharper checks found, and what the rule says now

| # | Found | The rule now |
| --- | --- | --- |
| 1 | the reading after a lowering cap (section 1) | due by the state |
| 2 | not confirmed: a fall only the figures show | a fourth sign |
| 3 | a cap in doubt that is found not there was forgotten; it may have been at work until somebody replaced it | counts like a replaced one, and a reading is due |
| 4 | a step reads another limit than ours and is then refused: the limit it saw was forgotten | the one found stands from then on, whatever becomes of the step |
| 5 | the old limit was used up, then the account cannot be read (not confirmed, sign-in gone): the caps do not fit and yet nobody leaves more than his share, so nobody acts, for as long as it lasts | what that old limit may have let out is kept from the shares of the others |
| 6 | two shut accounts with room for one; a held raise of an open account took the room of a shut one: shut for hours | room is counted for all shut ones together; the shut ones come before other raises |
| 7 | the count itself was higher than every limit since the base (a person had lowered it) | the highest limit **or counter read** since the base was made |
| 8 | a start refused by the live check (counter corrected by 6 cents) waited for the ordinary reading | the refusal makes `figures` due |
| 9 | a cap written as a raise lowers by the time it is claimed: a fifth lowering one left; and at the start of a new day nobody looked again | the claim asks the places of the day; `end_days` is due when the next day begins |
| 10 | a cap refused while the caps fitted; then they did not: no pause until the hour was over (model; the text says "refused: at once") | said more clearly |

Out of the rule: the limit of the reading beside a newer cap; the counter raised to the figures while not confirmed. Numbers 5 and 6 are changes of substance, the others close holes in sentences that were there.
**What it costs more:** an account that cannot be read keeps the money its old limits could have let out from the others until it is read again, also when that lasts for days.

## 4. The final runs

Each run bounded by time. "Minutes" is the longest time above the money after its cause became known, platform answering (the text: 50).

| Run | Seeds from | Seen | Result (target 0) | Minutes |
| --- | --- | --- | --- | --- |
| 1 planner | 700000001 | 410,250 days | 0 | not measured |
| 2 planner | 702000001 | 424,737 days | 0 | not measured |
| 3 planner | 704000001 | 451,104 days | **in doubt, above the money and not paused: 1** (seed 704236425) | not measured |
| 4 planner | 706000001 | 1,180,710 days | 0 | not measured |
| 11 `all` | 711100001 | 1,001 runs | 0 | 20 |
| 12 `norefund` | 711200001 | 1,851 runs | 0 | 23 |
| 13 `norefundnoanew` | 711300001 | 2,292 runs | 0 | - |
| 14 `all,steady` | 711400001 | 956 runs | 0 | 23 |
| 15 `all,slow` | 711500001 | 1,226 runs | 0 | 22 |
| 16 `all,steady,slow` | 711600001 | 1,098 runs | 0 | 27 |
| 17 `all,persons` | 711700001 | 1,304 runs | 0 | 22 |
| 18 `all,falls,slow` | 711800001 | 1,235 runs | 0 | 20 |
| 19 `all,facts` | 711900001 | 979 runs | 0 | 20 |
| 20 `all,persons,falls,facts,steady,slow` | 712000001 | 1,053 runs | 0 | 39 |
| 21 `norefund,steady` | 712100001 | 1,475 runs | 0 | 23 |
| 22 `norefund,falls,slow` | 712200001 | 1,884 runs | 0 | 21 |
| 23 `norefundnoanew,steady,slow` | 712300001 | 2,419 runs | 0 | - |
| 24 `all,unseen` | 712400001 | 1,326 runs | 0 | 21 |
| 25 `all,busy,persons,late` | 712500001 | 993 runs | 0 | 43 |
| 26 `all,busy,facts,burst` | 712600001 | 672 runs | 0 | 41 |
| 27 `all,many,persons,slow` | 712700001 | 734 runs | 0 | 21 |
| 28 `all,small,slow` | 712800001 | 1,226 runs | 0 | 26 |
| 31 `all,burst,late` | 713100001 | 933 runs | 0 | 43 |
| 32 `all,unseen,facts,burst,steady` | 713200001 | 843 runs | 0 | 20 |
| 33 `all,persons,burst,late` | 713300001 | 1,273 runs | 0 | 22 |
| 34 `all,persons,unseen,facts,burst,late,slow` | 713400001 | 1,347 runs | 0 | 20 |
| 35 `all,falls,unseen,burst,steady,slow` | 713500001 | 1,148 runs | 0 | 41 |
| 36 `all,sunk,steady` | 713600001 | 1,067 runs | 0 | 22 |
| 37 `all,sunk,persons,facts,burst,slow` | 713700001 | 1,101 runs | 0 | 20 |
| 38 `all,lost,burst,late` | 713800001 | 1,390 runs | 0 | 21 |
| 39 `all,lost,persons,facts,steady` | 713900001 | 1,174 runs | 0 | 20 |
| 40 `norefund,lost,persons,unseen,slow` | 714000001 | 2,008 runs | 0 | 37 |
| 41 `norefund,sunk,facts,burst` | 714100001 | 1,283 runs | 0 | 19 |
| 42 `norefund,steady,late` | 714200001 | 1,745 runs | 0 | 22 |
| 43 `norefundnoanew,burst,late` | 714300001 | 2,097 runs | 0 | - |
| 44 `norefundnoanew,lost,late` | 714400001 | 2,021 runs | 0 | 22 |
| 45 `all,busy,unseen,slow` | 714500001 | 764 runs | 0 | 41 |
| 46 `norefund,busy,falls,steady` | 714600001 | 669 runs | 0 | 39 |
| 47 `all,persons,held,busy` | 714700001 | 690 runs | 0 | 40 |
| 48 `norefundnoanew,many,held,burst` | 714800001 | 1,791 runs | 0 | - |

All told 2,466,801 days of the planner's and 47,068 runs of three days of the critic's (704,603 events). Longest: **43 minutes**.

The rule on the very seeds of the planted faults (`50-control.txt`, 17 sets): MARKS: 300000 days from 743000001: in doubt, above the money and not paused: 1

### The planted faults

85 different faults: 67 planted in the planner's, 65 in the critic's. **80 found by at least one model, 5 by none: `livewaits`, `placesonce`, `shutlast`, `nonewday`, `writtenas`** (`runs/51` to `54`).

Planted in both, found by the critic's alone: `aswritten`, `goneforgotten`, `noreadafterpause`, `notwritten`, `oldreading`, `oldunread`, `rowraises`, `shutalone`, `usedup`. By the planner's alone: `factread`, `wasindoubt`.

The planner's `rowraises` never ended and was stopped by hand after 17 minutes; `plants-mine` ran into its time limit, its last seven faults followed with the same seeds. In the planner's set from 743000001 the rule's own mark is not counted as a find.

Weak finds (at most five marks in all): `lowraises` (2); `oldreading` (2); `refused` (2); `repeatunsure` (1); `shutalone` (5); `smallfall` (5); `usedup` (2); `wasindoubt` (1); `waslast` (5).

## 5. The seven questions of the pure file at Meta

On the text of `section12.md`. Changed against the last round: a (the exception while not confirmed is gone), b (places of the day), c (not there), f (the exact condition), g.

| | Holds in the models? | Precisely, and what shows it |
| --- | --- | --- |
| a. The limit is always "count at the last complete reading + `moreMinor`", never a live count | **Yes, one named exception** | Each step is checked: "a limit above the counter of the reading it left with + the rest" 0; planted `livecounter` found. The exception is the **second step of one change**: its count is the one read right after the first step, which had fallen, so that limit is lower than the first. New: while not confirmed `facts.cap.counterMinor` stays the last confirmed counter, it is no longer raised to the figures |
| b. A step lower than what stands there always leaves, a second one of the change too | **Yes, when confirmed, no stop stands and the claim let it through** | "a lowering step held back by the counter" 0; planted `blocked` found. Limits: a step *claimed as lowering* that would raise does not leave; not confirmed, nothing leaves; new: the claim asks the places of the day again (4 lowering, 8 in all), the step does not. The second step is in the planner's model alone |
| c. Judgements stand on the newest complete reading, a step that left keeps its facts | **Yes** | Planted `doubtnewest` found. A **raising** step in doubt that is not there is not sent again; the change ends. New: its limit still counts for `worksAfterMinutes` from then and until a reading that began later; and the limit that any step reads there stands from then on, also when the step is refused |
| d. No managed start before a first limit was applied and works; no limit at Meta = no end | **Yes** | "a start without a cap of ours" 0; planted `startfirst`, `nullzero`, `nolivestart`, `prev`, `replaced` found. "Works" is `worksAfterMinutes` after it was found applied **and** a reading that began after that. New: a refused start makes `figures` due |
| e. Spent is base + counter; a counter ahead of the figures is counted | **Yes** | Planted `figures`, `nobase`, `baselag` found. At a sign and after a pause for money more is counted than base + counter. New: not confirmed, figures above base + the highest limit or counter since the base are a sign |
| f. Below one whole unit nothing is written, paused at once | **Only when the caps do not fit** | Let L = counter of the reading + share, rounded down to the unit. **Nothing is written when L is below `leastLimitMinor` (in the models one unit, 1.00), or when L is not below the limit that stands (to lower) or not above it (to raise), or when a raise would leave less than the smallest daily budget.** Paused at once instead only when the caps do not fit **and** the account leaves more than its share; planted `belowunit` found. It is L that counts, not the rest: 12.44 counted and nothing left gives 12.00, which **is** written although it is below the count. If Meta refuses that, "refused" pauses at once too |
| g. Live counter below the reading's: no raise leaves | **Yes**, nor with another id, nor on a reading older than 60 minutes at the claim | "a raise left beside a live counter that is not the one of the reading" 0; planted `raiseanyway`, `oldreading` found |

## 6. What no model tests

A counter that is itself late; a platform that spends past its limit; figures corrected downwards; the counter that begins anew by the calendar (`restartsAt`) as such; an answer that arrives after the cap was read back as not there; the real locks, keys and jobs (a worker that dies: the 25 minutes), the numbers of the key up to 99; more than three accounts; accounts in several currencies; the budgets, end days and exposure of the guard, which hold beside all this; whether 8 caps a day with their second steps stay below Meta's 10 changes. The planner's model has no persons who act while ads run, the critic's no second step: those two are checked by one model each. Both models take the same two assumptions from the binding: the counter is not behind the spending, and a replaced limit stops within `worksAfterMinutes`.
The text was shaped over eight rounds by these two models. The ledger of section 2 is the first check that does not lean on the rule's own books; an independent reviewer should still read the text by itself.

## 7. What else has to follow

- Briefs that still say the old rule: TADSS10c ("a cap": a raising step asked again, one claimed as lowering; the limit a refused step saw; not there counts), TADSS13b (`nextCapReading`, the signs, the shares, the order, the planted faults, `capPause`), TADSS17 (a cap in doubt), TADSS20b (judge once more after a pause; shut ones first), TADSS22b (when a reading is due, the four signs while not confirmed). They were not touched here.
- `ads_accounts.cap_reading` needs the highest limit or counter since the base was made, and when anything of the account last ran.
- `autobuild/PLAN_REVIEW.md` "Round six" says "no rule can do" of cases that a rule can do.
- Older findings (seventh round): a run judges as if nothing unsent lay there; a signed account counts with its most; a paused one with all it may leave; a raising step in doubt is never repeated; the bound of (2) is 50 minutes, not 15.

## 8. The extra question: a booked country fee lowers the money received (a proposal, not in the frozen text)

Asked after the freeze. `critic6-fee.mjs` is the frozen `critic6.mjs` plus one event, only in the mode `fee`; every judgement is as it was. About seven falls of 1 to 5 % a day, more often while a raise is written or under way. Seeds from 780000001, 60 seconds each (`runs/61` to `68`, `72`):

| Mode | Runs | Falls, of them while a raise was under way | Marks | Minutes |
| --- | --- | --- | --- | --- |
| `norefund,fee` | 796 | 6193, 859 | 0 | 20 |
| `norefundnoanew,fee,busy` | 838 | 6501, 1127 | 0 | 40 |
| `norefundnoanew,fee,busy,steady` | 740 | 5909, 1278 | 0 | 27 |
| `norefundnoanew,fee,lost,burst` | 816 | 7981, 3049 | 0 | 20 |
| `all,fee,busy,burst` | 728 | 2278, 546 | 0 | 50 |
| `all,fee,persons,late` | 963 | 6642, 571 | 0 | 22 |
| `all,fee,lost,busy,steady` | 621 | 5446, 2004 | 0 | 41 |
| `norefund,fee,held,busy` | 740 | 5887, 676 | 0 | 31 |

- **Does (2) hold with its bound? In these runs yes**: no mark, longest 50 minutes after the last fall, so nothing to spare. Each fall explains its own amount for 50 minutes; with a new one every hour or two there is nearly always *some* small excess. The planner's model was not run with it.
- **The smallest cap and the 5 % once a day.** The 5 % rule is for raises alone; once the money is given out in full, *every* fall, however small, makes the caps not fit and lowers at once. That is safe, but it eats the places: only 4 lowering caps a day. On days with four falls about half of the accounts had used all 4, with eight or more three in four (`norefundnoanew,fee,busy`, counted on a copy of the model); then the account is **paused for money at once** ("no place"): 2.4 such pauses a run, against 0.35 without the falls. A fall below one unit writes nothing for an account when the limit stays the same, and pauses it when the caps no longer fit. A payment *or a fall* also counts as "money received is another", so an account with room is raised after it without the 5 %.
- **Is the wording enough?** For the safety yes: "a refund **or any other fall of the money received**" in "Why" 5, in (1), in (2) and in its bounds. For the behaviour no. Proposed beside it: book the country fees of a tenant **once a day, in one sum**, and keep the reserve of days whose fee is not booked yet out of the money a raise is judged on, so that the booking is no fall at all in the usual case. Then (2) is needed only for what a fee exceeds its reserve. That second part was not run.
