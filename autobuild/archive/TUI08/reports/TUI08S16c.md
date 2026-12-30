STATUS: DONE

# TUI08S16c: pictures of every screen of track TUI08

129 pictures, 5,195,820 bytes together, in `autobuild/reports/TUI08-screens/`, made by `e2e/pictures/tui08.shots.ts`. I looked at every one. All names, addresses and amounts are made up. File names below without a folder are in that folder.

## Done when

1. **At least 40 pictures, at most 6 MB, every screen at both widths.** `find autobuild/reports/TUI08-screens -name '*.jpg' | wc -l` gives 129; `cat autobuild/reports/TUI08-screens/*.jpg | wc -c` gives 5195820. Desktop and phone per screen: 01 10/10, 02 3/4, 03 5/4, 04 7/7, 05 4/3, 06 6/6, 07 4/6, 08 9/9, 09 8/7, 10 9/8. Every screen is there once in `ar-XB`, at both widths.
2. **One sentence for each picture, and the differences from the boards.** The two sections below; the table was checked against the folder by name.
3. **The stack is stopped; `git status` shows only the script, the pictures and the report.** Playwright stops its own servers; the process list afterwards showed no Playwright, Chromium or Vite, only test runs of other agents, which I left alone.

Commands:

- `pnpm test:pictures tui08`: 2 of 3 tests passed (staff pages, signup). The third, the pages of a workspace, stopped at a wait of my own script for the loading picture, which I had written wrongly. After that one line was corrected, `pnpm test:pictures tui08 --grep "pages of a workspace"` gave `1 passed (1.5m)`. The three tests have therefore not passed together in one run of the final file; the corrected line is only in the third.
- After the repairs: `pnpm test:pictures e2e/pictures/tui08.shots.ts` gave `3 passed (3.0m)` in one run. The 60 pictures of repaired screens were replaced and looked at; the other 69 are of the first run.
- `pnpm exec biome check e2e/pictures/tui08.shots.ts`: `Checked 1 file. No fixes applied.`
- `pnpm exec tsc --noEmit -p e2e` cannot run: `error TS5081`, there is no `e2e/tsconfig.json`. The file was checked with a temporary configuration that extends `tsconfig.base.json` (with `allowJs`, for the `.mjs` helpers it imports): exit 0.
- Not run, as the order for this step says no whole verify: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, which the brief gives to the gate.

## Defects, by how much a user would notice

Step S16c itself repaired nothing; a later order did, and each point says what holds now. The first text of a point describes the older pictures. The step is the one whose screen it is; where the cause lies elsewhere it is said.

