# Part 59, the missing screens: first cut

Written 23 December 2026. This is a first cut, not the design: it is posted when the owner says his screen questions are enough, and the design of part 59 corrects it. The tracks are in `autobuild/tracks/part-59.json`. Source: `autobuild/UI_DEFERRED.md` as it stands in main 7e4746361 (23 December 2026); line numbers below are lines of that file. "In main" means: merged according to the board on 23 December 2026, 17:41 UTC.

## 1. Totals

- Rows in `autobuild/UI_DEFERRED.md`: 229. Placed: 229, each in exactly one track (checked by script).
- Tracks: 25. Steps: 278. One step is one screen or a closely related group, from the existing blocks and design tokens, with its browser test.
- Steps that can start now: 123, in the 11 tracks whose needs are all in main (TUI01, TUI02, TUI04, TUI05, TUI06, TUI08, TUI09, TUI10, TUI17, TUI18, TUI19).
- Steps whose own needs are in main but whose track still waits for others: 13 (TUI07 1, TUI16 3, TUI23 6, TUI24 3). They can start only with `claim --early`.
- Steps that wait for an API track or for another screen track: 142.
- "Can start" is about the needs, not about the owner's answers of section 3.

What the rows are, so that the numbers are not misread:

- **No row is about the look only.** The table for such work (first table of the file) is empty. So the polish track TUI25 holds only the two rows already built (lines 314 and 315); its six steps are an addition of this cut, so that the owner's corrections of the look have a place.
- Rows that repeat another row, placed with it: 113 and 213, 133 and 214, 139 and 216, 142 and 217, 147 and 218 (the later line is the valid one); 224 is the same work as 240 and 241; 215 belongs to a track that no longer exists (T17V) and is part of 218.
- Lines 293 to 299 are not screens: they name the logic already built for the workflow editor. They are placed with its screens in TUI04.
- Already built: 314, 315, line 161 (server side of the staff workspace), and of line 34 the plan list and plan page.
- For the rows of tracks in main, the last word of every procedure name they give was looked up in the two API contracts. All were found but two that are not procedures: `portal.signout` (line 164), a route of the server, and `roles.perUser` (line 88), a limit. Inputs and answers were not compared; the first step of each track does that.

## 2. The tracks

| Track | Screens | Rows | Steps | Can start before its open needs | Still waits for | Chains whose tracks it draws |
| --- | --- | --- | --- | --- | --- | --- |
| TUI01 | Signing in with every method and looking after one's own account, for every user of the app | 11 | 11 | all | nothing | A, B |
| TUI02 | Who may see and do what: role rules, field tags, the "who can see this" page, allowed networks and the audit log, for a company's admin | 9 | 10 | all | nothing | A, B |
| TUI03 | Company sign-on, privacy requests and how long data is kept, for the admin of a larger company | 5 | 10 | 0 | T12E, T12I, TUI01 | B |
| TUI04 | Workflows: building them, approving, watching their runs, for the company's admin and for whoever approves | 18 | 14 | all | nothing | A, B |
| TUI05 | The builder and calculated values: formulas, rules, saved views and AI help while building, for whoever sets up the app | 9 | 13 | all | nothing | A, B |
| TUI06 | Setting up the company and bringing data in: company details, country pack, currencies, imports, data sources and connected accounts, for the company's admin | 14 | 12 | all | nothing | A, B, C |
| TUI07 | For developers and technical staff: API keys, API reference, outgoing webhooks and scripts, with their metered use | 9 | 16 | 1 | T09A, T09E, T06D, T19B, T19C, TUI04, TUI06 | B |
| TUI08 | Plans, trials, billing, limits and module settings: the staff's pages and the customer's | 6 | 10 | all | nothing | A, B |
| TUI09 | Everyday work on customers: the timeline with comments, logged calls and meetings, quotes and the calendar, for sales people | 8 | 9 | all | nothing | A, B |
| TUI10 | Documents and reports: preview, PDF, my files, report pages and their export, for every user and for whoever builds them | 8 | 10 | all | nothing | A |
| TUI11 | Tax, numbering and period settings and the tax reports, for the company's finance people | 11 | 10 | 0 | T14F, T14N, T15K, T15D, T15U, T15N, T15R | C |
| TUI12 | Invoices: writing, posting, crediting, sending and paying, for the company's invoicing people | 9 | 11 | 0 | T15I, T15S, T15W, T15Q, T15U, TUI04, TUI09 | C |
| TUI13 | Stock: warehouses, receipts, transfers, counts and what an invoice takes out, for the warehouse and its manager | 6 | 7 | 0 | T16C, T16I, T16W, TUI04 | C |
| TUI14 | Purchasing: orders, receipts, supplier invoices, payments and reorder suggestions, for the company's buyers and finance people | 12 | 13 | 0 | T17O, T17E, T17I, T17S, T16C, T17W, T17N, TUI04 | C |
| TUI15 | Accounting: journal, automatic posting, financial statements, VAT report and SIE files, for the company's accountants | 15 | 15 | 0 | T18L, T18A, T18R, T18V, T18S, T18W, TUI12, TUI04 | C |
| TUI16 | The AI chat: kept conversations, answers with records, tables and charts, and proposals the person confirms, for every user | 2 | 6 | 3 | T13B | B |
| TUI17 | The inbox and meetings: one list of leads over all channels, one timeline per lead, answers by a person or the AI, and booking, for whoever talks to customers | 10 | 10 | all | nothing | A |
| TUI18 | Channels, AI replies and the knowledge base, with the chat on the company's website: what a company sets up once so that its customers are answered | 15 | 13 | all | nothing | A |
| TUI19 | Looking after customers as staff: health, alerts, upgrades in waves, restoring one customer, and the staff's own workspace app | 7 | 11 | all | nothing | A, B |
| TUI20 | Running the platform at scale as staff: deletion and export of a customer, databases, moves, restores, large record types and stored totals | 10 | 13 | 0 | T11F, T12H, TS6B, TS6D, TS6E, TS10S, TS10B, TS9B, TS9C, TS7B | A, B |
| TUI21 | Languages: choosing one's own, the company's languages and the translation editors, for users, admins and staff | 5 | 10 | 0 | TF14 | B |
| TUI22 | The staff console as a configurable app: each staff role gets its own start page, menu and pages, for the owner's staff | 5 | 14 | 0 | T19B, T12I, T09A | A, B |
| TUI23 | The portal for a company's own customers: sign-in, their pages, public links and its own address, with the company's settings for it | 12 | 13 | 6 | T20B, T20C, T20D | B |
| TUI24 | Working without a connection, and the app's notices: what waits to be sent, how old a figure is, when data is being moved, for every user | 11 | 11 | 3 | T21C, TS10B, TS6D, TS9B, TS9C, TUI10 | A, B |
| TUI25 | Polish: one walk through all the new screens against the mock-ups, for everyone | 2 | 6 | 0 | TUI01 to TUI24 | A |
| **25 tracks** | | **229** | **278** | **123 in 11 tracks, 13 more early** | | |

"Chains" are the homes on the board of the needed tracks. Where several are named, the chains agree on one builder; a track is claimed whole.

Order between tracks that is not a hard need:

- The print button is a step of TUI10 and is used by the quote page of TUI09 and the invoice page of TUI12. Whoever comes first builds it as TUI10 describes it.
- The formula editor of TUI05 and the formula input of TUI04 are one component.
- TUI22 turns every staff page into a block. It is cheapest after TUI08, TUI19 and TUI20; staff pages built after it are built as blocks at once.

## 3. Waits for the owner's answer

What a screen shows, not how it looks. Most important first. Each row stays in its track; the default holds until he answers.

