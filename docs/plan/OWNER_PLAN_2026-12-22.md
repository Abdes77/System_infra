# The owner's plan of 22 December 2026

What the owner asked for on 22 December 2026, what it adds to the build, and what it changes in the work that was already planned. His messages are kept word for word in `autobuild/OWNER_WORDS.md`; what they mean for the product is `docs/REQUIREMENTS.md` sections 15 and 17 to 23; his decisions are the `- OWNER (22 December 2026` lines of `docs/DECISIONS.md`. This page is the map between them and the board (`node autobuild/coord.mjs board`).

## Summary in plain language

Seven things are added. Staff sell through offers, trials and several plans. Everything can be tested against another version, and the figures decide. The automations improve themselves and put the old version back when something goes wrong. Every tenant, and the owner's company, gets websites from one engine, built by an automation from the tenant's knowledge base. An assistant, by text, voice and files, becomes the main way to use the app. Every user arranges their own app. Lead finding is redesigned together with advertising.

Nothing that is being built is thrown away. Six paused tracks start again as designed; one waits for the test engine; two stay paused on an earlier order.

## The new parts

Steps are first estimates; the chain that designs a part corrects them. One week of one account's usage builds about 330 steps (`autobuild/tracks/parts.json`).

| Part | Name | Home chain | Steps | Weeks of one account | Requirements |
| --- | --- | --- | --- | --- | --- |
| 42 | Offers, plans and trials | B | 26 | 0.08 | sections 1, 9, 17 |
| 43 | Tests of everything | A | 52 | 0.16 | section 17 |
| 44 | Automations that improve themselves | E | 56 | 0.17 | section 18 |
| 45 | Websites and the shared knowledge base | D | 66 | 0.20 | section 19 |
| 46 | The assistant | A | 64 | 0.19 | sections 10, 20 |
| 47 | Each user's own app | B | 28 | 0.08 | section 21 |
| 39 | Lead finding, redesigned with advertising | E | 8 for the redesign; the old design counted 303 to build | 0.02, then about 0.9 | section 15 |

Together about 300 steps, 0.9 weeks of one account, plus lead finding once it is redesigned. Each design adds to this; expect the total to grow by a third.

The numbers 42 to 47 are taken by this plan. `coord.mjs part` gives the next free number after them once this page is in `main`.

### What each part builds on (tracks named by id may still be in progress)

- **42**: the trial and offer engine (`packages/server/src/billing/`, `packages/server-admin/src/procedures/trials.ts`, platform migrations 0640 to 0643), `plans.*` and `billingPolicies.*` of the admin API, the plans page of `apps/admin`. Missing: the client call that completes a trial without a card, several prices per plan, staff pages for offers.
- **43**: the comparison statistics of `packages/ads-signals` (`compare.ts`, `split.ts`, `anomaly.ts`), draft, publish and rollback of `packages/config`, feature keys. There is no test engine today.
- **44**: the fleet roll-outs in waves with gate, pause and rollback (`packages/server-admin/src/fleet/rollouts/`), the rule versions and the breaker of advertising (TADS, TADP), the evaluation sets of `packages/ai-evals`.
- **45**: the knowledge base (`packages/knowledge`, `packages/server/src/knowledge/`, tenant migrations 3700 to 3702), custom domains (`packages/server/src/custom-domains.ts`), `apps/portal`, the website chat of TINB2 and TWEM, where a lead came from (TADI), bookings (TSCH2). There is no website engine today.
- **46**: the model adapter on the Vercel AI SDK and its loop (`packages/server/src/adapters/model.ts`), the chat block, AI that changes records with a confirmation (T13B, T13D), reading documents and pictures (TIMPU1 to TIMPU3), usage metering (T06D).
- **47**: one app per role (`packages/config/src/role-apps.ts`), the record store and its field rules. There is no personal layer today.

### Order inside the plan

Nothing waits for a whole part. Once released, these need no other track: TOF1, TOF2, TAB1, TSI1, TWS1, TWS5, TUP1, TLFR; every design can start at once. What depends on what:

- the test engine (TAB1 to TAB3) comes before the safe trial of automation versions (TSI2, TSI3), before testing plans and prices (TAB5) and before advertising's text tests (TADX);
- the personal layer (TUP1 to TUP3) comes before the assistant's kept pages and customising (TAS4, TAS6);
- AI that changes records (T13B) comes before the assistant's core (TAS1);
- the shared knowledge base (TWS5) comes before the automation that builds a site (TWS4).