1. **A customer reads internal names in place of texts.** The setting of the knowledge base shows `settings.aiSends`, `settings.aiSendsHelp` and `settings.aiSendsModes.public`, both on the customer's page and in the staff presets, so nobody can tell what is being chosen, and it decides what the AI may be sent. The texts exist in `packages/i18n/locales/en.json` under `knowledge`; `knowledge` is missing in `NAMESPACES` of `packages/i18n/src/init.ts`, which is the likely cause (not tried). `10-module-knowledge-*`, `06-presets-knowledge-*`. Seen in S15 and S09; the cause is in the shared catalog. **Repaired.** The two pages load the parts of the catalog that the keys of the shown settings name (`useNamespacesOf` in `packages/i18n/src/key-namespaces.ts`); `NAMESPACES` is as it was.
2. **Actions are cut at 1440 pixels.** Trials: "End the offer" and "View" are cut, and out of view in `ar-XB`. Billing policies: "Change" is cut, and almost gone in `ar-XB`. `03-trials-list-desktop`, `03-trials-list-ar-xb-desktop`, `02-policies-list-desktop`, `02-policies-list-ar-xb-desktop`; `apps/admin/src/routes/trials/page.tsx` (S06), `apps/admin/src/routes/billing-policies/page.tsx` (S04). **Repaired.** `TableBox` has a setting `wide`: texts, headings and buttons wrap.
3. **On the phone the staff tables hide what matters, without a hint that they scroll.** Trials: status and all actions. A customer's plan: the buttons, the override and what is in force. Limits: how often and the last day. Plan limits: Change and Remove are cut. Plans: features and workspaces. The page itself never scrolls sideways. `03-trials-list-phone`, `04-customer-plan-phone`, `04-customer-plan-limits-phone`, `05-limits-report-phone`, `01-plan-limits-phone`, `01-plans-list-phone`, `02-policies-list-phone` (S04 to S08). **Repaired.** Below 768 px a `wide` table stacks each row as a block with the label before each value. Used by plans, plan limits, policies, trials, limits and both tables of a customer's plan. The Usage tab of a customer keeps its scrolling tables.
4. **An overdue customer is not told when the workspace becomes read-only.** The page names only the day it locks, although the answer also holds the earlier day (`readOnlyAt`). `08-billing-overdue-*`; `apps/client/src/views/billing/billing-page.tsx:553` (S12). **Repaired.** Both days are named; once the first is over: "has been read-only since". The alert of the shell now says "becomes read-only" too, since its days are counted to that day.
5. **Signup asks for payment where none is needed.** With an offer without a card the button still says "Continue to payment", and the form does not name the plan of the link. `09-signup-form-*` (S14). **Repaired in part.** With an offer in the form the button says "Continue". The plan of the link is not named: the page only has its key, and the name would need a new request.
6. **Two payment buttons and a sentence without a start.** "There you change how you pay." stands above the button it speaks of, so "there" points at nothing. During and after a trial "Open the payment page" and "Add payment" stand below each other. `08-billing-trial-*`, `08-billing-trial-ended-*`; the sentence also in `08-billing-overdue-*`, `08-billing-locked-*`, `08-billing-plans-*` (S12). **Repaired.** The sentence is "On the payment page you change how you pay.". A workspace that never paid has only "Add payment"; the older pictures left out `portal: false`, which the server sends for it. One that paid before keeps both, since they do different things: "Change payment details" and "Add payment", each under a sentence that says so.
7. **"Changed ... by 01a2c429-5587-..."**: an id in place of a person. `06-presets-value-*`; `apps/admin/src/routes/setting-presets/page.tsx:371` (S09). **Repaired.** "by you" for one's own change, the name when the list of staff was already read in this session, else no person. The answer holds no name.
8. **The billing tab of a customer contradicts itself.** In a trial that ends in 5 days "Days left" and "Lock date" are dashes; a read-only customer has the badge "Active"; "Read-only from" and "Lock date" are the same day under two names. `04-customer-trial-*`, `04-customer-read-only-stage-desktop` (S07b). **Repaired** for the days and the two names; the badge "Active" is the state of the account and is as it was.
9. **The same message twice.** After a trial the banner and the box; in read-only module settings the banner and a sentence; on the billing error "Try again" in the text and on the button. `08-billing-trial-ended-*`, `10-module-read-only-desktop`, `08-billing-error-desktop` (S12, S12b, S15). **Repaired.** All three; a member who does not pay also reads whom to ask only once, in the banner.
10. **Pages lose their title.** The billing error and the loading usage page have none. `08-billing-error-desktop`, `07-usage-loading-phone` (S12, S11). **Repaired,** also for billing and the module settings while they load.
11. **Internal module names as headings.** "assistant" and "intake" on the presets, where the customer's page says "Voice" and "Import". `presetsPage.module` in the catalog holds only `shell`. `06-presets-plan-*`, `06-presets-as-opened-desktop` (S09). **Repaired.** The names are those of the customer's page (`shell.moduleSettings.modules`).
12. **Feature descriptions are English text from code,** with internal marks such as "(R57)" and "off unless granted", and are not translated. `01-plan-page-*`, `03-trials-drawer-desktop`, `04-customer-plan-*`; `apps/admin/src/routes/plans/page.tsx:335`, `apps/admin/src/views/tenants/plan.tsx:573` (S05, S06, S07a). Left as it is.
13. **A customer's plan tab is very long.** Three stacked buttons per feature make each row tall although there is room beside them, and the limits come after all of them. A limit is added by typing its name, where the plan page offers a choice. `04-customer-plan-desktop`, `04-customer-plan-limits-*` (S07a). Left as it is.
14. **A refused policy on the phone:** the marked field is only half in view and its message is below the edge. `02-policies-drawer-refused-phone` (S04). **Repaired.** The field is scrolled into view with its label and message. The picture was refused at desktop width; the repair was checked in Chromium at 390 px on the built staff app with answered calls, and the script now refuses at each width (that part has not run yet).
15. Small things: storage as 20,000,000,000 bytes (`01-plan-limits-*`); "All plans" looks like plain text and the features have no heading (`01-plan-page-*`); the button of an empty list repeats the main button (`01-plans-empty-*`, `03-trials-empty-desktop`); select boxes are grey beside white fields (`01-plan-limits-*`, `06-presets-plan-*`); the periods of Limits are boxes where the filters of Trials are pills; the billing dialog is grey, those of staff are white (`08-billing-confirm-*`, `01-plan-question-*`); "Settings: 1. You can change: 1." (`10-modules-list-*`); the plan drawer has a field "Description in Arabic (Pseudo-Bidi)" for the test language, and I did not check whether production hides it (`01-plans-drawer-*`); the limits report shows the plan's key, not its name (`05-limits-report-*`). Left as it is.