| # | Question in plain words | Lines | Tracks | Default until answered |
| --- | --- | --- | --- | --- |
| 1 | How much of an automation does a customer see: only a card with what it did and an on/off switch, or also the editor in which it is built, its runs and its failures? In the same way: do customers get the page, view, formula and data source editors, or only your staff? | 43 to 57, 61 to 65, 86, 89, 102, 103, 151 to 153, 196 | TUI02, TUI04, TUI05, TUI06, TUI07, TUI21 | Built once, shown only to people who hold the right for it; staff decide per plan |
| 2 | What does a person see first after signing in: a page "today", a checklist while the company is being set up, or the first page of the menu? And your staff? **No row of the list asks for the customer's first screen; it would be a new step.** | 82, 158, 254 | TUI01, TUI19, TUI22 | The home page set for the person's role, as today |
| 3 | A module that is not in the customer's plan: hidden, or shown with a lock and "add this"? | 35, 36, 281, and every settings page | TUI06, TUI08 | Hidden |
| 4 | Where do the screens built by the assistant appear: beside the conversation, or as a full page? Does the assistant replace the present AI chat block, or do both stay? | 100, 101 | TUI16 (and TAS7, TAS4 of part 46) | In the conversation; both stay |
| 5 | What may a customer change alone in billing: the plan, the number of seats, stopping? Does the usage page show amounts of money or only "used of allowed"? | 34 to 36, 39 | TUI07, TUI08 | Changes alone only where staff switched it on; amounts only for use beyond the plan |
| 6 | Who sets how the AI answers a customer's leads (manner, prices, topics to avoid, sending by itself or as a draft): the customer, or your staff with the customer only switching it on and off? | 264 to 266 | TUI17, TUI18 | The customer's admin sets all of it |
| 7 | What does a customer's own customer see first in the portal, and which things from the start (invoices, quotes, tickets, bookings)? | 164, 168 | TUI23 | A welcome text and the pages the company shared |
| 8 | Whose name stands on the chat on a customer's website: only the customer's, or also "by Vanyre"? | 352, 361 | TUI18 | Only the customer's |
| 9 | Your staff's console: which start page and pages does each staff role get (support, sales, finance, technical)? | 158 | TUI22 | Everyone the same start page; pages by permission |
| 10 | "Who can see this record?": may every user ask it, or only admins? | 90 | TUI02 | Admins |
| 11 | May someone who only edits, and may not publish, try a new data source before it is published? (line 69 asks for this decision) | 69 | TUI06 | No, as today |

Defaults marked here are proposals of this cut, not decisions. For 1 and 3 they lean on the picture given to the owner before his message 3 (`autobuild/OWNER_WORDS.md`: modules hidden and not locked, workflow builder with staff); he corrected nothing in it but has not confirmed it either.

## 4. Mock-ups

Boards are in `autobuild/designs/vanyre/mockups/`; the number is the one of `BRIEF.md` section 8. The owner approved boards 27 and 28 on 19 December.

| Kind of screen | Board | Tracks |
| --- | --- | --- |
| Frame of the app, desktop and phone | 13 to 20 `ShellDesktop`, `ShellMobile`, `NavSideTabs`, `NavBottomDesktop`, `NavBottomMobile` | all |
| Sign-in | 16 `SignIn` (e-mail and code only) | TUI01, TUI03, TUI23 |
| List | 13 `ShellDesktop`, 05 `LeadsDesktop`, 19 on the phone | TUI02, TUI04, TUI06, TUI07, TUI08, TUI10 to TUI15, TUI17 to TUI20, TUI23 |
| Detail with tabs | 24 `BlockDetail` | TUI04, TUI07, TUI09, TUI12 to TUI15, TUI17, TUI19, TUI20, TUI23 |
| Form in a drawer | 25 `BlockForm` | nearly all |
| Board | 22 `BlockBoard` | TUI05 (calculated values, saved views), TUI06 (converted totals) |
| Calendar | 23 `BlockCalendar` | TUI09, TUI17 |
| Figures, charts, small chat | 26 `BlockOverview` | TUI05, TUI08, TUI10, TUI16, TUI19 |
| Settings | 21 v2 `NavSettingsV2`, 28 `DesignClient` | TUI01 to TUI03, TUI06 to TUI08, TUI10 to TUI15, TUI18, TUI21 to TUI24 |
| Staff console | 27 `DesignAdmin` | TUI08, TUI19, TUI20, TUI22 |

No mock-up pattern at all. These are built from existing parts and shown to the owner first:

1. The conversation with a lead: messages of several platforms, reply box, drafts of the AI (TUI17).
2. The step tree of a workflow (TUI04).
3. The table in which lines are typed: invoices, orders, stock, journal (TUI12 to TUI15).
4. The chat on a company's website (TUI18).
5. Report tables and financial statements: pivot, balance sheet, income statement, VAT report (TUI10, TUI15).
6. The card on which a person says yes or no to what the AI proposes (TUI16).
7. The preview of a document or e-mail (TUI10).
8. The builder's editors: formula, view, data source, role reach (TUI02, TUI05, TUI06).
9. Two values side by side to choose from after working offline (TUI24).
10. The script editor with the comparison of two versions, and the API reference (TUI07).
11. The translation grid (TUI21).
12. The progress of a long operation by phase: restore, move, waves (TUI19, TUI20).
13. The portal's own frame (TUI23), and the console editor (TUI22).
14. Password, second factor with QR code, and passkey screens: board 16 shows only e-mail and code (TUI01).

No dark-colour screen was drawn for any of them (`BRIEF.md` section 3).

## 5. Tracks already in the catalog that are screens

The catalog marks three tracks as UI only (`ui_only`):

| Track | State | Proposal |
| --- | --- | --- |
| T08D, workflow editor | in main (logic only) | Nothing to fold; its screens are TUI04 |
| T19S, console layout per staff role | waiting, not started, 16 steps | **Fold into TUI22.** Its spec stays the spec of TUI22, whose needs are T19S's own (14 steps here; the catalog's 16 count more than the listed rows). When part 59 is posted: take T19S out of the catalog or hold it, and change `T19S` to `TUI22` in the needs of TF14. Until then both exist and only one may be claimed. Its first steps are not only screens: they add the stored layout and the `console.*` procedures, and need the review a permission change needs |
| T19W, staff workspace app | in main (server side only) | Nothing to fold; what is left is in TUI19 |

Tracks that build a screen beside their logic, kept where they are:

| Track | Why kept, and the overlap to avoid |
| --- | --- |
| TOF1, signup completes a trial without a card | Same signup steps as line 35. Whoever is second takes them out of its own plan |
| TOF3, offers and trials worked by staff | Its plain pages overlap with lines 34 and with TUI08 steps 1 to 4. If TUI08 comes first, TOF3 keeps only its missing procedures and their fields |
| TAS7, the assistant's button and panel | Kept in part 46: new work, not a postponed row. It shares the look of a conversation with TUI16 |
| TS10S, staff page for record type moves | Builds the procedures now; its page is in TUI20 |

## 6. Screens that are not in this cut

`autobuild/UI_DEFERRED.md` has no row for parts 39 to 58, because their tracks write their rows only when they close. These screens are named in the designs only. They are missing screens too, but no track of part 59 covers them:

