# Spec of track TADU2: Advertising screens for staff

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16; screens are
built now: section 23 and builder rule 16 of `autobuild/RULES.md`). This track builds,
in the staff app, the staff screens of `docs/design/part-41.md` section 12 that need TADO and TADY
only; Rules are in TADU4, leads, results and tests in TADU5. Step ids: `TADU2S01` to
`TADU2S19`. Requirements: Q41.2501 to Q41.2515. KPIs: KAD51, KAD52. No migration, no feature key, no
permission, no procedure. Branch: `claude/final-build-tadu2`. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_E.md`; `autobuild/COORDINATION.md`
wins over both, and `docs/REQUIREMENTS.md` over every document.

**The tracks TADU1 to TADU5 are the one home of every advertising screen:** TADU1 and TADU3 for the
customer, TADU2, TADU4 (rules, planner) and TADU5 (leads, results, tests) for staff. No other track
of part 41 builds one, and no row goes into `autobuild/UI_DEFERRED.md`. TADM's planned steps TADMS35
and TADMS36 become TADU2S10, S11 and S12 here (decided by the chain session, 25 December 2026); the
chain session takes them out of TADM's plan before this track starts, and S04 checks that they are
gone. TADMS34 is in TADU1.

**Needs:** TADO and TADY in `main` (TADO brings TADM and TADS with it). The steps marked **[free]**
need `main` alone.

The owner: "the automations should only be managed from our admin platform" (section 16). These
screens are where that happens: what runs for whom, with which money, how near to the limits, what
the AI did and why, and the ways to stop one tenant, one platform or everything.

## Words

- **Read, manage, money**: the staff permissions `advertising.read` (owner, support), `.manage` and
  `.money` (owner). **Named question**: a confirmation that names the customer, the platform, the
  account id and the amount it is about.
- **Guard**: the check before a change goes out (TADK, TADS). **Its sums**: what is spent, bound and
  still possible against each limit, as a change or a tenant shows them.
- **Exposure**: the most that all tenants together may still cost us. **Ceiling**: its limit.
- **Stop**: pause ours and start nothing. **Seal**: send nothing at all to a platform, pauses
  included. **Breaker**: closed by itself after strange spending; staff open the way again.
- **[main]**: in `main` on 25 December 2026. **[plan X]**: in that track's spec or on its branch
  only. The merged code is the truth: a name that differs is used as merged and recorded in
  `docs/DECISIONS.md` ("TADU2: names that differ from the specs").

## Where the track starts

| What | Where | State |
| --- | --- | --- |
| Staff pages: `page.tsx` with `queries.ts`, `api` typed by the staff contract, `useInfiniteQuery` for "Load more" | `apps/admin/src/routes/{credits,operations,plans}/` | [main] |
| A tenant's page with tabs | `apps/admin/src/views/tenants/detail.tsx` | [main] |
| Sidebar with entries by permission | `apps/admin/src/views/shell.tsx` | [main]; not edited here, see "Requests" |
| Helpers `signInStaff`, `ADMIN`; the scan | `e2e/admin/helpers.ts`, `e2e/a11y/admin.spec.ts`, `scan.ts` | [main] |
| `advertising.read`, `.manage`, `.money` in the list of permissions | `packages/api-contract-admin/src/roles.ts` | [main]; `4116` gives `manage` to `owner` with TADS |
| Router `advertisingManagers`: `list`, `setCredential`, `check` | `packages/api-contract-admin/src/advertising/managers.ts` | [main], TADH |
| Router `admin.advertising` with `tenant`, `limits`, `plans`, `changes`; mounts `managers` and `funds` | same folder | [plan TADS] Q41.1187, steps TADSS26a, 26b |
| `accounts`, `identities`, `details`, `tasks`, `managedSettings`, `deposits`, `invoices` | `advertising/managed.ts` | [plan TADM] Q41.1266 |
| `fees`, `funds` as `advertisingFunds` | `advertising/funds.ts` | [plan TADY], on its branch |
| `overview`, `alarms`, `exposure`, `platforms`, `changes.all` | `advertising/{overview,platforms}.ts` | [plan TADO] Q41.1940 |

## Screens and procedures

Every staff row of design section 12 and of the tables "Screens for later" of TADS, TADM, TADO,
TADR, TADF2 and TADB2 stands here; those of TADP, TADA and TADQ's staff button are in TADU4, those
of TADI, TADC and TADX in TADU5. All procedures are below `admin.advertising`; "in main" is 25
December 2026.

| Screen | Procedure | Owning track | In main |
| --- | --- | --- | --- |
| Overview | `overview.summary`, `overview.tenants`, `overview.switch` | TADO | no |
| Overview: alarms | `alarms.list`, from there `tasks.list` | TADO, TADM | no |
| Overview: stop one tenant | `tenant.stop`, `tenant.start` | TADS | no |
| Overview: stop a platform or all, seal, breaker | `platforms.list`, `.stop`, `.start`, `.seal`, `.closeBreaker`, `.setSwitch` | TADO | no |
| Overview: ceiling | `exposure.set` | TADO | no |
| One tenant | `tenant.get`, `.setMode`, `.stop`, `.start`; `limits.set`, `.setCeiling` | TADS | no |
| One tenant: plans | `plans.list`, `.get`, `.preview`, `.save`, `.launch`, `.end` | TADS | no |
| One tenant: accounts, data | `accounts.get`, `details.set` | TADM | no |
| Changes | `changes.all` | TADO | no |
| Changes: one, decide, undo | `changes.list`, `.decide`, `.undo`; planned `changes.get` | TADS; A1 | no |
| Tasks | `tasks.list`, `.done`, `.add` | TADM | no |
| Accounts | `accounts.list`, `.get`, `.request`, `.hold`, `.enter`, `.close`; `identities.enter`; `deposits.list`, `.back`, `.settle`, `.writeOff`; `managedSettings.get`, `.set` (with `ourAddress`; `ourLegalName` of TADF2) | TADM | no |
| Manager accounts | `managers.list`, `.setCredential`, `.check` | TADH, as `advertisingManagers` | **yes** |
| Manager accounts: quota, version ends, blind spots | `platforms.list`, `.setFacts` | TADO | no |
| Manager accounts: live check, waiting places, refused places file | none | TADR, TADB2; A3 | no |
| Money: fees | `fees.list`, `.setPlan`, `.setTenant` (TADO writes `funds.fees.*`; S04 settles the path) | TADY | no |
| Money: one tenant | `funds.get`, `.list`, `.adjust`, `.refund` | TADY | no |
| Money: platforms' invoices | `invoices.put`, `.get`; `funds.compare` is used by them on the server | TADM, TADY | no |

### Asked of the server

These are asked by the chain session, not by a step of this track. **S04 confirms each against
`main`**; none is invented, and none holds the track up.

1. **One change by its id** (TADS, planned name `changes.get`): `changes.all` gives ids and codes;
   reason, figures and the guard's sums stand in `changes.list`, which takes no id. Without it the
   page links to the customer's changes, filtered by platform and state.
2. **The names of staff** (TADS and TADO; TADH for `managers.list`, TADY for the ledger): "who set
   it", "who stopped it" and "who decided" are staff ids, and the only list of staff needs
   `staff.manage`, which `support` lacks. A display name beside the id. Without it the page says "a
   colleague" with the time, never a raw id.
3. **Live check, waiting places and our pace of a platform** (TADR's row "Platforms at a glance"),
   Microsoft's **two account settings and a refused places file** (TADB2): `platforms.list` has
   none. TADO, to join them. Without it they are not shown.
4. **The paths of fees and funds:** `funds.fees.*` as TADO writes it, or `fees` and `funds` of
   TADY's `advertisingFunds`: TADS decides when it mounts them.

## Requirements

### What holds on every screen

**Q41.2501 Where the code lives.** Only in `apps/admin`, and in `packages/blocks-staff` for a part
that two screens use as a block (`CLAUDE.md`, "Code": staff-only code in the four staff packages).
Pages are routes below `/advertising/` in the way of `routes/credits`. Data only through `api` with
the query helpers the staff app has: no second fetch layer, no server logic of this track. A block,
if one is made, gets its data only through the hooks of `@erp/blocks` and names a feature key. The
bundle of the client app holds none of it (`pnpm check` proves it).

**Addresses,** each a page of its own: `/advertising` (overview), `/advertising/tenants/$tenantId`,
`/advertising/changes`, `/advertising/tasks`, `/advertising/accounts`, `/advertising/money`,
`/advertising/money/invoices`, `/advertising/managers`. TADU4 and TADU5 add `/rules`, `/leads`,
`/results` and `/tests` below `/advertising`.

**Q41.2502 The server decides; the page tells.** A page asks `me.permissions` once: without
`advertising.read` it shows the no-permission state and calls nothing. What needs manage or money is
absent without that right, not greyed, and the page says once who can do it. A refusal by the server
all the same is shown as such. A customer who is closed or lacks the module is still readable, and
says so.

**Q41.2503 Old numbers never look new.** Lists of TADO are collected in passes: `refreshedAt` stands
beside them, and older than 90 minutes is marked. Null is "not known", never 0 and never an empty
cell. US cents (exposure, `spentUsdCents`) and the tenant's own currency are never mixed or added;
money is shown from minor units with its currency code. "Off" of the pass says since when.

**Q41.2504 One question, and what it names.** What stops, spends, moves money or cannot be undone
asks once more with a named question and a reason, within the length the procedure allows, where it
takes one. The values sent are those the person **saw** (`stoppedAt`, `sealedAt`, `breakerUntil`,
`fromUsdCents`, `version`): `stale` or an old version shows what changed and keeps what was typed. A
double click sends once. After a call in doubt the page shows "nobody knows yet", reads the state
and offers no second try. The customer in the question comes from the row of the answer that is on
the page, never from the address alone.

**Q41.2505 States, look, reach.** Loading, empty, error, no-permission on every page (rule 16).
Design: `autobuild/designs/vanyre/`, `BRIEF.md` and the mock-ups DesignAdmin, BlockOverview,
BlockDetail, Components; parts of `@erp/ui` and tokens; nothing new for one screen; amber only on
what the AI made. Logical directions; texts from the catalog, namespace `admin`, below
`advertising`. Phone width of 360 pixels (tables become rows with labels), keyboard, screen reader,
`ar-XB`, light and dark. Each page has its browser test and its scan. A platform's raw message is
shown nowhere but in `error_message` of a change, as plain text (TADSS26b). No page calls a
platform; no `eval`, no dynamic import from data.

**Q41.2506 Nothing about people.** No screen shows a lead's name, address, answer or record, a
credential, or a payment page's address: the procedures do not answer them, and a test looks for the
fixtures' planted values in every page.

### Overview

**Q41.2507 The first page answers three questions.** `/advertising`: *Is anything wrong?* `stopped`,
open breakers, seals, alarms of today and yesterday by code, open staff tasks with the oldest, each
with its link. *How much can it cost us?* Exposure against its ceiling with the sum and what is
free, budgets and spending of the month, tenants without a rate. *Who?* The tenants with state,
budget, funds, spending, the share of lead finding, exposure, health with its reasons, and how old;
filters, search and the three sorts of `overview.tenants`; "Load more" by cursor. The numbers of
versions, tests and returns (Q41.1945) when they are not null. The health filter and the sort are in
the address, so a link opens the same list.

**Q41.2508 Stop one, one platform, everything.** From the overview, from a tenant and from Manager
accounts, at most two presses away on every page of the section:

- *One tenant*, or one account of it: `tenant.stop` with a reason; `tenant.start` says that it ends
  only a stop by staff or `changed_outside`, accepts no terms and sets no budget.
- *One platform* or *everything*: `platforms.stop`. The question names the number of tenants and
  campaigns. For "everything" the entry `all` has neither (Q41.1932): tenants come from
  `overview.summary`, campaigns are the sum over the five platforms, and tenants are never added
  over platforms. It wants the word typed.
- *How far*: `pausing` in words: to check, confirmed, still running, not read, without a key,
  closed. "Stopped" is written only when `done` is true. "Not read" is never counted as stopped: "a
  stop never reads as done while something of ours can still spend" (TADO). The page reads again
  every 15 seconds while it is not done.
- *Start again*: with the `stoppedAt` that was seen.
- *Seal* (money): says that not even a pause goes out; `still_running` shows the number and asks
  once more for `whileRunning`. *Breaker* (money): what closed it, when, and opening it again.
- *Switches* of `platforms.setSwitch`, as many as the answer has, each with since when.
- *Ceiling* (money): `exposure.set` with the present value; `large_change` asks once more with both
  values; null is "no ceiling of our own" and says what then holds.

### One tenant

**Q41.2509 Everything of one customer.** `/advertising/tenants/$tenantId`, live by `tenant.get`:
state, who stopped it and why, mode, budget, funds, months, accounts with limit, spent and state,
needs, and **the guard's worst case** against the budget, the ceiling and the money left, as a table
with the sum. Change mode (tenant or account; "automatic" says that nothing waits for a person),
limits (`over_budget` shows the budget and the sum of limits) and ceiling: `limits.set` and
`limits.setCeiling` both need the money right. Links to its changes, accounts and money; TADU4 and
TADU5 add theirs.

**Q41.2510 Its plans.** List; one version as text (campaigns, places, days, daily amounts) with its
ads as they look: headline, text, picture, in a neutral frame that copies no platform's design;
`plans.preview` as a difference with the problems and the guard's sums. Launch and end ask a named
question with the highest amount per day and in total. `plans.save` changes name, end day, daily
amounts and texts of a copy; a refused member shows its problem beside the field. There is no editor
for a whole plan: a new one comes from the planner.

### Changes

**Q41.2511 What was done and why.** `/advertising/changes` over all tenants (`changes.all`), by
platform and state, and per tenant (`changes.list`). One change: what, before and after, the reason
with its figures, who or what decided it (rule, planner, person), the guard's sums with each limit
and what is left, the times, "waits for the month to turn" with its day, and the error. Approve or
reject one or several of **one** tenant (mode `approve`); undo with what it brings back, and why it
is refused. A mixed choice over tenants is not offered. What the AI wrote is marked amber.

### Tasks, accounts, invoices

**Q41.2512 Tasks and accounts** (from TADMS35). `/advertising/tasks` and `/advertising/accounts`:

- "**Tasks**: filter by who, kind, platform, customer; what to do in one sentence, the platform's
  link, the name to type with a copy button; end with a note, or `allow`/`refuse` where the task
  asks it, always for the trade or Page the task was opened for (what changed meanwhile is said, not
  overwritten)." Oldest first. Tasks that end by themselves have no button and say what ends them.
- "**Accounts**: all customers and platforms, state, reason, since; request, hold, enter, close;
  Pages; deposits with their state; settings and places left (`CONFLICT` on an old version keeps
  what was typed)."
- "What moves money or cannot be undone (close, `force`, deposits back, settle, write off, settings
  `deposits` and `slots`) asks once more and names the customer, the platform, the account id and
  the amount in the question. A button for it is not there without the permission."
- "A double click sends once. After a call in doubt the screen shows 'nobody knows yet' and offers
  no second try."
- A table gives **every** task code of Q41.1260 its sentence, its answers and its link, every
  `alarm_<code>` among them; a test compares it with the closed list of the code. `tasks.add` for
  its two codes says that documents go to the platform's own link and are never kept here.

**Q41.2513 The platforms' invoices** (from TADMS36). `/advertising/money/invoices`: "Platform and
month first; then a row per account with the amount without and with tax, typed in the currency's
own decimals and sent in minor units; the difference and the missing accounts below, each with the
customer's name." "Changing a line that was compared before asks once more. Read rights see
everything and change nothing." At most 500 lines a save; the missing accounts load by the cursor.
Nothing is booked here; a difference links to the customer's money.

### Money

**Q41.2514 Fees and funds.** `/advertising/money`: the fee of each plan ("not set" is not 0 %, and
means that nobody on it can start), typed as a percentage with two decimals and sent in basis
points; a customer's own fee or "as its plan". A new fee is a new version of the terms, and the
question says so. One customer: budget that holds, wanted and next; received, spent, left, absorbed,
fee and tax; open charges with tries, next try and code; refunds under way; the ledger with "Load
more", a marker shown as a note and not as money. Adjust (`below_zero`; the currency asked only
while there is none) and refund (`spend_open`), both money, both with a named question.

### Manager accounts

**Q41.2515 Manager accounts.** `/advertising/managers`: per platform the credential set or not, who
set it and when, state, last error as a sentence, expiry, last check. Typing a credential: a
password field without autocomplete, sent once, never shown, kept or logged, emptied after the
answer; "Check" asks the platform through the server. Without `ADS_MANAGER_PUBLIC_KEY` the server
answers `not_configured`, as the test servers do (`tools/dev/lib.mjs` clears the private key): so
the browser test proves the refusal and the emptied field, component tests the rest. This half is
built on `main`. With TADO: used and allowed requests, refusals, our wait, the API version and its
end with "I looked at the vendor's page today" (`setFacts`), blind spots in words, and the stops of
Q41.2508.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KAD51 how fast staff can stop | from every page of the section at most 2 presses to the question that stops the tenant, a platform or everything; at 5,000 tenants each read behind the question answers within 200 ms (p95) | presses: `pnpm test:e2e e2e/admin/advertising.spec.ts -g "stops"`; reads (`platforms.list`, `overview.summary`): TADO's tool on `erp_perf`, `node tools/kpi/ads-overview.mjs --only KAD32 --gate`; no tenants are seeded in the browser database |
| KAD52 nothing unsaid | each state, reason, task, alarm, need and error code of the merged staff contracts has a text and a case: 100 % | `pnpm test apps/admin/test/advertising` |

## What changes for people using the app

Staff with `advertising.read` can open `/advertising`, with Overview, Changes, Tasks, Accounts,
Manager accounts and Money in the section's own navigation; the sidebar entry comes with TUI22.
Customers see no change.

## Requests to others (given to the board by the chain session, not built here)

1. **TUI22 (chain D) owns the staff sidebar and the staff console's pages.** Asked: one entry
   "Advertising" with the route `/advertising`, for holders of `advertising.read`; and a link to
   `/advertising/tenants/<id>` from the tenant's page. Until then the section is reached by its
   address and by the links in alarms and tasks. The parts here are plain components with their data
   given from outside, so that TUI22 can take them over as pages of its app.
2. **TUI01:** nothing is asked. It leaves `apps/admin` alone but changes
   `packages/ui/src/layout/app-shell.tsx`, which the staff shell draws: once it is in `main`, S15
   looks at the section again in the new shell.

**Three staff files that TUI08 and TUI19 change too** (both have them on their branches):

| File | What this track does |
| --- | --- |
| `apps/admin/src/views/shell.tsx` | not touched |
| `apps/admin/src/views/tenants/detail.tsx` | not touched; the link is part of request 1 |
| `apps/admin/src/router.tsx` | two lines, an import and the entry of `advertisingRoutes`, which is made in this track's own `routes/advertising/routes.tsx`. In a conflict take `main`'s side and add the two lines again |

## Frozen clauses changed

None expected. No contract, matrix or permission is touched.

## Files

| File | What | Shared with |
| --- | --- | --- |
| `apps/admin/src/routes/advertising/` | one folder per page with `page.tsx` and `queries.ts`; `parts/` for what pages share (named question, "not known", age, progress of a stop, guard's sums) | none |
| `apps/admin/src/router.tsx` | two lines | TUI08, TUI19, TUI22 |
| `packages/blocks-staff/src/` | only when a block is reused by two screens | TUI22 |
| `packages/i18n/locales/en.json`, `ar-XB.json` (made by its command) | `admin`, below `advertising` | every staff track |
| `apps/admin/test/advertising/` | tests, fixtures, the stand-in | TADU4, TADU5 later |
| `e2e/admin/advertising.spec.ts`, `e2e/a11y/admin-advertising.spec.ts` | the one browser file, the one scan file | TADU4, TADU5 add cases |

Every address and file name says `advertising`, never `ads`: ad blockers hide the other
(`autobuild/specs/part-41/NOTES.md` section 6).

## Out of scope

- Every screen of the customer (TADU1, TADU3); rules and planner (TADU4); leads, results, tests
  (TADU5); the sidebar and the tenant's page (TUI22). The lock and the feature key of a customer:
  they are set in the pages "Plans" and the tenant's overrides, which exist.
- Any procedure, permission, rule, alarm or migration; alert rules (TADO); reading an invoice from a
  file; charging a customer (TADY); an editor for a whole plan.
- The lists of parts 43 and 44 (tests and automations of every module): only links go there.
- For `docs/HUMAN_TODO.md`: nothing new. The manager credentials are lines 41-TADH; this track adds
  to them only the address of the page where they are typed.

## Decisions taken by default

1. **Six rows of the design as eight pages here** (listed under Q41.2501): "Tasks" is Tasks and
   Accounts, as TADM's newer table cuts it, and Money has the invoices below it. With TADU4 and
   TADU5 the staff have twelve.
2. **Absent, not greyed, without the right:** a grey button for money invites asking for the right.
3. **A word typed only for "everything".** More hurdles would slow the one action that must be fast.
4. **TADMS35 is two steps** (tasks, accounts): together they pass 770 lines.
5. **No choice over several tenants for approve and undo:** the procedures take one tenant, and one
   wrong press must not reach many.
6. **15 seconds** between two looks at a stop, only while it is open: TADO walks once a minute.

**Screens for later:** none.

## Rules for the steps

- **Read:** `CLAUDE.md`, this spec, rule 16 of `autobuild/RULES.md`,
  `autobuild/designs/vanyre/BRIEF.md`, the mock-ups named, and `apps/admin/src/routes/credits/` as
  the pattern.
- **Models** (`autobuild/COORDINATION.md` section 13). *Sonnet, medium*: one package, tests named.
  *Opus, high*: across packages, over money or stops, or failed once. *Every review: Opus, high, by
  an agent that did not see the work.* *Fable, high*: only TADU2S17. Above 70 % of the week's use it
  runs on Opus, gets its line in `autobuild/FABLE_OWED.md` and is done again after the reset.
- **Gates.** Its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only
  check`; the report has `Verify: exit 0`. One full `pnpm verify` at acceptance. Database first:
  `pg_ctlcluster 16 main start`. Never `playwright install`; stop every server you start.