Not defects: in `ar-XB`, numbers change sides around "of" and the first letter of a name is a bracket, because the test language wraps Latin letters. The red square of the workspace Acme is its made-up logo. The feature `core` is off on the plan Team because my data never switched it on.

## Differences from the boards

| Where | Board | What differs | Reason |
| --- | --- | --- | --- |
| Staff tables on the phone | 19 | Rows are stacked blocks inside one box; the board shows separate cards. | See defect 3. |
| Staff menu and header | 27 | No groups and no icons in the menu. | The shared shell belongs to track TUI01. |
| A customer's page, header and tabs | 27 | A smaller title and joined tabs, not line tabs. | That page is older; this track added only tabs to it. |
| Usage | 26 | Two columns of cards with a meter, not large single figures. | Used and allowed belong together. My reading; no written reason found. |
| Module settings | 21 v2, 28 | Each setting has its own Save, not one for the page. | QU08.12: each value has its own source and version. |
| Billing, Usage, Module settings | none | The three pages are linked by underlined links. | No board shows them together. |
| Signup | sign-in board | No Vanyre logo above the card. | No reason found; `AuthLayout` has a place for a logo. |
| Plan cards with prices, the confirm step, the limits report, signup terms | none | Built from the shared parts. | No board exists. |

Lists (13), drawers (25) and radio cards (28) otherwise follow their boards.

## The pictures

### 1 Staff: plans and one plan (/plans, /plans/team)