| Area | Where the screens are listed |
| --- | --- |
| Advertising: three pages for the customer, eight for staff | `docs/design/part-41.md` section 12 |
| Lead finding: found for you, call list; staff pages | `docs/design/part-39.md`, before section 17 |
| Imports from other systems: source, files, mapping, preview, progress, undo, people, switch-over | `docs/design/part-40.md` section 10, `part-40-core.md` section 7, `part-40-changes.md` section 8, `part-40-settings.md` section 7a, `part-40-sources.md`, `part-40-documents.md` |
| Tests, hard limits, proposals of the AI (staff) | `docs/design/part-43.md` section 11 |
| Automations and their versions (staff) | `docs/design/part-44.md` section 11 |
| The company's website, its orders and payments, more of the knowledge base; staff side | `docs/design/part-45.md` section 16 |
| Parts 46 to 58 | assistant: TAS7; the others have no list of screens yet |

Proposal: after the owner's answers, a second cut adds tracks for these (at least advertising for the customer, advertising for staff, imports, and tests with automations for staff), or each of those tracks builds its own screens now that the rule of 9 December is lifted. The knowledge page of TUI18 and the imports page of TUI06 are the earlier, smaller screens; the later ones extend them.

## 7. Every row, by track

Every step brings its browser test and accessibility scan; rows that are tests only are placed with the steps they test. A line named under a track may be the work of several steps.

### TUI01: Signing in with every method and looking after one's own account, for every user of the app

Mock-ups to follow: sign-in (16) for every sign-in page; settings (28) and form (25) for the account page; parts and states from board 12.

Needs: T05, TDEP. Steps (11):

1. Sign-in page of the workspace: the methods its policy accepts, "Stay signed in", logo and colours *(can start now)*
2. Password: sign in, set and reset with an emailed code *(can start now)*
3. Second factor: the code step after sign-in, and the enrolment with QR code and backup codes *(can start now)*
4. Passkey button and its browser part, loaded only on the platform's sign-in and account pages *(can start now)*
5. Google and Microsoft buttons, and the page after a refused sign-in *(can start now)*
6. Account page: password, authenticator, backup codes, passkeys, linked accounts *(can start now)*
7. Account page: devices, end one, end all others; the link in the user menu *(can start now)*
8. Settings, sign-in policy with the count of people it would touch; "sign out of the workspace" for a member *(can start now)*
9. Staff app: staff passkeys, "Remove authenticator" *(can start now)*
10. The app's answer when a sign-in is too old or too weak *(can start now)*
11. Self-signup switched off: the plain message; texts, right-to-left and accessibility scans of all pages above *(can start now)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 31 | T05 | T05S14 | Sign-in pages of the workspace and of the platform |
| 32 | T05 | T05S15 | Account page, sign-in policy page, staff passkeys |
| 33 | T05 | T05S16 | Tests of the two rows above |
| 231 | TDEP | TDEPS03 | Signup page: self-signup is off |
| 250 | T05 | T05S09 | Passkey part of the browser |
| 251 | T05 | T05S08a, T05S08b | Second-factor step and enrolment |
| 252 | T05 | T05S07 | Password sign-in and reset |
| 253 | T05 | T05S13 | Refused Google or Microsoft sign-in |
| 254 | T05 | T05S04 | The app's answer to "sign in again" |
| 255 | T05 | T05S16 | Texts and right-to-left layout of the sign-in pages |
| 256 | T05 | T05S16 | Browser tests of signing in |

### TUI02: Who may see and do what: role rules, field tags, the "who can see this" page, allowed networks and the audit log, for a company's admin

Mock-ups to follow: settings (21 v2, 28), form (25), list (13).

Needs: T12C, T12D, T12F, T12G. Steps (10):

1. Organisation-unit field: choose and show a unit *(can start now)*
2. Role editor: which records a role reaches (own, unit, branch, linked) *(can start now)*
3. Advanced condition editor with the role variables; unit default in the field editor *(can start now)*
4. Browser test of a branch manager's view; staff plan tab: number of roles per user *(can start now)*
5. Field tags, and tag rules in the role editor *(can start now)*
6. Named actions per record type (the export switch), refusals shown at the role *(can start now)*
7. "Check access" of a member *(can start now)*
8. "Who can see this?" on a record, with the layout of a condition *(can start now)*
9. Settings, Network: allowed addresses, the warning before locking oneself out *(can start now)*
10. Settings, Audit log: filters, pages, export *(can start now)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 85 | T12C | T12CS11 | Organisation-unit field |
| 86 | T12C | T12CS12 | Role reach and condition editor |
| 87 | T12C | T12CS13, T12CS17 | Tests of role reach |
| 88 | T12C | T12CS08 (as built) | Staff limit: roles per user |
| 89 | T12D | T12DS09 | Field tags, tag rules, named actions |
| 90 | T12D | T12DS10, T12DS11 | "Check access" and "Who can see this?" |
| 94 | T12F | T12FS04 | Allowed networks page |
| 95 | T12G | T12GS10 | Audit log page |
| 96 | T12G | T12GS13 | Tests of the audit log page |

### TUI03: Company sign-on, privacy requests and how long data is kept, for the admin of a larger company

Mock-ups to follow: settings (21 v2, 28), form (25), sign-in (16) for the company button.

Needs: T12E, T12I, TUI01. Steps (10):

1. Company domains and their verification *(waits for T12E)*
2. OpenID Connect connection *(waits for T12E)*
3. SAML connection *(waits for T12E)*
4. Directory tokens and mapping of directory groups *(waits for T12E)*
5. "Company sign-on required" with the sessions it would end, and the emergency user *(waits for T12E)*
6. "Sign in with <name>" on the sign-in page and the confirm page *(waits for T12E, TUI01)*
7. Settings, Privacy: requests, export of one person *(waits for T12I)*
8. Erase a record, erase a member, export a person from a record's menu *(waits for T12I)*
9. Settings, Retention: values, lengthen *(waits for T12I)*
10. Staff app: "Verify audit chain"; accessibility and browser tests of the pages above *(waits for T12I)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 91 | T12E | T12ES15 | Company sign-on settings |
| 92 | T12E | T12ES16 | Company sign-on buttons, confirm page |
| 93 | T12E | T12ES18 | Tests of company sign-on |
| 98 | T12I | T12IS12 | Privacy, erasure, retention, verify audit chain |
| 99 | T12I | T12IS13 | Tests of the privacy pages |

### TUI04: Workflows: building them, approving, watching their runs, for the company's admin and for whoever approves

Mock-ups to follow: list (13) for the lists and runs, form (25) for triggers and steps, detail (24) for one approval; the step tree has no mock-up.

Needs: T08D, T13F, T08E. Steps (14):

1. Section "Workflows": list, new from five starting points, duplicate, remove *(can start now)*
2. Trigger forms: record, field, event, schedule with its next five times, button, incoming call; run-as *(can start now)*
3. Step tree: lanes, add, move, remove *(can start now)*
4. Inputs for formulas, texts with placeholders and author texts *(can start now)*
5. Step forms: condition, create record, update record *(can start now)*
6. Step forms: wait, e-mail, notify, approval with its recipients *(can start now)*
7. Step form: call a connected system *(can start now)*
8. "Run a workflow" on a button; problems shown at their place; a refused publish explained *(can start now)*
9. AI step form *(can start now)*
10. Approvals: open and decided, approve, reject, the count in the user menu *(can start now)*
11. Settings, Workflows: runs of 7 days, failures, limits, cancel all *(can start now)*
12. Incoming addresses with their secret shown once *(can start now)*
13. Runs: filters, one run with its steps, cancel, retry *(can start now)*
14. Browser and accessibility suites from the editor to a finished run *(can start now)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 48 | T08D | T08DS01 | Workflow list, new, duplicate, remove |
| 49 | T08D | T08DS02 | Trigger forms and run-as |
| 50 | T08D | T08DS03 | Step tree |
| 51 | T08D | T08DS04 | Formula, template and text inputs |
| 52 | T08D | T08DS05 to T08DS07 | Step forms |
| 53 | T08D | T08DS08 | "Run a workflow" button action, problems, refused publish |
| 54 | T08D | T08DS09 | Tests of the workflow editor |
| 55 | T08E | T08ES14 | Approvals list and page |
| 56 | T08E | T08ES15 | Workflow settings, incoming addresses, runs |
| 57 | T08E | T08ES17 | Tests of workflows and approvals |
| 103 | T13F | T13FS03 | AI step form in the workflow editor |
| 293 | T08D | T08DS01 (logic) | Logic already built for the list |
| 294 | T08D | T08DS02 (logic) | Logic already built for triggers |
| 295 | T08D | T08DS03 (logic) | Logic already built for the step tree |
| 296 | T08D | T08DS04 (logic) | Logic that exists for the inputs |
| 297 | T08D | T08DS05 to T08DS07 (logic) | Logic that exists for the step forms |
| 298 | T08D | T08DS08 (logic) | Logic already built for the button action and problems |
| 299 | T08D | T08DS09 (logic) | Logic tests already built |

