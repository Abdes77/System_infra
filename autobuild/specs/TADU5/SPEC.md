# Spec of track TADU5: Advertising screens for staff: leads, results, tests

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16; screens are
built now: section 23 and builder rule 16 of `autobuild/RULES.md`). This track builds the staff
screen "Leads, results, tests" of `docs/design/part-41.md` section 12 as three pages. Step ids:
`TADU5S01` to `TADU5S12`. Requirements: Q41.2801 to Q41.2807. No migration, no feature key, no
permission, no procedure. Branch: `claude/final-build-tadu5`. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_E.md`; `autobuild/COORDINATION.md`
wins over both, and `docs/REQUIREMENTS.md` over every document.

**The tracks TADU1 to TADU5 are the one home of every advertising screen.** No other track of part
41 builds one, and no row goes into `autobuild/UI_DEFERRED.md`. These screens stood in TADU2 as late
steps; a merged track cannot be opened again, so they are a track of their own (chain session, 25
December 2026).

**Needs:** TADU2, TADI, TADC and TADX in `main`. The step marked **[free]** needs `main` alone.

## Words

- **Lead**: what a person sent through an ad's form. **Result**: a sale or a qualified lead that we
  tell the platform. **Try**: one test of two texts. **Binding**: which record type, fields and
  option of the customer's own configuration are meant.
- **Read, manage**: `advertising.read`, `advertising.manage`.
- **[main]**: in `main` on 25 December 2026. **[plan X]**: in that track's spec or on its branch
  only. **Planned name**: asked of the owning track, in no code yet. The merged code is the truth: a
  name that differs is used as merged and recorded in `docs/DECISIONS.md` ("TADU5: names that differ
  from the specs").

## Where the track starts

| What | Where | State |
| --- | --- | --- |
| The section `/advertising`, `routes.tsx`, `parts/`, the page of one tenant, the one browser file and scan file | `apps/admin/src/routes/advertising/`, `e2e/admin/advertising.spec.ts`, `e2e/a11y/admin-advertising.spec.ts` | [plan TADU2] |
| `leads.*` | TADI Q41.1651 | [plan TADI] |
| `results.*` | TADC Q41.1726 | [plan TADC] |
| `tests.*`; deciding and undoing a try | TADX Q41.1823; part 43's own procedures | [plan TADX], part 43 |
| A customer's published configuration for staff | `tenantConfig.*`, right `config.edit`, `packages/api-contract-admin/src/contract.ts` | [main] |

## Screens and procedures

All below `admin.advertising`; "in main" is 25 December 2026.

| Screen | Procedure | Right | Owning track | In main |
| --- | --- | --- | --- | --- |
| Leads | `leads.list`, `leads.forms` | read | TADI | no |
| Leads | `leads.retry` (at most 200), `.setBinding`, `.setForm`, `.releaseScope` | manage | TADI | no |
| Results | `results.list`, `results.setup` | read | TADC | no |
| Results | `results.setBinding`, `.setBidding`, `.chooseTarget` | manage | TADC | no |
| Text tests | `tests.list` | read | TADX | no |
| Text tests | `tests.start`, `.stop` | manage | TADX | no |
| Text tests: a winner that waits, undo | part 43's decide and undo | as part 43 says | part 43 | S02 reads |
| What worked | `tests.worked` | read | TADX | no |

### Asked of the server (by the chain session)

1. **What staff may choose from for a binding** (TADI for `leads.setBinding`, TADC for
   `results.setBinding`): the customer's record types, fields, options and roles with ids and
   labels. The procedures take ids; the only read is `tenantConfig.*`, which needs `config.edit`, a
   right to change the whole configuration. Without it S04 and S06 offer only "find it again by the
   rule" (the call without a type or binding), and choosing by hand is shown to holders of
   `config.edit` alone.
2. **Names of staff** where a form or a try says who did it (TADI, TADX).

S02 confirms them against `main`.

## Requirements

**Q41.2801 What holds on every page.** As in TADU2 (`autobuild/specs/TADU2/SPEC.md`, after its merge
`autobuild/archive/TADU2/`), Q41.2501 to Q41.2506, and built from its `parts/`: code only in
`apps/admin`; data only through `api`; without `advertising.read` the no-permission state and no
call; what needs another right is absent and the page says who can do it; null is "not known", never
0; what cannot be undone or moves money asks once more with the customer, the platform and the
amount taken from the answer on the page; the version sent is the one the person saw, and a refusal
for an old one keeps what was typed; a double click sends once; after a lost answer the page reads
before it offers a second try. Loading, empty, error, no-permission; 360 pixels, keyboard, screen
reader, `ar-XB`, light and dark; tokens, logical directions, texts from the catalog (`admin`, below
`advertising`); money from minor units with its currency code. A staff id is never shown: a name
when the server gives one, else "a colleague" with the time.

**Q41.2802 Nothing about people.** No page shows a lead's name, address, telephone number, answer or
record, or a result's amount or record: the procedures do not answer them. Tests look for the
fixtures' planted values in every page and every message.

**Q41.2803 Leads.** `/advertising/leads`, one customer, by state and account: platform, account,
form, times, state, why it waits as a sentence with what ends it, tries, campaign and ad. Retry one
or up to 200 that wait; `expired`, `done`, `test` and `refused` cannot be chosen, and the page says
why.

**Q41.2804 Forms, binding, giving back.** The forms with their marker, last and next read, whether
the platform's bell was seen, whose they are; forms to make by hand with name and fields to copy;
"this form is the customer's" or not. Record type, fields and role, or the rule again;
`role_too_wide` and `role_cannot_create` as sentences. Giving a Page or account back asks a named
question: the customer gets it again only by naming it anew.

**Q41.2805 Results.** `/advertising/results`: the list with state and reason; the setup with what
"won" means, the last look, counts of 30 days, what found no ad and why, the target of each account
out of `choices`. Changing the binding says from when it counts. The two numbers of `setBidding`
hold for **all** customers: the question says so. There is no "send again": the page says that what
is right to repeat repeats itself.

**Q41.2806 Text tests.** `/advertising/tests`: both texts side by side, days, views and hits with
their rate, how far it is, what won or why nobody did, what is wanted and what was done; for each
running ad group why it is not tested (`too_few` with the number needed). Start a pair (`anyway` is
a second question), stop with which text stays. A winner that waits is decided by part 43's
procedures.

**Q41.2807 What worked.** Leads and customers of each ad from the customer's own CRM, platforms
apart and never added, with the sentence that it steers nothing. Two currencies are never added.

## KPIs of this track

None of its own. KAD52 (TADU2: every code has a text and a case) grows by the states and reasons of
these procedures: `pnpm test apps/admin/test/advertising`.

## What changes for people using the app

Staff see why a lead or a result waits and can put it right, and see the tests of texts. Customers
see no change.

## Frozen clauses changed

None expected.

## Files

| File | What | Shared with |
| --- | --- | --- |
| `apps/admin/src/routes/advertising/leads/` | `page.tsx`, `queries.ts`, `forms.tsx`, `binding.tsx`, `release.tsx` | none |
| `apps/admin/src/routes/advertising/results/` | `page.tsx`, `queries.ts`, `setup.tsx`, `binding.tsx`, `bidding.tsx` | none |
| `apps/admin/src/routes/advertising/tests/` | `page.tsx`, `queries.ts`, `pair.tsx`, `worked.tsx` | none |
| `apps/admin/src/routes/advertising/routes.tsx` and the page of one tenant | added lines | TADU4: both sides kept |
| `packages/i18n/locales/en.json`, `ar-XB.json` (by its command) | `admin`, below `advertising` | every staff track |
| `apps/admin/test/advertising/{leads,results,tests}/` | tests and fixtures | none |
| `e2e/admin/advertising.spec.ts`, `e2e/a11y/admin-advertising.spec.ts` | added cases | TADU4: both sides kept |

`apps/admin/src/router.tsx`, `views/shell.tsx` and `views/tenants/detail.tsx` are not touched.

## Out of scope

- Every procedure; the customer's forms and origin (TADU3); rules and planner (TADU4); the list of
  tests of every module (part 43); reading a lead's content, for anybody of staff.
- For `docs/HUMAN_TODO.md`: nothing new.

## Decisions taken by default

1. **One customer at a time,** because the procedures take one tenant; from the overview's reasons a
   link opens the right one.
2. **Three pages, not one:** the design's row holds three subjects with their own states.
3. **Tests stand apart in S07 and S08.** TADX needs TADA, TADP, TADC and two tracks of part 43. If
   it is far behind when TADI and TADC are in `main`, the chain session cuts S07 and S08 with
   Q41.2806 and Q41.2807 into a track of their own, so that leads and results do not wait; nothing
   else in this spec builds on them.

**Screens for later:** none.

## Rules for the steps

- **Read:** `CLAUDE.md`, this spec, rule 16 of `autobuild/RULES.md`,
  `autobuild/designs/vanyre/BRIEF.md` with the mock-ups named, and the merged pages below
  `apps/admin/src/routes/advertising/` as the pattern.
- **Models** (`autobuild/COORDINATION.md` section 13). *Sonnet, medium*: one package, tests named.
  *Opus, high*: across packages, over money, or failed once. *Every review: Opus, high, by an agent
  that did not see the work.* No Fable step: nothing here changes a right, and money moves only
  through TADC's and TADX's own checks; Opus is enough (COORDINATION section 13).
- **Gates.** Its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only
  check`; the report has `Verify: exit 0`. One full `pnpm verify` at acceptance. Database first:
  `pg_ctlcluster 16 main start`. Never `playwright install`; stop every server you start.
