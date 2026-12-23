# TUI08 · Plans, trials, billing, limits and module settings: the staff's pages and the customer's

Part 59 (missing screens). Branch `claude/final-build-tui08`, planned on commit 2a851b81 on 23 December 2026. Requirement numbers: **QU08.n**.
Words: **staff** work in the admin app (`apps/admin`); a **customer** works in the client app (`apps/client`) of a workspace; the **billing user** is
the one member responsible for the payment (`billing.status.billingUser`).

Order of the sources: `docs/REQUIREMENTS.md` (sections 17 and 23), the mock-ups of `autobuild/designs/vanyre` (boards 13, 21 v2, 25, 26, 27, 28, on the phone 19),
`docs/design/part-59-screens-first-cut.md` (TUI08), the rows T06BS05, T06BS10, T06CS07, T06CS09 and TSETS07 (two) of `autobuild/UI_DEFERRED.md`, `docs/design/part-06.md`.
Facts read from the code, with file and line: `autobuild/specs/TUI08/facts/{staff,customer,checks,design,baseline}.md`. A builder reads the fact note of its side, not the code base.

## 1. What stands in main and is extended

Nothing here is built a second time.

| Area | Stands | This track adds |
| --- | --- | --- |
| Staff plans | `/plans`, `/plans/$planKey`: list, one switch per feature (`plans.list`, `get`, `setFeature`) | create a plan, its content, its limits, a warning for limits on the list |
| Staff customer page | tabs plan (plan, features, limits) and billing (dates through `overrides.setGrace`, without a reason), usage per day | the new billing fields, the stage form with reason (`setStage`), extending a trial, the named preset, the tab in the address |
| Staff procedures | `plans.*`, `billingPolicies.*`, `trials.*`, `overrides.*`, `limits.report`, `usage.daily`, `staff.settingPresets.*`, all tested | pages; small additions of section 5 |
| Customer billing | `/billing`: state, seats, "Open the payment page"; alert, read-only banner, locked workspace | plan choice, seats, preview, confirm, trial, "Add payment" |
| Customer procedures | `billing.status/portal/checkout/plans/preview/change`, `limits.status`, `signup.start/verify/status`, `settings.module.get/set/reset`, all tested | pages; small additions of section 5 |
| Signup | `/signup` (sign-in code, workspace, payment), `/signup/done` | an offer in the link, its terms, the six-digit code of a trial without a card, a trial that was refused |
| Module settings | one hand-made page, `/settings/navigation` (module `shell`) | one form for every module |
| Parts | `packages/ui`, `formatMoney`/`formatDate` of `@erp/blocks`, `pageChunk`, the confirm-with-reason dialog of `/credits` | `Meter`, the setting field form, page parts of each app |

**Track TOF3** (offers and trials worked by staff: missing procedures and plain pages) has **no branch** (origin checked on 23 December 2026, nor have TOF1 and TOF2). This track
builds TOF3's pages: the list, create, change and end of an offer, extending a trial with a reason, the trial in the customer's billing tab. **Left to TOF3**: any procedure
these pages do not need (for example a list of all running trials, or figures per offer) and its page. **Left to TOF1**: the server side of signup. **Left to TOF2**: prices kept as
data and several prices per plan; until then a price lives in Stripe under the plan's key and staff pages show no price.

## 2. Requirements

### Staff

**QU08.1 Plans: create a plan, change its content and limits.** Routes `/plans` (list) and `/plans/$planKey`. Seen with `tenants.read`; changed with `plans.write`.
- Calls `plans.list`, `plans.get`, `plans.save`, `plans.setFeature`, `plans.setLimit`, `billingPolicies.list` (choice of the policy).
- List: name, key, status, public or not, features, workspaces; main button "New plan" opens the form drawer (board 25). A new plan starts not public, active, seats from 1, no upper bound.
- Plan page: content (name, description per language of the app, public, order, least and most seats, billing policy, status) in the same drawer; features as today; limits as a table (limit, value, remove) with one row to add: known keys
  come from `QUOTA_KEYS`, the rate keys and `CONFIG_LIMIT_KEYS` with a readable name, any other key can be typed. `datasources.calls_month` and `imports.schedules` are named like the others. The key of a plan is typed once and never changes.