### TUI05: The builder and calculated values: formulas, rules, saved views and AI help while building, for whoever sets up the app

Mock-ups to follow: form (25), list (13), board (22), figures (26); the builder's editors have no mock-up.

Needs: T07D, T09B, T13E. Steps (13):

1. Form block: live calculated values, fields that appear, rule messages, defaults *(can start now)*
2. List, detail and board: calculated fields and "being calculated" *(can start now)*
3. Formula editor with suggestions and the place of the first error *(can start now)*
4. Field form: four sections, the stored switch *(can start now)*
5. Rules editor of a record type, status line, formula tab of a condition *(can start now)*
6. Browser and accessibility suites of formulas *(can start now)*
7. Saved view as a setting of list, board, chart and figure *(can start now)*
8. View editor: type, columns, filter rows, sort *(can start now)*
9. View editor: grouping, measures, roles, preview, JSON panel *(can start now)*
10. Browser and accessibility suites of views *(can start now)*
11. "Describe it" panel in the builder: request, summary, problems *(can start now)*
12. Proposed page in the preview, apply or discard *(can start now)*
13. The same panel for staff templates, with its suites *(can start now)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 43 | T07D | T07DS14 | Calculated values, rules and defaults in the form block |
| 44 | T07D | T07DS15 | Calculated fields in list, detail and board |
| 45 | T07D | T07DS16 | Formula editor |
| 46 | T07D | T07DS17 | Field form, rules editor, formula tab |
| 47 | T07D | T07DS19 | Tests of formulas |
| 61 | T09B | T09BS03 (part) | Saved view as a block setting |
| 62 | T09B | T09BS04 | View editor |
| 63 | T09B | T09BS05 | Tests of views |
| 102 | T13E | T13ES04 (part), T13ES05 (part), T13ES07 (part) | AI help panel in the builder and for templates |

### TUI06: Setting up the company and bringing data in: company details, country pack, currencies, imports, data sources and connected accounts, for the company's admin

Mock-ups to follow: settings (21 v2, 28), form (25), list (13); import progress has only board 12's parts.

Needs: T14E, T14K, T06C, TS9A, T09F, TOAU. Steps (12):

1. Settings, Company: legal entities and the default one *(can start now)*
2. Settings, Company: country pack, what it installs, apply, the locked country *(can start now)*
3. Settings, Currencies: enable, enter a rate by hand *(can start now)*
4. Amount field with its currency and the converted value *(can start now)*
5. Converted totals in figure, chart, board and list *(can start now)*
6. Import dialog with progress, errors and cancel; the export dialog's "data as of" *(can start now)*
7. Table of an outside data source as a block *(can start now)*
8. Data source editor with "Try it" *(can start now)*
9. Settings, Imports: schedules, last runs *(can start now)*
10. Schedule editor with preview; why it stopped, "take over"; the browser suites *(can start now)*
11. Staff plan tab: limits for data sources and schedules *(can start now)*
12. "Connect with <vendor>": state, end date, reconnect *(can start now)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 37 | T06C | T06CS08 | Import dialog with progress and cancel |
| 64 | T09F | T09FS04 (part) | Data source table block |
| 65 | T09F | T09FS05 | Data source editor |
| 66 | T09F | T09FS11 | Import schedules page |
| 67 | T09F | T09FS11 | Staff limits for data sources and schedules |
| 68 | T09F | T09FS11 | Why a schedule stopped, "take over" |
| 69 | T09F | T09FS11 | Who may try a draft's data source (a rule to decide) |
| 104 | T14E | old T14ES10 | Amount field with currency and converted value |
| 105 | T14E | old T14ES11 | Converted totals in blocks |
| 106 | T14E | old T14ES12 | Legal entities page |
| 107 | T14E | old T14ES13 | Currencies page |
| 206 | T14K | (new) | Country pack of a company |
| 273 | TOAU | TOAUS04 | Connect an outside account, reconnect |
| 331 | TS9A | TS9AS03 | "Data as of" in the export dialog |

### TUI07: For developers and technical staff: API keys, API reference, outgoing webhooks and scripts, with their metered use

Mock-ups to follow: settings (28), list (13), detail (24); the script editor, its comparison of versions and the API reference have no mock-up.

Needs: T09D, T09A, T09E, T06D, T19B, T19C, TUI04, TUI06. Steps (16):

1. API reference with fields, errors and copyable examples *(can start now)*
2. Settings, API: keys, create with the key shown once, revoke *(waits for T09A)*
3. Use of a key; the staff usage view *(waits for T09A)*
4. Settings, Webhooks: addresses, create, secret shown once *(waits for T09E)*
5. Test, rotate, stop, resume *(waits for T09E)*
6. Deliveries and sending one again *(waits for T09E)*
7. Metered AI use beyond the plan on the customer's and the staff's usage view *(waits for T06D)*
8. Staff: list of scripts, one script, version editor *(waits for T19B)*
9. Staff: save, submit, withdraw, test run and its result *(waits for T19B)*
10. Staff: review with the differences, approve, reject *(waits for T19B)*
11. Staff: flagged publishes, stop and revive, the customer's Scripts tab *(waits for T19B)*
12. Workflow step "script" *(waits for T19C, TUI04)*
13. Data source of the kind "script" *(waits for T19C, TUI06)*
14. Settings, Scripts: what is installed *(waits for T19C)*
15. Settings, Scripts: runs, one run with its log *(waits for T19C)*
16. Browser suite from staff approval to a run and a stop *(waits for T19B, T19C)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 39 | T06D | T06DS03 | Use beyond the allowance on both usage views |
| 58 | T09D | T09DS04 | API reference page |
| 59 | T09A | T09AS10 | API keys page |
| 60 | T09E | T09ES06, T09ES07 | Webhooks page |
| 150 | T19B | T19BS11 | Staff script pages |
| 151 | T19C | T19CS06 | Workflow step: script |
| 152 | T19C | T19CS07 (part) | Data source of the kind script |
| 153 | T19C | T19CS11 (part) | Installed scripts and their runs |
| 154 | T19C | T19CS13 (part) | Test of scripts from end to end |

### TUI08: Plans, trials, billing, limits and module settings: the staff's pages and the customer's

Mock-ups to follow: list (13) and form (25) for staff, settings (28) for the customer, figures (26) for use against a limit.

Needs: T06B, T06C, TSET. Steps (10):

