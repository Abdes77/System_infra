# Spec of track TADU4: Advertising screens for staff: rules and planner

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16; screens are
built now: section 23 and builder rule 16 of `autobuild/RULES.md`). This track builds the staff
screen "Rules" of `docs/design/part-41.md` section 12 with the order of platforms, and the planner's
part of "One tenant". Step ids: `TADU4S01` to `TADU4S15`. Requirements: Q41.2701 to Q41.2709. No
migration, no feature key, no permission, no procedure. Branch: `claude/final-build-tadu4`. The
chain rules are `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_E.md`;
`autobuild/COORDINATION.md` wins over both, and `docs/REQUIREMENTS.md` over every document.

**The tracks TADU1 to TADU5 are the one home of every advertising screen.** No other track of part
41 builds one, and no row goes into `autobuild/UI_DEFERRED.md`. These screens stood in TADU2 as two
late steps; a merged track cannot be opened again, and each was too large for one step, so they are
a track of their own (chain session, 25 December 2026).

**Needs:** TADU2, TADP, TADA and TADQ in `main`. TADQ is needed for one button and stands early in
the plan: it needs only TADS. The step marked **[free]** needs `main` alone.

**This is a money track.** A rule set decides how the budgets of all customers move; launching a
plan sets limits and starts spending. The screens add no way around the server: every change passes
TADP's check, the guard and the pace.

## Words

- **Rule set**: the numbered list of rules in use for all customers. **Own rule**: one rule of one
  customer that replaces the default. **Rules of the platforms**: a law or a platform's rule that a
  person confirmed on a day (`clearPlatformRule`).
- **Brief**: what the planner knows of a business. **Run**: one time the planner worked. **Read,
  manage**: `advertising.read`, `advertising.manage`.