- A step has at most about 770 lines of code and tests. The report of a step with a screen has the
  lines `Rule 14:`, `Provides:`, `Pictures:` (each state, desktop and phone, light and dark) and
  `Browser seconds:` before and after.
- **Browser time.** `test:e2e` took 2,089.5 s of its limit of 2,400 s on 23 December 2026 and runs
  the scan files too; no limit is raised (`autobuild/CHAIN.md`, "Browser suite at its limit"). So
  this track makes no browser file of its own: it adds cases to `e2e/admin/advertising.spec.ts` and
  `e2e/a11y/admin-advertising.spec.ts`, one flow per screen, and proves states in component tests.
  Aim: at most 20 s for the flows and 15 s for the scans. If the whole does not fit the limit, the
  step says "does not fit" with the seconds, and the chain session decides.
- The stand-in's fixtures are parsed with the contract's schemas. No test calls a platform.
- A screen that lacks a procedure says so in its report and stops; it never adds server logic. A
  step that waits for the server is marked blocked, never passed by a stand-in.
- No weaker test or check. A new browser case raises the floor: `node tools/accept/run.mjs --floor
  --raise`.

## Step outline

`P` is `pnpm test apps/admin/test/advertising`; `E "x"` is `pnpm test:e2e
e2e/admin/advertising.spec.ts -g "x"`; `A` is `pnpm test:e2e e2e/a11y/admin-advertising.spec.ts`.