| Picture | What it shows |
| --- | --- |
| `01-plans-list-desktop.jpg` | Four plans stand in the table with key, status, public or not, number of features and of workspaces. |
| `01-plans-list-phone.jpg` | Each plan is a block with key, status, public or not, features and workspaces below its name; nothing is outside the box. |
| `01-plans-list-ar-xb-desktop.jpg` | The list is mirrored: menu on the right, first column on the right, no text left untranslated in the page. |
| `01-plans-list-ar-xb-phone.jpg` | The same blocks are mirrored, each label before its value from the right. |
| `01-plans-drawer-desktop.jpg` | "New plan" opens a drawer with name, key, a description per language, public, order, seats and billing policy. |
| `01-plans-drawer-phone.jpg` | The drawer fills the window and Cancel and Save stay in view at its foot. |
| `01-plans-empty-desktop.jpg` | Without plans a dashed box says "No plans yet." and a button below it offers to create the first one. |
| `01-plans-empty-phone.jpg` | The same box and button fit the phone. |
| `01-plans-error-desktop.jpg` | When the list cannot be read, one red line says so next to "Try again". |
| `01-plans-error-phone.jpg` | The red line and its button fit on one row. |
| `01-plans-no-permission-desktop.jpg` | A staff member without the right sees the title, "Your role may not see this page." and a shorter menu. |
| `01-plans-no-permission-phone.jpg` | The title and the same sentence stand alone on the page. |
| `01-plan-page-desktop.jpg` | The plan Team lists every feature with a switch, and says that two workspaces are on it and that prices are kept in Stripe. |
| `01-plan-page-phone.jpg` | Every feature keeps its switch in view and its description wraps beside it. |
| `01-plan-limits-desktop.jpg` | Below the features stand the three limits of the plan with Change and Remove, and a form to add one. |
| `01-plan-limits-phone.jpg` | Each limit is a block with its value and the buttons Change and Remove, all in view, and the form to add one below. |
| `01-plan-question-desktop.jpg` | Switching a feature of a plan in use first asks, naming the two workspaces that get the change at once. |
| `01-plan-question-phone.jpg` | The question lies over the page with both buttons at full width. |
| `01-plan-read-only-desktop.jpg` | A staff member who may only read sees the switches greyed and a sentence naming the missing permission. |
| `01-plan-read-only-phone.jpg` | The same sentence stands above the greyed switches. |

### 2 Staff: billing policies (/billing-policies)

| Picture | What it shows |
| --- | --- |
| `02-policies-list-desktop.jpg` | Two policies show their days, reminders and plans; the headings and reminders wrap and the button "Change" is wholly in view. |
| `02-policies-list-phone.jpg` | Each policy is a block with all its days, reminders and plans and the button "Change". |
| `02-policies-list-ar-xb-desktop.jpg` | In the mirrored table the longer texts wrap too, and the button "Change" is wholly in view at the left. |
| `02-policies-list-ar-xb-phone.jpg` | The mirrored blocks show every value and the button. |
| `02-policies-drawer-refused-desktop.jpg` | A refused policy keeps what was typed, marks the reminders field and says "Each day must be 0 to 365.". |
| `02-policies-drawer-refused-phone.jpg` | The policy was refused at desktop width and the window made narrow afterwards, so the marked field is half in view here; refused on the phone itself it is in view with its message (see defect 14). |
| `02-policies-error-phone.jpg` | When the policies cannot be read, a red line and "Try again" stand under the title. |

### 3 Staff: trial offers (/trials)

| Picture | What it shows |
| --- | --- |
| `03-trials-list-desktop.jpg` | Five offers of all three kinds stand under the filters; dates and buttons wrap, so every action, "End the offer" too, is in view. |
| `03-trials-list-phone.jpg` | Each offer is a block with plan, days, card, uses, end and status, and its buttons below; the filters wrap over five rows above. |
| `03-trials-list-ar-xb-desktop.jpg` | The mirrored table shows every action; three buttons of a row stand on two lines. |
| `03-trials-list-ar-xb-phone.jpg` | The mirrored blocks show the status and the buttons of an offer. |
| `03-trials-drawer-desktop.jpg` | "New offer" asks for the kind, the code, the plan, the days, a card or not, and the features that are off. |
| `03-trials-drawer-phone.jpg` | The drawer fills the window with its buttons at the foot. |
| `03-trials-end-question-desktop.jpg` | Ending an offer asks first and says that it cannot be started again on this page. |
| `03-trials-end-question-phone.jpg` | The question shows a red "End the offer" above "Cancel". |
| `03-trials-empty-desktop.jpg` | Without offers a dashed box explains what an offer sets, with a button to create the first one. |

### 4 Staff: plan and billing of a customer (/tenants/<id>)