- A step has at most about 770 lines of code and tests. The report of a step with a screen has the
  lines `Rule 14:`, `Provides:` and `Pictures:` (each state, desktop and phone, light and dark).
- **The stand-in** answers `admin.advertising.*` in tests from fixtures; from S04 on they are parsed
  with the contract's schemas. Browser tests from S05 on use the real staff server with rows seeded
  as TADO's and TADM's tests seed them. No test calls a platform or Stripe.
- A screen that lacks a procedure says so in its report and stops; it never adds server logic.
- **Browser time.** `test:e2e` took 2,089.5 s of its limit of 2,400 s, `test:a11y` 376.8 s of 566 s
  (`docs/acceptance/suites.json`, 23 December 2026); no limit is raised, and `test:e2e` runs the
  scan files too. So **one** browser file and **one** scan file, each step adds its cases (`-g` runs
  them alone), states in component tests, one flow per page in the browser. Aim: at most 55 s for
  the flows and 40 s for the scans. Each report has `Browser seconds:` before and after. If the
  whole does not fit the limit, the step says "does not fit" with the seconds, and the chain session
  decides.
- No weaker test or check. A new browser test raises the floor: `node tools/accept/run.mjs --floor
  --raise`.

## Step outline

`P` is `pnpm test apps/admin/test/advertising`; `E "x"` is `pnpm test:e2e
e2e/admin/advertising.spec.ts -g "x"`; `A` is `pnpm test:e2e e2e/a11y/admin-advertising.spec.ts`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADU2S01 | [free] Cases and texts first | test | Fixtures of the overview, a stop in 8 states, a tenant, changes, tasks, funds, with what the page must read; planted names, secrets and staff ids; catalog texts. `P`, `pnpm i18n:test-language`, `node tools/verify.mjs --only check` | Opus high | Opus high | Q41.2503, 2506, 2508; KAD52 |
| TADU2S02 | [free] The section and its parts | build | `routes/advertising/routes.tsx`, the section's own navigation, no-permission state, `parts/`: named question, "not known", age, progress of a stop, guard's sums, "a colleague". `P`, `E "access"`, `A` | Opus high | Opus high (who sees what) | Q41.2501 to 2505 |
| TADU2S03 | [free] Manager accounts, first half | build | On `advertisingManagers.*` of `main`: list, credential, check; the browser proves `not_configured` and the emptied field. `P`, `E "managers"`, `A` | Sonnet medium | Opus high (credentials) | Q41.2515 |
| TADU2S04 | Check what was merged | docs | Names, paths, codes and shapes against this spec; the four points asked; TADMS35 and TADMS36 gone from TADM's plan; which of TUI08, TUI19, TUI22 is in `main`; `docs/DECISIONS.md`. `node tools/verify.mjs --only check` | Sonnet medium | Opus high | Where the track starts |
| TADU2S05 | Overview | build | Summary, tenants with filters in the address, alarms. `P`, `E "overview"`, `A` | Opus high | Opus high (money shown) | Q41.2507 |
| TADU2S06 | Stops, seal, breaker, ceiling | build | Everything of Q41.2508 with old values, doubt and progress. `P`, `E "stops"`, `A` | Opus high | Opus high (money) | Q41.2508, 2504; KAD51 |
| TADU2S07 | One tenant | build | State, worst case, mode, limits, ceiling, stop. `P`, `E "tenant"`, `A` | Opus high | Opus high (money) | Q41.2509 |
| TADU2S08 | Its plans | build | List, version, preview, copy, launch, end. `P`, `E "plans"`, `A` | Opus high | Opus high (money) | Q41.2510 |
| TADU2S09 | Changes | build | Both lists, one change, decide, undo. `P`, `E "changes"`, `A` | Opus high | Opus high (money) | Q41.2511 |
| TADU2S10 | Tasks (from TADMS35) | build | See below the table. `P`, `E "tasks"`, `A` | Opus high | Opus high | Q41.2512; TADM Q41.1266, 1260 |
| TADU2S11 | Accounts (from TADMS35) | build | See below the table. `P`, `E "accounts"`, `A` | Opus high | Opus high (money) | Q41.2512; TADM Q41.1266 |
| TADU2S12 | The platforms' invoices (from TADMS36) | build | See below the table. `P`, `E "invoices"`, `A` | Opus high | Opus high (money) | Q41.2513; TADM Q41.1262 |
| TADU2S13 | Money | build | Fees, one customer's funds, ledger, adjust, refund. `P`, `E "money"`, `A` | Opus high | Opus high (money) | Q41.2514 |
| TADU2S14 | Manager accounts, second half | build | Quota, versions, blind spots, facts, the stops. `P`, `E "managers"`, `A` | Sonnet medium | Opus high | Q41.2515 |
| TADU2S15 | Reach, and 5,000 tenants | test | Every page and question in `en` and `ar-XB`; 360 pixels; keyboard alone; the section in the shell of TUI01 if that is in `main`; the seconds; the reads of KAD51 at 5,000 tenants. Whole `pnpm test:a11y`, `E "stops"`, `node tools/kpi/ads-overview.mjs --only KAD32 --gate` | Opus high | Opus high | Q41.2505; KAD51 |
| TADU2S16 | Break it | harden | By an agent that did not see the work: two tabs, an old list, the back button, another customer's id in the address, a right taken away meanwhile, a lost answer, hostile names; faults fixed at the cause with a test. `P`, whole `e2e/admin/advertising.spec.ts` | Opus high | Opus high | all |
| TADU2S17 | **Review: who sees what, stops and money** | review | Read, manage and money one right short on every page and call; can a question name another customer than the call; can a stop read as done; does a sum on the page differ from the server's; nothing of people or credentials | Fable high | none | Q41.2502 to 2515 |
| TADU2S18 | Repairs of the review | build | Each finding at its cause, with a test that failed before. `P`, the browser cases touched, `A` | Opus high | Opus high | what the review found |
| TADU2S19 | Documents, licences and acceptance | accept | `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md` (stop, seal and breaker by the page beside TADS's `pnpm ads:switch`), `docs/BUILD_REPORT.md`, the page's address in the 41-TADH lines; `THIRD_PARTY.md` if anything was copied; `pnpm check:licences`; full `pnpm verify`; `pnpm accept:run --only verify,check:selftest --strict`; `pnpm test:e2e`, `pnpm test:a11y`, with the added seconds; KPIs | Opus high | Opus high | all |

**S10 and S11 in full.** Source: TADM's step TADMS35, `autobuild/steps/TADMS35.md` at commit
`7b2c16c14`, taken over word for word where it fits; its shared rules are section 4 of
`autobuild/steps/TADM-contract.md` there.

- *Outcome.* "Staff open one list, oldest first, see what to do for which customer at which
  platform, do it and end it with a note; and find for each customer every managed account with its
  state, reason, money and Page."
- *Read.* `packages/api-contract-admin/src/advertising/managed.ts` and
  `packages/server-admin/src/procedures/advertising/managed.ts` (TADMS26, 27);
  `apps/admin/src/routes/plans/` and `apps/admin/src/views/tenants/` as the pattern.
- *Owns.* The folders `tasks` and `accounts` of `apps/admin/src/routes/advertising/`, lines in this
  track's `routes.tsx`, the catalog, `apps/admin/test/advertising/**`, cases in the two browser
  files.
- *Settled.* The four points quoted in Q41.2512.
- *Done when.* "each kind of task ended; an account from
  request to closed; an id entered for the wrong customer refused; money back asked twice and sent
  once; a staff member with read only; an old version"; the scan passes; pictures are named.
- *Out of scope.* Invoices (S12). Alert rules (TADMS12b).
- *Review.* "Act as staff with read, manage and money rights. Try to do to customer A what the
  screen shows for customer B: two tabs, an old list, the back button."

**S12 in full.** Source: TADM's step TADMS36, `autobuild/steps/TADMS36.md` at commit `7b2c16c14`.

- *Outcome.* "Staff put in a platform's invoice line by line, and see at once which accounts differ
  from our books and which are missing."
- *Read.* The `invoices` procedures in `managed.ts` (TADMS25); the pages of S10 and S11.
- *Owns.* The folder `money/invoices`, a line in `routes.tsx`, the catalog,
  `apps/admin/test/advertising/**`, cases in the two browser files.
- *Settled.* The points quoted in Q41.2513.
- *Done when.* "a month that fits; one that differs; an
  account of nobody; a currency without decimals; an amount with too many decimals refused; read
  only"; the scan passes; pictures are named.
- *Out of scope.* "Reading an invoice from a file. Charging a customer (TADY)."
- *Review.* "Type amounts as people do (comma, point, spaces, a pasted total) and compare what is
  stored to the last unit."

*Changed against the two briefs:* the sidebar entry is asked of TUI22 and not made here; the
browser files they name become cases of the one file (browser time); the commands
`tadm-checks.mjs` are TADM's and become the gates of this spec.

**Order and needs.** S01, S02, S03 in order. S04 needs TADO and TADY in `main`. S05 and S06 after
it, in order; S07 to S09 in order; S10, S11, S12 in order and beside S07 to S09, since they own
other folders; S13 and S14 after S12. S15 to S19 in order. At most two agents at a time.

**Free steps, with `main` alone:** S01 to S03. **Number of steps:** 19.

**Deploy:** nothing to run, no variable. The pages are there for staff with `advertising.read`.