| Step | Title | Kind | Produces (files), cases, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADU5S01 | [free] Cases and texts | test | `test/advertising/{leads,results,tests}/fixtures/`: each state and reason with its sentence; forms by hand; a setup complete, empty and unbound; a try running, won, undecided, stopped, `too_few`; planted names, addresses, amounts; catalog texts. `P`, `pnpm i18n:test-language` | Opus high | Opus high | Q41.2802 to 2807 |
| TADU5S02 | Check what was merged | docs | Names, states, reasons; part 43's decide and undo; the two points asked; `docs/DECISIONS.md`. `node tools/verify.mjs --only check` | Sonnet medium | Opus high | Where the track starts |
| TADU5S03 | Leads: list and retry | build | `leads/{page,queries}`. Cases: each state, filters, page 2, 200 and 201 chosen, one that was done meanwhile, read right only. `P`, `E "leads"`, `A` | Opus high | Opus high (who sees what) | Q41.2803, 2802 |
| TADU5S04 | Leads: forms, binding, giving back | build | `leads/{forms,binding,release}`. Cases: whose form, by hand, the rule again, `role_too_wide`, with and without `config.edit`, another customer's Page, a double click. `P`, `E "leads"`, `A` | Opus high | Opus high (who may act) | Q41.2804 |
| TADU5S05 | Results: list and setup | build | `results/{page,queries,setup}`. Cases: each state, never looked, nothing found an ad, page 2, no amount anywhere. `P`, `E "results"`, `A` | Sonnet medium | Opus high (who sees what) | Q41.2805, 2802 |
| TADU5S06 | Results: binding, target, the two numbers | build | `results/{binding,bidding}`. Cases: the rule again, an old version, a target gone, a number out of range, "all customers" in the question, one right short. `P`, `E "results"`, `A` | Opus high | Opus high (money: bidding) | Q41.2805 |
| TADU5S07 | Text tests | build | `tests/{page,queries,pair}`. Cases: each outcome, `too_few` and `anyway`, stop with a or b, a try that ended meanwhile, a winner that waits. `P`, `E "tests"`, `A` | Opus high | Opus high | Q41.2806 |
| TADU5S08 | What worked | build | `tests/worked.tsx`. Cases: two platforms never added, two currencies, no customer yet. `P`, `E "tests"`, `A` | Sonnet medium | Opus high | Q41.2807 |
| TADU5S09 | The whole; reach | test | On the real staff server with the simulated leads and results of TADI and TADC; every page and question in `en` and `ar-XB`, 360 pixels, keyboard alone; the seconds. `E "leads"`, `E "results"`, whole `pnpm test:a11y` | Opus high | Opus high | Q41.2801 |
| TADU5S10 | Break it | harden | By an agent that did not see the work: planted values in every state and error, another customer's ids, two tabs, a right taken away meanwhile, hostile form names and texts; faults listed with a test that fails. `P`, whole `e2e/admin/advertising.spec.ts` | Opus high | none; its findings go to S11 | all |
| TADU5S11 | Repairs | build | Each finding at its cause; the failing tests pass. `P`, the browser cases touched, `A` | Opus high | Opus high | what S10 found |
| TADU5S12 | Documents, licences, acceptance | accept | `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md` ("A lead waits", "A result waits"), `docs/BUILD_REPORT.md`; `pnpm check:licences`; full `pnpm verify`; `pnpm accept:run --only verify,check:selftest --strict`; `pnpm test:e2e`, `pnpm test:a11y` with the added seconds | Opus high | Opus high | all |

**Order and needs.** S01; S02 when the needs are in `main`; then S03, S04 beside S05, S06; S07, S08
after them; S09 to S12 in order. At most two agents at a time.

**Free steps, with `main` alone:** S01. **Number of steps:** 12.

**Deploy:** nothing to run, no variable.
