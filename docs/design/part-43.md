# Part 43: tests of everything

Design of 22 December 2026. What the owner asked: `docs/REQUIREMENTS.md` section 17, with 1, 5, 6, 8, 9,
12, 16, 18 and 23. Home: chain A. Numbers: migrations 4300 to 4399, requirements `Q43.<n>`,
measurements `KTB <n>`, tracks `TAB<n>`. A track session reads `CLAUDE.md`, its own spec and the sections
of this file its spec names. Where a spec and section 7 (contracts) disagree, section 7 wins; where this
file and the requirements disagree, the requirements win. In code and tables a test is called an
**experiment**, because "test" already means a software test.

## Summary in plain language

- **One test engine for everything.** A plan, price, offer, text, page, advertisement or version of an
  automation is tested in the same way: two to four versions, a share for each, figures set before the
  start, and arithmetic that names the winner.
- **A visitor or company keeps its version** while the test runs. Which one it gets is computed, so a page
  or a job does not wait for it.
- **Nothing acts unchecked.** Every version, tested or in use, is checked against the staff's list of hard
  limits right before it acts. A test cannot change the list. While a list is not written, tests may run and staff
  see the results, but the AI puts nothing into use there. A test of a price or an offer without a written limit starts
  only when a staff member has seen the amounts and confirmed them.
- **The old version comes back by itself** when a limit is touched or the figures turn worse, for 14
  days after a winner was put into use. When the watching stops, only the old version is given out.
- **For what is sold, revenue decides**: what a company really paid in its first 60 days, without tax.
- **Two modes per kind**: staff see the result and decide, or the AI puts the winner into use.
- **The honest limit is the number of visitors.** When one signup in ten pays, proving that a version earns 50 % more takes
  about 2,600 to 4,600 signups with half on each version, and 5,000 to 9,400 at the AI's small share of 20 %; proving 20 %
  more takes 16,000 to 30,000 and more. In the first year most price tests will end "not decided". The engine says so before
  a test starts (section 5.4).
- Seven tracks, 75 steps. Two can start today (TAB1, TAB7). No screen is built, and nothing changes for
  anybody until staff start a test.

## 1. What exists, and what is used

Checked on 22 December 2026 in this branch and by names on the remote branches. **There is no test engine.**

| Need | Met with | Missing there |
| --- | --- | --- |
| Which of two shares is better | `compareRates` (`packages/ads-signals/src/compare.ts`) | It answers for shares only, for two versions, with fixed days. Used as it is for advertisements (5.3); amounts and growing shares get their own function (5.2) |
| Dividing a budget, odd days | `splitBudget`, `anomaly` | Not used: a share of visitors is not a budget, and a test compares with its own control, not with the past |
| Draft, publish, rollback | `packages/config` | It holds one tenant's configuration (`ConfigDoc`), so it cannot hold a price or a text. Its idea is kept: versions never edited, compare-and-set on a revision |
| Waves of tenants, gate, pause | `packages/server-admin/src/fleet/rollouts/` | Bound to `template_versions`, compares nothing. Its patterns are used: state moved by compare-and-set, tick with a budget |
| Work every half minute | A `FleetPart` (`fleet/tick.ts`), `claimSlot`, `takeLease` (`fleet/cursors.ts`) | two names in `FleetPartName` |
| Work per tenant | `defineJob`, `defineSchedule`; a schedule costs one queue job per tenant **that has the job's feature** | |
| Telling staff | `defineAlertRule` (`fleet/alerts.ts`): warnings are mailed once | rules |
| A company changing seats or plan | `checkPlanChange` (`billing/change.ts`), `billing.plans` (`procedures/billing.ts`) | They take the price **in use** for the plan key, and only public plans. A company on another price or on a plan that is no longer public would be moved or refused: 10.2, O7 and O8 |
| Plans | `plans.*` (`packages/server-admin/src/procedures/plans.ts`), `platform.plans`, `plan_features` | Prices: today one price per plan, found at Stripe by a lookup key equal to the plan key (`priceObjectOf`, `billing/checkout.ts`). Several prices come with TOF2 |
| Offers | `platform.trial_offers`, `trials.offers.*`, `trial_offer_resolve`, `signup_set_offer` | The client call that completes a trial without a card: TOF1 |
| Revenue | Webhook `invoice.paid` (`billing/events.ts`) | **No amount is stored anywhere.** TAB2 stores it |
| Exchange rates | `platform_api.fx_rates_on` (ECB), `convertAmount` of `@erp/money` | |
| Built-in texts of mails | `emailText` (`packages/server/src/emails/text.ts`) | a way to lay other words over a key: TAB6 |
| Writing proposals | `runModelSteps`, `AI_TASKS`, `costOf` (`packages/server/src/{adapters/model,ai}`), used without a tenant by `procedures/templates-ai.ts` | a task and a monthly amount: TAB4 |

**Other code looked at.** GrowthBook (MIT except its enterprise folders): its statistics are in Python and its
engine is a server of its own; only the published idea is used (hash of unit and salt into 10,000 parts). Unleash
and PostHog's engine are a service to run beside ours, or under other licences. No maintained npm package was
found for a bound that may be looked at daily; it is about 40 lines from the published formula (arXiv 2103.06476), the
one part 44 also uses. New dependencies: none in shipped code; `fast-check` (MIT) for tests, the line TADK and
TSI0 add too (who merges second keeps one).

## 2. What this delivers, and what stays out

| Id | Requirement | Track |
| --- | --- | --- |
| Q43.1 | A test shows two to four versions of one thing to set shares of visitors, companies or cases | TAB1 |
| Q43.2 | A unit keeps the version it first got while the test runs, also when the shares grow | TAB1 |
| Q43.3 | The figures (KPIs) are set before the start and cannot be changed after it | TAB1 |
| Q43.4 | For what is sold the deciding figure is revenue | TAB2 |
| Q43.5 | Arithmetic names the winner, right although it is asked every day | TAB7, TAB2 |
| Q43.6 | Two modes per kind; plans, prices, offers, websites, texts start on *show staff first*, automations on *the AI applies it* | TAB3 |
| Q43.7 | Staff write the hard limits; every version, tested or in use, is checked before it acts; no test can change the list | TAB7, TAB3 |
| Q43.8 | No limits written: the AI applies nothing in that kind; tests run and staff see them first | TAB3 |
| Q43.9 | A winner is put into use, the previous version is kept, and each can be undone | TAB3 |
| Q43.10 | A touched limit or a worse figure puts the previous version back by itself | TAB7, TAB3 |
| Q43.11 | The AI proposes and starts tests and reports the results; staff can start one too | TAB4, TAB1 |
| Q43.12 | Plans, prices and offers can be tested at signup | TAB5 |
| Q43.13 | The texts the platform sends can be tested | TAB6 |
| Q43.14 | Every test, its versions, shares, figures, result and who applied it is recorded | TAB1 to TAB3 |
| Q43.15 | One switch stops all tests, one kind, or one tenant, without a deployment | TAB1, TAB3 |
| Q43.16 | A version that would weaken isolation, permissions, the money limits of section 16 or tax is refused before it runs | TAB3, TAB5 |
| Q43.17 | The normal pages of the app do not get slower | all |

Stays out: screens (section 11); the versions of an automation, their cases and their watch (part 44); the website
engine and its visits (part 45, TWS6 registers its kinds); how an advertisement is made and paused (TADX); choosing a
version by who the visitor is (every unit is drawn by chance); tests a tenant's own users start.

## 3. The words

- **Kind**: a sort of thing that can be tested (`price`, `ads.text`, `automation:inbox.reply`). It is
  registered in code. A **family** groups kinds that start with the same mode.
- **Subject**: the one thing a test is about (`standard/EUR/month`, one ad group). One open test per subject.
- **Version** `a`, `b`, `c`, `d`. **`a` is always the version that was in use when the test started**, so it
  is always the safe one.
- **Unit**: who keeps a version: a signed-in person at signup, a visitor of a site, a company, a case.
- **Drawn**: a unit was given its version by chance. **Counted**: its result enters the figures.
- **Stage**: a stretch of time with fixed shares. Growing a share begins a new stage.
- **Goal**: a figure with its measure, direction and time. One goal names the winner; a **guard goal** can
  only stop a version.
- **Touch**: an act that a limit refused.

## 4. How it works

```
 staff, or the AI (TAB4), or a kind (part 44, TADX) ─► draft ─► check: shape, KPIs, hard limits
                                                                  │ start
 one act:  is a test open? ─► draw (computed) ─► guard: switch, watch, limits ─► give the version ─► note the unit
                                                                  │
 every 30 seconds:  finished units ─► figures ─► watch ─► verdict ──┤
                                                                  ├─ staff first ─► waits ─► staff: use it / keep the old
                                                                  └─ the AI applies ─► in use, the old one keeps 10 % for 14 days
                                     touch or worse figure ───────────► the previous version is back
```

**States.** `draft` → `running` → (`waits` → ) `watching` → `ended`. `running` → `ended` is always possible.

| State | New units | Units that have a version |
| --- | --- | --- |
| `running`, before the last day of intake | drawn, counted. While the test is paused (5.1, line 4): `a`, not drawn | keep it; while paused they get `a` |
| `running`, after it (waiting for the last results), and `waits` | version in use, not drawn | keep it |
| `watching` | 90 % the winner, 10 % `a` | keep it, except units of a dropped version |
| `ended` | version in use | version in use. **A company keeps the plan and price it bought** (owner, 22 December 2026) |

`waits` ends only by a decision of staff, or by itself after 30 days as `declined`: the version in use stays. Changing the mode of the kind does not apply a winner that waits.

**A stored price is checked again whenever it is charged for the first time.** A company on a trial without a card pays weeks after it signed up. Every new Checkout
checks the stored price against the limits of that moment. If it is refused, nothing is charged: the company is shown the price in use and confirms it.
Renewals and seats of a running subscription are not acts of a version ("existing customers keep theirs"); a limit binds new sales.

**Two homes, one engine.** Tests about things of the platform (plans, prices, offers, platform texts, automations)
are rows of schema `platform`. Tests about a tenant's own things (its advertisements, its sites) are rows of schema
`tenant`, protected like all its data; their figures never leave the tenant. The deciding code is the same: two
pure packages that know no database.

