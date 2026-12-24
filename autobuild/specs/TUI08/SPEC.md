# TUI08 · Plans, trials, billing, limits and module settings: the staff's pages and the customer's

Part 59 (missing screens). Branch `claude/final-build-tui08`, planned on commit 2a851b81 on 23 December 2026, reviewed by three critics and corrected the same day (`autobuild/PLAN_REVIEW.md`). Requirement numbers: **QU08.n**.
Words: **staff** work in the admin app (`apps/admin`); a **customer** works in the client app (`apps/client`) of a workspace; the **billing user** is
the one member responsible for the payment (`billing.status.billingUser`).

Order of the sources: `docs/REQUIREMENTS.md` (sections 17 and 23), the mock-ups of `autobuild/designs/vanyre` (boards 13, 21 v2, 25, 26, 27, 28, on the phone 19),
`docs/design/part-59-screens-first-cut.md` (TUI08), the rows T06BS05, T06BS10, T06CS07, T06CS09, TSETS07 (two) and T09FS11 (the staff plan tab with `datasources.calls_month` and `imports.schedules`) of `autobuild/UI_DEFERRED.md`, `docs/design/part-06.md`.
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
data and several prices per plan; until then a price lives in Stripe under the plan's key and staff pages show no price. **Also left to TOF2: versions of a plan and kept prices.** A plan is one row that all its workspaces read, so
a change reaches every customer on it at once (REQUIREMENTS section 17 wants them to keep what they signed up for), and a change of seats moves an old price to today's (`docs/design/part-43.md`, section 15). This track cannot repair that; the staff page asks first and says how many workspaces it touches (QU08.1), and the customer sees the new amount before confirming.

## 2. Requirements

### Staff

**QU08.1 Plans: create a plan, change its content and limits.** Routes `/plans` (list) and `/plans/$planKey`. Seen with `tenants.read`; changed with `plans.write`.
- Calls `plans.list`, `plans.get`, `plans.save`, `plans.setFeature`, `plans.setLimit`, `billingPolicies.list` (choice of the policy).
- List: name, key, status, public or not, features, workspaces; main button "New plan" opens the form drawer (board 25). A new plan starts not public, active, seats from 1, no upper bound.
- Plan page: content (name, description per language of the app, public, order, least and most seats, billing policy, status) in the same drawer; features as today; limits as a table (limit, value, remove) with one row to add: known keys
  come from `QUOTA_KEYS`, the rate keys and `CONFIG_LIMIT_KEYS` with a readable name, any other key can be typed. `datasources.calls_month`, `imports.schedules` and `roles.perUser` ("Roles per user") are named like the others.
  **Limits and features come from the plan's data, not only from the built-in lists** (board order 119): a limit or feature key the page has no name for shows the key itself. Such a feature has no switch, because the server refuses a key it does not know. The key of a plan is typed once and never changes.
- **A live plan asks first.** While workspaces are on it, every change of a feature, a limit, seats, policy, visibility or status asks once more, says how many workspaces get the change at once, and suggests a new plan instead. Publishing and retiring always ask. A plan in use cannot be retired: the server's `plan_in_use` is said in words. The page says that prices are kept in Stripe under the plan's key.
- An edit sends the version the form was opened with (M5): someone else's change in between is said, the newest values are shown, nothing is overwritten; a new plan with a key that exists is refused.

**QU08.2 Billing policies.** Route `/billing-policies`. Seen with `tenants.read`, changed with `plans.write`. Calls `billingPolicies.list`, `billingPolicies.save` (`expectedUpdatedAt`).
- Table: name, days until read-only, days until shut, days read-only after a trial, reminders, plans that follow it. Create and change in the drawer; reminder days are typed as a list of whole numbers and shown sorted; "features that stay on while read-only" is all, or a chosen list.
- `default` keeps its key. There is no delete, and the page does not offer one. `policy_exists` and `stale` are said in words.

**QU08.3 Trial offers.** Route `/trials`. Seen with `tenants.read`, changed with `plans.write`. Calls `trials.offers.list`, `save`, `end`, `plans.list`.
- Table: for whom (code, plan, one address), plan, days, card needed or not, used of allowed, valid until, status; filters scope, status and plan as pills (board 13), kept in the address.
- Create and change in the drawer. The scope is chosen once; code only for a campaign, address only for one person. Days 1 to 90, features off, limits during the trial, most uses, valid until. The form always sends every field, because an omitted "most uses" or "valid until" is cleared by the server.
- For a campaign the row offers "Copy the signup link": `https://app.<domain>/signup?offer=<code>&plan=<plan key>`. The plan is needed: the server finds an offer only together with its plan (`trial_offer_resolve`, 0642_billing_offers.sql).
- "End the offer" asks once more. `plan_offer_exists`, `code_taken`, `plan_retired` and a stale version (M5) are said in words.

