# Build order: from the MVP to the final platform, in parts

Prepared 7 December 2026, after an audit of the built MVP and of every plan document. This file says **in what order** the work of `docs/plan/ROADMAP.md` is done, cut into parts that each leave a working app. The roadmap stays the home of **what** each work group (S1 to S10, F1 to F18, L1, L2, M1 to M5, V1, V2) contains and how large it is. When this file disagrees with `docs/REQUIREMENTS.md`, the requirements win and this file is fixed (`docs/README.md`).

**Status: adopted.** On 7 December 2026 the owner chose to have all of it built in this order, without further questions, and to have each finished part merged into `main` by the build itself. The build runs on the branch `claude/final-build`; how it runs is written in `autobuild/CHAIN.md`. Open owner questions do not hold the build back (`docs/OPEN_QUESTIONS.md`), among them C10, the price, typed into Stripe at checklist item 5.3, and D10, where the standby region lives, which is decided when the owner switches the standby on.

## Summary in plain language

- The work is cut into **22 parts, numbered 0 to 21**, plus five groups that wait for a trigger (a customer or a size that makes them necessary).
- **Every part ends with an app you can use and sell.** Nothing half-built is visible: new features sit behind feature keys that start off, and are switched on for tenant number one (your own company) first.
- **Part 0 adds nothing to the app.** The audit found that the plan documents were not in line with your answers of 7 December 2026, and that the checks on GitHub had never passed. The documents were corrected the same day. Part 0 repairs the checks, so that every later part can trust a green result.
- **Part 1 is the launch.** Parts 2 to 6 strengthen the core. Parts 7 to 10 add what customers need to customize without code. Parts 11 to 13 are for many tenants and large customers. Parts 14 to 18 are the business modules after the CRM. Parts 19 to 21 are the staff tools and version 2.
- **An ordinary release interrupts nobody**: people get the new version at their next page load. Only a few parts are different; they are listed under "What interrupts people using the app".
- Parts 0 to 6 should be done in this order. From part 7 on, the order can follow what customers ask for, as long as the "Needs first" column is respected. The unattended build follows the table from top to bottom and builds the groups that wait for a trigger last.

### Terms

| Term | Meaning |
| --- | --- |
| Part | A set of work groups released together. When a part is finished it is merged into `main` and the app is usable, with or without the parts after it. |
| Work group | A unit of the roadmap (S2, F9 and so on): pieces that have to be built in one go. |
| Feature key | A switch that turns one feature on or off per plan or per tenant. New keys start off. |
| Frozen contract | A rule of the built platform pinned by tests. The owner gave standing consent to change one when the work needs it; each change is recorded and independently reviewed (`CLAUDE.md`, `docs/DECISIONS.md`). |
| Write pause | A short moment in which people can read but not save, while a table is replaced by its new form. |
| Build step | One unit of unattended building, as in the MVP: about 770 lines of code and tests. Later work goes slower. |

---

## When a part counts as finished

1. `pnpm verify` exits 0, on the build machine and on GitHub.
2. The part's own tests pass, and so do the measurements it touches (K1 isolation and K2 permissions after any change to them; K3 after any change to how records are stored or listed).
3. Every change to tenant isolation, sign-in or permissions had an independent Claude review that did not see the work (`docs/REQUIREMENTS.md` section 12).
4. The part is merged into `main` by the build, once GitHub's checks are green. Once the live site is connected to `main`, that merge is the release: its migrations run before the code that needs them (part 1 makes the deployment wait for the migration). New features are behind feature keys that are off, then switched on for tenant number one, then put into a plan.
5. The owner gets a short release note: what is new, where to click to see it, what changed for people already using the app, and what it costs to run.
6. The documents describe what is now built: `docs/ARCHITECTURE.md`, `docs/contracts/` (each changed frozen clause recorded and independently reviewed), `docs/RUNBOOK.md`, `docs/plan/COSTS.md` from real bills, and the sizes of the groups that are left.