1. Staff: plans, create and change content and limits *(can start now)*
2. Staff: billing policies *(can start now)*
3. Staff: trial offers, extend a trial with a reason *(can start now)*
4. Staff: the customer's plan and billing view with the new fields *(can start now)*
5. Staff: how often a limit would have acted, and use beyond it *(can start now)*
6. Customer: usage, used against limit *(can start now)*
7. Customer: billing, choose a plan, seats, preview, confirm *(can start now)*
8. Customer: days left of a trial, "add payment"; signup with an offer's terms and the code step *(can start now)*
9. One settings form for every module, showing where each value comes from *(can start now)*
10. Staff: presets per plan, and giving one to a workspace *(can start now)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 34 | T06B | T06BS05 | Staff plans, billing policies, trials (plan list and page built 19 December) |
| 35 | T06B | T06BS10 | Customer's billing page, trial notice, signup with an offer |
| 36 | T06C | T06CS07 | Customer's usage page |
| 38 | T06C | T06CS09 | Staff report of limits |
| 281 | TSET | TSETS07 | One settings form for every module |
| 282 | TSET | TSETS07 | Staff: presets for module settings |

### TUI09: Everyday work on customers: the timeline with comments, logged calls and meetings, quotes and the calendar, for sales people

Mock-ups to follow: detail (24), form in a drawer (25), calendar (23), list (13).

Needs: T07C, T10D. Steps (9):

1. Timeline block: comments and changes together *(can start now)*
2. Write a comment, mention a colleague *(can start now)*
3. Reply, edit, delete; browser and accessibility suites *(can start now)*
4. Timeline with related records *(can start now)*
5. Log a call, a meeting, an e-mail *(can start now)*
6. Quotes: list and page *(can start now)*
7. Quote lines, total, "New quote" on a deal, the print button *(can start now)*
8. Calendar of tasks and meetings *(can start now)*
9. Browser and accessibility suites of the CRM pages *(can start now)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 40 | T07C | T07CS06 | Timeline block |
| 41 | T07C | T07CS07 | Writing, replying and mentioning in the timeline |
| 42 | T07C | T07CS08 | Tests of the timeline |
| 77 | T10D | T10DS01 | Timeline with related records |
| 78 | T10D | T10DS03 | Log a call, meeting or e-mail |
| 79 | T10D | T10DS04 | Quote list, page and lines |
| 80 | T10D | T10DS06 | CRM calendar |
| 81 | T10D | T10DS09 | Tests of the CRM pages |

### TUI10: Documents and reports: preview, PDF, my files, report pages and their export, for every user and for whoever builds them

Mock-ups to follow: figures and charts (26), list (13), settings (28); the document preview and the tables of a report have no mock-up.

Needs: T10A, T10B. Steps (10):

1. Document block with its preview and "Download PDF" *(can start now)*
2. E-mail document block and the placeholders *(can start now)*
3. Print button with progress *(can start now)*
4. My files: outputs, download, attach to a record *(can start now)*
5. Builder: new print template, new e-mail template, preview of the draft; the browser suites *(can start now)*
6. Report: parameter bar and table *(can start now)*
7. Report: comparison and pivot *(can start now)*
8. Report: chart and list *(can start now)*
9. Report: export block and the starter "New report page" *(can start now)*
10. Problems of a calculated column in the builder; browser and accessibility suites *(can start now)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 70 | T10A | T10AS10 | Document and e-mail blocks |
| 71 | T10A | T10AS11 | Print button, My files |
| 72 | T10A | T10AS12 | Builder starters for templates, draft preview |
| 73 | T10A | T10AS14 | Tests of print and outputs |
| 74 | T10B | T10BS04, T10BS05 | Report blocks |
| 75 | T10B | T10BS08 (part), T10BS09 | Report export, "New report page" |
| 76 | T10B | T10BS11 | Tests of reports |
| 199 | T10B | T10BS03 (part) | Problems of a calculated report column |

### TUI11: Tax, numbering and period settings and the tax reports, for the company's finance people

Mock-ups to follow: settings (21 v2, 28), form (25), list (13).

Needs: T14F, T14N, T15K, T15D, T15U, T15N, T15R. Steps (10):

1. Legal-entity field: input, display, filter, group names, currency that follows *(waits for T14F)*
2. Legal entity in the field editor; its browser suite *(waits for T14F)*
3. Settings, Numbering: counters, raise one *(waits for T14N)*
4. Number pattern editor with its sample; its browser suite *(waits for T14N)*
5. Settings, Tax: codes of the country pack, which are offered, defaults *(waits for T15K)*
6. Settings, Tax: registrations, check a VAT number *(waits for T15K)*
7. Settings, Periods: lock, reopen with a reason *(waits for T15D)*
8. Settings, Tax: the company's Stripe tax account *(waits for T15U)*
9. United States: states with sales, threshold, alerts *(waits for T15N)*
10. Report "Sales tax due" with export *(waits for T15R)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 108 | T14F | T14FS03 (part) | Legal-entity field |
| 109 | T14F | T14FS04 (part) | Legal entity in the field editor |
| 110 | T14F | T14FS05 | Tests of the legal-entity field |
| 111 | T14N | T14NS03 | Numbering page and pattern editor |
| 112 | T14N | T14NS04 | Tests of numbering |
| 113 | T15K | T15KS07, T15KS08 | Tax settings (older text, replaced by line 213) |
| 114 | T15D | T15DS11, T15DS12 | Accounting periods page |
| 208 | T15U | (new) | Stripe tax account |
| 209 | T15N | (new) | US states with sales and thresholds |
| 210 | T15R | (new) | Report "Sales tax due" |
| 213 | T15K | T15KS07, T15KS08 (replaces the row of line 109) | Tax settings (valid text) |

### TUI12: Invoices: writing, posting, crediting, sending and paying, for the company's invoicing people

Mock-ups to follow: detail (24), form (25), list (13), settings (28); the table of invoice lines has no mock-up.

Needs: T15I, T15S, T15W, T15Q, T15U, TUI04, TUI09. Steps (11):

1. Settings, Invoicing, per legal entity *(waits for T15I)*
2. Invoice lines: add, change, tax per line *(waits for T15I)*
3. Totals, post, credit note *(waits for T15I)*
4. Payments of an invoice *(waits for T15I)*
5. Invoice pages and navigation; the browser suite *(waits for T15I)*
6. Files of an invoice, send by e-mail or Peppol, state of each delivery *(waits for T15S)*
7. Peppol section of the settings *(waits for T15S)*
8. Browser suite of sending *(waits for T15S)*
9. Workflow step "post an invoice"; the approval suite *(waits for T15W, TUI04)*
10. "Create invoice" on a quote *(waits for T15Q, TUI09)*
11. United States: waiting for sales tax, tax per jurisdiction, ship-to and tax class *(waits for T15U)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 115 | T15I | T15IS10 (part) | Invoicing settings |
| 116 | T15I | T15IS12 (part), T15IS13 | Invoice lines, summary, payments |
| 117 | T15I | T15IS14 (part) | Invoice pages and navigation |
| 118 | T15I | T15IS16 | Tests of invoicing |
| 119 | T15S | T15SS08 (part), T15SS09 | Invoice files and delivery, Peppol settings |
| 120 | T15S | T15SS11 | Tests of sending invoices |
| 121 | T15W | T15WS02, T15WS04 | Workflow step: post an invoice |
| 122 | T15Q | T15QS02, T15QS03 | "Create invoice" on a quote |
| 207 | T15U | (new) | US sales tax on the invoice page and forms |

### TUI13: Stock: warehouses, receipts, transfers, counts and what an invoice takes out, for the warehouse and its manager

Mock-ups to follow: detail (24), form (25), list (13), settings (28); the table of stock lines has no mock-up.

Needs: T16C, T16I, T16W, TUI04. Steps (7):