**QU08.4 Extending a trial with a reason.** On the customer's billing tab, seen with `tenants.read`, done with `billing.override`. Calls `trials.extend`. Shown only for a trial without a card, running or just ended:
`trialEndsAt` set, `pastDueSince` null, and `billingState` `trialing` with `restrictedAt` not null, or `restricted`. A trial with a card has the same shape but `restrictedAt` null: no "Extend", the line says when the card is charged. Whether it may be extended is the server's answer (`no_trial` is said in words). A date in the future and a reason of 1 to 500 characters; the dialog shows the old and the new end.

**QU08.5 The customer's plan and billing view.** Tabs `plan` and `billing` of `/tenants/$tenantId`; the tab is in the address (`?tab=billing`). Calls `overrides.get/setPlan/setFeature/setLimit/setStage`, `billingPolicies.list`.
- New facts: state in words for each `billingState`, end of the trial, policy in force and whether it is the plan's or this customer's own, last override with reason, who and when. "Who" is a staff id: the name comes from `staffUsers.list` when the reader holds `staff.manage`, else the id is not shown and the line says "a staff member".
- The stage form replaces the separate date and day fields: policy (or "as the plan"), days until read-only, days until shut, fixed dates, reason. It calls `overrides.setStage`; **every change needs a reason** (the server asks for one only with a date, and erases the last one when it is left out). When the new values make the customer read-only or shut now, the form asks once more and says so.
- "Extend by N days" stays as a quick choice. It sends the exact instant, `lockAt` plus N times 24 hours, to the millisecond; the date field only displays it. The words of today for overdue, read-only and shut stay. What `overrides.setGrace` did on this page is done by `setStage`; the procedure stays.
- Changing the plan asks once more, names both plans, and says that the price paid does not change and that a paying customer's plan follows the subscription (`followPlan` sets it again at the next change there).
- The limits table always lists `datasources.calls_month`, `imports.schedules` and `roles.perUser` ("Roles per user") too, with names from the catalog and values from the plan, the override and the default like the other limits. Beside them it lists every key the plan or the workspace's overrides hold, from the data; one without a name shows the key itself. `apps/admin/src/views/tenants/plan.tsx` is this track's file: TUI06 dropped its own change of it (board orders 101, 102, 104, 119).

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
| yes | off | not asked | payment page (portal) to change how the workspace pays; in a trial without a card "Add payment" (QU08.10); "To change the plan or stop, write to us" |
| yes | off | not asked, and `billing.portal` answers `NOT_FOUND` | a workspace made by staff that has never paid: "Add payment" (`checkout`) in place of the payment page |
| yes | on | a number | plan cards, seats, "See what changes", confirm |
| yes | on | null (nothing is being paid) | plan cards, seats, "Continue to payment" (`checkout`) |

- A plan card (radio card, board 28): name, description in the user's language, price per seat and month or year from `plans.price`, seat range. A plan without a price cannot be chosen and says so. The plan of the workspace that is not in the public list is shown first, by its key, as "your plan", and cannot be chosen anew.
- "See what changes" calls `billing.preview` and opens the confirm step with what the server computed: due now, next amount and its date. **The screen computes no amount**: it only formats `amount` and `currency` (upper-cased first, because the server sends lower case). Confirm sends the `prorationDate` of that preview. Changing plan or seats throws the preview away.
- `prorationDate` too old: a new preview is fetched and the user confirms again. `SEAT_LIMIT` names the seats in use. `has_subscription`, `no_subscription`, `plan_not_available`, `no_price`, `seats_out_of_range` are said in words.
- After a change: "The change reaches your workspace within a minute"; the page keeps polling as today. `?checkout=done` says "Payment received" while the state follows.
- **Stopping:** no procedure stops a subscription and none is added; the page says "To stop, write to us". The page does not say that the payment page stops a subscription or changes seats: `docs/HUMAN_TODO.md` sets that portal up for the quantity and the payment method, not for cancelling. The portal is one setting for all workspaces, so an
  operator must switch "changing the quantity" off there, or seats can be changed without `billing.self_service`. Until that is done it is a deviation from default 2 and is reported as one.