The build never waits for the owner (D11, answered 7 December 2026). The frozen contract clauses a part changes, the new vendors it needs and any table it replaces are listed in the part's release note. A table is never dropped or renamed: it is replaced by a new table and a reviewed online step that can be stopped and resumed, and the old table stays until the owner decides otherwise. What is measured for every part (isolation, permissions, speed, an upgrade under load, the browser and accessibility suites) is listed in `autobuild/CHAIN.md`.

---

## The parts, first to last

Sizes are the roadmap's middle estimates, in thousands of lines (code / tests). Steps are build steps at the MVP's pace.

| Part | Name | Work groups | Needs first | Size | Steps | What you can do when it is finished |
| ---: | --- | --- | --- | --- | ---: | --- |
| 0 | Put the checks in order | none (GitHub's checks, the guard on the frozen contracts, the build robot's files; the documents were corrected on 7 December 2026) | — | — | 3 | Nothing new in the app. GitHub runs the browser tests, the accessibility scans pass, a missed target is no longer recorded as a pass, and the frozen contracts are guarded by a check. |
| 1 | Launch | `docs/HUMAN_TODO.md` section 1 (items 1.1 to 1.13), one item the audit adds (a release waits for its migration), then sections 2 to 12 with the hosted checks 12.9 and 12.12 | part 0 | 3.8 / 3.1 | 9 | Customers sign up and pay online and get the CRM with the builder. Your company runs on it as tenant number one. Every database is copied each night to a second provider, and tenant admins are told when your staff sign in to their workspace. |
| 2 | Solid ground | S2, S1 | part 1 | 5.0 / 3.8 | 11 | Background work no longer depends on a once-a-minute call. Lists stay fast on very large tables. |
| 3 | Records, second pass | F1, F2 | S2 | 5.5 / 4.3 | 13 | History of every record, lists of related records, unique fields, automatic numbers, two people saving one record without losing work, and file attachments. |
| 4 | One app per role | F9 | — | 5.8 / 4.5 | 13 | Every role gets its own home page, navigation, pages and block layout. No fixed limit on roles. Preview the app as a role. Tenant changes merge inside a page. |
| 5 | Every sign-in method | F11 | — | 2.5 / 1.8 | 6 | Passkeys, an authenticator app, email and password, Google and Microsoft, beside the emailed code. Each tenant sets session length and required methods. |
| 6 | Ready for a hundred tenants | S3, S4, F16 | S2 | 6.8 / 5.3 | 16 | Colleagues' changes appear within 15 seconds. One tenant cannot slow the others. Several plans, free trials when staff choose, non-payment stages as settings, plan and seat changes in self-service. |
| 7 | Logic without code, part 1 | F4, F3 | S2, S1 | 8.5 / 5.8 | 19 | Formulas, computed fields, validation rules and conditional display. An inbox, email and push notifications, comments with mentions. |
| 8 | Logic without code, part 2 | F5, with the gate for outgoing calls and the connectors of F8 | S2, F3, F4 | 10.4 / 6.8 | 22 | Workflows, automations and approval chains with a visual editor, and calls to outside systems through approved connectors. |
| 9 | Connected to other systems | F6, the rest of F8, F15 | S2, S4 | 6.9 / 4.8 | 15 | A public API with keys and webhooks on higher plans, a visual query builder and scheduled imports, and email sent from the tenant's own domain. |
| 10 | Reports, print and CRM depth | F7, M1 | S2, F3 | 8.0 / 5.0 | 17 | Report pages with charts and pivot tables, a print template editor, PDFs made on the server. The CRM gains a calendar, a timeline, quotes and email logging. |
| 11 | Running hundreds of tenants | S5, S8 | S2, F2 | 5.0 / 3.0 | 10 | Closed accounts are deleted by themselves once their days have passed (90 for a customer, 30 for a trial that never paid), where staff switch it on. Template upgrades run in waves. A tenant list built for thousands, health dashboards, alerts. |
| 12 | Large customers | F10, F12 | F1, F2, F11 | 8.5 / 7.8 | 21 | Branches and departments, a "why can this user see this?" tool, staff roles as data. Company single sign-on and user provisioning. Every staff access logged (no grant or approval, owner 9 December 2026). Erasing or exporting one person's data. |
| 13 | AI that acts, and an instant start | F13, F17 | F1, F5, S3 | 5.8 / 3.8 | 12 | The AI creates and updates records and runs workflows after your confirmation, and helps build pages. A returning user's screens appear at once. |
| 14 | Money foundations | L1 | F1 | 2.5 / 1.8 | 6 | Several legal entities in one tenant, currencies with exchange rates, numbering per entity and year. |
| 15 | Invoicing | L2, M2 | L1, F2, F5, F7, F15 | 13.5 / 9.5 | 30 | Invoices that cannot change once posted, gap-free numbers, fiscal periods, EU VAT, e-invoices for Sweden and the EU format, sent from the tenant's domain. |
| 16 | Inventory and warehouses | M3 | L2, F5, F10 | 8.5 / 6.0 | 19 | Stock in several warehouses. |
| 17 | Purchasing | M4 | M3 | 5.0 / 3.5 | 11 | Purchase orders and receipts. |
| 18 | Accounting | M5 | L2 | 11.5 / 8.5 | 26 | A general ledger. |
| 19 | Staff scripts and the staff workspace | F18 | F5, F6, F8, F10, F11, F12 | 5.5 / 3.3 | 11 | Small scripts written by your staff for tier-3 customers. Your staff-only modules in their own app. A console layout per staff role. |
| 20 | Portals | V2 | F10, F11, S4 | 5.0 / 3.5 | 11 | A tenant's customers and suppliers sign in to a portal; public links with an expiry. |
| 21 | Offline use | V1 | F1, F17, S3 | 6.5 / 5.0 | 15 | The app works with a weak or missing connection and sends saved changes when it returns. |