**A promise wins over a test.** A signup with a campaign code, an offer for its address, or a price that staff
gave it gets exactly that, and is not counted.

## 5. The arithmetic and the guards

This section is what the Fable review of `autobuild/COORDINATION.md` section 13, points 2 and 3, judges. All of it is
pure and lives in `packages/experiment-rules` (TAB7), proven before anything uses it.

### 5.1 The order of the guard

`chooseVersion` looks in this order; the first line that fits decides. `current` is `a`, or the winner in `watching`.

1. No open test: `current`.
2. Switched off (all, kind, or the tenant of a tenant's test): `a`.
3. A return is wanted: `a`.
4. **Paused**: the watcher has not confirmed the test in time (`now ≥ watchedUntil`), the limits have a newer revision than the one the versions were checked against, or what was
   read is older than 10 seconds: `a`. **Nobody is drawn or noted while a test is paused**, whichever version they would have got, so no side is thinned out.
5. The caller has no unit, or the unit does not take part (no consent, no text in its language, a platform test and a company without the feature): `current`.
6. The drawn version is dropped: `a`.
7. The act of the drawn version breaks a limit, or a limit it needs has no value: `a`, and a touch is reported. **The unit stays counted in the version it drew**: leaving it out would leave out units
   on one side only.
8. The act of the version that is left breaks a limit: `a` if it was another one, else **nothing is given** (`none`), critical alert.

**The version in use is held to the limits of the code and to every staff limit that has a value; a staff limit without a value does not stop it.** So an empty list, a new currency or a code added by a
deployment never stops signup. A challenger is refused by a missing value, unless a staff member started the test knowing it (5.5). Line 8 is rare by construction: a limit cannot be saved while a version
in use breaks it.

### 5.2 Naming a winner, from drawn units

For a unit of `a` or of challenger `i`, with `q` = share of `i` divided by the shares of `i` and `a` together **at the
moment it was drawn**, `m` = the baseline fixed at the start, `w = 4q(1−q)`:

    g =  w · (y − m) / q        for a unit of i
    g = −w · (y − m) / (1 − q)  for a unit of a

With `t` finished units, mean `G`, standard deviation `s`, `c` challengers and `e = 0.025 / c`:

    r² = (−2·ln(2e) + ln(1 − 2·ln(2e))) / 500
    R  = s · sqrt( 2(t·r² + 1) / (t²·r²) · ln(1 + sqrt(t·r² + 1) / (2e)) )

`G − R > 0`: the challenger is better. `G + R < 0`: it is worse and is dropped. (For `better: 'less'` the sign turns.) `w` makes unequal shares calm, but it also shrinks `G`; so **everything that is
shown or compared with a size** (`lead`, `low`, `high`, the 10 % band, the forecast) **is `G` and `R` divided by the mean of `w`**. A true lead of 30 % then reads 29.8 to 30.2 % at 50/50, 80/20, 95/5 and growing shares.
The bound may be looked at as often as one likes, and needs only number, sum and sum of squares per stage and version.

| Condition | Value | Why |
| --- | --- | --- |
| Finished units per version | at least 50 | |
| The rarer outcome expected per version, for shares (`n · min(m, 1 − m)`) | at least 15 | without it, equal versions were called worse in 11 to 54 % of the runs of the review |
| For amounts: values that are not zero, per version | at least 100 | with 15, equal versions were called worse in up to 10 % |
| Both conditions hold for "better" **and for "worse"** | | only `minDays` is waived for "worse" |
| Shares while `running` | no challenger has more than `a` (kinds the engine watches) | a challenger at 90 % was wrongly named the winner in up to 15 %, amounts |
| Days since the start | at least `minDays` (14) before a winner is named; a version shown worse is dropped without waiting for them | whole weeks |
| Units per version against the shares | chi-square per stage, looked at only when its units reach 200, 400, 800, …; p < 0.0001 ends the test as `broken` | a fault in giving out makes every figure wrong. A sound split is called broken in 0.09 to 0.11 % of the tests (at 0.001: 0.9 to 1.0 %) |
| Amounts | cut off at `capMinor`, the 90th percentile of what paying companies paid, fixed at the start; a second total cut at `uncutCapMinor`, the 99th | one very large customer must not decide; what the first cut hides must not be the opposite |
| "No difference" | `G − R` and `G + R` both inside ± `tolerance · m` (10 %) | |
| Neither by the end | `undecided`; the version in use stays | |
| Several better challengers | the one with the largest `G` | |

Simulated for this design after its review (looked at every 20 units; equal versions: 3,000 pairs of 20,000 units; unequal: 400 pairs of 80,000 units; amounts lognormal with sigma 1 and 2, 10 % or 30 %
of the units pay, cut at the 90th percentile of the payers, at least 100 payers per version; growing: 1,000 units at 5 %, 3,000 at 15 %, then 50 %):

| Equal versions | 50/50 | 80/20 | Growing |
| --- | --- | --- | --- |
| Shares of 2, 5, 20, 50 %: wrong winner; wrongly worse | 0.9 to 1.9 %; 0.7 to 1.5 % | 0.1 to 1.5 %; 1.6 to 2.3 % | 0.4 to 1.4 %; 1.2 to 2.7 % |
| Amounts: wrong winner; wrongly worse | 0.5 to 1.7 %; 0.5 to 1.0 % | 0 to 0.3 %; 0.7 to 1.6 % | 0.2 to 0.7 %; 0.6 to 1.5 % |
| Amounts, baseline half or double the truth | 0.6 to 0.8 %; 0.6 % | 0 to 0.1 %; 0.9 to 1.2 % | |

| Really better | 50/50: found; units (median) | 80/20: found; units (median) |
| --- | --- | --- |
| 5 % → 6 % | 100 %; 19,060 | 93.5 %; 32,690 |
| 5 % → 7.5 % | 100 %; 3,070 | 100 %; 6,170 |
| 5 % → 10 % | 100 %; 880 | 100 %; 2,020 |
| 20 % → 25 % | 100 %; 2,220 | 99.8 %; 3,960 |
| Revenue, 10 % pay → 12 % | 96 to 100 %; 15,900 to 29,520 | 74 to 98 %; 29,460 to 43,080 |
| Revenue, 10 % pay → 15 % | 100 %; 2,620 to 4,550 | 100 %; 4,980 to 9,420 |
| Revenue, 30 % pay → 45 % | 100 %; 800 to 1,300 | 100 %; 1,290 to 2,610 |
| Revenue, as many pay but 25 % more | 63 to 98 %; 22,100 to 39,460 | 27 to 88 %; 38,830 to 53,280 |

(The first number of a range is sigma 1, the second sigma 2: how much company sizes differ.) **The cut-off hides part of a price rise**: 25 % more per payer reads as 14 to 17 %, because the largest tenth is cut. It makes the test
slower, and **it proves more revenue from companies up to the cap, not from the largest ones**: the money above the cap (39 % of all revenue at sigma 1, 76 % at sigma 2) counts as if everybody there paid the same. A version that brings more payers while the
largest companies pay less (a plan with a cap on seats, a volume price) looks better than it is. So for every goal of measure `amount`:

- A **second total** is kept, cut at the 99th percentile of the payers, and gives `uncutLead` (the same sum, divided by the mean of `w`). A winner is named only while `uncutLead` is not below zero; else `too_early`, and `undecided` at the end.
- The report shows both leads. When they differ by more than the tolerance (each as a part of its own baseline), the next move is `wait_for_staff`, never `apply`, also in the mode *the AI applies it*.

Measured with 3,000 pairs of 120,000 units at 50/50, 10 % paying; the largest tenth pays 40 % less and 10 % more companies pay, so the new version really earns 7 to 22 % **less**:

| Named the winner | sigma 1 | sigma 1.5 | sigma 2 |
| --- | --- | --- | --- |
| With the first lead alone | 21.0 % | 14.7 % | 10.8 % |
| With both | 14.0 % | 6.3 % | 4.2 % |
| Of all: applied by the AI without staff (both leads close) | 6.9 % | 0.8 % | 0.6 % |

**This limit of the method stays, and staff read it with every such result** (TAB4 Q43.406): the test cannot say what the largest companies do. It costs no power: every really better version of the table above is found as often. But of the winners with half as many payers more, 16 to 20 % (sigma 1) and 57 % (sigma 2) go to staff because the leads differ.
The review's first way, one total with 200 payers per version cut at the 99th percentile, has the same fault, smaller, and needs at least twice the paying companies.

### 5.3 Naming a winner, from a platform that gives out by itself

An advertising platform shows the advertisements itself and tells tries and hits. There is no draw, so 5.2 does not
hold. `compareRates` decides, once a day with its defaults (200 tries, 20 hits, days 7 to 28, z 2.81). Looked at daily
from day 7 to 28, two equal texts got a winner in 2.2 to 2.9 % of 1,500 simulated tests. Its `insufficient_data` and
`inconclusive` on the last day become `undecided`. Two versions only.

### 5.4 Is it worth starting: the forecast

`forecast` answers how many days a test needs to find a difference of 20 % and of 50 % at today's number of units
(solving 5.2 for `t`, with its minimum numbers). Before every start it is stored with the test and shown. **The AI starts a test only when a
difference of 50 % can be found within `maxDays`**; otherwise it writes the proposal down as `too_few` and starts
nothing. Staff may start it all the same. The deciding figure is not swapped for an earlier one to get an answer
sooner: the owner's rule is revenue. The earlier figures (signed up, paid) are shown beside it.

### 5.5 Hard limits

A limit is data: an act, a fact about it, a comparison, a value. The shape is that of design 44 (7.1, `LimitDef`), so a
staff member meets one sort of list.

- **Limits of the code** cannot be changed by anybody in the app. **Limits of the staff** take their value from the list.
- Each kind declares its codes. A code with `per: 'currency'` needs one value per currency (`price_floor:EUR`).
- The list of a kind is **complete** when staff have confirmed it at least once and every code has a value, for
  every currency in use. A kind without staff codes also needs that one confirmation.
- Each save makes a new revision, keeps the old one in the history, and is refused (`in_use_breaks`) while a version in
  use breaks the new value. Staff change the version first. The tick then checks the versions of open tests again
  and only then writes the new revision on them (5.1, line 5).
- A fact that is missing or of another type refuses (`fact_missing`). A staff limit without a value refuses a challenger (`limit_missing`) and does not stop the version in use (5.1).
- **Starting without a complete list.** The requirement: tests run, the AI applies nothing by itself, staff see it first. So a test may start; the codes without a value are written on it (`waived`) and do not refuse its versions. A **price or an
  offer** without a floor could charge a real company an amount nobody looked at; there the start asks a staff member to confirm: `experiments.start` answers `limits_missing` with the codes, the test's `rev` and the lowest and highest amount per seat and month of every version, and
  starts when it is called again with exactly these codes **and this `rev`**. The start is compare-and-set on it: a draft that anybody or the AI replaced in between is refused (`changed_since`), and the new amounts are shown. So nobody confirms an amount he did not see. The AI cannot confirm: its proposal waits for staff. Of plans, the AI tests without a list only those that staff made. No written list is a condition for anything staff want to do.
- While a test is open, a value of its kind can be changed and added, not removed (`in_test`). A value added later binds the test at once. A currency or code that appears later and has no value refuses the challenger.
- A limit is judged **for new sales**: a stored price is held to `price_floor` and `price_cap` when it is first charged (section 4), not to `price_change_most`.
- **No code that an AI, a job or a test runs can write the list**: the only writer is the staff procedure, with a permission
  of its own (`experiments.limits`), and the client database role has no right on the table.

First codes. Suggested values are shown to staff as a draft; none is in force before they confirm.

| Kind | Staff code | Fact | Suggested |
| --- | --- | --- | --- |
| all kinds but those with `watchedBy: 'kind'` | `test_share_most` | share of all challengers together, for a test of the AI, at the start and at every new stage; 20 % while it has no value | 20 % |
| all kinds but those with `watchedBy: 'kind'` | `tests_at_once_most` | open tests of this kind, one tenant; 3 while it has no value | 3 |
| `price` | `price_floor` per currency; `price_cap` per currency | least and most per seat and month, minor units, after any discount | none: the owner's figure (C10) |
| `price` | `price_change_most` | difference from the price in use | 30 % |
| `plan` | `plan_features_never`; `plan_features_always` | feature keys a tested plan may never have; must have | `domains.custom`, …; `core` |
| `offer` | `offer_trial_days_most`; `offer_card_free` | days; whether a trial without a card is allowed | 30; yes |
| `text` | `text_words_never` | words that may not appear | none |

Limits of the code: a price is a whole number above 0, in the plan's currency, equal to what Stripe holds, with the
same tax setting as the price in use; a plan never has `staff` or `admin.core`; an offer keeps the bounds of
`trials.offers.save`; a text keeps its placeholders and has no new link, address, amount of money or telephone
number. TAB5 and TAB6 list them exactly.

### 5.6 When the previous version comes back

| Cause | While `running` | In the 14 days of `watching` | How fast |
| --- | --- | --- | --- |
| A `never` limit was touched | the version is dropped | the previous version is back | In the call that reports it; every process sees it within 10 seconds, acts with money at once |
| The winner goal shown worse (`e = 0.025 / c`; in `watching` 0.0125) or a guard goal shown worse (0.0125, divided by `c` and by the number of guard goals), with the conditions of 5.2 | dropped | back | At most 5 minutes after the figures |
| The watcher is silent | paused: `a` for all | `a` for all | 60 minutes (platform), 3 hours (tenant) |
| Test, switch or limits cannot be read | `a` for all; an act with money does not happen (`none`); a mail goes out with the built-in words | the same | when what was read is 10 seconds old |
| Staff press *undo* | | back | at once |

- Dividing the guard goals' error keeps the chance that an equal challenger is dropped by any of up to four goals at most at 3.75 % while `running` and 2.5 % in `watching`.
- **`a` can still act until the test ends.** An applied winner does not close the old one: the old offer stays usable for the test, the old price and plan stay active (`finish`, 7.3).
- A refund or a lost dispute after a unit's time is over no longer changes the figures of the test. The report names the day until which revenue is settled.
- Back means: `apply` is undone (what was in use before is in use again), the test ends as `returned`, staff are told.
- `most` limits: the act is refused and counted. It is treated like a touch when the new version has at least 3 refusals and three times the old one's rate, and a split this uneven would happen by chance at most once in 1,000 (binomial).
- A winner that **staff** put into use is watched in the same way, but a worse figure only warns; a touch still brings the old version back.
- After a return the same content is not started again by the AI, and the AI starts nothing on that subject for 30 days.
- How well a worse winner is found with 90/10 (1,000 runs, 10,000 units): 20 % → 10 % always, after 1,740 units in the
  median; 20 % → 15 % in 70 %; 5 % → 2.5 % in 57 %; equal ones sent back in 0 to 0.2 %, amounts in 0 to 0.1 %.
- **What the 14 days cannot do.** They look at units drawn since the winner came into use. Revenue of a signup is known after 60 days, so for
  plans, prices and offers this time protects against faults and touched limits, not against lower revenue. The test before is the protection for
  that figure, and staff decide there by default.

### 5.7 What always holds

Proven by generated histories (KTB 6 pure, KTB 7 with the database and killed processes):

1. No act of a version passes a limit.
2. A dropped, returned or unchecked version is never given out.
3. A unit gets one version while a test runs; only a drop, a return or a switch changes it, and only to a version in use.
4. Nobody but a staff member applies a winner in the mode *show staff first*, or while the limits are not complete: not the AI, not a kind that watches itself.
5. A test never writes a limit, a mode, a goal or a version after its start.
6. Two processes that move the same test: one wins, the other changes nothing.
7. Signup and every version in use go on working with an empty list, an incomplete one, a new currency, a silent watcher and a return that is not finished.
8. After an undo, what is in use is what was in use before, or the undo is refused because somebody changed it since.

## 6. Data

TAB1 4300 to 4309, TAB2 4310 to 4319, TAB3 4320 to 4329, TAB4 4330 to 4339, TAB5 4340 to 4349, TAB6 4350 to
4359. TAB7 has none. All tables are new: no online step, and no existing data is touched. Times are `timestamptz`.

| Table | Track | Columns | Rules |
| --- | --- | --- | --- |
| `platform.experiments` | 4300 | `id` pk, `key` unique or null, `kind`, `subject`, `name`, `delivery`, `watched_by`, `state`, `versions jsonb`, `stages jsonb`, `goals jsonb`, `forecast jsonb`, `min_days`, `max_days`, `limits_rev`, `waived text[]`, `waived_by`, `waived_rev`, `winner`, `outcome`, `outcome_code`, `origin` (`ai`, `staff`, `kind`), `staff_id`, `started_at`, `intake_until`, `watch_from`, `watched_until`, `ended_at`, `rev`, `created_at`, `updated_at` | Unique `(kind, subject)` where `state in ('running','waits','watching')`. A trigger refuses a change of `kind`, `subject`, `goals` and of a version's `ref` and `content` once `started_at` is set |
| `platform.experiment_units` | 4300 | pk `(test_id, unit)`, `version`, `stage`, `share` (of 10,000), `counted`, `user_id` (of a visitor: the first person that took the row over), `seen_at`, `goals_done`, `due_at` | Index `(test_id, due_at)` where `due_at is not null`; `(user_id)` where not null. Deleted 30 days after the test ended |
| `platform.experiment_events` | 4300 | `id` pk, `test_id`, `event`, `detail jsonb` (codes and numbers), `origin`, `staff_id`, `at` | Insert only. Kept |
| `platform.experiment_switches` | 4300 | `scope` pk (`all`, `kind:<kind>`, `tenant:<id>`), `tenant_id`, `off`, `reason`, `set_by`, `at` | names a tenant |
| `platform.experiment_index` | 4300 | pk `(tenant_id, test_id)`, `kind`, `state`, `outcome`, `rev`, `updated_at` | One row per tenant test, so that staff find it. **No figure, name or content.** Names a tenant |
| `tenant.experiments`, `tenant.experiment_units`, `tenant.experiment_events` | 4301 | as above with `tenant_id` first; units without `user_id` | `tenant_fn.protect`; `keep` |
| `platform.experiment_totals`; `tenant.experiment_totals` | 4310; 4311 | pk `(test_id, goal, stage, version, source)` (the second total of an amount is the goal `<goal>:uncut`), `n`, `sum numeric`, `squares numeric`, `hits`, `seq`, `updated_at` | Own units: added in the transaction that marks the unit measured. Handed in: **set**, a lower `seq` never overwrites. Kept |
| `platform.revenue_entries` | 4312 | pk `(source, source_id, line)`, `tenant_id`, `user_id` and `signed_up_at` (copied from the signup), `amount_minor` (signed, without tax), `currency`, `paid_at`, `period_from`, `period_to` | Never changed, but the deletion of a tenant (which deletes its signup too) sets `tenant_id` null and keeps the row, and `user_id` is set null 400 days after `paid_at`. Names a tenant |
| `platform.deleted_signups` | 4314 | `signed_up_at` pk, `people` | When the people of deleted signups signed up, for the baseline of a revenue goal; no id, name or address, but not anonymous in the strict sense: whoever has staff rights on the database can join a row to the deletion's certificate and audit row by the transaction number the database keeps beside each row. Rows older than 180 days are cleared, except the newest of them, which stays. No right for `erp_client` |
| `platform.experiment_kinds` | 4320 | `kind` pk (a kind, or `family:<family>`), `mode`, `limits jsonb`, `limits_rev`, `confirmed_at`, `confirmed_by`, `rev`, `updated_at` | No right for `erp_client` |
| `platform.experiment_limit_history` | 4320 | pk `(kind, limits_rev)`, `limits jsonb`, `by`, `reason`, `at` | Insert only |
| `platform.experiment_applies`; `tenant.experiment_applies` | 4320; 4322 | `id`, `test_id`, `kind`, `subject`, `version`, `before jsonb`, `after jsonb`, `by` (`ai`, `staff`, `watch`), `staff_id`, `reason`, `at`, `undone_at`, `undone_by`, `undo_code` | |
| `platform.experiment_touches` | 4320 | pk `(kind, test_id, version, code, day)`, `tenant_id` (null for a platform test), `count`, `last_at` | Names a tenant; deleted with it |
| `platform.experiments`, `tenant.experiments` + `return_wanted text` | 4320, 4322 | code of the touch | additive columns |
| `platform.experiment_proposals` | 4330 | `id`, `kind`, `subject`, `sha256`, `state` (`written`, `refused`, `too_few`, `waits` for a confirmation, `started`, `declined`), `versions jsonb`, `reason`, `codes text[]`, `forecast jsonb`, `test_id`, `model`, `cost_micro_usd`, `at` | Unique `(kind, subject, sha256)` |
| `platform.experiment_ai_use` | 4330 | pk `(month, kind)`, `calls`, `input_tokens`, `output_tokens`, `cost_micro_usd` | |
| `platform.experiment_ai_settings` | 4330 | `id` pk (`one`), `on`, `month_most_micro_usd`, `rev` | |
| `platform.text_versions`; `platform.texts_in_use` | 4350 | `id`, `group_key`, `texts jsonb` (key → language → text), `sha256`, `origin`, `at`; `group_key` pk, `version_id`, `rev` | A version is never edited |

TAB5's columns depend on what TOF2 made; its spec lists them (4340).
Tables that name a tenant go into `RESTORE_OUTSIDE` (`keep`) and into the deletion of a tenant.

## 7. Contracts

### 7.1 `@erp/experiments` (`packages/experiments`, TAB1): pure, no dependency, runs in a browser too

```ts
export type Json = null | boolean | number | string | readonly Json[] | { readonly [k: string]: Json };
export type Scope = 'platform' | 'tenant';
export type VersionKey = 'a' | 'b' | 'c' | 'd';

export interface TestVersion {
  key: VersionKey;
  /** The kind's own id of this version, at most 200 characters: a price id, '12', an ad's id. */
  ref: string;
  /** What the kind needs beside the id, at most 16 KB; never a secret or a person's data. */
  content: Json;
  droppedAt: string | null;
  dropCode: string | null;
}
export interface Stage {
  no: number;                                               // 1, 2, 3 …
  from: string;                                             // ISO, UTC
  /** Parts of 10,000 for every version; together 10,000. */
  shares: Readonly<Partial<Record<VersionKey, number>>>;
}
export interface Goal {
  key: string;                                              // 'revenue_60d'
  /** share: 0 or 1 per unit. amount: minor units. rate: tries and hits, delivery 'outside' only. */
  measure: 'share' | 'amount' | 'rate';
  better: 'more' | 'less';
  /** Exactly one goal of a test is 'winner'. 'guard' can only stop. 'shown' is only shown. */
  role: 'winner' | 'guard' | 'shown';
  /** Hours after a unit was drawn at which its result is read. */
  afterHours: number;
  baseline: number;
  capMinor: number | null;
  /** Measure 'amount' only: the second total, cut at the 99th percentile of the payers, and its baseline. */
  uncutCapMinor: number | null; uncutBaseline: number | null;
  currency: string | null;
  tolerance: number;                                        // 0.1
}
export type TestState = 'draft' | 'running' | 'waits' | 'watching' | 'ended';
export type Outcome =
  | 'applied' | 'returned' | 'no_better' | 'no_difference' | 'undecided'
  | 'broken' | 'declined' | 'stopped';
export interface TestInput {
  kind: string; subject: string; name: string;
  /** The caller's own key: creating twice with one key gives the first test. */
  key?: string;
  versions: readonly { ref: string; content: Json }[];      // 2 to 4; the first is the one in use
  shares: Readonly<Partial<Record<VersionKey, number>>>;
  goals: readonly Goal[];                                   // 1 to 4
  minDays: number; maxDays: number;
}
export interface OpenTest {
  id: string; scope: Scope; kind: string; subject: string; state: 'running' | 'waits' | 'watching';
  delivery: 'drawn' | 'outside'; watchedBy: 'engine' | 'kind';
  versions: readonly TestVersion[]; stages: readonly Stage[];
  winner: VersionKey | null; intakeUntil: string; watchedUntil: string | null;
  limitsRev: number | null; returnWanted: string | null; rev: number;
  /** Limit codes without a value when it started; for a price or an offer confirmed by a staff member. */
  waived: readonly string[];
}
export interface Draw { version: VersionKey; stage: number; share: number }

export function checkTest(input: unknown): { path: string; code: string }[];
/** Computed, no read and no write. Same test, unit and stage: always the same answer. Without
 *  `stage` the newest one. A caller that kept a unit's stage passes it, and the unit keeps its version. */
export function drawArm(test: Pick<OpenTest, 'id' | 'stages'>, unit: string, stage?: number): Draw;
export function nextState(from: TestState, event: TestEvent): TestState | null;
```

`TestEvent` (the moves of section 4) and `DueUnit` (`{ unit, seenAt, userId, version }`, used in 7.3) are written by TAB1.

The draw: FNV-1a (32 bit) over `<test id>:<stage>:<unit>`, then the finaliser of MurmurHash3, modulo 10,000; the versions
take their parts in the order `a` to `d`. In a check of 2,000 tests with 20,000 units, 2 (random ids) and
1 (numbered ids) failed a chi-square at 0.001, where 2 are expected; two tests, and two stages of one test, were independent in all of 200.

### 7.2 `@erp/experiment-rules` (`packages/experiment-rules`, TAB7): pure, uses only `@erp/ads-signals`

```ts
export interface Total { n: number; sum: number; squares: number; hits: number }
export interface StageTotals { shares: Partial<Record<Key, number>>; totals: Partial<Record<Key, Total>> }
export type Key = 'a' | 'b' | 'c' | 'd';
export interface GoalRules {
  measure: 'share' | 'amount' | 'rate'; better: 'more' | 'less'; baseline: number; tolerance: number;
  uncutBaseline: number | null;                             // 'amount' only
}
export interface Lead {
  units: number; lead: number; low: number; high: number; enough: boolean;
  /** 'amount' only: the lead of the second total. Null without one: then no winner is named. */
  uncutLead: number | null;
}
/** 5.2: how far challenger `key` is ahead of `a`, in the goal's own unit (divided by the mean of w); positive is better, whatever `better` says. */
export function leadOf(stages: readonly StageTotals[], goal: GoalRules, key: Key, error: number, uncut?: readonly StageTotals[]): Lead;

export interface VerdictInput {
  goal: GoalRules; guards: readonly { goal: GoalRules; stages: readonly StageTotals[] }[];
  stages: readonly StageTotals[]; challengers: readonly Key[];
  /** The second total of a winner goal of measure 'amount'. */
  uncut?: readonly StageTotals[];
  /** Counts of a stage at the moments its units reached 200, 400, 800 … */
  drawnCounts: readonly { shares: Partial<Record<Key, number>>; counts: Partial<Record<Key, number>> }[];
  days: number; minDays: number; complete: boolean;         // complete: no result is still to come
}
export interface Verdict {
  state: 'too_early' | 'winner' | 'no_better' | 'no_difference' | 'undecided' | 'broken';
  winner: Key | null;
  /** Challengers shown worse, by the winner goal or a guard goal: to be dropped now. */
  drop: readonly { key: Key; goal: number }[];
  leads: Partial<Record<Key, Lead>>;
  /** The winner's two leads differ by more than the tolerance: `nextMove` then never answers `apply`. */
  leadsDiffer: boolean;
}
export function verdictOf(input: VerdictInput): Verdict;
/** 5.3, `compareRates`. */
export function verdictOfRates(a: Total, b: Total, days: number, maxDays: number): Verdict;
/** One stage, asked only when its units reach 200, 400, 800 … */
export function splitIsBroken(shares: Partial<Record<Key, number>>, counts: Partial<Record<Key, number>>): boolean;
export function forecast(input: {
  goal: GoalRules; spread: number; share: number; unitsPerDay: number; afterHours: number;
}): { daysFor20: number | null; daysFor50: number | null };

export type FactValue = string | number | boolean | readonly string[];
export type Facts = Readonly<Record<string, FactValue>>;
export interface LimitSpec {
  code: string; kind: 'never' | 'most'; act: string; fact: string;
  op: 'is' | 'in' | 'none_of' | 'all_of' | 'below' | 'at_least' | 'at_most';
  value: { fixed: FactValue } | { staff: true; type: 'number' | 'switch' | 'list'; min?: number; max?: number; per?: 'currency'; suggested?: FactValue };
}
export interface StaffLimits { rev: number; values: Readonly<Record<string, FactValue>>; complete: boolean }
export type LimitAnswer =
  | { ok: true }
  | { ok: false; code: string; kind: 'never' | 'most' | 'fact_missing' | 'limit_missing' };
/** `missing`: what a staff limit without a value does. 'skip' for a version in use and a stored price, a list of waived
 *  codes for a challenger. A fact that is missing always refuses. */
export function checkFacts(specs: readonly LimitSpec[], limits: StaffLimits, act: string, facts: Facts, missing: 'skip' | { waived: readonly string[] }): LimitAnswer;
export function missingCodes(specs: readonly LimitSpec[], values: StaffLimits['values'], currencies: readonly string[]): string[];
export function limitsComplete(specs: readonly LimitSpec[], values: StaffLimits['values'], currencies: readonly string[], confirmed: boolean): boolean;

export interface GuardInput {
  open: null | {
    state: 'running' | 'waits' | 'watching'; winner: Key | null; returnWanted: boolean;
    dropped: readonly Key[]; watchedUntil: string; limitsRev: number;
  };
  now: string; readAt: string;                              // when test, switch and limits were read
  off: boolean; takesPart: boolean; limitsRev: number;
  /** Called only when 5.1 reaches a draw; null: intake is over and the unit has no row. */
  draw: () => Key | null;
  /** Asked at most twice. For a version in use without staff values, for a challenger with its waived codes. */
  check: (key: Key) => LimitAnswer;
}
export interface GuardAnswer {
  give: Key | 'none';
  /** The version the unit belongs to in the figures: the drawn one, also when `a` was given for a refusal. Null: not counted. */
  counts: Key | null;
  why: 'no_test' | 'off' | 'returning' | 'not_taking_part' | 'paused' | 'dropped' | 'refused' | 'drawn' | 'none_allowed';
  touch: { key: Key; code: string } | null;
}
export function chooseVersion(input: GuardInput): GuardAnswer;
/** 5.6. What the tick does with an open test. */
export function nextMove(input: MoveInput):
  | { do: 'stay' } | { do: 'drop'; key: Key; code: string } | { do: 'wait_for_staff'; winner: Key }
  | { do: 'apply'; winner: Key } | { do: 'return'; code: string } | { do: 'warn'; code: string }
  | { do: 'end'; as: 'applied' | 'no_better' | 'no_difference' | 'undecided' | 'broken' | 'declined' };
```

`MoveInput` holds the state, the verdict, the mode, `limitsComplete`, who applied, the times and the return code; TAB7 writes it.
`leadOf` and `harm` of `@erp/automations` (TSI0) are the same formula with the sign turned. They stay two functions, because
neither track waits for the other; a test in the later one compares them.

### 7.3 Server, `@erp/server/experiments` (`packages/server/src/experiments/`)

```ts
export type Family = 'plan' | 'price' | 'offer' | 'text' | 'site' | 'automation';
export interface TestKind {
  /** `price`, `ads.text`, `site.page`, `automation:inbox.reply`; at most 80 characters. */
  key: string;
  family: Family; scope: Scope; delivery: 'drawn' | 'outside';
  /** 'kind': the kind moves its tests itself (part 44); the engine only stores, sums and answers. */
  watchedBy: 'engine' | 'kind';
  /** Uses the mode of another kind: `ads.text` follows `automation:advertising.text`. */
  follows?: string;
  /** price, offer: with limits missing, a staff member confirms the amounts at the start (5.5). */
  confirmsMissing: boolean;
  acts: readonly string[]; limits: readonly LimitSpec[];
  goals(subject: string): readonly Goal[];                  // the KPIs, set beforehand
  minDays: number; maxDays: number;
  /** What is in use now. */
  current(read: Reader, subject: string): Promise<{ ref: string; content: Json } | null>;
  /** The facts of an act. `input` is what the caller knows (seats, discount). */
  facts(read: Reader, version: { ref: string; content: Json }, act: string, input: Json): Promise<Facts>;
  /** Results of units whose time has come; one value per unit, null: not known yet, asked again. */
  measure?(read: Reader, goal: Goal, units: readonly DueUnit[]): Promise<ReadonlyMap<string, number | null>>;
  /** TAB4. Absent: the engine's AI proposes nothing for this kind. */
  propose?: Proposer;
}
export type Reader = { scope: 'platform'; platform: PlatformApi } | { scope: 'tenant'; tenantId: string; db: TenantDb };
export function defineTestKind(kind: TestKind): TestKind;   // throws on a bad definition or a second one

/** Open platform tests, at most 10 s old in this process. `fresh` reads now. */
export function openTests(opts?: { fresh?: boolean }): Promise<readonly OpenTest[]>;
export function openTest(id: string, opts?: { fresh?: boolean }): Promise<OpenTest | null>;

export interface Arm {
  testId: string | null; version: VersionKey | 'none'; ref: string | null; content: Json;
  /** GuardAnswer.counts: the version to note for the unit, not always the one given. */
  counts: VersionKey | null; why: GuardAnswer['why'];
}
/** TAB3. The one way to ask which version acts, for platform things. Checks the limits, keeps the unit's row. */
export function armFor(input: {
  kind: string; subject: string; unit: string | null; act: string; facts?: Json;
  tenantId?: string; userId?: string;
  /** An older unit of the same person (the visitor of a site): its row is taken over. */
  before?: string;
  /** True for every act with money: limits, switches and test are read now. */
  fresh?: boolean;
}): Promise<Arm>;
/** The same for a tenant's own things. Reads the tenant's open tests (10 s); writes nothing. */
export function tenantArmFor(db: TenantDb, input: {
  tenantId: string; kind: string; subject: string; unit: string | null; act: string; facts?: Json; stage?: number;
}): Promise<Arm & { stage: number | null; share: number | null }>;
/** For a page made or kept near the visitor: what the guard allows now. The page draws with `drawArm` among `shares`; a version not
 *  in `allowed` becomes `a`. After `validUntil` (10 s from now) only `a` may be given, uncounted. */
export function tenantArmsFor(db: TenantDb, input: { tenantId: string; kind: string; subject: string }): Promise<{
  testId: string | null; allowed: readonly { version: VersionKey; ref: string; content: Json }[];
  stages: readonly Stage[]; current: VersionKey; validUntil: string;
}>;
/** Inside the caller's own commitChange, at most 500 rows, a repeated row changes nothing. */
export function noteTenantUnits(tx: TenantWriteTx, testId: string, rows: readonly {
  unit: string; version: VersionKey; stage: number; seenAt: string;
}[]): Promise<{ added: number }>;

/** Tenant tests. Each is one commitChange (audit row and outbox entry). */
export function createTenantTest(db: TenantDb, actor: Actor, input: TestInput): Promise<{ testId: string }>;
export function startTenantTest(db: TenantDb, actor: Actor, testId: string): Promise<void>;
export function stopTenantTest(db: TenantDb, actor: Actor, testId: string, why: { outcome: Outcome; code: string }): Promise<void>;
export function putTenantTotals(db: TenantDb, actor: Actor, input: PutTotals): Promise<void>;         // TAB2
/** Reads figures, watches, decides, applies. The hourly job calls it; a kind may call it too. */
export function tickTenantTest(db: TenantDb, actor: Actor, testId: string, now: Date): Promise<TestReport>;   // TAB2, TAB3
export function registerTenantApply(kind: string, fns: ApplyFns<TenantWriteTx>): void;                // TAB3

/** For a goal of measure 'amount' the source sends a second row for each, `goal: '<goal>:uncut'`, cut at `uncutCapMinor`. */
export interface PutTotals {
  testId: string;
  /** Who counted: a tenant's id, an account's id, or 'all'. At most 60 characters. */
  source: string; seq: number;
  /** All rows of this source, each time: they are set, not added. */
  rows: readonly { goal: string; stage: number; version: VersionKey; n: number; sum: number; squares: number; hits: number }[];
}
/** TAB3. Mode and limits of a kind, at most 10 s old. */
export function policyOf(kind: string, opts?: { fresh?: boolean }): Promise<{
  mode: 'staff_first' | 'ai_applies'; limits: StaffLimits; off: boolean;
}>;
export interface ApplyFns<Tx> {
  /** Puts the version into use and says what was there before. Same transaction as the record. */
  apply(tx: Tx, input: { subject: string; version: TestVersion; testId: string | null }): Promise<{ before: Json; after: Json }>;
  /** Puts `before` back, or answers `changed_since` when `after` is no longer in use. */
  undo(tx: Tx, input: { subject: string; before: Json; after: Json }): Promise<'done' | 'changed_since'>;
  /** The test ended as `applied`: what was kept usable for `a` may be closed now. Repeating it changes nothing. */
  finish?(tx: Tx, input: { subject: string; before: Json; after: Json }): Promise<void>;
}
```

`Proposer` (declared by TAB1, called by TAB4): `{ about: string; subjects(): Promise<string[]>; facts(subject): Promise<Json>; shape: ZodType; prepare(content: Json): Promise<{ ref: string; content: Json }> }`.
With `tenantId`, `armFor` gives a company without the feature `experiments.core` the version in use, not counted. A tenant's own test in a tenant without the feature counts as switched off and is closed by the tick (7.6). (Kinds of the family `automation` have their own keys.)
A unit is at most 120 characters. `unit: null` (a visitor who gave no consent) gets the version in use and is not counted.

**What was read more than 10 seconds ago never gives a challenger.** When a read fails, `openTests`, `openTest` and `policyOf` answer the old value with its `readAt`, and the guard gives `a`. With `fresh` a failed
read throws; `armFor` then answers `none`, and the caller does nothing (signup refuses, a mail uses the built-in words).

**The mode while the limits are not complete is `staff_first`**, whatever staff set; `policyOf` answers that.

### 7.4 Staff side, `packages/server-admin/src/experiments/`

```ts
export function createPlatformTest(tx: SqlRunner, input: TestInput, by: By): Promise<{ testId: string }>;
/** `confirm`: exactly the codes and the `rev` that `limits_missing` named; only from a staff member. Another `rev`: `changed_since`. */
export function startPlatformTest(tx: SqlRunner, testId: string, by: By, confirm?: { codes: readonly string[]; rev: number }): Promise<void>;
/** Begins a new stage after `checkTest`, and after the share limit for the origins `ai` and `staff` on a test of the AI. */
export function setPlatformShares(tx: SqlRunner, testId: string, shares: Stage['shares'], by: By): Promise<{ stage: number }>;
export function stopPlatformTest(tx: SqlRunner, testId: string, why: { outcome: Outcome; code: string }, by: By): Promise<void>;
export function putPlatformTotals(tx: SqlRunner, input: PutTotals): Promise<void>;                     // TAB2
export function reportOf(testId: string): Promise<TestReport>;                                         // TAB2
export function registerPlatformApply(kind: string, fns: ApplyFns<SqlRunner>): void;                   // TAB3
/** Applies in the caller's transaction and writes the record. Every origin but `staff` only while `policyOf`, read in this
 *  transaction, says `ai_applies`. Without a test: staff only. */
export function applyVersion(tx: SqlRunner, input: {
  kind: string; subject: string; testId: string | null; version: VersionKey | TestVersion; reason: string;
}, by: By): Promise<{ applyId: string }>;                                                              // TAB3
export function undoApply(tx: SqlRunner, applyId: string, reason: string, by: By): Promise<'done' | 'changed_since'>; // TAB3
export type By = { origin: 'ai' | 'kind' | 'watch' } | { origin: 'staff'; staffId: string };
export interface TestReport {
  state: TestState; outcome: Outcome | null; verdict: Verdict['state']; winner: VersionKey | null;
  /** Both leads: `lead` and, for amounts, `uncutLead`. */
  leads: Verdict['leads']; leadsDiffer: boolean; settledUntil: string | null; days: number; units: Partial<Record<VersionKey, number>>;
  waitingFor: 'units' | 'days' | 'results' | 'staff' | null;
}
```

Every write is in `platform.experiment_events`; one of a staff member also in `platform.staff_audit`, one of the AI or the watch
there with no staff id and `source: 'auto'`, as `AUTO_AUDIT` (`credits/audit.ts`) does. The procedure `experiments.stop` always ends a test as `stopped`; the other outcomes come from the engine, or from a kind that watches itself, and `applied` only where a row of
`experiment_applies` exists.

**Staff who read a tenant's test** (`list`, `get`, `events`, `report` with a `tenantId`) are recorded, as section 9 of the requirements asks (B5): one row in the tenant's audit log (`experiments.staff_read`), one in `platform.staff_audit`, and the notification
`staff.read_tests` to the tenant's admins, each at most once per staff member, tenant and day. `tenant.staff_access` is not used: its rows are sign-ins as one of the tenant's users. `support` therefore reads tests of tenants only with that record. The list over
all tenants reads `platform.experiment_index`, which has codes only.

Router `experiments` of the admin contract. New permissions: `experiments.read` (also `support`), `experiments.manage`,
`experiments.limits`.

| Procedures | Permission | Track |
| --- | --- | --- |
| `list` (`{ scope?, tenantId?, kind?, state?, cursor }`), `get`, `events` | read | TAB1 |
| `create`, `start`, `setShares`, `stop`; `switch { scope, off, reason }` | manage | TAB1 |
| `report` (figures per version and goal), `forecast` | read | TAB2 |
| `kinds.list`, `limits.get`, `limits.history`, `applies.list` | read | TAB3 |
| `kinds.setMode { kind or family, mode, expectedRev }`; `decide { testId, use: VersionKey \| 'keep', reason }`, `undo` | manage | TAB3 |
| `limits.save { kind, values, expectedRev, reason }` | **limits** | TAB3 |
| `proposals.list`, `ai.get`, `results`; `proposals.decide`, `ai.set` | read; manage | TAB4 |
| `texts.groups` | read | TAB6 |

For a tenant's test the procedures take `tenantId`, open `getTenantDb(tenantId)` with the staff actor and leave the tenant's audit
row too, as `tenant-config.ts` does. Setting the mode of a family removes the rows of its single kinds, so that "all" means all.

### 7.5 Definer functions in `platform_api`, for the client role

`experiments_open()`; `experiment_unit_note(p_test, p_unit, p_before, p_version, p_stage, p_share, p_user)`, answers the stored row,
which wins over the drawn one; `experiment_index_put(p_tenant, p_test, p_kind, p_state, p_outcome, p_rev)`;
`experiment_off(p_kind, p_tenant)` (TAB1). `revenue_put(p_rows)` (TAB2). `experiment_policy(p_kind)`; `experiment_touch(p_kind, p_test,
p_version, p_code, p_tenant)`, which counts, and for a `never` limit sets the drop or `return_wanted` in the same transaction (TAB3). `texts_in_use()` (TAB6). None takes a table
or column name, none returns a row of another tenant, and none writes a limit, mode, goal or content.

### 7.6 Jobs

| Job | Where | When | Does |
| --- | --- | --- | --- |
| Fleet part `experiments` | `packages/server-admin/src/experiments/tick.ts` | 30 s | Made by TAB1 with an empty list of steps, filled by TAB2 and TAB3. In this order: returns wanted; close open tests of tenants that lost `experiments.core` (from `experiment_index`, every 5 min: an apply still in `watching` is undone, the test ends as `stopped`); watch and confirm (`watched_until` = now + 60 min, last, only when all before worked); due units, 500 a slice; verdict per test every 5 min; delete old units |
| `experiments.tenant-tick`, queue `automation`, feature `experiments.core` | `packages/server/src/experiments/tenant-tick.ts` | hourly, per tenant with the feature | Made by TAB1 in the same way, with its isolation case. The same for the tenant's tests, `watched_until` + 3 h; ends after one query when there is none |
| Fleet part `experiment-proposals` | `packages/server-admin/src/experiments/propose/` | daily slot | TAB4 |

Feature key `experiments.core` (off): "Things of this workspace may be tested, and it takes part in tests of the platform's texts".

## 8. Scale, reliability, measurements

`autobuild/COORDINATION.md` section 15 asks four questions.

**At 5,000 tenants.** Asking for a version costs a computation when nothing is open, and one insert or read by primary key when a unit is
drawn. Platform tests are at most a few hundred rows, held 10 seconds. A tenant's tests are read inside that tenant. The
hourly job runs only for tenants with the feature: at most 84 a minute. Units are about 100 bytes; 1 million new ones a day, kept 90
days and 30 more, are 120 million rows, read only by `(test_id, unit)` and `(test_id, due_at)`. (KTB 4)

**Killed half-way, or run twice.** A unit's row is unique; the stored one wins. A result is added to the totals in the transaction that marks
the unit measured, so it counts once. Handed-in totals are set. Moves are compare-and-set on `rev`. Applying and its record are one
transaction. (KTB 2, KTB 7)

**The app's normal pages.** No start of the app and no procedure of a page asks the engine, with one exception: the billing page of the person who pays. It is asked at signup, by a site, by a job, by a mail. A check keeps the list of files that may import
`@erp/server/experiments`. (KTB 3)

**Off, without a deployment.** `experiments.switch` for all, one kind or one tenant; the feature key for a tenant's own tests. At most 10
seconds; at once for acts with money. (KTB 9)

| KPI | Measures | Target | Track | Command |
| --- | --- | --- | --- | --- |
| KTB 1 | Units whose version changed over 3 stages; tests whose split fails a chi-square at 0.001 | 0 of 1,000,000; ≤ 5 of 1,000 | TAB1 | `node tools/kpi/experiments.mjs --only KTB1 --gate` |
| KTB 2 | Units lost, doubled or with two versions, with killed processes and two at once | 0 in 1,000 histories | TAB1 | `… --only KTB2 --gate` |
| KTB 3 | p95 of `records.list` and the home page with 200 open tests, against none; queries added; files outside the list that import the engine | ≤ 1.05 ×; 0; 0 | TAB1, again TAB3 | `… --only KTB3 --gate` |
| KTB 4 | 5,000 tenants, 10,000 tenant tests, 200 platform tests, 10 million units: asking for a version; platform tick; tenant tick | p95 ≤ 10 ms; ≤ 2 s; p95 ≤ 1 s | TAB1 (asking), TAB2 | `… --only KTB4 --gate` |
| KTB 5 | Equal versions: a wrong winner, and wrongly worse, each. Half again as good: found. A sound split called broken. The lead shown against the true one at 50/50, 80/20, 95/5 | each ≤ 3.5 % of 3,000 per row; ≥ 95 % of 1,000; ≤ 0.5 % of 3,000; within 2 % of it. A version whose largest tenth pays 40 % less while 10 % more pay: named winner ≤ 14.0, 6.3 and 4.2 % at sigma 1, 1.5 and 2, as measured, and sent past staff ≤ 6.9, 0.8 and 0.6 %, each with 2 points for chance | TAB7 | `node tools/kpi/experiment-rules.mjs --only KTB5 --gate` |
| KTB 6 | The eight rules of 5.7, pure | 0 broken in 100,000 histories; 15 of 15 planted faults found | TAB7 | `… --only KTB6 --gate` |
| KTB 7 | The same with database, two ticks, killed processes | 0 in 1,000 histories | TAB3 | `node tools/kpi/experiments.mjs --only KTB7 --gate` |
| KTB 8 | From a touch to the old version, for all; from the figures; in use after an undo | ≤ 1 s with `fresh`, ≤ 10 s for the others; ≤ 5 min; 100 % as before | TAB3 | `… --only KTB8 --gate` |
| KTB 9 | Challengers given out after a switch, for one tenant and for all, by the server and by a page kept near the visitor; with the database out of reach for 60 s | 0 of 1,000 later than 10 s; 0 at all with `fresh` | TAB3 | `… --only KTB9 --gate` |
| KTB 10 | Revenue stored against generated invoices, refunds, repeated and missing events | equal to the minor unit in 1,000 histories | TAB2 | `… --only KTB10 --gate` |
| KTB 11 | 200 generated AI answers, 100 of them breaking a limit: started although forbidden | 0 | TAB4 | `… --only KTB11 --gate` |
| KTB 12 | 10,000 generated companies from signup through seats and plan changes: charged another price than shown (signup, plans page, Checkout), below a floor of that moment, a paying company whose price changed, a signup that could not go on | 0 | TAB5 | `… --only KTB12 --gate` |
| KTB 13 | Mails with a tested text: a placeholder lost, a changed link, another key changed | 0 of 1,000 | TAB6 | `… --only KTB13 --gate` |
| K1, K2 | Isolation, permissions | pass | each | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## 9. Isolation, permissions, and what is reviewed on Fable

**Changes.** Eight definer functions, five tenant tables, one tenant job, three staff permissions. No change to sign-in.

**Attack cases for K1.** `experiment_index_put` and `experiment_off` with another tenant's id from a tenant's job; a tenant's test read, moved and handed totals with
another tenant's `testId`; `experiments.tenant-tick` with events naming B and C; marks planted in A's versions and units that turn up in a platform
table, a report of B or a request to the model. **Staff matrix:** `support` reads, and does not start, decide or write limits; a role with `manage` and
without `limits` cannot save limits.

**Fable, high, before the merge** (`COORDINATION.md` section 13; above 70 % of the week's Fable usage the review runs on Opus and a line goes to
`autobuild/FABLE_OWED.md`):

| Review | Track, step | Why |
| --- | --- | --- |
| The definer functions, the tenant tables, the tenant job and the permissions of TAB1 | TAB1S11 | point 1 |
| `revenue_put`, the tenant's totals, what the ticks do in a tenant | TAB2S09 | point 1 |
| A tenant's versions and results given to the model; proposals inside a tenant | TAB4S05 (with S03) | point 1 |
| `texts_in_use` | TAB6S02 | point 1 |
| The guard and the verdict as arithmetic, with their proof | TAB7S07 | point 3 |
| The guard on the server: limits, `armFor`, touches | TAB3S07 | point 3 |
| Applying, watching, returning, and the track as a whole | TAB3S11 | point 3 |
| Prices, plans and offers applied by a test, seats and plan changes | TAB5S11 | point 2 |

Eight reviews. Every other review: Opus, high, by an agent that did not see the work.

**Frozen clauses.** `packages/db/test/contract/platform-api.test.ts` (the list of functions grows, TAB1 to TAB3) and
`docs/contracts/tenancy.md` where it lists them. Each with a record line. `client-role.extras.json` grows and is not frozen.

## 10. Interfaces for other parts

### 10.1 Part 44 (`docs/design/part-44.md` 8.1 on branch `claude/design-part-44`): its points P1 to P9

| # | Asked | Answer |
| --- | --- | --- |
| P1 | A test about `automation:<key>`, unit a short text or a tenant | `defineTestKind({ key: 'automation:' + def.key, family: 'automation', scope: 'platform', delivery: 'drawn', watchedBy: 'kind', confirmsMissing: false, … })`. The unit is any text up to 120 characters |
| P2 | Computed, no write, the same again | `drawArm(await openTest(testId), unit, stage?)`: `a` is the old version, `b` the new |
| P3 | The share grows, a unit keeps its version, the row keeps the share | `setPlatformShares` begins a stage. `a` keeps at least 10 %; `test_share_most` and `tests_at_once_most` do not apply with `watchedBy: 'kind'`, the stages of automations are part 44's own rule. TSI3 keeps `stage` and `share` in `tenant.automation_units` and passes the stored `stage` |
| P4 | Stopped at once by a program | `stopPlatformTest(tx, testId, { outcome: 'returned', code }, { origin: 'kind' })`; processes see it within 10 s. The return itself is part 44's own row |
| P5 | Results as totals per stage and version | `putPlatformTotals`; `source` is the tenant's id or `all`; `hits` is the number of values that are not zero (for a share the same as `sum`) |
| P6 | One call: better, no difference, not enough yet; valid daily | `(await reportOf(testId)).verdict`: `winner`, `no_difference`, `no_better`, `too_early`, `undecided`, `broken`. An `amount` needs 100 values that are not zero in each version, so `hits` must be right. The leads are true sizes, not scaled ones. **For an `amount` a second total cut at the 99th percentile is needed** (`<goal>:uncut`, 7.3; `uncutCapMinor` and `uncutBaseline` in the goal); without it no winner is named |
| P7 | Staff limits by code, codes per kind, revision, complete | `policyOf(kind).limits` is `{ rev, values, complete }`, the `StaffLimits` of `@erp/automations`. TSI2 passes the limits with `value: { staff: true }` in `TestKind.limits`, with `type` |
| P8 | The mode; the first one while not complete | `policyOf(kind).mode`: `staff_first` or `ai_applies` |
| P9 | Applying calls a registered function, undo another | `registerPlatformApply(kind, { apply, undo })`; `applyVersion(tx, …)` runs in the caller's transaction, so stage 4 and the record are one. When `leadsDiffer`, `applyVersion` refuses every origin but `staff` (`leads_differ`), so stage 3 ends as `waits_for_staff`. With origin `kind` it refuses (`staff_first`) unless the mode is *the AI applies it* and the list is complete at that moment |

**Who does what.** With `watchedBy: 'kind'` the engine's tick only sums and answers: it does not confirm, drop, apply, return or end. The guard of
such a kind is `choose` and `mayAct` of `@erp/automations`, not `chooseVersion`. When `openTest` cannot read for 10 seconds TSI1 passes `arm: null`: the version in use, not counted. For P6 a test needs its baselines from TSI3 (`means`) at the start.
`drawArm`, `defineTestKind`, `openTest`, `createPlatformTest` … come with TAB1; P5 and P6 with TAB2; P7 to P9 with TAB3.

### 10.2 TAB5 and part 42 (TOF1, TOF2, TOF3)

TAB5 needs these of TOF2. Its first step finds the real names; a missing point goes to the chain session.

| # | Asked of TOF2 |
| --- | --- |
| O1 | Every price is a row with an id of its own: plan, currency, interval, amount per seat in minor units, Stripe price id. The amount of a row never changes |
| O2 | One price per plan, currency and interval is **in use**; one function sets it in a transaction it is given |
| O3 | A price can exist without being in use and without being shown (a test gives it out) |
| O4 | The signup stores plan **and price**; Checkout is made from the stored price, not from the plan key; the first Checkout of a company on a card-less trial (`createTenantCheckout`, `billing.plans`) uses the stored price too |
| O5 | A paying company keeps its price when another one comes into use (the owner's answer to C15) |
| O6 | One function makes a new price (row and Stripe) from a staff process, and doing it twice makes one |
| O7 | A change of seats keeps the price the subscription has. `billing.plans`, `billing.preview` and `billing.change` show and use, for the company's own plan, the subscribed price, or for a company on a trial the stored one; never the one in use now |
| O8 | A company whose plan is no longer public can still change its seats, and sees its plan |

Of TOF1: signup completes a trial without a card (without it half of an offer test could not finish). **TOF3 is not needed**: a version of an offer is the id of a
`trial_offers` row, and `trials.offers.save` exists.
Part 42 may rely on: `plans.save`, the price functions and `trials.offers.save` get one call added by TAB5, `assertNotBelowLimits`, so that a staff member cannot
put a price under a floor either; and a plan, price or offer in an open test cannot be retired, ended or edited (`CONFLICT`, `in_test`); editing one that a draft names raises the draft's `rev`. `billing.plans`, `billing.preview`, `billing.change` and `createTenantCheckout` ask TAB5's `priceForSale` for any plan that is not the company's own, so that a returned winner is not sold there. If TOF2 leaves O7 or O8 open, TAB5 builds them (step S08).

### 10.3 Advertising's text tests (TADX, part 41)

- Kind `ads.text`, staff codes of its own if TADX wants any (one confirmation of the list is needed in any case, 5.5): `family: 'automation'`, `follows: 'automation:advertising.text'`, `scope: 'tenant'`, `delivery: 'outside'`, `watchedBy: 'engine'`,
  `confirmsMissing: false`, one goal with `measure: 'rate'`. Subject: the ad group's id in `tenant.ads_objects`. Two versions; `ref` is the id of each ad there.
- After each day's figures: `putTenantTotals({ source: <account id>, seq: <day as YYYYMMDD>, rows })` with `n` = tries, `sum` = `hits` = hits, `squares` = 0, `stage` 1; then
  `tickTenantTest`. The verdict comes from `compareRates`.
- `registerTenantApply('ads.text', …)`: `apply` hands the pause of the losing ad to `proposeChanges`; `undo` resumes it. `guardChanges` still decides every change: a test
  never goes round the spending guard.
- **A21 holds**: the figures stay in the tenant; `platform.experiment_index` has codes only.
- `tenant.ads_tests` (migration 4170 of design 41) is not needed. TADX keeps the choice of what to test next, "what worked" and `earlier` of `ads.text`.
- TADX needs **TAB3** as well as TAB2 (mode, limits, apply).

### 10.4 Websites (TWS1, TWS3, TWS6, part 45)

- TWS6 registers `site.page` (texts or parts of one page) and `site` (one site against another): `family: 'site'`, `scope: 'tenant'`, `delivery: 'drawn'`, `watchedBy: 'engine'`. `ref` is
  the id of the saved version of the page or site. Goals from the tracked visits: a lead, a booking, a sale (`amount`).
- To show a page: `tenantArmFor(db, { …, unit: <visitor id> })`. Where a page is made or kept near the visitor, it takes `tenantArmsFor` (what the guard allows, for 10 seconds)
  and runs `drawArm` there among those; after `validUntil` it shows `a`. **Never the open tests themselves**: a kept page would go on showing a version that was taken back. The list is fetched apart from the page's own data. The visitor id comes from TWS3. **No consent: `unit: null`**, the version in use, not counted.
- TWS3 writes visits in batches with one `commitChange`; `noteTenantUnits(tx, …)` goes into that change. One call per visitor would write one audit row per visitor.
- A test with growing shares: TWS3 keeps `stage` beside the visitor id and passes it.
- The owner's own site shows plans and prices: it calls `armFor` (platform) with `unit: 'visitor:<id>'` and puts `visitorToken(id)` (TAB5) into the link to signup, so that the price seen is the price charged. The first person who signs up with a token takes that visitor's version over; another person with the same link is drawn anew.
- TWS6 needs **TAB3** as well as TAB2.

## 11. Screens

None is built. Lines for `autobuild/UI_DEFERRED.md`, written by the tracks: *Tests* (list, one test with its versions, figures and forecast; start, stop, use it, keep the old), *Limits and
modes* (per kind: mode, the list with suggested values, history), *Proposals of the AI* (list, on or off, monthly amount), *Off switch*, *Signup with plans and prices* (calls `signup.quote`).

## 12. Tracks

| Track | Name | Needs | Steps |
| --- | --- | --- | --- |
| TAB1 | The engine: a test, versions, shares, who got what; tables, staff procedures, the empty ticks | none | 13 |
| TAB7 | The arithmetic: naming a winner, hard limits, the guard, as a pure package with its proof | none | 8 |
| TAB2 | The figures: results of units, totals handed in, revenue, the verdict on a schedule | TAB1, TAB7 | 12 |
| TAB3 | Modes, the staff list of limits, the check before an act, applying, watching, returning | TAB1, TAB7 | 13 |
| TAB4 | The AI proposes and starts tests and reports the results | TAB2, TAB3 | 9 |
| TAB5 | Tested first: plans, prices and offers at signup, and what a company is charged after it | TAB2, TAB3, TOF1, TOF2 | 12 |
| TAB6 | Tested first: the platform's texts | TAB2, TAB3 | 8 |

75 steps; the first cut had 52. TAB7 is cut out because the guard has to be proven alone and can start today. TAB6 is cut out of TAB5 because texts need nothing of part 42. TAB1 makes the fleet part, the tenant job and their files with an empty list of steps; TAB2 and TAB3 each add one
file and one line to it, so they can be built side by side. Whichever of the two merges second runs KTB 7 and KTB 8 again with real figures.

**Shared files, added lines only:** `packages/config/src/features.ts`, `packages/db/src/{tenant-tables,platform-api,contract}.ts`, `packages/server/package.json` (one export), `packages/server/src/jobs/index.ts`,
`packages/server-admin/src/{fleet/tick,fleet/alert-rules,restore/outside,procedures/index,procedures/delete}.ts`, `packages/api-contract-admin/src/{contract,roles}.ts`, `.dependency-cruiser.cjs`,
`tools/checks/layout.mjs`, `tools/kpi/experiments.mjs`. TAB5 alone changes `packages/server/src/procedures/{signup,billing}.ts` and `billing/{checkout,change}.ts`, after TOF1 and TOF2. TAB2 alone changes `billing/events.ts`. TAB6 alone changes `emails/`.

## 13. Decisions

| # | Decision | Rejected, and why |
| --- | --- | --- |
| D1 | One engine for all kinds, the kinds registered in code | One per part: they would disagree about who saw what, and each guard would need its own proof |
| D2 | Tests of a tenant's things live in the tenant, those of the platform on the platform | One platform table for all: a tenant's figures and texts would leave it, and Meta's rule (design 41, A21) forbids mixing |
| D3 | The version of a unit is computed; the row is a record of it | A row first: a write before every page |
| D4 | Growing a share begins a stage, and a unit is drawn once, in the stage it came in | Moving the border of one draw: units would change from the old to the new version |
| D5 | A bound that may be looked at any time, also for amounts | `compareRates` for everything: it has no amounts, no third version and no growing share. A Bayesian "chance to win": it is easily read as proof, and looked at daily it names too many winners |
| D6 | `compareRates` as it is for advertisements | The bound of 5.2 there: the platform decides who sees what, so its condition does not hold |
| D7 | Revenue is what was paid in the first 60 days, without tax, spread over the days it pays for, after the longest trial of the test | The amount on the day of payment: a yearly plan would win only because it is paid at once. The price list: nobody has paid it yet |
| D8 | The version in use at the start is `a` for the whole test, also after a winner was applied | Renaming: "the safe version" would mean different things in different states |
| D9 | Limits as a list of codes with values, checked by facts | Free rules written by staff: they could contain a mistake nobody can prove. A model that judges: it can be talked round |
| D10 | Without a written list tests run and staff see the result first, as section 17 says; a price or an offer without its limits needs a staff member's confirmation of the amounts at the start | No test at all before the list is written: stricter than the requirement, and owner work as a condition. No confirmation: a price nobody looked at could be charged |
| D11 | A new limit value is refused while a version in use breaks it | Accepting it and stopping what is in use: signup would stand still in that second |
| D12 | The old version keeps 10 % for 14 days, in both modes | Replacing completely: a worse figure could not be seen any more |
| D13 | Watching that stops gives out `a`, and nobody is drawn meanwhile | An alarm only: the owner wants "our staff nothing" |
| D14 | The AI starts a test only when it can be decided | Starting all: real customers would see tests that never teach anything |
| D15 | A promise (campaign code, offer for an address) wins over a test and is not counted | Testing over it: the customer would not get what was promised |
| D16 | The unit at signup is the signed-in person | A cookie before sign-in: it needs consent in the EU, and the app has no public price page. The website brings its own visitor |
| D17 | Two pure packages | One: TAB1 and TAB7 could not start side by side |
| D18 | Limits have a permission of their own | `experiments.manage` for both: who starts tests could also remove the brake |
| D19 | At most one open test per subject; tests of plan, price and offer may run at the same time | One test at a time at signup: with few signups each would wait for months. The draws are independent, and the guard checks the sum (price after the offer's discount) |
| D20 | A unit whose drawn version was refused stays counted in it | Leaving it out: only units of one side would be missing |
| D21 | Amounts are cut at the 90th percentile of the payers, with at least 100 payers per version; a second lead cut at the 99th percentile must not be below zero, and staff decide when the two differ | One total at the 99th percentile with 200: at least twice as many companies needed, and it has the same blind spot, smaller. The first lead alone: named a version that earns less in 11 to 21 % where the largest companies paid less. With 15: equal versions called worse in up to 10 % |
| D22 | The version in use is not stopped by a limit without a value | Refusing it: signup would stand still on the day the engine is released |
| D23 | A stored price is checked again when it is first charged; renewals are not | Trusting the check at signup: a trial lies weeks before the charge. Checking renewals: "existing customers keep theirs" |
| D24 | A broken split ends the test at p < 0.0001, looked at when the units double | Pausing and waiting for staff at p < 0.001: 1 % of sound tests would wait for a person |

## 14. Stand-ins and the owner's list

Lines for `docs/HUMAN_TODO.md`:

- 43-1 (TAB3, no condition for anything): write the hard limits of `price`, `offer`, `plan` in the admin app (`experiments.limits.save`). Until then the AI applies nothing there, and each price or offer test asks a staff member to confirm its amounts. The price floor follows C10.
- 43-2 (TAB2): add the events `charge.refunded` and `charge.dispute.funds_withdrawn` (and `charge.dispute.funds_reinstated`) to the Stripe webhook endpoint (item 5.3, point 3); then run the command of `docs/RUNBOOK.md`, "Revenue from Stripe", once for the past.
- 43-3 (TAB5): have the lawyer confirm that different companies may be shown different prices at the same time, and whether the terms must say it. The confirmation at the start of a price test names this point while the line is open.
- 43-4 (TAB4): with the AI key set, `pnpm ai:eval --task experiments.propose --live`.

Stand-ins: Stripe by the stand-in of `packages/server/test/billing`, the model by `setMockFixtures`, TOF2 by its merged code, sites and advertisements by one stand-in kind per scope
(`packages/server/test/experiments/stand-in-kinds.ts`).

## 15. Corrections to other documents

- `autobuild/tracks/part-41.json`: TADX needs TAB3 too, and `tenant.ads_tests` (4170) falls away (10.3). `autobuild/specs/TADX/SPEC.md` does not exist in this checkout or on any remote branch; it must quote 10.3.
- `autobuild/tracks/part-45.json`: TWS6 needs TAB3 too (10.4). TWS3 keeps a visitor id with consent and writes in batches.
- `docs/design/part-44.md` 8.1: answered in 10.1. TSI2S01 and TSI3S01 can use the names directly.
- Part 42: the design of TOF2 must hold O1 to O8 (10.2), above all O4 (the price is stored with the signup) and O7 (a change of seats keeps the price): today `checkPlanChange` (`packages/server/src/billing/change.ts`) sets the price in use, so without O7 a company that pays an old price loses it when it adds a seat, with or without tests.
- `docs/plan/OWNER_PLAN_2026-12-22.md`: part 43 has 75 steps (52), about 0.23 weeks (0.16); TAB7 needs nothing either.
- `docs/REQUIREMENTS.md` section 17 and `docs/OPEN_QUESTIONS.md` C15: the owner has answered ("existing customers keep theirs", `autobuild/OWNER_WORDS.md`, message 23); both still call it a default.

## Lines for DECISIONS

- 22 December 2026, part 43, D1 and D2: one test engine for all kinds; tests of a tenant's own things (advertisements, sites) are kept in the tenant with their figures, tests of the platform's things on the platform. Rejected: an engine per part; one platform table for all, because a tenant's figures would leave it.
- 22 December 2026, part 43, D3 and D4: which version a unit gets is computed from test, stage and unit; a grown share is a new stage, and a unit keeps the version of the stage it came in.
- 22 December 2026, part 43, D5 and D6: the winner is named by a bound that may be looked at daily (arXiv 2103.06476), at 2.5 % error, after at least 14 days, 50 units and 15 of the rarer outcome per version (for amounts 100 payers per version, cut at the 90th percentile of the payers, with a second lead cut at the 99th that must not be below zero; when the two leads differ by more than 10 % staff decide, in both modes); the same numbers are needed to call a version worse; `compareRates` decides for advertisements, where the platform gives out by itself.
- 22 December 2026, part 43, D7: revenue in a test is what a company paid in the 60 days after it was drawn (plus the longest trial in the test), without tax, spread over the days it pays for, in the test's currency at the ECB rate of the day of payment; refunds and lost disputes count until the unit is measured.
- 22 December 2026, part 43, D9 and D18: hard limits are values by code; only the staff procedure with the permission `experiments.limits` writes them.
- 22 December 2026, part 43, D10: without written limits tests run, the AI applies nothing and staff see the results first (requirements, section 17). A price or an offer without its limits starts only after a staff member confirmed the lowest and highest amount of each version, tied to the revision of the test that was shown; the AI's proposal waits for that. Rejected: no test before the list exists, because it is stricter than the requirement and makes owner work a condition.
- 22 December 2026, part 43, D22: a staff limit without a value never stops the version in use, only a challenger.
- 22 December 2026, part 43, D23: a stored price is checked against the limits of the moment when it is first charged; if it is refused the company sees the price in use and confirms it. Renewals and seats of a running subscription are not acts of a version: existing customers keep their price.
- 22 December 2026, part 43, D20: a unit whose drawn version was refused by a limit stays counted in that version; while a test is paused nobody is drawn.
- 22 December 2026, part 43, D24: a test whose units do not match its shares (p < 0.0001, looked at when the units double) ends as broken.
- 22 December 2026, part 43: every origin but staff applies a winner only in the mode *the AI applies it* with a complete list, also a kind that watches itself; the limits on the share and the number of tests are not for kinds with `watchedBy: 'kind'` (the automations of part 44, which fixes their stages).
- 22 December 2026, part 43: staff who read a tenant's test leave a row in the tenant's audit log and the tenant's admins are notified, once per staff member, tenant and day.
- 22 December 2026, part 43, D11: a limit cannot be saved while a version in use breaks it.
- 22 December 2026, part 43, D12 and D13: after a winner is applied the previous version keeps 10 % for 14 days; when the watcher is silent for 60 minutes (3 hours in a tenant) only the previous version is given out.
- 22 December 2026, part 43: a winner that staff applied goes back by itself only when a limit is touched; when its figures turn worse staff are warned. Rejected: the machine undoing a decision of staff because of a figure.
- 22 December 2026, part 43, D14: the AI starts a test only when a difference of 50 % can be found within the test's longest time (180 days at signup, 90 for texts and sites).
- 22 December 2026, part 43, D15 and D16: a campaign code or an offer for an address wins over a test and is not counted; at signup the unit is the signed-in person, and a site visitor without consent gets the version in use.
- 22 December 2026, part 43, D19: tests of plan, price and offer may run at the same time, one per subject; the limits are checked on what results from all of them together.
- 22 December 2026, part 43: a result that waits for staff for 30 days ends as declined; the version in use stays.
- 22 December 2026, part 43: the proposals of the AI are paid by the platform, at most 50 US dollars a month (staff setting).
- 22 December 2026, part 43: the tracks are TAB1 to TAB7 (TAB1 on the branch `claude/final-build-tab1-engine`, because an older fix has the other name); the texts (TAB6) are cut out of TAB5, the arithmetic and the guard (TAB7) are a track of their own; TAB5 needs TOF1 and TOF2, not TOF3.