- A locked workspace still opens this page, with its locked layout, and nothing on it needs `me` features of a closed workspace.

**QU08.10 A trial: days left and "Add payment".** Holders of `manageMembers` and the billing user see on `/billing` how many days are left and the last day (from `trialEndsAt`; whole days, at least 0; "ends today"). After the end: what still works and what does not. The billing user gets "Add payment" in a trial **without a card** (`trialing` with `readOnlyAt` not null, or `restricted`): `billing.checkout` with the workspace's plan and seats
(at least the seats in use), beside the sentence "Paying now starts your plan today; the remaining trial days end." In a trial with a card (`readOnlyAt` null) the page says when the card is charged and offers nothing to pay; with `billing.self_service` the plan can be chosen too. `has_subscription`: "Payment details are already there" and the payment page.

**QU08.11 Signup with an offer.** Routes `/signup?offer=&plan=&seats=` and `/signup/done`. Calls `signup.start/verify/status`; only the screen changes.
- An offer code in the link is kept through sign-in and shown in the workspace step in a field that can be changed or emptied. Offer, plan and seats also survive the way back from payment, whose address the server fixes as `/signup?cancelled=1`: in `sessionStorage` on `app.<domain>`, cleared after success.
- After `start`: no offer asked for and no trial: to payment, as today. A trial with a card: the terms ("<days> days free. The payment page shows the price and takes your card; nothing is charged before the trial ends.") and "Continue to payment". A trial without a card: the terms, one fixed sentence on what happens when it ends unpaid (read-only, later closed, data not deleted by that; no number of days), and the field for the six-digit code; right: `/signup/done`; wrong: said, the field is emptied;
  "Send a new code" starts again with the same entries. An offer asked for and no trial: "This offer cannot be used any more. You can go on without it.", and only a click goes to payment.
- `email/too_many_codes`, `planKey/*` and `signup/self_signup_off` are said in words.
- `/signup/done`: a trial that was refused after the right code (`status` gives `checkoutUrl`) says so and offers the payment page instead of waiting for ever.
- The price before the payment page is not shown: no procedure gives one on `app.<domain>`, and the payment page shows it. No sign-up or sign-in code of the server changes, so no line in `autobuild/FABLE_OWED.md`.

**QU08.12 Module settings: one form for every module, showing where each value comes from.** Routes `/settings/modules` (list) and `/settings/modules/$module`, feature `settings.module`, grant `customize`. Calls `settings.module.list` (M1), `get`, `set`, `reset`.
- Per setting: name, help, the field drawn from its declaration (QU08.13), and where the value comes from: "Built in", "From your plan" or "Your own", with the inherited value under an own one. Save per setting with the version it was read with; "Use the inherited value" resets. A setting that a workspace may not change is shown read-only with "Set by us".
- Someone else's change (`CONFLICT` `version`): the newest value is shown, the typed one is kept beside it until the user chooses. A stored value that no longer fits (`issues`) is named, with the value that applies instead.
- The module `shell` appears here too; its own page `/settings/navigation` stays and is linked.
- **Feature off for the workspace**: holders of `customize` see a small stand-in instead of "not found": what module settings do and whom to ask. **What it costs** is said by TUI01's page for locked modules (`/module/<key>`, `shell.module`), which answers only for a registered entry with `soldApart`: TUI08S16b registers it and removes the stand-in. Until TUI01's registry is in main
  the cost is reported as not proven. `me.get` says which features are on; the screen decides no right.

### Shared

**QU08.13 The field form.** One component draws every kind of `FieldDescription` (boolean, text with its formats, number with limits, step and unit, choice one or several, list, object, nullable, money, duration, time), used by the staff presets and by the customer's form. It lives in `packages/ui`, gets every text by props, knows no server and no registry, and reports problems by path. Money is typed in major units and handed over in minor units with its currency.

**QU08.14 The procedures of section 5**, each with permission, feature key and isolation test, built before their screens.

**QU08.15 States.** Every page has, each with a named case in its component test: loading (named, `role="status"`), empty (what it is for, and the main action when the reader may do it), error with "Try again", no permission (staff: the pattern of `/credits`; customer: not found, or the stand-in of QU08.12), and read-only (the fields are shown disabled with the reason: staff without `plans.write` or `billing.override`; a workspace in the read-only stage, whose settings cannot be saved while billing still works).