About 315 build steps for the parts, and about 35 more for the groups below: about 350. In lines, parts and groups together come to about 156,600 of code and 112,500 of tests, the roadmap's figure for what is left.

### Groups that wait for a trigger

They slot in between parts when their trigger arrives. Each is usable on its own. The unattended build builds them last, after part 21, in the order S9, S10, S6, the two parts of S7, F14; each stays switched off until its trigger arrives. The standby part of S7 is built to work with any PostgreSQL host; where it lives (open question D10) is chosen only when the owner switches it on.

| Group | Trigger | Needs first | Size | Steps |
| --- | --- | --- | --- | ---: |
| S6: several databases and dedicated databases (also a dedicated database at a host with a Canadian region, `docs/REQUIREMENTS.md` section 3) | About 2,000 tenants or 1 TB in one database, or the first buyer who requires a dedicated database | S2, S3 | 4.3 / 3.5 | 10 |
| S7, standby part: a continuously updated copy of the databases in a second region, with a rehearsed switch-over (it meets the 4-hour target when the whole Frankfurt region is lost) | Built last for any PostgreSQL host; switched on when the owner has decided where it lives (D10) | — | 1.3 / 1.0 | 3 |
| S7, second-region part: North America | The first customer who requires North American hosting | S6 | 3.5 / 2.5 | 8 |
| S9: pre-computed totals and a reporting copy | The first dashboard over a record type with 50,000 or more records | S1, S2 | 2.5 / 1.8 | 6 |
| S10: a very large record type moves to its own table, detected and prepared automatically, confirmed by staff with one click | Before a record type nears 1 million records in one tenant | S1, S2 | 2.5 / 1.8 | 6 |
| F14: languages and a translation editor | The first customer who needs a language other than English | — | 2.0 / 1.0 | 4 |

### Why this order