1. Stock movement lines *(waits for T16C)*
2. Summary: check, post, reverse, fill a count *(waits for T16C)*
3. Settings, Inventory: warehouses, reorder settings *(waits for T16C)*
4. Inventory pages, navigation, stock on the product page *(waits for T16C)*
5. Browser suite with a warehouse user who sees no cost *(waits for T16C)*
6. Settings: what an invoice takes out of stock, per legal entity *(waits for T16I)*
7. Workflow step "post a stock movement" *(waits for T16W, TUI04)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 123 | T16C | T16CS14 (part), T16CS15 | Stock lines and summary |
| 124 | T16C | T16CS16 | Inventory settings |
| 125 | T16C | T16CS17 (part) | Inventory pages and navigation |
| 126 | T16C | T16CS19 | Tests of inventory |
| 127 | T16I | T16IS05, T16IS07 | What an invoice takes out of stock |
| 128 | T16W | T16WS01 (part) | Workflow step: post a stock movement |

### TUI14: Purchasing: orders, receipts, supplier invoices, payments and reorder suggestions, for the company's buyers and finance people

Mock-ups to follow: detail (24), form (25), list (13), settings (28); the table of order lines has no mock-up.

Needs: T17O, T17E, T17I, T17S, T16C, T17W, T17N, TUI04. Steps (13):

1. Order lines and summary, place an order *(waits for T17O)*
2. Receipt lines, close and cancel *(waits for T17O)*
3. Purchasing pages, navigation, open orders on the product page *(waits for T17O)*
4. Browser suite of orders and receipts *(waits for T17O)*
5. Send an order to the supplier *(waits for T17E)*
6. Supplier invoice lines and summary, post, credit, release *(waits for T17I)*
7. Payments to suppliers *(waits for T17I)*
8. Settings, Purchasing with the pack's purchase codes *(waits for T17I)*
9. Pages "Supplier invoices", "Supplier invoice", "To pay" *(waits for T17I)*
10. Browser suite of supplier invoices *(waits for T17I)*
11. Reorder suggestions, turn one into an order *(waits for T17S, T16C)*
12. Workflow step "post a purchase" *(waits for T17W, TUI04)*
13. United States: 1099 suppliers and the yearly list *(waits for T17N)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 129 | T17O | T17OS12 (part), T17OS13 | Order and receipt lines and summary |
| 130 | T17O | T17OS14 (part) | Purchasing pages and navigation |
| 131 | T17O | T17OS18 | Tests of purchasing |
| 132 | T17I | T17IS15 (part) | Supplier invoice lines, supplier payments |
| 133 | T17I | T17IS16 | Purchasing settings (older text, replaced by line 214) |
| 134 | T17I | T17IS19 (part) | Supplier invoice pages, "To pay" |
| 135 | T17I | T17IS21 | Tests of supplier invoices |
| 136 | T17S | T17SS06 (part), T17SS07 | Reorder suggestions |
| 137 | T17W | T17WS01 (part) | Workflow step: post a purchase |
| 138 | T17E | T17ES04 (part) | Send a purchase order |
| 211 | T17N | (new) | 1099 suppliers and yearly list |
| 214 | T17I | T17IS16 (replaces) | Purchasing settings (valid text) |

### TUI15: Accounting: journal, automatic posting, financial statements, VAT report and SIE files, for the company's accountants

Mock-ups to follow: detail (24), form (25), list (13), settings (28); financial statements and the table of journal lines have no mock-up.

Needs: T18L, T18A, T18R, T18V, T18S, T18W, TUI12, TUI04. Steps (15):

1. Settings, Ledger: install the chart, map the account roles *(waits for T18L)*
2. Journal entry lines with the difference *(waits for T18L)*
3. Summary: check, post, reverse *(waits for T18L)*
4. Accounting pages, navigation; the browser suite *(waits for T18L)*
5. Posting state on the invoice page *(waits for T18A, TUI12)*
6. Unposted documents, tax accounts; the browser suite *(waits for T18A)*
7. Trial balance with its period bar *(waits for T18R)*
8. Balance sheet *(waits for T18R)*
9. Income statement *(waits for T18R)*
10. Account statement and journal report *(waits for T18R)*
11. Report pages in "Accounting"; the browser suite *(waits for T18R)*
12. VAT report with the pack's boxes and the purchase kinds *(waits for T18V)*
13. EC sales list; the browser suite *(waits for T18V)*
14. Settings, SIE: export, download, import with a preview *(waits for T18S)*
15. Workflow step "post a journal entry" *(waits for T18W, TUI04)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 139 | T18L | T18LS12 (part) | Ledger settings (older text, replaced by line 216) |
| 140 | T18L | T18LS15 (part), T18LS16 | Journal entry lines and summary |
| 141 | T18L | T18LS17 (part) | Accounting pages and navigation |
| 142 | T18L | T18LS19 | Tests of the ledger (older text, replaced by line 217) |
| 143 | T18A | T18AS10 (part), T18AS11 (part) | Posting state, unposted documents, tax accounts |
| 144 | T18A | T18AS13 | Tests of automatic posting |
| 145 | T18R | T18RS08 (part), T18RS09, T18RS10 | Trial balance, balance sheet, income and account statement |
| 146 | T18R | T18RS11, T18RS12 | Report pages in "Accounting" and tests |
| 147 | T18V | T18VS06 (part), T18VS07, T18VS08 | VAT report, EC sales list (older text, replaced by line 218) |
| 148 | T18S | T18SS07 (part), T18SS08 | SIE export and import page |
| 149 | T18W | T18WS02 | Workflow step: post a journal entry |
| 215 | T17V | T17VS02 (part) (moves to T18V) | Purchase kinds in the VAT report (T17V no longer exists) |
| 216 | T18L | T18LS12 (part) (replaces) | Ledger settings (valid text) |
| 217 | T18L | T18LS19 (replaces) | Tests of the ledger (valid text) |
| 218 | T18V | T18VS06 (part), T18VS07, T18VS08 (replaces) | VAT report, EC sales list (valid text) |

### TUI16: The AI chat: kept conversations, answers with records, tables and charts, and proposals the person confirms, for every user

Mock-ups to follow: chat, figure and chart blocks (26), AI marks from board 12; the card that asks for a yes has no mock-up.

Needs: T13D, T13B. Steps (6):

1. List of conversations, new, delete, closed and withheld *(can start now)*
2. Answers with a record and with a table *(can start now)*
3. Answers with a chart; browser and accessibility suites *(can start now)*
4. Card of a proposal: field by field, old and new value *(waits for T13B)*
5. Confirm, dismiss, failed, expired *(waits for T13B)*
6. Browser and accessibility suites of proposals, a workflow start included *(waits for T13B)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 100 | T13B | T13BS05 (part) | Card of an AI proposal: confirm or dismiss |
| 101 | T13D | T13DS08 (part) | AI conversations, answers with records, tables, charts |

### TUI17: The inbox and meetings: one list of leads over all channels, one timeline per lead, answers by a person or the AI, and booking, for whoever talks to customers

Mock-ups to follow: lead list (13) for the list, detail (24) for a lead, calendar (23) for bookings, form (25); the conversation itself has only the small chat of board 26.

Needs: TINB, TINB2, TINB3, TSCH. Steps (10):