- Making a plan public or retiring it asks once more and says how many workspaces are on it. A plan in use cannot be retired: the server's `plan_in_use` is said in words. The page says that prices are kept in Stripe under the plan's key.
- An edit sends the version the form was opened with (M5): someone else's change in between is said, the newest values are shown, nothing is overwritten; a new plan with a key that exists is refused.

**QU08.2 Billing policies.** Route `/billing-policies`. Seen with `tenants.read`, changed with `plans.write`. Calls `billingPolicies.list`, `billingPolicies.save` (`expectedUpdatedAt`).
- Table: name, days until read-only, days until shut, days read-only after a trial, reminders, plans that follow it. Create and change in the drawer; reminder days are typed as a list of whole numbers and shown sorted; "features that stay on while read-only" is all, or a chosen list.
- `default` keeps its key. There is no delete, and the page does not offer one. `policy_exists` and `stale` are said in words.

**QU08.3 Trial offers.** Route `/trials`. Seen with `tenants.read`, changed with `plans.write`. Calls `trials.offers.list`, `save`, `end`, `plans.list`.
- Table: for whom (code, plan, one address), plan, days, card needed or not, used of allowed, valid until, status; filters scope, status and plan as pills (board 13), kept in the address.
- Create and change in the drawer. The scope is chosen once; code only for a campaign, address only for one person. Days 1 to 90, features off, limits during the trial, most uses, valid until. The form always sends every field, because an omitted "most uses" or "valid until" is cleared by the server.
- For a campaign the row offers "Copy the signup link": `https://app.<domain>/signup?offer=<code>`.
- "End the offer" asks once more. `plan_offer_exists`, `code_taken`, `plan_retired` and a stale version (M5) are said in words.

**QU08.4 Extending a trial with a reason.** On the customer's billing tab, seen with `tenants.read`, done with `billing.override`. Calls `trials.extend`. Shown only for a trial without a card, running or just ended
(`trialEndsAt` set, `pastDueSince` null, `billingState` `trialing` or `restricted`); whether it may be extended is the server's answer (`no_trial` is said in words). A date in the future and a reason of 1 to 500 characters; the dialog shows the old and the new end.

**QU08.5 The customer's plan and billing view.** Tabs `plan` and `billing` of `/tenants/$tenantId`; the tab is in the address (`?tab=billing`). Calls `overrides.get/setPlan/setFeature/setLimit/setStage`, `billingPolicies.list`.
- New facts: state in words for each `billingState`, end of the trial, policy in force and whether it is the plan's or this customer's own, last override with reason, who and when. "Who" is a staff id: the name comes from `staffUsers.list` when the reader holds `staff.manage`, else the id is not shown and the line says "a staff member".
- The stage form replaces the separate date and day fields: policy (or "as the plan"), days until read-only, days until shut, fixed dates, reason. It calls `overrides.setStage`; a date without a reason cannot be sent. "Extend by N days" stays as a quick choice that fills the date. What `overrides.setGrace` did on this page is done by `setStage`; the procedure stays.
- Changing the plan asks once more and names both plans.
- The limits table always lists `datasources.calls_month` and `imports.schedules` too, with names from the catalog and values from the plan, the override and the default like the other limits. `apps/admin/src/views/tenants/plan.tsx` is this track's file: TUI06 dropped its own change of it (board orders 101, 102, 104).

**QU08.6 How often a limit would have acted, and use beyond it.** Route `/limits`. Seen with `usage.read`. Calls `limits.report`.
- Days 1, 7 or 30 (in the address). Table: workspace, plan, limit in words, how often, last day; the workspace's name links to `/tenants/$tenantId?tab=plan`. The page says that 500 rows are shown at most, when 500 came.
- Use beyond a limit is in the customer's usage tab: the `over.*` columns of `usage.daily` get readable names, in a table of their own under the usage table, with a sum per limit for the range.