1. **Part 0 before anything.** A builder following the plan documents as they stood on the morning of 7 December 2026 would have launched on one domain, without uptime measurement and without telling tenants about staff access, and would have built the wrong move of large record types (see "What the audit found"). The documents were corrected that day. Part 0 itself repairs the checks, because a part can only be called finished when a green result can be trusted.
2. **Part 2 right after launch.** S2 is the hub most groups need. Splitting the `records` table (S1) takes seconds while the data is small and hours later. Recovery from the loss of a whole region rests on the nightly copies of part 1 (back within about a day) until the owner schedules the standby region (`docs/REQUIREMENTS.md` section 8, D10).
3. **Parts 3 and 4 while few tenants have customized.** F1 copies every existing reference into a new table and F9 converts every tenant's own changes; both copies grow with use.
4. **Part 5 early** because the owner wants every sign-in method for every user, and it has no prerequisite.
5. **Part 6 before about 100 active tenants**, the trigger of S3 and S4.
6. **Parts 7 to 10 are what tier-2 and tier-3 buyers ask for first.** The gate for outgoing calls moves from F18 into part 8, because workflows already call outside systems there.
7. **Parts 14 to 18 follow the requirement** "core infrastructure first, then one module, the CRM; after that, growth from new block types and templates" (`docs/REQUIREMENTS.md` section 1). L2 is built together with invoicing, its first user, because none of its guarantees is useful alone.

---

## What interrupts people using the app

Nothing is deployed today (7 December 2026), so nothing can interrupt anyone yet. The build merges each finished part into `main` by itself. Until the live site is connected to `main`, a merge changes nothing for anyone. From the launch on, each merge is a release at the moment the part is finished, not at a moment you chose. A write pause is different: it happens when the online step is run on the hosted database, which is started by hand (`docs/RUNBOOK.md`), so you still choose its hour. To hold a release back, write "pause" to the session that drives the build before the part ends. From the launch on:

**The normal case: no interruption.** A release with an additive migration does not sign anyone out and fails no request (measured locally: 0 failed of 5,109 requests during an upgrade, `docs/BUILD_REPORT.md`, K4). People keep working on the old screens and get the new ones at their next page load. The API keeps working for pages built in the last 30 days (`docs/ARCHITECTURE.md` section 10); a refresh is forced only when a release sets `MIN_CLIENT_BUILD` (`docs/RUNBOOK.md`). That measurement ran on the build machine, not on the hosting provider, so the first hosted releases are watched.

**The parts that are different:**

| Part | What people notice | How long | Who | How it is kept small |
| ---: | --- | --- | --- | --- |
| 1 | Workspaces move to their own domain (`<name>.vanyre.app`, checklist item 1.11). After that move every address, sign-in and installed app is new. | Once | Everyone | Done before anyone uses the hosted app. **Do not rely on any address before part 1 is finished.** The two domain names never change afterwards. |
| 2 | A write pause while the `records` table is replaced by its split form (S1). | Seconds now; hours if it waits until the table holds hundreds of millions of rows | Everyone | Done in part 2 while the data is small, at a quiet hour, announced. |
| 4 | A refresh prompt. Every tenant's own changes to pages are converted to the new form in the background (F9). | One reload | Everyone; tenants that customized carry the risk of the conversion | Rehearsed on a copy of each customized tenant first; any version can be rolled back. |
| 6 | Limits start to apply (S4): very heavy imports are cut into batches, a tenant over its plan's quota is refused. Billing states are mapped to the new plans (F16). | From then on | Heavy users only | Limits are measured without being enforced for two weeks first, and staff can raise them per tenant. |
| 11 | A write pause while the audit log and the outbox are replaced by their dated form (S5). | Seconds to a minute | Everyone | Same as part 2. This is the last pause that touches everyone. |
| 12 | Every staff access to tenant data is logged and the tenant sees it (F12; no grant or approval, owner 9 December 2026). Tenants that switch on single sign-on change how their own users sign in. | From then on | Your staff; tenants by their own choice | Export, deletion and template upgrades get their own narrow path first. |
| 13 | A refresh prompt; the first load after it downloads the device copy (F17). | One reload | Everyone | — |
| 19 | The staff console's screens are rebuilt from blocks (F18). | From then on | Your staff | The staff API keeps checking each permission, whatever the layout. |
| 21 | A refresh prompt; the installed app starts handling data requests (V1). | One reload | Everyone | — |