1. Inbox: leads by latest message, platform icons, unread, filters *(can start now)*
2. A lead's timeline over all platforms *(can start now)*
3. Reply box: choose the platform, retry a failed message *(can start now)*
4. State, assignee, mark read *(can start now)*
5. Attachments in the conversation *(can start now)*
6. WhatsApp template when the 24 hours are over *(can start now)*
7. AI in the conversation: state, take over, give back, drafts *(can start now)*
8. Book a meeting from free times *(can start now)*
9. Upcoming bookings with cancel *(can start now)*
10. Settings, Scheduling: hours, lengths, buffers, Calendly *(can start now)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 224 | TINB (and TINB2-4) | (new) | Inbox by lead and one timeline (same screens as lines 240 and 241) |
| 240 | TINB | TINBS11 | Inbox list of leads |
| 241 | TINB | TINBS11 | Lead view with reply box |
| 265 | TINB3 | TINB3S08 | AI state, take over, drafts in a conversation |
| 306 | TSCH | TSCHS10 | Scheduling settings, Calendly |
| 307 | TSCH | TSCHS10 | Book a meeting |
| 308 | TSCH | TSCHS10 | Upcoming bookings |
| 348 | TINB2 | TINB2S07 | Template picker in the reply box |
| 351 | TINB2 | TINB2S08b | Attachments in the conversation |
| 353 | TINB2 | TINB2S14 | Choose the conversation for a website-chat lead |

### TUI18: Channels, AI replies and the knowledge base, with the chat on the company's website: what a company sets up once so that its customers are answered

Mock-ups to follow: settings (21 v2, 28), form (25), list (13); the chat on a website has no mock-up.

Needs: TINB, TINB2, TWEM, TINB3, TKNW. Steps (13):

1. Channels: list with state and last error, is the inbox ready *(can start now)*
2. Mailbox: add, change, pause, test, verify *(can start now)*
3. Test channel console *(can start now)*
4. Connect WhatsApp *(can start now)*
5. Connect Messenger and Instagram *(can start now)*
6. WhatsApp templates: list, sync *(can start now)*
7. Website chat channel: allowed sites, greeting, key, the snippet *(can start now)*
8. The chat on the website: bubble, start form, messages *(can start now)*
9. The chat on the website: files, limits, the served script, test on a second site *(can start now)*
10. AI replies: on or off, manner, hours, prices, topics to avoid, hand-over, mode per channel, trade *(can start now)*
11. Knowledge: facts by category, edit, pin, order, add, with quote and page *(can start now)*
12. Knowledge: website source, "Read the site now" *(can start now)*
13. Knowledge: try a question *(can start now)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 238 | TINB | TINBS11 | Is the inbox ready, "Bind" |
| 239 | TINB | TINBS11 | Channels page, mailbox and test channel |
| 242 | TINB | TINBS11 | Test channel console |
| 264 | TINB3 | TINB3S08 | AI reply settings |
| 266 | TINB3 | TINB3S04 | Trade and price norms in the AI settings |
| 323 | TKNW | TKNWS13b | Knowledge page |
| 324 | TKNW | TKNWS13b | Website source of the knowledge base |
| 325 | TKNW | TKNWS13b | Try a question |
| 345 | TINB2 | TINB2S10 | Connect WhatsApp |
| 346 | TINB2 | TINB2S10 | Connect Messenger or Instagram |
| 347 | TINB2 | TINB2S10 | WhatsApp templates |
| 349 | TINB2 | TINB2S10 | Website chat channel and its snippet |
| 350 | TINB2 | TINB2S16 | Verify a mailbox |
| 352 | TINB2 | TINB2S18 | Chat on the company's website |
| 361 | TWEM | the screen's own step | Chat on the website: client, served script, first real browser test |

### TUI19: Looking after customers as staff: health, alerts, upgrades in waves, restoring one customer, and the staff's own workspace app

Mock-ups to follow: shell and list (13), detail (24), figures (26), staff console (27); progress by phase has no mock-up.

Needs: T11D, T11E, TRST1, T19W. Steps (11):

1. Alerts: list, acknowledge, run *(can start now)*
2. Health tab of a customer *(can start now)*
3. Health in the customer list, figures on the start page *(can start now)*
4. Upgrades in waves: list, create, preview report *(can start now)*
5. Upgrades in waves: start, pause, resume, cancel, take back *(can start now)*
6. Change sets: create, preview, apply, start the waves *(can start now)*
7. Restore a customer to a past moment: choose, preview, report *(can start now)*
8. Restore: start, progress, cancel, past runs *(can start now)*
9. Staff workspace: the client app as an entry, the first staff block *(can start now)*
10. Staff workspace: the app itself and the check of what it may contain *(can start now)*
11. Staff workspace: browser suite *(can start now)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 82 | T11D | T11DS05 | Alerts, health tab, fleet figures |
| 83 | T11E | T11ES05 | Upgrades in waves, change sets |
| 160 | T19W | T19WS01, T19WS02 | Client app as an entry, first staff block |
| 161 | T19W | T19WS03, T19WS04 | Server side of the workspace host (built in T19W, nothing left) |
| 162 | T19W | T19WS05, T19WS06 | The staff workspace app and its bundle check |
| 163 | T19W | T19WS07 | Tests of the staff workspace |
| 225 | TRST1 | TRST1S07 (screen part) | Staff: restore a customer to a past moment |

### TUI20: Running the platform at scale as staff: deletion and export of a customer, databases, moves, restores, large record types and stored totals

Mock-ups to follow: shell and list (13), detail (24), form (25), staff console (27); progress of a long operation has no mock-up.

Needs: T11F, T12H, TS6B, TS6D, TS6E, TS10S, TS10B, TS9B, TS9C, TS7B. Steps (13):

1. Customer page, data lifecycle: retention, deletion with its date, export *(waits for T11F)*
2. Operations and archive runs, certificate of a deleted customer *(waits for T11F)*
3. Waiting states of single upgrades, the deployment warning *(waits for T12H)*
4. Databases: list and edit *(waits for TS6B)*
5. Moves between databases: list, plan, change, cancel; the action on the customer page *(waits for TS6D)*
6. Restore beside: list, request *(waits for TS6E)*
7. Restore beside: report, copy back *(waits for TS6E)*
8. Large record types: list, progress, last error *(waits for TS10S)*
9. Large record types: move now, cancel, settings *(waits for TS10S)*
10. Where each record type lives, counts on Operations; the suite with the short pause *(waits for TS10B)*
11. Stored totals of a customer *(waits for TS9B)*
12. Reporting copy on Operations *(waits for TS9C)*
13. Choice of region at signup *(waits for TS7B)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 84 | T11F | T11FS10 (part) | Data lifecycle of a customer, operations |
| 97 | T12H | T12HS09 (part) | Waiting states of single upgrades, deployment warning |
| 181 | TS9B | TS9BS14 (part) | Staff: stored totals of a customer |
| 184 | TS9C | TS9CS05 (part) | Staff: reporting copy |
| 186 | TS10S | TS10SS04 | Staff: large record types |
| 188 | TS10B | TS10BS13 (part) | Test of that message; staff placement column and counts |
| 189 | TS6B | TS6BS09 | Staff: databases |
| 191 | TS6D | TS6DS13 | Staff: moves between databases |
| 192 | TS6E | TS6ES07 | Staff: restore beside |
| 193 | TS7B | TS7BS06 (part) | Region choice at signup |

### TUI21: Languages: choosing one's own, the company's languages and the translation editors, for users, admins and staff

Mock-ups to follow: settings (28), form (25), list (13); the translation grid has no mock-up.

Needs: TF14. Steps (10):