| Picture | What it shows |
| --- | --- |
| `04-customer-plan-desktop.jpg` | The plan tab names the plan and the preset and lists each feature with three buttons stacked in its row. |
| `04-customer-plan-phone.jpg` | Each feature is a block with state, source and its three buttons in a row below. |
| `04-customer-plan-limits-desktop.jpg` | Each limit shows its default, the plan's value, the override and what is in force, with a form that takes the limit's name as free text. |
| `04-customer-plan-limits-phone.jpg` | Each limit is a block with default, plan, override and what is in force, and the button to remove an override. |
| `04-customer-trial-desktop.jpg` | The billing tab of a customer in a trial shows state, policy and dates, 5 days left, and one name, "Read-only from", for the day changes stop. |
| `04-customer-trial-phone.jpg` | The same facts stand in one column below the two buttons. |
| `04-customer-trial-ar-xb-desktop.jpg` | The tab is mirrored, with its two columns of facts starting at the right. |
| `04-customer-trial-ar-xb-phone.jpg` | The mirrored facts stand in one column at the right. |
| `04-customer-extend-desktop.jpg` | Extending the trial by 7 days shows the new end before it is saved and needs a reason. |
| `04-customer-extend-phone.jpg` | The dialog fits the phone with both buttons in view. |
| `04-customer-read-only-stage-desktop.jpg` | A customer 20 days overdue is shown as read-only since December 24, one date under one name; the badge beside the customer still says "Active". |
| `04-customer-rules-drawer-desktop.jpg` | The rules of one customer can differ from the policy: days, fixed dates and a required reason. |
| `04-customer-rules-drawer-phone.jpg` | The same form fills the window; it speaks of the read-only date throughout, and the reason starts at its lower edge. |
| `04-customer-no-right-to-change-phone.jpg` | A staff member without the right reads that he may see and not change the rules, and gets "View the rules". |

### 5 Staff: limits report (/limits)

| Picture | What it shows |
| --- | --- |
| `05-limits-report-desktop.jpg` | For seven days the table says which workspace would have met which limit, how often and when last. |
| `05-limits-report-phone.jpg` | Each line of the report is a block with the workspace, plan, limit, how often and the last day. |
| `05-limits-report-ar-xb-desktop.jpg` | The report is mirrored, with the workspaces at the right. |
| `05-limits-report-ar-xb-phone.jpg` | The mirrored blocks show the same five facts. |
| `05-limits-empty-desktop.jpg` | For today a dashed box says that no limit would have acted. |
| `05-limits-empty-phone.jpg` | The same box fits the phone under the three periods. |
| `05-limits-error-desktop.jpg` | When the report cannot be read, a red line and "Try again" stand under the periods. |

### 6 Staff: setting presets (/setting-presets)

| Picture | What it shows |
| --- | --- |
| `06-presets-as-opened-desktop.jpg` | The page opens with the first plan, Basic, chosen and lists every module setting with its built-in value. |
| `06-presets-plan-desktop.jpg` | For the plan Team the same settings are listed under the names the customer reads, "Voice" and "Import". |
| `06-presets-plan-phone.jpg` | The choice of the preset and the first setting fit the phone. |
| `06-presets-plan-ar-xb-desktop.jpg` | The page is mirrored and the names of the modules are translated. |
| `06-presets-plan-ar-xb-phone.jpg` | The mirrored page fits the phone, with translated module names. |
| `06-presets-value-desktop.jpg` | The setting Desktop shows the built-in value beside that of the preset, "Changed ... by you.". |
| `06-presets-value-phone.jpg` | The same card fits the phone, and the line of the change fits one line. |
| `06-presets-knowledge-desktop.jpg` | The setting of the knowledge base, "What the AI may be sent", shows its help and its value in words. |
| `06-presets-knowledge-phone.jpg` | The same texts stand in the card on the phone. |
| `06-presets-drawer-desktop.jpg` | Setting a value first says that two workspaces are on this plan and that the change reaches them. |
| `06-presets-drawer-phone.jpg` | The drawer fills the window with one choice and its buttons. |
| `06-presets-error-phone.jpg` | When the values cannot be read, the preset can still be chosen and "Try again" is offered. |

### 7 Customer: usage (/settings/usage)