**Groups that wait for a trigger:** moving a tenant to another database (S6, and S7 for North America) makes that one tenant read-only for minutes during the switch, announced in advance. The automatic move of a very large record type (S10) pauses saving on that one type for seconds.

**Changes in behaviour without any pause** (people may ask about them):

- Part 1: an unpaid workspace becomes read-only on day 14 and shuts on day 30, where today it locks completely on day 14. Tenant admins get an email whenever your staff sign in to their workspace.
- Part 2: a filter on a field without an index is time-limited from 25,000 records of one type and refused from 50,000; counts show "10,000+".
- Part 3: a second save of the same record is merged when it touches other fields, where today it is refused. A field can be marked unique only once its duplicates are gone.
- Part 5: the sign-in page offers more methods. Passkeys and Google or Microsoft sign-in happen on the platform's address, then return to the workspace. A tenant that sets a stricter policy signs its own users out.
- Part 7: publishing a stored formula on a large record type goes live when its recalculation has finished, not at once. The installed app asks for permission to send notifications.
- Part 9: a tenant's email starts coming from its own domain once the tenant has verified it.
- Parts 10 and 14 to 18: new CRM and module content reaches a tenant only when staff apply the template upgrade, with the change list.
- Part 12: a tenant admin can no longer grant a role more than they hold themselves.

**What can sign everyone out at any time, outside the parts** (avoid, or announce):

- Changing `AUTH_SECRET`, or the name of the session cookie. Changing `ADMIN_AUTH_SECRET` also makes staff authenticator secrets unreadable.
- Restoring the database to an earlier moment: sessions created after that moment are gone.
- A new major version of PostgreSQL: the database host cannot change it in place, so it is a move like S6 or a maintenance window.
- A tenant switching to a custom domain: a new address, so its users sign in and install again.

**What the owner has to do for a part** (accounts and money, no code): backup storage at a second provider (Amazon S3 in Stockholm) and a status page service in part 1; a container host for the job worker in part 2; object storage with virus scanning in part 3; Google and Microsoft sign-in registrations in part 5; an e-invoicing provider in part 15; a script sandbox in part 19; a second database location when the standby is scheduled. None of these holds the build back: until an account exists the feature is built against a stand-in, and the live check is listed in `docs/HUMAN_TODO.md`.

---

## What the audit found (the work list of part 0)

The audit of 7 December 2026 covered the code, the checks, GitHub and every document. Line numbers are those of that day.

### The built MVP