**QU08.16 Phone, keyboard, screen reader.** At 390 px: no sideways scrolling of the page, tables become row cards or scroll in their own box, controls at least 44 px high (the shared `Button` and `Input` are 36 px and stay so; the page parts of S04 and S11 and the field form of S03 raise them below `md`, and the browser scans measure it), drawers full width. Every action works from the keyboard; a drawer or dialog takes and returns the focus; a result is said through `role="status"`, a refusal through `role="alert"` tied to its field. No serious or critical finding of the accessibility scan on any of the ten screens, desktop and phone, English and `ar-XB`; section 8 says which states are scanned and which are held by component tests.

**QU08.17 Texts, tokens, one place.** All text from the catalog, each screen under its own object (section 7), dates and numbers in the user's language, logical directions, colours from tokens. The entries and the main button of the pages are in one file per app (section 6), so moving to the shell's registry is a one-line change per entry.

**QU08.18 Borders.** Staff code stays in the four staff packages and no client file imports it. No screen works out a right: it shows what `staff.me`, `me.get` and the answers say, and the server refuses. No screen computes an amount. No card field, no secret in the client, no live payment call in a test. No CRM word. No new feature key, no migration, no frozen contract touched.

**QU08.19 Budgets.** Browser time and first load, section 8. **QU08.20 Pictures** of every screen in its main states, desktop and phone. **QU08.21 Documents** follow the code.

## 3. Screens in short

| # | Screen | Route | Who | Component tests | Browser |
| --- | --- | --- | --- | --- | --- |
| 1 | Plans | admin `/plans`, `/plans/$planKey` | `tenants.read`, `plans.write` | `apps/admin/test/plans.test.tsx` | `e2e/admin/plans-billing.spec.ts`, and `plans.spec.ts` (one click for the new question) |
| 2 | Billing policies | admin `/billing-policies` | same | `apps/admin/test/billing-policies.test.tsx` | same file |
| 3 | Trial offers | admin `/trials` | same | `apps/admin/test/trials.test.tsx` | same file |
| 4 | Customer's plan and billing | admin `/tenants/$tenantId?tab=` | `tenants.read`, `billing.override`, `plans.write` | `apps/admin/test/tenant-plan.test.tsx`, `tenant-billing.test.tsx` | same file, and `overrides.spec.ts` (locators, the reason and the new question; no `expect` line changes) |
| 5 | Limits report | admin `/limits` | `usage.read` | `apps/admin/test/limits.test.tsx` | same file |
| 6 | Setting presets | admin `/setting-presets` | `tenants.read`, `plans.write` | `apps/admin/test/setting-presets.test.tsx` | same file |
| 7 | Usage | `/settings/usage` | `manageMembers` | `apps/client/test/usage-page.test.tsx` | `e2e/plan-and-settings.spec.ts` |
| 8 | Billing, trial | `/billing` | every member, billing user | `apps/client/test/billing-page.test.tsx`, `billing-change.test.tsx` | same file, `nonpayment.spec.ts` as it is |
| 9 | Signup with an offer | `app.<domain>/signup`, `/signup/done` | signed-in visitor | `apps/client/test/signup-offer.test.tsx` | `e2e/plan-and-settings.spec.ts`, `signup.spec.ts` as it is |
| 10 | Module settings | `/settings/modules`, `/settings/modules/$module` | `customize` | `apps/client/test/module-settings.test.tsx` | `e2e/plan-and-settings.spec.ts` |

The states of QU08.15 and every refusal are proven in the component tests; the browser tests prove one real action per screen and the scans of section 8.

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

**Checked and not missing:** a new code (`start` again; a subdomain is refused only once a signup is paid or provisioned); what a locked module does and costs (built by TUI01 as `shell.module`); whether a trial has a card (`restrictedAt` in `overrides.get`, `readOnlyAt` in `billing.status`: null for a trial with a card, set for one without, 0641_billing_state.sql);
the limit's value in `limits.report` (the link leads to it); the price of a plan for staff (TOF2).