| Picture | What it shows |
| --- | --- |
| `07-usage-counted-desktop.jpg` | Nine allowances show a meter each: blue in order, amber nearly full, red at or over the limit, each also in words. |
| `07-usage-counted-phone.jpg` | The meters stand in one column under the sentence that these limits do not stop anybody yet. |
| `07-usage-counted-ar-xb-desktop.jpg` | The meters fill from the right; the numbers stand on the wrong side of "of" because the test language sets them among Latin letters. |
| `07-usage-counted-ar-xb-phone.jpg` | The mirrored meters fit the phone. |
| `07-usage-speed-desktop.jpg` | Below the allowances a small table gives the three speed limits with used and allowed. |
| `07-usage-speed-phone.jpg` | The speed table fits the phone without a swipe. |
| `07-usage-enforced-phone.jpg` | When limits are enforced, each one says what happens beyond it, and the sentence "do not stop you yet" is gone. |
| `07-usage-loading-phone.jpg` | While the usage loads, the page shows its title, the links to the other pages and "Loading usage…". |
| `07-usage-error-desktop.jpg` | When the usage cannot be read, the page keeps its title and offers "Try again". |
| `07-usage-error-phone.jpg` | The same message fits the phone. |

### 8 Customer: billing (/billing)

| Picture | What it shows |
| --- | --- |
| `08-billing-member-desktop.jpg` | A member who does not pay sees the plan, the seats and that no payment is overdue, and no button. |
| `08-billing-member-phone.jpg` | The same three facts fit the phone. |
| `08-billing-trial-desktop.jpg` | In a trial the page says 9 days are left and the last day, and has the one button "Add payment". |
| `08-billing-trial-phone.jpg` | The button and the warning that paying ends the trial fit the phone. |
| `08-billing-overdue-desktop.jpg` | An overdue payment is shown in red with the day the workspace becomes read-only and the day it locks. |
| `08-billing-overdue-phone.jpg` | The same red message and the payment button fit the phone. |
| `08-billing-trial-ended-desktop.jpg` | After the trial the banner says that nothing can be saved; the box only adds that adding payment changes that; there is one button. |
| `08-billing-trial-ended-phone.jpg` | The banner, the short box and the button fit the phone. |
| `08-billing-locked-desktop.jpg` | A locked workspace shows only its billing page, with the reason and one payment button, and no menu. |
| `08-billing-locked-phone.jpg` | The same page fits the phone, with "Sign out" at the top. |
| `08-billing-plans-desktop.jpg` | Who pays can choose between plan cards with a price per seat; the plan without a price cannot be chosen. |
| `08-billing-plans-phone.jpg` | The cards stand below each other with the present plan outlined. |
| `08-billing-seats-phone.jpg` | Below the cards stand the number of seats and "See what changes". |
| `08-billing-plans-ar-xb-desktop.jpg` | The cards are mirrored; plan names and descriptions stay as staff wrote them. |
| `08-billing-plans-ar-xb-phone.jpg` | The mirrored cards fit the phone. |
| `08-billing-confirm-desktop.jpg` | Before anything changes, a dialog compares plan and seats now and after, what is due now and the next invoice. |
| `08-billing-confirm-phone.jpg` | The dialog fits the phone with "Confirm" above "Cancel". |
| `08-billing-error-desktop.jpg` | When billing cannot be read, the page keeps its title and links, and a red box with one "Try again". |

### 9 Signup with an offer (/signup, /signup/done)