- **The code is in the state the build report describes.** Every statement the roadmap makes about today's code was checked against the files and holds. A fresh run on 7 December 2026 gave: `pnpm verify` passes, twice in a row (3,888 tests, 21 checks); K1 finds 0 leaks in 343 cases; K2 passes 737 of 737 cases; the browser suite passes 89 tests and fails 4; K3 misses its target (about 600 ms against 300 ms).
- **The four failing accessibility scans have one cause**: the search box in the top bar (`apps/client/src/views/search.tsx`) carries an attribute that a search field may not carry. One element to change; part 0 changes it, ahead of checklist item 1.4. Each of the four tests stops at its first failing screen, so 8 of their 12 screens were not scanned in the build; a full scan found nothing else serious, only moderate findings (a `main` area nested in another, heading levels).
- **K3's timeout does not reproduce, and the build report tells its history wrongly.** `pnpm kpi:k3` finished three times with a reading. The stored results show the statement timeout already at the core acceptance, not only after the extras, so checklist item 1.3's "find why it now stops" starts from a wrong premise. The speed target itself is still missed, as reported.
- **A missed KPI does not fail its command.** `pnpm kpi:k3` exits 0 when the target is missed, and the acceptance run records exit 0 as "pass" (`tools/accept/run.mjs`); only `node tools/kpi/validate.mjs --pass K3` fails. Part 0 makes the acceptance run use the verdict.
- **The browser tests run on no machine by themselves.** GitHub runs `pnpm verify` only, which is how the accessibility scans got worse after the extras without any check going red. Part 0 adds the browser suite to GitHub's checks.
- **`docs/BUILD_REPORT.md` contradicts itself on security**: its summary says no finding is open, its table lists F-01 and F-02 as open, and `docs/security/findings.json` still has both as accepted.
- **An example step sits among the real ones**: `packages/db/online/0001_example.ts` runs on every database that `pnpm db:online` reaches.
- **GitHub's checks have never passed on `main`.** `.github/workflows/ci.yml` names a pnpm version that `package.json` also names, and the setup step stops. The fix, pull request 2 (four lines removed), was merged on 7 December 2026; with it the whole of `pnpm verify` is green on GitHub's machine.
- **The plan documents existed only on the branch `claude/affectionate-gates-n8k3hm`.** They reached `main` with pull request 3 on 7 December 2026.
- **Known failures, already on the launch checklist:** four accessibility scans (item 1.4), the K3 speed target and its measurement stopping on a timeout (item 1.3), security findings F-01 and F-02 (items 1.1 and 1.2).
- **The frozen contracts are not guarded by any check.** During the MVP build the build robot's own list protected them (`autobuild/archive/mvp/plan.json`, `protect`). `tools/contract-pending.json`, which `CLAUDE.md` names, is an empty list of tests still pending, not the list of frozen files. Part 0 adds a check to `pnpm verify` that fails when a frozen file changes without a record (the owner's standing consent asks for a record and an independent review, D11).
- **Nothing orders the migration against the deployment.** GitHub migrates the hosted database after `pnpm verify` on a push to `main`, and Vercel deploys on the same push without waiting for it. New code could run before the column it needs exists. Part 1 makes the deployment wait for the migration.
- **`docs/RUNBOOK.md` says the scheduled job sends queued email.** It does not: emails are sent inside the request, and the outbox has no handlers yet (`packages/server/src/cron.ts`).
- **The roadmap says changes made before history exists are never recorded.** They are: every save already stores the old and new value of each field in the audit log (`docs/contracts/records.md` §6.12), so F1 can fill history from it.
- **Files and folders are in order.** Fourteen packages, two apps, tools, tests and documents each have one place; there are no skipped tests and no leftover markers in product code. The finished build robot run now lives in `autobuild/archive/mvp/`, and the KPI tools read archived runs as well. Four older branches on GitHub are merged or superseded; deleting them is the owner's choice.

### The plan against the owner's answers

The owner's answers of 7 December 2026 were written into `docs/REQUIREMENTS.md`, `docs/OPEN_QUESTIONS.md`, `docs/HUMAN_TODO.md` and decision 023 only. On the morning of the audit the roadmap, the five other plan documents and 16 decision records still treated answered questions as open. Where the answer equalled the old default, only the wording was stale. Where it did not, the plan described the wrong work. All of it was corrected on 7 December 2026 (pull request 3); the last column says how. Row 1 was overtaken by a later answer of the same day (D10):