**QU08.7 Presets of module settings.** Route `/setting-presets` (`?preset=` in the address). Seen with `tenants.read`, changed with `plans.write`. Calls `staff.settingPresets.list/set/remove`, `staff.settingPresets.modules` (M3), `plans.list`.
- Choice of the preset: one per plan (named by the plan) and the named ones; "New named preset" takes a name. Per module every setting that a preset may hold: the module's default, the preset's value, "Set" and "Remove", drawn with the shared field form (QU08.13).
- On the customer's plan tab: "Preset" shows the one in force (its plan's, or a named one, M4) and gives or takes back a named one through `staff.settingPresets.assign`.
- A preset of a plan touches every workspace on it: saving says how many.

### Customer

**QU08.8 Usage, used against limit.** Route `/settings/usage`, for holders of `manageMembers`. Calls `limits.status`, `billing.status` (seats).
- Board 26: a card per amount with used, allowed and a meter (`role="meter"` with a text value); no allowance: "no limit". Speed limits (`rate.*`, `db.concurrent`) in a second, smaller table. `observe`: "These limits are counted and do not stop you yet."; `enforce`: "What goes beyond is refused until ..." per period.
- Storage in readable units; not measured is said, never shown as 0. Amounts of money are shown only for use beyond the plan, and only when the server sends them: `limits.status` sends none today, so none is shown (T06D's row stays open).
- Every key that the server can send has a name in the catalog (test over `QUOTA_KEYS` and the rate keys); an unknown one falls back to "Other limit".

**QU08.9 Billing: choose a plan, seats, preview, confirm.** Route `/billing`. Every member sees the plan's name (M2), seats and state as today. The rest is the billing user's; plan and seats only with `billing.self_service`.
- Calls `billing.status/portal/checkout/plans/preview/change`. The case is decided by what the server answered, never worked out from a role:

| Billing user | `billing.self_service` | `plans.current.seats` | The page offers |
| --- | --- | --- | --- |
| no | any | not asked | as today; when overdue whom to ask |
| yes | off | not asked | payment page (portal); in a trial "Add payment" (QU08.10); "To change the plan or stop, write to us" |
| yes | on | a number | plan cards, seats, "See what changes", confirm |
| yes | on | null (nothing is being paid) | plan cards, seats, "Continue to payment" (`checkout`) |

- A plan card (radio card, board 28): name, description in the user's language, price per seat and month or year from `plans.price`, seat range. A plan without a price cannot be chosen and says so. The plan of the workspace that is not in the public list is shown first, by its key, as "your plan", and cannot be chosen anew.
- "See what changes" calls `billing.preview` and opens the confirm step with what the server computed: due now, next amount and its date. **The screen computes no amount**: it only formats `amount` and `currency` (upper-cased first, because the server sends lower case). Confirm sends the `prorationDate` of that preview. Changing plan or seats throws the preview away.
- `prorationDate` too old: a new preview is fetched and the user confirms again. `SEAT_LIMIT` names the seats in use. `has_subscription`, `no_subscription`, `plan_not_available`, `no_price`, `seats_out_of_range` are said in words.
- After a change: "The change reaches your workspace within a minute"; the page keeps polling as today. `?checkout=done` says "Payment received" while the state follows.
- Stopping is done on the payment page (portal); there is no stop procedure and none is added.
- A locked workspace still opens this page, with its locked layout, and nothing on it needs `me` features of a closed workspace.

**QU08.10 A trial: days left and "Add payment".** Holders of `manageMembers` and the billing user see on `/billing` how many days are left and the last day (from `trialEndsAt`; whole days, at least 0; "ends today"). After the end: what still works and what does not. The billing user gets "Add payment": `billing.checkout` with the workspace's plan and seats
(at least the seats in use); with `billing.self_service` the plan can be chosen too. `has_subscription`: "Payment details are already there" and the payment page.

**QU08.11 Signup with an offer.** Routes `/signup?offer=&plan=&seats=` and `/signup/done`. Calls `signup.start/verify/status`; only the screen changes.
- An offer code in the link is kept through sign-in and shown in the workspace step in a field that can be changed or emptied.
- After `start`: no offer asked for and no trial: to payment, as today. A trial with a card: the terms ("<days> days free. The payment page shows the price and takes your card; nothing is charged before the trial ends.") and "Continue to payment". A trial without a card: the terms and the field for the six-digit code; right: `/signup/done`; wrong: said, the field is emptied;
  "Send a new code" starts again with the same entries. An offer asked for and no trial: "This offer cannot be used any more. You can go on without it.", and only a click goes to payment.
- `email/too_many_codes`, `planKey/*` and `signup/self_signup_off` are said in words.
- `/signup/done`: a trial that was refused after the right code (`status` gives `checkoutUrl`) says so and offers the payment page instead of waiting for ever.
- The price before the payment page is not shown: no procedure gives one on `app.<domain>`, and the payment page shows it. No sign-up or sign-in code of the server changes, so no line in `autobuild/FABLE_OWED.md`.

**QU08.12 Module settings: one form for every module, showing where each value comes from.** Routes `/settings/modules` (list) and `/settings/modules/$module`, feature `settings.module`, grant `customize`. Calls `settings.module.list` (M1), `get`, `set`, `reset`.
- Per setting: name, help, the field drawn from its declaration (QU08.13), and where the value comes from: "Built in", "From your plan" or "Your own", with the inherited value under an own one. Save per setting with the version it was read with; "Use the inherited value" resets. A setting that a workspace may not change is shown read-only with "Set by us".
- Someone else's change (`CONFLICT` `version`): the newest value is shown, the typed one is kept beside it until the user chooses. A stored value that no longer fits (`issues`) is named, with the value that applies instead.
- The module `shell` appears here too; its own page `/settings/navigation` stays and is linked.
- **Feature off for the workspace**: the pages show the lock instead of "not found" to holders of `customize`: what module settings do, and what adding them costs. The cost comes from `billing.plans` when the billing user has `billing.self_service` (the public plans that contain `settings.module`, with their price); otherwise whom to ask. `me.get` says which features are on; the screen decides no right. The lock in the menu and the page for any locked module are the shell's (TUI01, procedure `shell.module`).

### Shared

**QU08.13 The field form.** One component draws every kind of `FieldDescription` (boolean, text with its formats, number with limits, step and unit, choice one or several, list, object, nullable, money, duration, time), used by the staff presets and by the customer's form. It lives in `packages/ui`, gets every text by props, knows no server and no registry, and reports problems by path. Money is typed in major units and handed over in minor units with its currency.

**QU08.14 The procedures of section 5**, each with permission, feature key and isolation test, built before their screens.

**QU08.15 States.** Every page has: loading (named, `role="status"`), empty (what it is for, and the main action when the reader may do it), error with "Try again", no permission (staff: the pattern of `/credits`; customer: not found, or the lock of QU08.12), and read-only (the fields are shown disabled with the reason: staff without `plans.write` or `billing.override`; a workspace in the read-only stage, whose settings cannot be saved while billing still works).

**QU08.16 Phone, keyboard, screen reader.** At 390 px: no sideways scrolling of the page, tables become row cards or scroll in their own box, controls at least 44 px high, drawers full width. Every action works from the keyboard; a drawer or dialog takes and returns the focus; a result is said through `role="status"`, a refusal through `role="alert"` tied to its field. No serious or critical finding of the accessibility scan, desktop and phone, English and `ar-XB`.

**QU08.17 Texts, tokens, one place.** All text from the catalog, each screen under its own object (section 7), dates and numbers in the user's language, logical directions, colours from tokens. The entries and the main button of the pages are in one file per app (section 6), so moving to the shell's registry is a one-line change per entry.

**QU08.18 Borders.** Staff code stays in the four staff packages and no client file imports it. No screen works out a right: it shows what `staff.me`, `me.get` and the answers say, and the server refuses. No screen computes an amount. No card field, no secret in the client, no live payment call in a test. No CRM word. No new feature key, no migration, no frozen contract touched.

**QU08.19 Budgets.** Browser time and first load, section 8. **QU08.20 Pictures** of every screen in its main states, desktop and phone. **QU08.21 Documents** follow the code.

## 3. Screens in short

| # | Screen | Route | Who | Component tests | Browser |
| --- | --- | --- | --- | --- | --- |
| 1 | Plans | admin `/plans`, `/plans/$planKey` | `tenants.read`, `plans.write` | `apps/admin/test/plans.test.tsx` | `e2e/admin/plans-billing.spec.ts` |
| 2 | Billing policies | admin `/billing-policies` | same | `apps/admin/test/billing-policies.test.tsx` | same file |
| 3 | Trial offers | admin `/trials` | same | `apps/admin/test/trials.test.tsx` | same file |
| 4 | Customer's plan and billing | admin `/tenants/$tenantId?tab=` | `tenants.read`, `billing.override`, `plans.write` | `apps/admin/test/tenant-billing.test.tsx` | same file, and `overrides.spec.ts` as it is |
| 5 | Limits report | admin `/limits` | `usage.read` | `apps/admin/test/limits.test.tsx` | same file |
| 6 | Setting presets | admin `/setting-presets` | `tenants.read`, `plans.write` | `apps/admin/test/setting-presets.test.tsx` | same file |
| 7 | Usage | `/settings/usage` | `manageMembers` | `apps/client/test/usage-page.test.tsx` | `e2e/plan-and-settings.spec.ts` |
| 8 | Billing, trial | `/billing` | every member, billing user | `apps/client/test/billing-page.test.tsx`, `billing-change.test.tsx` | same file, `nonpayment.spec.ts` as it is |
| 9 | Signup with an offer | `app.<domain>/signup`, `/signup/done` | signed-in visitor | `apps/client/test/signup-offer.test.tsx` | `e2e/signup.spec.ts` (one test more) |
| 10 | Module settings | `/settings/modules`, `/settings/modules/$module` | `customize` | `apps/client/test/module-settings.test.tsx` | `e2e/plan-and-settings.spec.ts` |

The states of QU08.15 and every refusal are proven in the component tests; the browser tests prove one real path per screen and the scans.

## 4. What the screens look like

Boards: lists 13, drawer form 25, figures and meters 26, settings and radio cards 28 and 21 v2, staff pages 27 with the table of 13, phone 19. Colours, sizes and class names: `facts/design.md` sections 0 to 11. Where no board fits (plan cards with a price, preview, the limits report, module settings) existing parts are used and the closing report shows the picture to the owner.
Admin entries (one each): Plans (stands), Billing policies, Trials, Limits, Setting presets.

## 5. Missing procedures

Proven against both contracts and their handlers. All are additive. **No frozen contract test or contract document is touched, no migration, no new feature key.**

| # | Missing | Proof | Smallest addition | Permission, feature | Isolation test | Independent review |
| --- | --- | --- | --- | --- | --- | --- |
| M1 | The list of modules with settings, for the customer | `settings.module` has only `get`, `set`, `reset`, each with a named module; `moduleSettingsRegistry().modules()` is exposed nowhere and the client may not import the server | `settings.module.list`: `{ modules: [{ module, settings, editable }] }` (two counts), from the registry, no tenant row read | grant `customize`, feature `settings.module`, effect `read` | `packages/server/test/isolation-inputs/settings.ts`, `packages/server/test/isolation/settings-module.test.ts`, effect matrix | yes: a new tenant procedure (step review by opus, who did not see the work) |
| M2 | The plan's name for the customer | `packages/server/src/procedures/billing.ts`: `plan: { key: runtime.planKey, name: runtime.planKey }`, with the comment that the client role cannot read the names | the handler fills `name` from `platform_api.plans_public()`, kept 5 minutes per process in a file of its own (the page polls every 5 s); a plan that is not public keeps its key | unchanged (`core`) | the existing input of `billing.status`; platform data only | no: no right changes |
| M3 | The declarations of settings, for staff | `staff.settingPresets` has `list`, `set`, `remove`, `assign`; the only answer with a field description is the customer's `settings.module.get` | `staff.settingPresets.modules`: per module its settings with `key, labelKey, helpKey, field, default, scopes` | `tenants.read`, `admin.core` | `packages/server-admin/test/coverage.test.ts` and the staff role matrix walk the contract; no tenant data | with the step's review |
| M4 | The named preset of a workspace, for staff | `platform.tenant_overrides.setting_preset` is written by `assign` and read by no staff procedure | optional field `settingPreset: string or null` in the answer of `overrides.get` | unchanged (`tenants.read`) | `packages/server-admin/test/overrides` | with the step's review |
| M5 | A check against overwriting on `plans.save` and `trials.offers.save` | `plansSave` is `insert ... on conflict (key) do update`, so a "new" plan with an existing key overwrites the live one; `trialsOffersSave` updates without a version; neither table has `updated_at` | field `version` in `Plan` and `TrialOffer` (a hash of the columns the form edits, so uses and feature switches do not make a form stale) and optional `expectedVersion` (plan: also `'new'`); `CONFLICT` `plan_exists` or `stale`, compared under the row's lock | unchanged (`plans.write`) | `packages/server-admin/test/{plans,trials}` with two writers at once | with the step's review |

**Checked and not missing:** an offer's terms before `signup.start` (the screen shows them after `start` and before anything is paid or confirmed); a new code (`start` again; a subdomain is refused only once a signup is paid or provisioned); what a locked module does and costs (built by TUI01 as `shell.module`; here `billing.plans`, else whom to ask);
whether a trial has no card (the shape of `overrides.get` and the server's `no_trial`); the limit's value in `limits.report` (the link leads to it); a stop procedure (the payment page); the price of a plan for staff (TOF2).

## 6. For the shell (track TUI01)

The shared shell, the navigation and the tokens are TUI01's; this track never touches `apps/client/src/views/shell.tsx`, `packages/ui/src/layout` or `styles.css`. Until TUI01 is in main:
- `apps/client/src/views/plan-pages/entries.ts` holds this track's three entries in the shape of `registerShellEntries` (key, place, labelKey, opens, feature, right, order); `plan-pages/parts.tsx` holds the page head with the one main button and the row of links between the three pages. Links in: one on `/settings/members` beside the seats, one on `/settings/navigation`.
- **Once TUI01's part A is in main**, a module registers its Settings entries with `registerShellEntries` in its own procedures file and adds its page as one file under `apps/client/src/screens/`, not in `router.tsx`; until then today's shell, with the entry in one place. For this track: billing in `packages/server/src/procedures/billing.ts` (`place: 'user'`, right `'billingUser'`, feature `core`), usage in `limits.ts` (`place: 'settings'`, `manageMembers`, `core`, page `settings.usage.tsx`), module settings in `settings.ts` (`place: 'settings'`, `customize`, `settings.module`, sold apart, page `settings.modules.tsx` and its page per module).
- TUI08S16 makes the move when part A is in the tree: entries, page files, and this track's routes out of `router.tsx`. `/billing` keeps opening for a locked workspace; its route stays where it is if `screens/` cannot carry that, and the report says so. If part A is not there, the report names the three lines and the coordinator gives them to TUI01's closing or to whoever merges second.
- The admin app's own menu (`apps/admin/src/views/shell.tsx`) gets one entry per new page; `apps/admin/src/views/page-parts.tsx` holds the page head with the main button, the states and the form drawer of all staff pages of this track.

## 7. Catalog

Each step writes only under its own object in `packages/i18n/locales/en.json` and generates `ar-XB.json` with `pnpm i18n:test-language`. No new namespace.

| Step | Object |
| --- | --- |
| S04 | `admin.pageParts`, `admin.policiesPage` · S05 `admin.plansPage` · S06 `admin.trialsPage` · S07 `admin.planTab`, `admin.billingTab` · S08 `admin.limitsPage`, `admin.usage.over` · S09 `admin.presetsPage` |
| S11 | `limits.usage`, `limits.names`, `billing.links` · S12 `billing.page`, `billing.trial` · S13 `billing.change` · S14 `billing.signup` · S15 `shell.moduleSettings` |

## 8. Budgets and how they are kept

**Browser time.** `pnpm test:e2e` last took 2,103.1 s of 2,400 s (190 tests, one worker); the caps of all suites leave 5 s, so no limit can be raised and no suite added. This track adds **at most 120 s** to `test:e2e` and nothing to `test:a11y` alone (its scans stand in the flow tests, as `e2e/admin/plans.spec.ts` does).

| Screen | Budget | What runs in the browser |
| --- | --- | --- |
| Staff sign-in, once | 6 s | one test, one sign-in for all six staff screens |
| 1 Plans | 10 s | change the content of a plan the test made not public, scans |
| 2 Policies | 9 s | create a policy, scans |
| 3 Offers | 9 s | create an offer and end it, scans |
| 4 Customer's billing | 12 s | extend a trial with a reason, scans of both tabs |
| 5 Limits report | 7 s | the table with one row, link to the plan tab, scans |
| 6 Presets | 9 s | set and remove one value, scans |
| 7 Usage | 8 s | the page with real figures, scans |
| 8 Billing | 22 s | preview and confirm a change of seats on the stand-in, scans of the page and the confirm step |
| 9 Signup | 16 s | an offer without a card: terms, code, workspace; scans |
| 10 Module settings | 12 s | change one setting, see its source, reset, scans |

One scan is four readings (desktop and phone, English and `ar-XB`) of the page as it stands, without a reload: the helper `scanEverywhere` in `e2e/plan-pages.ts` changes the window's size between two `scanBoth`. Conflicts, refusals, empty and error states are never provoked in the browser.
How room is found, by measurement and in this order: (1) TUI08S10 and TUI08S16 write the time of each new test, as Playwright's list reporter prints it, into their report; (2) over budget: fewer page loads and sign-ins, `rpc` answers through `page.route` in place of the 30 s wait for a changed plan; (3) scans that the new tests repeat are taken out of the older test only when the same page in the same states is still scanned (the page `/billing` in `e2e/a11y/client.spec.ts`), with both times in the report. No test is
loosened, skipped or shortened in what it proves.
The other screen tracks plan 450 s more together (TUI01 60, TUI06 120, TUI09 150, TUI17 120) in the same 297 s: this is over the limit whatever this track does and is the chain's to settle (reported).

**First load.** The client's first load is 319.73 of 350 kB. `/billing`, `/signup` and `/signup/done` become chunks of their own like the new pages, so this track must end **at or under 320 kB**. `packages/ui` exports the field form through its own path `@erp/ui/setting-field`, never through the index.

**Verify.** On a loaded container a full `pnpm verify` takes up to 50 minutes (baseline 3,119 s, exit 1 with 4 failures on time only: `facts/baseline.md`). It runs once per step, detached, after the step's own tests pass.
Two files are red now and then without this track's code, even alone (2 of 3 each): `packages/server/test/inbox/send/window.test.ts` (a time limit of 5 s) and `packages/ads-wire-tiktok/test/harden/files.test.ts` (a duration assertion, "less than a second", not a time limit). A build step's report that meets them says exactly that and points to `facts/baseline.md`; the reviewer confirms it from the log. The acceptance and the closing need a true exit 0.

## 9. KPIs

| Id | Target | Measured by |
| --- | --- | --- |
| K1 Isolation | 0 leaks, `settings.module.list` covered | `pnpm kpi:k1 --gate` (S17) |
| K2 Permission matrix | 100 % | `pnpm kpi:k2 --gate` (S17) |
| K6 First load, navigation | first load at most 320 kB (limit 350), p95 at most 150 ms | `pnpm kpi:k6 --gate`, `pnpm bundle:report` (S17) |
| KU1 Browser time added | at most 120 s, and `test:e2e` under 2,400 s | list reporter times of the new tests; `pnpm accept:run --only test:e2e --strict` (S17) |
| KU2 Accessibility | 0 serious or critical findings on 10 screens, 2 widths, 2 languages | the new tests and `test:a11y` (S17) |
| KU3 Amounts | every amount on a customer page is one the server sent (100 % of generated answers) | `apps/client/test/billing-change.test.tsx` (S13) |
| KU4 States | 5 states for each of 10 screens, or the reason why one cannot occur | the state table in the report of S17 from the test names |

## 10. Side by side

Staff steps and customer steps own disjoint files. Pairs that can be built at the same time in separate worktrees, once their `depends_on` are done:
S01 with S02 · S03 with S01 or S02 · S04 with S11 · S05 with S06 · S05 or S06 with S11 or S12 · S07 with S13 · S08 with S09 · S08 or S09 with S15 · S13 with S15 · S14 with every staff step, S12 and S13 (it depends on no other step).
Not together: S12 and S13 (same page), S07 with S05, S08 or S09 (each needs the one before), S10, S16 or S17 with any other browser run or build of `apps/client`.
Shared files, joined by hand at the merge: `en.json` and the generated `ar-XB.json` (own objects; run `pnpm i18n:test-language` again after a merge), `docs/DECISIONS.md` (lines at the end), the route lists of the two `router.tsx` and the admin menu (one block per step).
Shared machine: every worktree uses the same databases `erp_test*` and `erp_e2e` and the same ports. So: tests of `packages/server*` , `packages/db`, `pnpm verify`, `kpi:*` run one at a time over all worktrees (`flock /tmp/erp-test.lock <command>`); browser runs one at a time (`flock /tmp/erp-e2e.lock <command>`). Tests of `apps/*` and `packages/ui`, typecheck and lint need no database and run beside anything.

## 11. Defaults taken (each also one line in `docs/DECISIONS.md`)

1. A module that is not in the plan is shown with a lock, what it does and what it costs (REQUIREMENTS section 23 over the first cut's "hidden").
2. A customer changes plan and seats alone only where staff switched on `billing.self_service`; stopping is done on the payment page.
3. Amounts of money on the usage page only for use beyond the plan, and only once the server sends them.
4. The staff pages for offers and trials of TOF3 are built here; prices stay with TOF2.
5. The terms of an offer are shown after the workspace step, before anything is paid or confirmed; no sign-up code changes.
6. A plan that is not public shows its key to the customer, because a private plan's name may say more than the customer should read.
7. Pages are plain routes and no blocks; `packages/blocks-staff` stays empty until TUI22 turns staff pages into blocks.
8. Dates with a reason go through `overrides.setStage`; `setGrace` stays for other callers and leaves the screen.
9. Entries stay in one file of this track until TUI01's registry is in main.
10. Staff see no price on a plan; the page says where it is kept.

## 12. Out of scope

The menu, its locks and `/module/<key>` (TUI01) · the import dialog (T06CS08) · `billedBeyond` and metered amounts (T06D) · prices as data (TOF2) · staff lists of running trials and figures per offer (TOF3) · server side of signup (TOF1) · moving other settings onto the registry · turning pages into blocks (TUI22) · new languages · a live payment.

## 13. Steps

S01 customer procedures · S02 staff procedures · S03 shared parts · S04 staff parts and policies · S05 plans · S06 offers · S07 customer's plan and billing view · S08 limits · S09 presets · S10 staff pages in the browser · S11 usage page and customer parts · S12 billing page and trial · S13 plan change · S14 signup · S15 module settings · S16 customer pages in the browser · S17 acceptance and pictures · S18 documents.
