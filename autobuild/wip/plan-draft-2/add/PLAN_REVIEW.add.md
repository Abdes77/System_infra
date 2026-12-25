
# Races, paper and the wall between tenants (25 December 2026)

Two more early readings (races and what paper leaves out; isolation) and the red register of the merge led to TAS5S11m, S26 and S27 and to corrections in S11r, S12r, S28 (then a part of S19), S21, S22, S24, S25, S14r, S16r and S17r. Each finding was read in the code again before it was planned. Everything here is from reading; no test of the new steps exists yet.

| Finding | Verdict | Where |
| --- | --- | --- |
| Races 1: a mail that may be out is later recorded `not_sent` (must) | right, and wider than reported: also after a 5xx, and when a later attempt's row of refusal is read by the give-up or the daily job | TAS5S26 |
| Races 2: a chart on paper shows one currency and 50 groups without a word (must) | right for the copy; for report pages the currency is a decision (T10BS12, pinned by `chart.test.ts`) | TAS5S27, F-TAS5-7 |
| Races 3: S22's "the run comes again" never ends (must) | right: `again` starts the attempts anew | brief of TAS5S22 |
| Races 4: a calendar prints the oldest 1,000 entries, a board loses its last columns | calendar right; board true but said on paper | TAS5S27, F-TAS5-8 |
| Races 5: web addresses with invisible or look-alike characters | right | brief of TAS5S24 |
| Races 6: `rights_changed` after a renamed label says that rights were lost | right; the stop is safe and stays, the words change | briefs of TAS5S25, S28, S11r |
| Races 7: a row twice or missing between two pages of a list | right; twice is repaired, missing accepted | brief of TAS5S21, F-TAS5-9 |
| Isolation F1: who is a member | true, accepted since TAS5S05 | F-TAS5-10, Q9 of TAS5S14r |
| Isolation F2: write rights of the client login | true, the default of a frozen contract | F-TAS5-11 |
| The register of `owner_id` (merge of main) | right: two files missing; four comparisons read as assignments | TAS5S11m |

Order: S11m, S11r, S12r, S21, S22, S23, S26, S24, S27, S13r, S18, S19, S28, S20, S25, S14r, S16r, S17r (29 steps in all).

An agent that did not write this change reviewed it: 3 must, 7 should. Each was checked in the code. **All 10 applied, none rejected.**

| # | Finding | Answer |
| --- | --- | --- |
| M1 | S22: a run whose signal is over can neither end the share nor needs to throw, and a case of today would go red | right (`cut()` in `jobs/src/run.ts`); such a run answers as today |
| M2 | S26 mends the word of the address, the notice and the badge go on saying "not sent" of a mail that may be out | right (`sentCounts`, `shareWord`); words in S25 and S28, no state |
| M3 | An open step is not parked by `replan`, and in a rescue every new step loses its own rescue | right; installed in two parts, the first with TAS5S11m only |
| S4 | S27: the loader does not take fields hidden by the policy out of the record types | right; `hiddenFor` with the policy of the export |
| S5 | S27: a month without an amount would vanish from a line | right; a gap, as in `report.chart` |
| S6 | Floors that count cases of steps not depended on | right; S27 asks for 38, S25 depends on S24 |
| S7 | S12r's calendar entry could be outside the month printed after S27 | right; dated today |
| S8 | S24: an `@` or a dot before the host hid an address | right; tried on 14 addresses and 8 others |
| S9 | S26: a required member would break a case that may not be edited | right; optional |
| S10 | S27: a filter that does not fit would be wrapped unchecked; the line of the period could speak for a list without one | right; checked first, and the line stands above the bounded lists |

# The briefs with screens, and sharedGet (25 December 2026)

One more reading took the briefs of S18, S19 and S20 before they are built (3 must, 12 should), another the code of `screens.sharedGet` from the open work of S11r (no critical or high finding, 1 medium, 3 low, 1 info). Each point was looked up in the code or in the installed libraries first; nothing was run but a small build that shows how Vite names a page's chunk.

| # | Finding | Verdict | Where |
| --- | --- | --- | --- |
| M1 | A command id used too long answers with an older share, also one taken back | right (`createShare`); and compared by content, or a parent that hands in a new object at each render would send mails twice | S19 |
| M2 | Without a connection the mail goes out later, by itself | right (`mutation.ts`, `retryer.ts`); the rest of the app has the same default | S19, S28, F-TAS5-13 |
| M3 | A take back that fails is not described | right; the words say "not certain", because without an answer nobody knows | S28 |
| S1 | Each visit asks twice and draws the screen twice | right (`withMadeIds`, the key of `AnswerScreen`) | S18 |
| S2 | An open page stays open after the take back | true; not built: every new opening is refused at once, nothing new is shown. The confirmation no longer promises more | F-TAS5-12, words in S28 |
| S3 | Focus, one `h1`, roles, right to left | right | S18 |
| S4 | "Share" where it can only be refused | right (`applyReadOnly` keeps all features under one policy; `me.stage`, `me.support`) | S19, S28 |
| S5 | Cost of polling, a list that vanishes | right | S28 |
| S6 | "None at 0" hides mails that may be out | right (`revokeShare`) | S28 |
| S7 | Which address, and what no answer means | right | S19 |
| S8 | Addresses and links in right to left | right | S19, S28 |
| S9 | The target is lost with a slash at the end | right, read in the router's source | S18 |
| S10 | "Says so" is not true at a cold start | right; words only | S18 |
| S11 | S19 is too big; the gate misses the page's file | right: S19 is the form, TAS5S28 the page. The check asks Vite's manifest by the source file, not a name that another chunk could have | S19, S28 |
| S12 | What the browser test lets through | right; the limit of 120 s stays | S20 |
| F1 | Clause 5.7 promises "no typed filter value", a typed date stays | right; D15 decides that it stays, so the clause says exactly what stays (of a calendar only the entry goes) and tests pin it. The words of design section 6 are not taken over as they stand | S11r, Q1 of S14r |
| F2 | The opening of a preview | noted, with the reason: else a grant for the builder opens links without a trace | S11r |
| F3 | The ways to "no" differ in work done | accepted, a line | S11r |
| F4 | An opening answered after the take back | accepted, a line and a test | S11r |
| F5 | The language of the catalog title; support of the owner | as they are, a line; the typed title is never filled in by the form (S19) | S11r |
| Tests | Nine claims whose tests stay green when they are broken | taken: each has its case now | S11r |

An agent that did not write it reviewed this change: 1 must, 5 should, each looked up in the code. **All 6 applied, none rejected.**

| # | Finding | Answer |
| --- | --- | --- |
| 1 | Clause 5.7 said "a block goes", of a calendar only the entry goes | right (`screen-refs.ts`, pinned by TAS10); in the brief, the check of S11r and Q46.102 |
| 2 | The preview as roles could be tried without the feature that makes it count | right (`previewRoles`); the test shows that the header counts |
| 3 | S14r sent its reader to the older sentence of the design | right; both places name the contract |
| 4 | A round of the list can overtake a take back; a failure after closing is lost | right; two cases more, own shares 21 |
| 5 | After a 5xx the share may exist | right; the text for no answer, the command kept |
| 6 | A part filtered by a chosen person is missing too | right (`literalStays`); in the sentence of the form |