| # | Subject | The plan said | The requirement says | What was done |
| ---: | --- | --- | --- | --- |
| 1 | Losing a whole region (D4) | Back within a day, from nightly copies, built before the first enterprise contract | Back within 4 hours, a region loss included (section 8) | The owner then decided that the standby in a second region is a later improvement (S7, scheduled when D10 is decided). Nightly copies of every database to a second provider are launch item 1.12: back within about a day until the standby exists, within 4 hours after |
| 2 | Uptime in contracts (B3) | No contractual figure at launch; uptime measured from S8 | 99.9 % promised in contracts from launch, with service credits (section 8) | The uptime check from outside and the status page are checklist item 12.12; the credit for a month is capped at that month's fee (B7) |
| 3 | The table of requirements that cannot be met (D9) | Two of its rows repeat the old positions on B3, D4 and D2 | The owner accepted the table as listed, and answered B3, D4 and D2 the other way | The two rows were rewritten to the answers |
| 4 | Very large record types (D2) | Staff move the type, usually on a dedicated database | The platform detects it and prepares the move; staff at most confirm with one click (section 3) | S10 was redefined with detection, preparation and the one-click confirm |
| 5 | AI models (C2) | A cheaper model at launch, the best one on higher plans | The best model by default on every plan (section 10) | AI was re-priced in `COSTS.md`; checklist item 5.5 names the model; F13's evaluation set decides the model per task |
| 6 | Staff access to tenant data (B5) | Grants and approval in F12, late | Tenant admins are always notified and can see the log (section 9) | Launch item 1.13: an email to the tenant's admins when a support sign-in starts, and a list they can read |
| 7 | A separate domain for tenants (D6) | The roadmap's launch list stops at item 1.10 and cites a checklist section 0 that no longer exists | Tenant addresses on `vanyre.app` (section 3); checklist item 1.11 | Item 1.11 is in the roadmap with a size; the "open questions to answer" paragraphs are gone |
| 8 | Sign-in methods across domains (F11) | The only written design for passkeys is the one marked not built | Passkey prompts always show the platform's domain (section 3) | The design is in decision 014 and F11: these methods run on the platform's address and return through the existing one-time hand-off |
| 9 | Calls to outside systems (C6) | The gate for outgoing calls is built last, in F18; workflows call out earlier | Only through connectors the platform approved (section 4) | The gate is built with F5 (part 8) |
| 10 | Canada (B2) | Not planned | A dedicated database at a host with a Canadian region (section 3) | Said in S6 and `STACK.md` |

Smaller items, corrected in the same pass:

- About 70 lines that call an answered question open (roadmap, `ARCHITECTURE.md`, `DATA_MODEL.md`, `STACK.md`, `COSTS.md`, `RISKS.md`, 13 decision records).
- The "What unlocks what" diagram redrawn from the "Needs first" column.
- Prerequisites missing from that column: F2 for L2, S5 and F12; F10 for M3 and F18; S3 for S6; the connectors of F8 for F5.
- The roadmap's "A suggested order" replaced by a pointer to this file.
- Figures that differed between documents, now one each: a moved tenant is read-only for minutes; five builder permissions; six billing states; script logs kept 30 days.
- Design items that had no group, each taken up by the part that needs it: the install manifest per hostname, so that the installed app carries the tenant's brand (part 4); the long list of reserved subdomains (part 1, item 1.11); staff passkeys (part 5); the moment the platform database gets its own project (S6).

### What the roadmap does not say about frozen contracts and migrations