- **[main]**: in `main` on 25 December 2026. **[plan X]**: in that track's spec or on its branch
  only. **Planned name**: asked of the owning track, in no code yet. The merged code is the truth: a
  name that differs is used as merged and recorded in `docs/DECISIONS.md` ("TADU4: names that differ
  from the specs").

## Where the track starts

| What | Where | State |
| --- | --- | --- |
| The section `/advertising`, `routes.tsx`, `parts/` (named question, age, guard's sums), the page of one tenant, the one browser file and scan file | `apps/admin/src/routes/advertising/`, `e2e/admin/advertising.spec.ts`, `e2e/a11y/admin-advertising.spec.ts` | [plan TADU2] |
| `policies.*` | TADP Q41.1328; the rule and its allowed values Q41.1310; rule set 1 Q41.1311 | [plan TADP] |
| `planner.*`, `brief.save`, `platforms.setOrder` | TADA Q41.1427 | [plan TADA] |
| `businessProfile.refresh` | TADQ Q41.2306 | [plan TADQ] |

## Screens and procedures

All below `admin.advertising`; "in main" is 25 December 2026.

| Screen | Procedure | Right | Owning track | In main |
| --- | --- | --- | --- | --- |
| Rules: reading | `policies.get` | read | TADP | no |
| Rules: what they would have done | `policies.preview` (one customer, at most 28 days) | read | TADP | no |
| Rules: decisions | `policies.decisions` | read | TADP | no |
| Rules: changing for all | `policies.setDefault`, `.use`, `.switch`, `.clearPlatformRule` | manage | TADP | no |
| Rules: one customer | `policies.setTenant` | manage | TADP | no |
| Order of platforms | `platforms.setOrder`; reading it: none | manage | TADA; A1 | no |
| Planner on or off for all | `planner.switch`; reading it: none | manage | TADA; A2 | no |
| Planner of one customer | `planner.get` | read | TADA | no |
| Planner of one customer | `planner.run` (`takeOver`), `planner.launch` | manage | TADA | no |
| Brief | `brief.save`; the files to choose from: none | manage | TADA; A3 | no |
| Business Profile: read again | `businessProfile.refresh` | manage | TADQ | no |

### Asked of the server (TADA; by the chain session)

1. **The order of platforms with its version, readable.** `platforms.setOrder` wants
   `expectedVersion`, and nothing answers the present three lists. **S10 is blocked without it:** a
   form that overwrites unseen lists is not built.
2. **Whether the planner is on for all, and since when.** **The switch in S10 is blocked without
   it:** a switch that cannot show its state lies.
3. **The customer's files that staff may name in `brief.save`** (photo, logo, video): id, name,
   kind, size. Without it S08 shows the media the brief has and lets staff take one away; adding is
   left out, and the report says so.
4. **Names of staff** beside the ids in `policies.get` (TADP) and in the brief (TADA).

S02 confirms them against `main`. A blocked step keeps the track open; the chain session is told at
S02.

## Requirements

**Q41.2701 What holds on every page.** As in TADU2 (`autobuild/specs/TADU2/SPEC.md`, after its merge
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

**Q41.2702 Reading the rules.** `/advertising/rules`: the number in use with note, person and time,
on or off; each rule as a sentence made from its data (when, for how many days, with how much
evidence, what then) with its values; the pace that no rule can change, as text (7 days at half, 20
% per 48 hours); the earlier numbers with what changed from one to the next. A rule or parameter
nobody knows is shown with its key and never left out.

**Q41.2703 What they would have done, and what they did.** Preview for one customer and at most 28
days: per day and account what the set in use, or the changed one on the page, would have changed,
beside each other, with the money before and after. It says that nothing is written. `too_large`
offers fewer days. Decisions: newest first, 50 a page, by account, with the figures each rests on
and what the guard answered.

**Q41.2704 Changing for all customers.** A form made from the allowed ranges of the check
(Q41.1310): the range stands beside the field, the server's refusal too. **Before a set is put in
use** the page wants one preview of exactly these rules, and a note. The named question gives the
number, the rules changed with old and new value, and "all customers". An older number again: the
same question. `stale_version` shows who was faster and keeps what was typed. Off for all says what
goes on: pauses and cuts already proposed, and the pace. A rule of the platforms is confirmed with
the day it was looked up and a note.

**Q41.2705 One customer's rules.** On the page of the customer: each rule as "as for everybody",
"own" or "off", with both values; set, switch off, take away (`remove`). The customer stands in the
question, from the answer and not from the address.

**Q41.2706 The planner of one customer.** Status, stage and cause as sentences; the platforms chosen
and those skipped, each with why; problems beside the member they concern; AI requests used; the
plan and its version, linked to TADU2's page of plans. Run again (an open run is shown, not
doubled); take over a plan staff made, which asks and says that the planner then changes it.

**Q41.2707 The brief.** Each member with its value and where it came from (a fact with its text, a
guess, staff, the Business Profile); staff set a value or give it back to the rules; the media with
use and shape. `stale_version` keeps what was typed. "Read the Business Profile again" as one
button. A guess is marked as one; amber only on what the AI made.

**Q41.2708 Launch.** Only in mode `approve` and only the last run: the proposed limits beside the
present ones, the highest amount per day and in total, the guard's sums. The question names
customer, platforms and amounts. In `suggest` the button is absent and the page says that the mode
must be changed first (`suggest_only`).

**Q41.2709 Order and switch.** Three lists, each platform but Amazon once, moved by keyboard as well
as by hand; the planner's switch for all with since when. Both only with points 1 and 2.

## KPIs of this track

None of its own. KAD52 (TADU2: every code has a text and a case) grows by the rules, causes, stages
and errors of these procedures: `pnpm test apps/admin/test/advertising`.

## What changes for people using the app

Staff can read and change the rules, see what they would have done, and steer the planner of a
customer. Customers see no change.

## Frozen clauses changed

None expected.

## Files

| File | What | Shared with |
| --- | --- | --- |
| `apps/admin/src/routes/advertising/rules/` | `page.tsx`, `queries.ts`, `sentence.ts` (a rule in words, pure), `preview.tsx`, `decisions.tsx`, `form.tsx`, `tenant.tsx`, `order.tsx` | none |
| `apps/admin/src/routes/advertising/planner/` | `page.tsx`, `queries.ts`, `brief.tsx`, `launch.tsx` | none |
| `apps/admin/src/routes/advertising/routes.tsx` and the page of one tenant | added lines | TADU5: both sides kept |
| `packages/i18n/locales/en.json`, `ar-XB.json` (by its command) | `admin`, below `advertising` | every staff track |
| `apps/admin/test/advertising/{rules,planner}/` | tests and fixtures | none |
| `e2e/admin/advertising.spec.ts`, `e2e/a11y/admin-advertising.spec.ts` | added cases | TADU5: both sides kept |

`apps/admin/src/router.tsx`, `views/shell.tsx` and `views/tenants/detail.tsx` are not touched.

## Out of scope

- Every procedure; the plans themselves (TADU2); leads, results and tests (TADU5); a rule language
  or an editor for new kinds of rules; the split between platforms beyond its rule (off, Q41.1311).
- For `docs/HUMAN_TODO.md`: nothing new.

## Decisions taken by default

1. **A preview before a set is used is the page's demand,** since the server does not ask for it. It
   is comfort for a careful person, not a guard: the guard and the pace hold anyway.
2. **Rules are typed in a form from the ranges, never as JSON:** a number in the wrong unit would
   move every customer's money.
3. **One track, not two.** TADP and TADA both follow TADS, and both screens need the same review of
   money.

**Screens for later:** none.

## Rules for the steps

- **Read:** `CLAUDE.md`, this spec, rule 16 of `autobuild/RULES.md`,
  `autobuild/designs/vanyre/BRIEF.md` with the mock-ups named, and the merged pages below
  `apps/admin/src/routes/advertising/` as the pattern.
- **Models** (`autobuild/COORDINATION.md` section 13). *Sonnet, medium*: one package, tests named.
  *Opus, high*: across packages, over money, or failed once. *Every review: Opus, high, by an agent
  that did not see the work.* *Fable, high*: only TADU4S13 (code that moves or limits money, point
  2). Above 70 % of the week's use it runs on Opus, gets its line in `autobuild/FABLE_OWED.md` and
  is done again after the reset.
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
| TADU4S01 | [free] Cases and texts | test | `test/advertising/{rules,planner}/fixtures/`: every rule of set 1 with the sentence it must read, an unknown rule, a preview with and without changes, decisions; runs in every stage and cause, a brief with each source, a launch with its sums; catalog texts. `P`, `pnpm i18n:test-language` | Opus high | Opus high | Q41.2702, 2703, 2706, 2707 |
| TADU4S02 | Check what was merged | docs | Names, ranges, codes, causes; the four points asked; `docs/DECISIONS.md`. `node tools/verify.mjs --only check` | Sonnet medium | Opus high | Asked of the server |
| TADU4S03 | Rules: reading | build | `rules/{page,queries,sentence}`. Cases: each rule, off, an old number, an unknown key, read right only, none. `P`, `E "rules"`, `A` | Sonnet medium | Opus high (money shown) | Q41.2702 |
| TADU4S04 | Rules: preview and decisions | build | `rules/{preview,decisions}`. Cases: 1 and 28 days, `too_large`, a day without figures, two currencies, page 2. `P`, `E "rules"`, `A` | Opus high | Opus high (money shown) | Q41.2703 |
| TADU4S05 | Rules: changing for all | build | `rules/form.tsx`. Cases: each range at its edge and one past it, no preview yet, the rules changed after the preview, `stale_version`, an older number, off, a rule of the platforms, one right short. `P`, `E "rules"`, `A` | Opus high | Opus high (money) | Q41.2704 |
| TADU4S06 | Rules: one customer | build | `rules/tenant.tsx`, a line on the customer's page. Cases: own, off, taken away, another customer in the address, an old version. `P`, `E "rules"`, `A` | Opus high | Opus high (money) | Q41.2705 |
| TADU4S07 | Planner: reading, run again | build | `planner/{page,queries}`. Cases: each stage and cause, no run yet, an open run, takeover asked and refused. `P`, `E "planner"`, `A` | Opus high | Opus high | Q41.2706 |
| TADU4S08 | The brief | build | `planner/brief.tsx`, the profile's button. Cases: each source, a guess, back to the rules, media with and without point 3, an old version, a file of another customer refused. `P`, `E "planner"`, `A` | Opus high | Opus high | Q41.2707 |
| TADU4S09 | Launch | build | `planner/launch.tsx`. Cases: `approve`, `suggest_only`, not the last run, limits above the budget, a lost answer, a double click, one right short. `P`, `E "planner"`, `A` | Opus high | Opus high (money) | Q41.2708 |
| TADU4S10 | Order of platforms, planner's switch | build | `rules/order.tsx`. Cases: keyboard alone, an old version, a platform twice. **Blocked without points 1 and 2.** `P`, `E "rules"`, `A` | Sonnet medium | Opus high | Q41.2709 |
| TADU4S11 | The whole; reach | test | From a preview to a set in use, and from a brief to a launch, on the real staff server; every page and question in `en` and `ar-XB`, 360 pixels, keyboard alone; the seconds. `E "rules"`, `E "planner"`, whole `pnpm test:a11y` | Opus high | Opus high | Q41.2701 |
| TADU4S12 | Break it | harden | By an agent that did not see the work: two tabs, an old list, the back button, a right taken away meanwhile, numbers typed with comma and point; faults fixed at the cause with a test. `P`, whole `e2e/admin/advertising.spec.ts` | Opus high | Opus high | all |
| TADU4S13 | **Review: what moves money** | review | Can the page send other rules than those it showed and previewed; a value in the wrong unit; a launch with other limits than the question named; another customer than the question named; one right short on every call | Fable high | none | Q41.2703 to 2709 |
| TADU4S14 | Repairs of the review | build | Each finding at its cause, with a test that failed before. `P`, the browser cases touched, `A` | Opus high | Opus high | what the review found |
| TADU4S15 | Documents, licences, acceptance | accept | `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md` ("A rule set was wrong": the older number again, or off), `docs/BUILD_REPORT.md`; `pnpm check:licences`; full `pnpm verify`; `pnpm accept:run --only verify,check:selftest --strict`; `pnpm test:e2e`, `pnpm test:a11y` with the added seconds | Opus high | Opus high | all |

**Order and needs.** S01; S02 when the needs are in `main`; then S03 to S06 in order, and beside
them S07 to S09 in order, since they own other folders; S10 after S03; S11 to S15 in order. At most
two agents at a time.

**Free steps, with `main` alone:** S01. **Number of steps:** 15.

**Deploy:** nothing to run, no variable.