| Picture | What it shows |
| --- | --- |
| `09-signup-form-desktop.jpg` | The offer code of the link is filled in and the button says "Continue"; the plan of the link is not named. |
| `09-signup-form-phone.jpg` | The whole form fits the phone. |
| `09-signup-terms-code-desktop.jpg` | The terms say 21 days free and what happens afterwards, and ask for the code sent by email. |
| `09-signup-terms-code-phone.jpg` | The terms, the code and all buttons fit the phone. |
| `09-signup-terms-code-ar-xb-desktop.jpg` | The terms are mirrored and no text is left untranslated. |
| `09-signup-terms-code-ar-xb-phone.jpg` | The mirrored terms fit the phone. |
| `09-signup-wrong-code-desktop.jpg` | A wrong code marks the field and says to check it or to ask for a new one. |
| `09-signup-wrong-code-phone.jpg` | The message stands under the marked field. |
| `09-signup-terms-card-desktop.jpg` | An offer with a card says 14 days free and that nothing is charged before the trial ends. |
| `09-signup-terms-card-phone.jpg` | The same terms fit the phone. |
| `09-signup-offer-gone-desktop.jpg` | An offer that cannot be used says so and lets the visitor go on without it or change the entries. |
| `09-signup-offer-gone-phone.jpg` | The same message and both choices fit the phone. |
| `09-signup-done-processing-desktop.jpg` | After paying, the page says that the payment is being processed. |
| `09-signup-done-trial-refused-desktop.jpg` | A trial that cannot be started says so and offers to go on by paying. |
| `09-signup-done-trial-refused-phone.jpg` | The same message fits the phone. |

### 10 Customer: module settings (/settings/modules)

| Picture | What it shows |
| --- | --- |
| `10-modules-list-desktop.jpg` | Four modules stand as cards with what they are about and how many settings can be changed. |
| `10-modules-list-phone.jpg` | The cards stand below each other. |
| `10-modules-list-ar-xb-desktop.jpg` | The cards are mirrored and translated. |
| `10-modules-list-ar-xb-phone.jpg` | The mirrored cards fit the phone. |
| `10-module-own-value-desktop.jpg` | Each setting says where its value comes from; an own value also shows the value without it. |
| `10-module-own-value-phone.jpg` | The first setting is in view, and the bottom bar is there because this very setting was changed to it. |
| `10-module-own-value-ar-xb-desktop.jpg` | The settings are mirrored, with their labels at the right. |
| `10-module-own-value-ar-xb-phone.jpg` | The mirrored settings fit the phone. |
| `10-module-conflict-desktop.jpg` | When someone else saved meanwhile, both values are shown and one chooses "Use mine" or "Use theirs". |
| `10-module-conflict-phone.jpg` | Both values and both buttons fit the phone above the bottom bar. |
| `10-module-knowledge-desktop.jpg` | The customer reads "What the AI may be sent", what each choice means and the chosen one in words. |
| `10-module-knowledge-phone.jpg` | The same texts fit the card on the phone. |
| `10-module-read-only-desktop.jpg` | In a read-only workspace the banner alone says that nothing can be saved, and the settings are greyed. |
| `10-modules-empty-phone.jpg` | Without module settings one sentence says so. |
| `10-modules-error-desktop.jpg` | When the list cannot be read, the page keeps its title and offers "Try again". |
| `10-modules-not-in-the-plan-desktop.jpg` | A workspace without this feature gets "Page not found" with the way back to Settings. |
| `10-modules-not-in-the-plan-phone.jpg` | The same page fits the phone. |

## Deviations:

- The order for this step replaces the brief in two points: `pnpm test:pictures` is used, and nothing was written into `docs/DECISIONS.md`. The lines for it:
  - `- TUI08S16c: the committed pictures have device scale factor 1 and JPEG quality 70, so that all of them stay under 6 MB; the shared helper still writes its PNG to .tmp.`
  - `- TUI08S16c: usage, billing, module and signup states that need a subscription are answered in the browser, as the browser tests of the track do; the staff pages use real rows of the test database.`
- Some states have one width only, where the other adds nothing.
- `e2e/plan-pages.ts` was read but is not imported: the script makes its own rows and answers.

## Skipped:

- The real payment page of Stripe: no account in the tests, and it is not a page of ours. No `docs/HUMAN_TODO.md` entry, since the brief names none.
- Loading states other than that of usage, and the Usage tab of a customer in the staff app: not taken.
- The answers for usage and billing show how the pages look, not that a real subscription leads to them.

Existing code: the picture helper (`e2e/pictures/pictures.ts`) and the sign-in and call helpers of the browser tests were reused, and the browser tests of the track showed how to reach each state; nothing generic was written, so nothing was searched and no dependency was added.