1. Language menu on the sign-in, workspace and signup pages and in the staff app *(waits for TF14)*
2. My language, formats and time zone *(waits for TF14)*
3. The company's languages, digits and time zone *(waits for TF14)*
4. Formats of dates, numbers and first weekday in all blocks and fields *(waits for TF14)*
5. The same in the builder and the apps; the check that keeps it so *(waits for TF14)*
6. Builder: translation grid, missing texts *(waits for TF14)*
7. Builder: export and import of texts, the text editor *(waits for TF14)*
8. Staff: languages, add, publish, versions *(waits for TF14)*
9. Staff: translation editor, drafts by the AI, a customer's languages *(waits for TF14)*
10. Browser and accessibility suites, Arabic included *(waits for TF14)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 194 | TF14 | TF14S08 (part) | Language menu, my language, the company's languages |
| 195 | TF14 | TF14S09 (part), TF14S10 | Formats in all screens |
| 196 | TF14 | TF14S11 (part), TF14S12 (part) | Translation grid in the builder |
| 197 | TF14 | TF14S13 | Staff: languages and translation editor |
| 198 | TF14 | TF14S17 | Tests of languages |

### TUI22: The staff console as a configurable app: each staff role gets its own start page, menu and pages, for the owner's staff

Mock-ups to follow: staff console (27), shell (13), settings, navigation (21 v2); the console editor has no mock-up.

Needs: T19B, T12I, T06B, T09A, T09C. Steps (14):

1. Staff blocks read through the console's own hooks *(waits for T19B, T12I, T09A)*
2. The stored console layout, its procedures and its checks *(waits for T19B, T12I, T09A)*
3. The block list of the console and what a role may see *(waits for T19B, T12I, T09A)*
4. The console app: pages, start page, preview *(waits for T19B, T12I, T09A)*
5. Default layout, old addresses lead to the new ones *(waits for T19B, T12I, T09A)*
6. Customers and the tabs of a customer as blocks *(waits for T19B, T12I, T09A)*
7. Templates and upgrades as blocks *(waits for T19B, T12I, T09A)*
8. Billing, plans and credits as blocks *(waits for T19B, T12I, T09A)*
9. Operations and integrations as blocks *(waits for T19B, T12I, T09A)*
10. Staff and scripts as blocks *(waits for T19B, T12I, T09A)*
11. Console editor with preview *(waits for T19B, T12I, T09A)*
12. A profile per staff role: start page and order *(waits for T19B, T12I, T09A)*
13. The check that no page is outside the layout; the final routes *(waits for T19B, T12I, T09A)*
14. Browser and accessibility suites *(waits for T19B, T12I, T09A)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 155 | T19S | T19SS01 to T19SS04 | Console layout: foundation |
| 156 | T19S | T19SS05, T19SS06 | Console app and default layout |
| 157 | T19S | T19SS07 to T19SS11 | Every staff screen as a block |
| 158 | T19S | T19SS12, T19SS13 | Console editor, profile per staff role |
| 159 | T19S | T19SS14 | Tests of the console layout |

### TUI23: The portal for a company's own customers: sign-in, their pages, public links and its own address, with the company's settings for it

Mock-ups to follow: sign-in (16), list (13), detail (24), settings (28); the portal's own frame has no mock-up.

Needs: T20A, T20E, T20B, T20C, T20D. Steps (13):

1. Portal app: frame, colours, build and size check *(can start now)*
2. Portal sign-in with e-mail and code *(can start now)*
3. Portal home, profile, not found, unavailable *(can start now)*
4. Settings, Portal: switch on, invite, stop a person *(can start now)*
5. Browser and accessibility suites of sign-in and settings *(can start now)*
6. Settings, Portal address with the DNS record *(can start now)*
7. Roles of a portal person *(waits for T20B)*
8. Portal draws pages and records, its menu, "nothing shared" *(waits for T20B)*
9. Builder: a role for the portal, its limits, marks in the pickers *(waits for T20B)*
10. Browser suite: each person sees only their own *(waits for T20B)*
11. Portal at its limits: wait and retry, plain messages *(waits for T20C)*
12. Page behind a public link; "This link has ended" *(waits for T20D)*
13. Settings, Public links: new, copy, revoke; its suites *(waits for T20D)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 164 | T20A | T20AS11 | Portal app: sign-in, home, profile |
| 165 | T20A | T20AS12 | Portal settings |
| 166 | T20A | T20AS13 | Tests of portal sign-in and settings |
| 167 | T20B | T20BS06 (part) | Roles of portal people |
| 168 | T20B | T20BS08 (part), T20BS09 | Portal draws pages |
| 169 | T20B | T20BS10 | Builder: roles for the portal |
| 170 | T20B | T20BS11 | Tests of portal data |
| 171 | T20C | T20CS03 | Portal at its limits |
| 172 | T20D | T20DS05 | Page behind a public link |
| 173 | T20D | T20DS06 | Public links settings |
| 174 | T20D | T20DS07 | Tests of public links |
| 175 | T20E | T20ES04, T20ES05 | Portal address settings |

### TUI24: Working without a connection, and the app's notices: what waits to be sent, how old a figure is, when data is being moved, for every user

Mock-ups to follow: shell (13 to 15), settings (28), form (25); two values side by side after a conflict has no mock-up.

Needs: T21A, T21B, T21C, TS10B, TS6A, TS6D, TS9B, TS9C, TUI10. Steps (11):

1. What waits and what needs attention, with both values of a conflict *(can start now)*
2. Settings, Offline: consent, roles, what is kept *(can start now)*
3. Settings, Offline: devices, revoke; its suite *(can start now)*
4. Offline banner and the page without a connection *(waits for T21C)*
5. Offline state in the shell and the page of changes *(waits for T21C)*
6. This device: turn on and off, update now, size *(waits for T21C)*
7. A large record type is being moved: the message, the input kept *(waits for TS10B)*
8. The workspace is being moved: notice, banner before it, retry *(waits for TS6D)*
9. "As of" and advice on figures and charts *(waits for TS9B)*
10. The same in the report blocks *(waits for TS9C, TUI10)*
11. Browser suites of stored totals, on a page and in a report *(waits for TS9B, TS9C, TUI10)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 176 | T21A | T21AS08 | Waiting and conflicting offline changes |
| 177 | T21B | T21BS05 | Offline settings and devices |
| 178 | T21C | T21CS09 (part) | Offline banner, no-connection page |
| 179 | T21C | T21CS12 | Offline state in the shell, device page |
| 180 | TS9B | TS9BS13 (part) | "As of" note on figures and charts |
| 182 | TS9B | TS9BS16 (part) | Tests of stored totals |
| 183 | TS9C | TS9CS03 (part) | "As of" note in report blocks |
| 185 | TS9C | TS9CS06 (part) | Tests of reports on stored totals |
| 187 | TS10B | TS10BS04 (part) | Message while a record type moves |
| 190 | TS6D | TS6DS11 | Banner before and while a workspace moves |
| 337 | TS6A | TS6AS07a | Notice while a workspace moves |

### TUI25: Polish: one walk through all the new screens against the mock-ups, for everyone

Mock-ups to follow: all boards; the two pages of this track were built from boards 27 and 28.

Needs: TDSN, TUI01, TUI02, TUI03, TUI04, TUI05, TUI06, TUI07, TUI08, TUI09, TUI10, TUI11, TUI12, TUI13, TUI14, TUI15, TUI16, TUI17, TUI18, TUI19, TUI20, TUI21, TUI22, TUI23, TUI24. Steps (6):

1. The two design pickers already built, compared with boards 27 and 28 *(waits for the screens)*
2. Shell, menu and sign-in pages: spacing, empty, loading and error states *(waits for the screens)*
3. Lists, details, forms, boards and calendars *(waits for the screens)*
4. Settings and builder pages *(waits for the screens)*
5. Staff console *(waits for the screens)*
6. Phone, right-to-left and dark colours over all screens; the owner's corrections *(waits for the screens)*

| Line | Original track | Step | What |
| --- | --- | --- | --- |
| 314 | TDSN | TDSNS09 | Staff design page (built 19 December) |
| 315 | TDSN | TDSNS08 | Settings, Design (built 19 December) |