**Missing and not built here:** (1) a procedure that stops a subscription: nothing in the server does it; staff do it in the payment service. (2) The answer of `signup.start` gives only the days and whether a card is needed: the plan's name, the features the trial leaves out and its limits are not in it. A change of sign-up code needs its own review, so this is left to TOF1; the page says nothing it does not know.
**Reviews owed on Fable** (`autobuild/COORDINATION.md` section 13), written to `autobuild/FABLE_OWED.md` by S18: M1 (S01, a new tenant procedure), S12 and S13 (they start a charge), TUI08S12a and TUI08S12c (one charge per workspace and per signup) and TUI08S13a (the amount a customer agrees to; TUI08S12d: staff close such an alert by hand; TUI08S13b and TUI08S13c: an older message and a change at the same moment overwrite nothing; read on the stronger model before the pull request lands). Each has its opus review at once.

### Conditions for M1 to M5 (the chain session, 23 December 2026; part of "Done when" of TUI08S01 and TUI08S02)

- Each procedure names an existing feature key.
- **M1**: `settings.module.list` answers only modules whose own feature (where the module or its declarations name one) the workspace holds and whose settings the caller may read by the same rule as `settings.module.get`; a test shows that a module `get` refuses is not listed. It has its isolation input and is covered by K1 and the permission matrix (K2): the report names the rows. The report's "For the chain session" holds the line owed in `autobuild/FABLE_OWED.md`: independent review of a new tenant procedure (permissions).
- **M2**: before the content of `plan.name` changes, the report says where the shape of `billing.status` is pinned (the public API reference, the contract tests) and that nothing there breaks.
- **M3, M4**: only in the staff packages, behind the permission that guards presets and overrides today, audited as the neighbouring procedures are (the report names the neighbour).
- **M5**: optional in the contract, always sent by this track's pages; a mismatch answers the existing `CONFLICT` error; callers without it behave as today. One line in `docs/DECISIONS.md` says that a save without a version still overwrites and names who still calls `plans.save` and `trials.offers.save` that way (search `apps`, `packages`, `tools`, `e2e`).

## 6. For the shell (track TUI01)

The shared shell, the navigation and the tokens are TUI01's; this track never touches `apps/client/src/views/shell.tsx`, `packages/ui/src/layout` or `styles.css`. Until TUI01 is in main:
- `apps/client/src/views/plan-pages/entries.ts` holds this track's three entries in the shape of `registerShellEntries` (key, place, labelKey, opens, feature, right, order); `plan-pages/parts.tsx` holds the page head with the one main button and the row of links between the three pages. Links in: one on `/settings/members` beside the seats, one on `/settings/navigation`.
- **Once TUI01's part A is in main**, a module registers its Settings entries with `registerShellEntries` in its own procedures file and adds its page as one file under `apps/client/src/screens/`, not in `router.tsx`; until then today's shell, with the entry in one place. For this track: billing in `packages/server/src/procedures/billing.ts` (`place: 'user'`, right `'billingUser'`, feature `core`), usage in `limits.ts` (`place: 'settings'`, `manageMembers`, `core`, page `settings.usage.tsx`), module settings in `settings.ts` (`place: 'settings'`, `customize`, `settings.module`, sold apart, page `settings.modules.tsx` and its page per module; `soldApart: { aboutKey }`).
- **TUI08S16b makes the move**, a small step of its own after the browser step: the three entries, the page files `settings.usage.tsx`, `settings.modules.tsx` and `settings.modules.$module.tsx` (which exports `entry`), and those routes out of `router.tsx`, with a server test of the entries. **`/billing` stays in `router.tsx`; only its entry is registered**: under `screens/` it would follow the entry's right and be closed
  to ordinary members, and a workspace locked for non-payment has no `me.shell`. If part A is not in the tree by then, the step writes the three lines for the chain session and ends as done.
- The admin app's own menu (`apps/admin/src/views/shell.tsx`) gets one entry per new page; `apps/admin/src/views/page-parts.tsx` holds the page head with the main button, the states and the form drawer of all staff pages of this track.

## 7. Catalog

Each step writes only under its own object in `packages/i18n/locales/en.json` and generates `ar-XB.json` with `pnpm i18n:test-language`. No new namespace.

| Step | Object |
| --- | --- |
| S04 | `admin.pageParts`, `admin.policiesPage` · S05 `admin.plansPage` · S06 `admin.trialsPage` · S07a `admin.planTab` · S07b `admin.billingTab` · S08 `admin.limitsPage`, `admin.usage.over` · S09 `admin.presetsPage` |
| S11 | `limits.usage`, `limits.names`, `billing.links` · S12 `billing.page`, `billing.trial` · S13 `billing.change` · S14 `billing.signup` · S15 `shell.moduleSettings` |