- **Most groups change a frozen clause, and the roadmap names them only for F9 and F10.** The largest unnamed ones: F11 and F12 (the sign-in allow-list of `docs/contracts/tenancy.md` §7.1 says no route is ever added, and §1.3 says no password or social accounts); F12 (the staff role's reach, tenancy §1.7, §2.5, §4.1, §5.3); S1 (the layout of `records`, `docs/contracts/records.md` §1.1); S5 (the keys of the audit log and outbox, tenancy §2.3); S10 (typed tables by migration only, records §1.5); F2 and F4 (exactly fourteen field types, records §2.1; expression version 2 pinned as unsupported). The owner gave standing consent (D11), so the build does not stop for them. The list per group is in `autobuild/audit/code-facts-and-contracts.md` (section B3), and each part's plan names the clauses it changes, so that each change is recorded and independently reviewed.
- **S1 and S5 replace a table, which the migration checker forbids** (it stops a rename or a drop). The allowed way: a new table beside the old one, and a reviewed online step that copies, switches, and can be stopped and resumed, rehearsed under load. The build does not drop the old table.
- **Two rules disagree with two groups.** `CLAUDE.md` says any copy of record data is returned only after the record store re-checked the ids. The 60-second shared memory of totals in S3 and the pre-computed totals of S9 return figures from a copy. They stay inside the rule this way: a total is shared only between users whose access rule and hidden fields are the same, and it is kept per tenant, record type and access rule. The parts that build S3 and S9 record the change to `docs/contracts/permissions.md` §5.2 and have it independently reviewed.


## Part 37 and the part 36 split (10 December 2026, owner)

The unified inbox (TINB, TINB2, TINB3, TINB4; `docs/design/part-36.md`) runs at priority 2. Part 37 ports the other useful packages of Abdes77/customer-support as separate modules (`docs/design/part-37.md`): TKNW (priority 3), TKNW2, TSCH, TSCH2, TOAU, TINT, TINT2, TEVL, TEVL2, TSET, TWEM (priority 4), TOBX (priority 6). The remaining channels of TCH stay last. Order and needs: `autobuild/tracks.json`.

## Part 40: switching in (21 December 2026, owner)

Importing data and preferences from the platforms customers use today, from files and from documents comes before sending data out: TINT and TINT2 (part 37) are paused, and part 40 (`docs/design/part-40.md`) is planned in 38 tracks `TIMP*`: TIMPK, TIMPR, TIMPV1, TIMPU1, TIMPCB, TIMPS1, TIMPD1, TIMPCO, TIMPFB and TIMPDW are running; then TIMPP and TIMPA, the rest of the intake core (TIMPS2, TIMPS), one track per outside system (TIMPV*), documents (TIMPU2, TIMPU3, TIMPU), preferences and people (TIMPC*), files (TIMPF*), importing into a workspace that has records, fetching changes and the cut-over (TIMPD*), and learned profiles (TIMPL*). T06C is in `main`; from other chains TIMPU3 needs T13D, T13E and T13F, TIMPU needs T13F, TIMPVH needs TINB2 and TIMPCW needs T14E and TF14, and TIMPDW lands only after T09F (chain B, being built), and with it TIMPD2 and TIMPD; reading from HubSpot, GoHighLevel and Housecall Pro by connection needs TINT's connector files in main (chain A). Connections to eight vendors stay off until the owner has answered on their terms (`docs/HUMAN_TODO.md`, 12.TIMP-1); imports from files do not depend on that. Section 13 of the design lists what is reused, the open-source packages used, and the shared files. The part is built by chain D (`autobuild/CHAIN_D.md`, started 21 December 2026 at the owner's word), which keeps the list and state of its tracks in that file, not in `autobuild/tracks.json`.

## Part 41: advertising (21 December 2026, owner)

An automation that runs a customer's paid advertising for them (`docs/REQUIREMENTS.md` section 16; design `docs/design/part-41.md`). The customer sets a monthly budget and switches advertising on; the owner's company holds a manager account with each platform and the automation opens and runs one advertising account per customer under it, on Google Ads and Meta first, then TikTok, Microsoft Advertising and LinkedIn. The budget and the owner's fee (a percentage) are collected through Stripe before any advertisement runs, and spending never passes what was received. Staff steer it from the admin app. No screen is built before the owner's mockups.

The part is cut into about thirty tracks `TAD*` (about 300 build steps; migrations `4100` to `4199`). Ten need nothing unmerged and start on 21 December 2026, each in a session of its own: the kernel with the spending guard (TADK), the arithmetic over figures (TADN), ad texts and their rule check (TADW), the door to the platforms (TADH), the money (TADY), and one package per platform that builds its requests and reads its answers (TADG Google, TADF Meta, TADB Microsoft, TADT TikTok, TADL LinkedIn). The server core (TADS) needs TADK and TADH and is the one narrow point; after it come managed accounts, rules, the planner, leads into the CRM, results back to the platforms, one binding per platform and the staff overview (design section 5). Amazon, Yelp, Nextdoor and the smaller platforms wait (question C14 of `docs/OPEN_QUESTIONS.md`).

Nothing reaches a real platform until the owner's company is approved there as a developer and as a company that advertises for others; each adapter is built against a stand-in, and the applications are the owner's lines of `docs/HUMAN_TODO.md` (design section 8.6). The risks are in `docs/plan/RISKS.md`, "Risks of the advertising module". The part is built by chain E (`autobuild/CHAIN_E.md`), which keeps the list and state of its tracks in that file, not in `autobuild/tracks.json`.