Asked for an order of the parts after reading the estimates, the owner answered: "just do everything at once [...] regardless of what gets built first". So no part has priority.

### How a new part starts

As `autobuild/COORDINATION.md` section 6 says, from step 3: the home chain designs the part (`docs/design/part-<NN>.md`, one spec per track, the tracks corrected in `autobuild/tracks/part-<NN>.json`), in one pull request with no code. The owner's answers are already in `docs/REQUIREMENTS.md`; no chain asks him again. Each new part is held on the board until its design is in the lane; the home chain then lifts the hold with the number of the owner's order that set it. A track of the first cut that needs no design decision of its part (TOF1 is one) may be released earlier by its home chain the same way.

Every design follows `autobuild/COORDINATION.md` section 15 (scale and reliability) and names, per track, the model and effort of section 13. Every new part's design gets the Fable review of section 13, point 4.

## The tracks that were not yet in `main`

Sorted on 22 December 2026 against the new requirements, from the specs and designs.

### Paused tracks

| Track | What it builds | Before | Now |
| --- | --- | --- | --- |
| T13B | The AI proposes a record change, a person confirms | held, order 8 | **Released as designed.** Asking first stays the default; the user's own switch comes with TAS1. |
| TADP | Advertising rules over the measured figures | held, order 8 | **Released as designed.** Its rule sets stay numbered versions; TSI5 puts them under the improver. |
| TADA | Advertising planner from the knowledge base | held, order 8 | **Released as designed.** Reads the knowledge base through the one way of TWS5 when that exists; TSI5 versions it. |
| TADX | Advertising tests two texts and learns | held, order 8 | **Changed:** now needs TAB2, and uses the test engine instead of its own. Not held; the need holds it. |
| TINB4 | Lead matching and AI qualification | paused, orders 6 and 9 | **Released as designed.** Qualification is versioned by TSI5. |
| TKNW2 | Knowledge in inbox replies, playbooks | paused, orders 6 and 9 | **Released, one change:** the function that looks facts up is written for every automation, not for the inbox only. |
| TSCH2 | Booking by the inbox AI, calendars | paused, orders 6 and 9 | **Released as designed.** Its booking tools are written so that the website (TWS2) and the assistant can call them. |
| TINT, TINT2 | Export to other systems | held, order 5 | **Stay held.** The owner paused them on 21 December 2026 for another reason; question C16. |
| Part 39 | Lead finding | paused, orders 6 and 9 | **Redesigned** by TLFR together with advertising. Pull request 50 is not merged; the redesign replaces it. |

### Other tracks

- **Must change, small**: TCH (part 36; its voice notes and photo reading use the assistant's parts TAS2 and TAS3, its follow-ups are an automation under part 44; it has no spec yet, so nothing is rebuilt) and TADO (part 41; the staff overview also shows versions, tests and returns).
- **Wait for the mock-ups**: T19S (part 19, layout of the staff console per role, screens only). TF14 and TCH name it as a need; their home chains check whether that need is real and remove it if it is not.
- **Not affected, and used by the new parts**: T13D, TINB2, TWEM, TEVL2, TIMPU1 to TIMPU3, TADI, TADC, TADS, T06D, T20D.
- **Not affected**: parts 0, 6, 9, 11, 12, 14 to 18, 19 (T19B, T19C), 20, 21, 30 to 34, 40, and the rest of part 41.

## Rules that changed with this plan

- Which model does what, and when Fable is required: `autobuild/COORDINATION.md` section 13. The rule of 9 December 2026 (all Fable reviews at the very end) is over.
- Just the context a session needs: section 14.
- Scale and reliability in every design: section 15.
- The owner's standing orders 10 and 11 (one place for his word, the first account never out of usage): section 12.

## What the owner still decides

- `docs/OPEN_QUESTIONS.md`: C15 (who keeps an old price), C16 (export stays paused?), C17 (voice provider), C18 (plain screens before the mock-ups), beside C10, C14, D10 and D12.
- The screens: every part is built behind plain working screens or none until his mock-ups (`docs/REQUIREMENTS.md` section 23).

## Changed on 23 December 2026: the order of starting

The owner set a priority order (order 75 of the board): missing screens, getting customers, AI, industries, money, the rest. It replaces "no part comes first" wherever this page says it; `autobuild/COORDINATION.md` section 12 has the groups. Running tracks finish first; no place stays idle.