## 8. Budgets and how they are kept

**Browser time.** `pnpm test:e2e` last took 2,103.1 s of 2,400 s (190 tests, one worker); the caps of all suites leave 5 s, so no limit can be raised and no suite added. This track adds **at most 60 s** to `test:e2e` until chain A's split of the browser suite is in main (board order 112), and nothing to `test:a11y` alone (its scans stand in the flow tests, as `e2e/admin/plans.spec.ts` does). Nothing already in main is dropped or loosened.

| Row | Expected | What runs in the browser | Readings of the page | Readings of its open drawer or dialog |
| --- | --- | --- | --- | --- |
| **Staff, one test** `e2e/admin/plans-billing.spec.ts` | **limit 30 s** | | **22** | **2** |
| Start, sign-in once | 3.5 s | the owner, for all six staff screens (`e2e/a11y/admin.spec.ts` scans the sign-in) | | |
| 2 Policies (S04) | 5.5 s | create a policy | 4, the table | 2, the drawer with the form filled in |
| 1 Plans | 3 s | create a plan | 2 at phone width, the plan page with features and limits; `plans.spec.ts` in main has the 4 at desktop width, list and plan page | sizes only |
| 3 Offers | 3.5 s | create an offer | 4, the list with one offer | sizes only |
| 4 Customer | 5 s | extend a trial with a reason | 4, the billing tab of a running trial with the stage form; the plan tab: sizes only | sizes only (extend dialog) |
| 5 Limits report | 3 s | one row, its link opens the plan tab | 4, the table | none |
| 6 Presets | 3.5 s | set one value | 4, a plan's preset with one value set | none |
| Reserve | 3 s | | | |
| **Customer, one test** `e2e/plan-and-settings.spec.ts` | **limit 30 s** | | **16** | **2** |
| Start, the workspace | 7.5 s | a fixture plan with `billing.self_service` and `settings.module`, its price in the stand-in (`POST /mock/prices`), an offer without a card on it; a new address signs up through the link | | |
| 9 Signup | 2.5 s | the terms and the code | 4, that step | none |
| 7 Usage | 3 s | the page with real figures | 4 | none |
| 10 Module settings | 4 s | change one setting of `shell`, see its source | 4, the form with an own value; the list of modules: sizes only | none |
| 8 Billing | 9 s | the trial, pay on the stand-in, one seat more, preview, confirm | 4, the page in the trial with the plan cards | 2, the confirm step |
| Reserve | 4 s | | | |

**Every one of the ten screens is scanned at both widths and in both languages**: 38 readings of pages here and the desktop readings of the plans pages in main. Four more are of an open drawer or dialog, because **an open one hides the page behind it from the accessibility rules**: neither stands for the other.
All staff drawers are one part (`FormDrawer`), so one of them is scanned open; the customer's confirm step is scanned because money hangs on it. "Sizes only" (`sizePhone`) is a look at phone width without the accessibility rules: sideways scrolling and controls under 44 px, about 0.1 s.
**What the browser no longer scans** (the plans list at phone width, the plan tab, the list of modules, the drawers for plans and offers, the extend dialog, every question before a change, refusals, conflicts) has a named component test in the step that builds it (S04 to S09, S11 to S15), where `accessProblems` finds nothing: names of controls and dialogs, ids, refusals tied to their field, column headers. The repository has no accessibility rules that run without a browser, and none are added; that
helper is a small file of each app's tests. **Not proven for those states: contrast** as axe measures it; the colours are the tokens the scanned pages use too.
**How 60 s are enough.** A reading as `e2e/a11y/scan.ts` takes it costs about 1.15 s here: a fixed wait of 0.5 s, and an empty page axe opens to join the findings of frames. The **quick reading** of `e2e/plan-pages.ts` waits for the end of the running animations instead of the clock and lets axe run in the page alone (`setLegacyMode(true)`): every rule on the whole page, the same failing impacts. Measured on static pages with faults: the same findings, 0.25 to 0.4 s instead of 0.55 to 0.7 s; the apps have no frame in a page, and the quick reading refuses a page that has one.
Estimate with 0.5 s a reading: 27 s and 26 s. **Without the quick reading the same proof needs about 75 s**, and leaving out a screen, a width or a language is not an option. `scan` still takes the first reading of each journey, and S04 compares the two on its page with faults put in. Should a quick reading take more than 0.65 s there, S04 reports it and the chain session decides before S10.
**One journey per side.** The one who signs up is the workspace's billing user. Because the features are in the plan from the start, nothing waits for the 30 s for which the server keeps a workspace's state; nothing in the journey waits for `billing.status` to follow a payment. Set-up and clean-up go by database, stand-in and API calls, never by clicks.
**Measured, not typed.** The gates of S04 (12 s: start, policies, cold start), S10 (30 s) and S16 (30 s) run the new test once and add up its seconds from Playwright's own report of that run; over the limit the gate is red. Each test has `test.setTimeout(120_000)` and prints the seconds of each `test.step`. Over budget: fewer page loads, then fewer steps in the flow; never a scan of the table. Two readings of the whole suite: before S01 (`facts/baseline.md`) and after S10.
**When the split is in main** and the chain session gives more time, the first to come back are the scans of the drawers for plans and offers, the extend dialog and the plan tab (2 readings each, about 5 s together).
The other screen tracks planned 450 s more together (TUI01 60, TUI06 120, TUI09 150, TUI17 120) in the same 297 s: this is over the limit whatever this track does and is the chain's to settle (reported).

**First load.** The client's first load is 319.73 of 350 kB. `/billing`, `/signup` and `/signup/done` become chunks of their own like the new pages, so this track adds next to nothing to it: **first load at most main's own at the merged commit plus 2 kB (`autobuild/specs/TUI08/first-load.json`), never above 350** (ruling of the chain session, 24 December 2026; the first number, 320 kB, was written when main stood at 319.73 and would now measure other tracks' work). Each step that adds to it lists in its report, module by module from the bundle report, what of this track's code is loaded before the first paint and why it is needed there; the reviewer checks the list item by item. More than 2 kB: nobody raises the number, the list goes to the chain session. `apps/client/vite.config.ts` is not changed by this track. `packages/ui` exports the field form through its own path `@erp/ui/setting-field`, never through the index.

**Verify.** On a loaded container a full `pnpm verify` takes up to 50 minutes (baseline 3,119 s, exit 1 with 4 failures on time only: `facts/baseline.md`). It runs once per step, detached, after the step's own tests pass. A step's gate accepts `Verify: exit 0`, or `Verify: exit 1, time limits under load only: <files>`: every failed case a time limit of the runner, in a file the step does not
touch, 3 of 3 alone, with a line in `docs/DECISIONS.md`, confirmed from the log by the reviewer. By the ruling of the chain session one addition may stand at the end of that line, `; files.test.ts: its own time bound of 1 s`, for `packages/ads-wire-tiktok/test/harden/files.test.ts` alone. No other file, no other assertion. A reviewer who changed code runs the full verify again and writes the line in the review report; the gate checks it.
**The acceptance needs exit 0**, with one noted second run after a red on time only, then `BLOCKED`. Chain A repairs `files.test.ts` in main; S17 merges nothing itself and reports whether the repair is in the tree. The limits of all suites stay as they are: the KPI suites run through `accept:run` with 240, 100 and 220 s, and verify over 1,000 s is reported as a missed limit.

**Whole suite (board orders 132 and 139).** GitHub runs the browser suite in three parts, each from a fresh database, so no spec needs rows another file made. The suite no longer fits one local run of 2,400 s; the limit stays. S17 runs all of it in three parts and writes `test:e2e: not run whole locally`.

## 9. KPIs

| Id | Target | Measured by |
| --- | --- | --- |
| K1 Isolation | 0 leaks, `settings.module.list` covered | `pnpm accept:run --only kpi:k1,kpi:k2,kpi:k6 --strict` (S17); a suite stopped on time only is run to its end with `--gate` and stays recorded as not met |
| K2 Permission matrix | 100 % | the same run (S17) |
| K6 First load, navigation | first load at most main's own at the merged commit plus 2 kB (`autobuild/specs/TUI08/first-load.json`), never above 350, p95 at most 150 ms | the same run (S17); `pnpm bundle:report` in the steps |
| KU1 Browser time added | at most 60 s (30 staff, 30 customer); the whole suite passes in three parts | Playwright's own report, added up by the gates of S04, S10 and S16; `pnpm accept:run --only test:e2e --strict` (S17) |
| KU2 Accessibility | 0 serious or critical findings on 10 screens, 2 widths, 2 languages, and on one open staff drawer and the customer's confirm step | the new tests and `test:a11y` (S17); the other drawers and states: `accessProblems` in the component tests |
| KU3 Amounts | every amount on a customer page is one the server sent (100 % of generated answers) | `apps/client/test/billing-change.test.tsx` (S13) |
| KU4 States | 5 states for each of 10 screens, or the reason why one cannot occur | the state table in the report of S17, from the closing blocks of the steps |

## 10. Side by side

**Steps land one at a time**, through `ab.mjs`, in the main tree. A step may be **pre-built** beside another, in its own worktree, by the builder who will finish it. There the builder runs only what uses no shared database, port or browser: the component and unit tests of `apps/*` and `packages/ui` with `--maxWorkers=1`, and typecheck. When `ab.mjs` reaches the step, the same builder brings the change into the
main tree, resolves the catalog files, generates `ar-XB.json` again (`pnpm i18n:test-language`), runs all checks of the step and the full verify there, and writes the report. So no lock is needed. Never more than two builders at once; nothing is pre-built while the acceptance (S17) runs, nor beside S10 and S16, which measure seconds in the browser.

| While this step is in the main tree | this one may be pre-built |
| --- | --- |
| S01 | S03 |
| S02 | S03 or S04 |
| S03 | S04 |
| S04 | S11 |
| S05 | S11 or S14 |
| S06 | S07a, S14 |
| S07b | S08 or S09 |
| S08 | S09, S11 or S14 |
| S09 | S11 or S14 |
| S11 | S14 |
| S12 | S14 or S15 |
| S13 | S14 or S15 |
| S14 | S15 |

A pre-built step's own `depends_on` are in the main tree before it starts. Not pre-built: S01, S02 (they need the database), S05, S06, S07b, S10, S12, S13 and everything from S16 on.
Shared files, joined by hand when the change comes into the main tree: `en.json` and the generated `ar-XB.json` (own objects), `docs/DECISIONS.md` (lines at the end), the route lists of the two `router.tsx` and the admin menu (one block per step).

**In every step from S02 on:** every `fc.assert` is awaited or returned, because with fast-check 5 a floating one cannot fail; the reviewer greps for a floating one (board order 118). In `e2e/`, `plan-pages.ts` included, every `page.`, `locator.` and `expect(locator)` statement is awaited; the reviewer looks for a floating one in every new or changed spec (board order 143).

**In every step with a page that shows success after a call:** at least one of its tests runs with oRPC's link faked UNDER the real client (`apps/admin` as `apps/client`), so that a call that sends no request is seen; a fake of the whole client does not show it. No procedure is named `bind`, `valueOf`, `toString` or `toJSON`: the client answers these itself and sends nothing (board order 160).

## 11. Defaults taken (each also one line in `docs/DECISIONS.md`)

1. A module that is not in the plan is shown with a lock, what it does and what it costs (REQUIREMENTS section 23 over the first cut's "hidden").
2. A customer changes plan and seats alone only where staff switched on `billing.self_service`; stopping is asked of us, because no procedure does it. The billing portal must be set so that it changes no seats (an operator's line in `docs/HUMAN_TODO.md`); until then it is a deviation.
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

| Step | What | Model | Step | What | Model |
| --- | --- | --- | --- | --- | --- |
| S01 | customer procedures (M1, M2) | opus | S11 | usage page and customer parts | sonnet |
| S02 | staff procedures (M3 to M5) | opus | S12 | billing page and trial | sonnet |
| S03 | meter and field form | sonnet | S13 | plan and seat change | sonnet |
| S04 | staff parts, policies, first browser part | opus | S14 | signup with an offer | sonnet |
| S05 | plans | sonnet | S15 | module settings | sonnet |
| S06 | trial offers | sonnet | S16 | customer pages in the browser | opus |
| S07a | customer's plan tab, tab in the address | sonnet | S16b | entries to the shell's registry, if it is in main | opus |
| S07b | customer's billing tab, stage form, extend | sonnet | S16c | pictures | sonnet |
| S08 | limits report | sonnet | S17 | acceptance | opus |
| S09 | presets | sonnet | S18 | documents | sonnet |
| S10 | staff pages in the browser | opus | | | |

Opus works at high, sonnet at medium; a sonnet step that failed goes to opus at high. Every review is opus at high.
