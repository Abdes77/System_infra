# Customer (client app) screens: facts

Read-only survey of /home/user/System_infra (head 9afd3f0a). No tests or servers run.
Short paths: AC=packages/api-contract/src, SV=packages/server/src, CL=apps/client/src.

## 1. Procedures
Every contract procedure: `procedure(meta)` AC/meta.ts:72 (feature, scope, effect, grant, lockExempt, quota). A tenant without the feature gets NOT_FOUND.
All declare all error codes (AC/errors.ts). Extra codes a screen can meet: TENANT_LOCKED, TENANT_READ_ONLY, RATE_LIMITED, TENANT_BUSY, TENANT_MOVING, SERVICE_UNAVAILABLE, SIGNIN_REQUIRED, NETWORK_NOT_ALLOWED, REFRESH_REQUIRED.

### billing.* (AC/contract/billing.ts:102-134; SV/procedures/billing.ts)
Shared: `billingUserOnly` (billing.ts:34): caller is runtime.billingUserId and not a support session, else FORBIDDEN. No grant on any. All lockExempt.

| name | feature | effect | who | handler |
|---|---|---|---|---|
| billing.status | core | read | every member | :63 |
| billing.portal | core | change | billing user | :96 |
| billing.checkout | core | spend | billing user | :107 |
| billing.plans | billing.self_service | read | billing user | :127 |
| billing.preview | billing.self_service | read | billing user | :152 |
| billing.change | billing.self_service | spend | billing user | :177 |

- status: no input. Out (contract:28-55): `{plan:{key,name}, seats:{used:int,limit:int|null}, pastDueSince:str|null, lockAt:str|null, locked:bool, stage?:'ok'|'past_due'|'restricted'|'shut', readOnlyAt?, shutAt?, state?:'trialing'|'active'|'past_due'|'restricted'|'shut'|'closed', trialEndsAt?:str|null, billingUser:bool, payer?:{name,email}|null}`. `payer` only for non-billing users.
  - `plan.name` is the plan KEY, not the display name (handler: client role cannot read platform.plans names).
  - seats.used = members + open invitations (SV/auth/members.ts:305).
- portal: no input, out `{url}`. BillingError -> NOT_FOUND. Return URL = workspace root `/` (returnUrlOf :56).
- checkout: in `strictObject{planKey:str 1..64, seats:int 1..100000}`, out `{url}`. successUrl `/billing?checkout=done`, cancelUrl `/billing` (client route reads no `checkout` param).
  - VALIDATION one issue (path/code): subscription/has_subscription, planKey/plan_not_available, seats/seats_out_of_range, planKey/no_price; SEAT_LIMIT `{used,limit}` (seats < in use) (SV/billing/checkout.ts:149-210).
  - For card-less trial (running or ended) and staff-made workspaces.
- plans: no input. Out: `{current:{planKey, seats:int|null (null = no subscription), state}, plans:[{key, name, description: language map, price:{unitAmount(minor, per seat), currency (lower case), interval:'month'|'year'}|null, seatMin, seatMax:int|null, features:string[]}]}`. Only public active plans (`platform_api.plans_public`). Prices read from Stripe by plan key.
- preview: in `strictObject{planKey, seats}`; out `{dueNow:{amount,currency}, next:{amount,currency,at:ISO}, prorationDate:int (unix s)}`. Changes nothing.
  - VALIDATION: subscription/no_subscription, planKey/plan_not_available, seats/seats_out_of_range, planKey/no_price, prorationDate/invalid_proration_date; SEAT_LIMIT (SV/billing/change.ts:30-40, 111-135).
- change: in `strictObject{planKey, seats, prorationDate:int>0}`; out `{planKey, seats}`. Same errors. prorationDate must be within -3600s/+300s (change.ts PRORATION_WINDOW). Increase invoiced at once, decrease credited (prorationOf). Writes audit `billing.change`, outbox `billing.changed`.
- So: with subscription (plans.current.seats != null) -> preview/change; without -> checkout. checkout is feature `core`, but the public plan list to choose from (plans) is behind billing.self_service: without that key the client has no procedure that lists plans or prices.

### limits.status (AC/contract/limits.ts; SV/procedures/limits.ts:15)
- feature core, grant manageMembers, effect read, NOT lockExempt. No input.
- Out: `{mode:'observe'|'enforce', items:[{key:str, used:number|null, limit:number|null, period:'minute'|'now'|'month'}]}`.
- Items: rate.tenant, rate.user (minute), db.concurrent (now), then every defineQuota: records.count (now), storage.bytes (now), ai.tokens_month (month) (SV/limits/quota.ts:57-71), datasources.calls_month (month) (SV/datasources/limits.ts).
- `limit:null` = no quota (records/storage/ai have no default: packages/config/src/fair-use.ts). Defaults: rate.tenant 6000, rate.user 600, db.concurrent 4, datasources.calls_month 20000.
- Quota usage is cached 60 s per process; records/storage written by daily sweep and job limits.measure. storage in bytes.
- mode: tenant limit `limits.enforce` else env LIMITS_ENFORCE (SV/limits/mode.ts).
- Not in it: seats (billing.status / members.list), import.rows, imports.schedules, workflow limits, ai.conversationDays; no `billedBeyond` (T06D field not in code).

### signup.* (scope app = app.<domain>, signed-in user; AC/contract/signup.ts; SV/procedures/signup.ts). Only start, verify, status.
All: feature core; no grant; UNAUTHENTICATED without user; VALIDATION signup/self_signup_off when DEPLOY_MODE set.
- start (:166): in `{workspaceName:str, subdomain:str, seats?:int (def 1), planKey?:str (def PLAN_KEY), offer?:str trim lower max40}`. Out `{signupId, checkoutUrl?, trial?:{days:int, cardRequired:bool}, verify?:bool}`.
  - No offer: `{signupId, checkoutUrl}`. Card trial: checkoutUrl + trial + verify:false. Card-less: no checkoutUrl, trial, verify:true (6-digit code mailed).
  - VALIDATION: workspaceName/required|too_long; subdomain/invalid|reserved|taken; seats/out_of_range; planKey/unknown or planKey/<BillingError.reason>; email/too_many_codes (5 per address per hour).
  - Trial resolution: plan and prospect offers apply without code; invalid code = silently no offer (trialOf :~110).
- verify (:222): in `{signupId, code:str max20}`, out `{ok:bool}`. Wrong code ok:false (no remaining-attempts count); 5 wrong ends it. Code lives 10 min (SV/auth/instance.ts:88). NOT_FOUND for another user's signup. ok:true also when the trial is refused (then status gives checkoutUrl).
  - No resend procedure: a new code only by calling start again (new signup).
- status (:251): in `{signupId}`; out `{status:'started'|'paid'|'trial'|'provisioned', host:str|null, handoffUrl:str|null, checkoutUrl?}`.
- Not existing: any procedure that returns an offer's terms or price BEFORE start; a public plan list on app.<domain>. Offer terms known to the client = only {days, cardRequired} after start.

### settings.module.* (AC/contract/settings.ts; SV/procedures/settings.ts)
All: feature settings.module, scope tenant, grant customize; not lockExempt (set/reset refused when read-only).
- get (:91; effect read): in `{module:/^[a-z][a-z0-9_]{0,39}$/}`; out `{module, hash, settings:[S], issues:[{layer:'preset'|'tenant', key, reason:'unknown_key'|'scope_not_allowed'|'invalid_value', codes:string[]}]}`.
  - S (contract:52-73): `{key, labelKey, helpKey|null, field:JSON, default, scopes:('preset'|'tenant')[], tenantEditable:bool, value, source:'default'|'preset'|'tenant', inherited:{value, source:'default'|'preset'}, tenant:{value, version:int|null, valid:bool}|null, tenantVersion:int|null}`. Declaration order. `sensitive` flag is NOT returned.
- set (:96): in `{module, key(<=64), value: any JSON <=16384 bytes, expectedVersion:int>=1|null}`; out `{version, changed}`. null = no row yet; else S.tenantVersion (a reset row keeps a version).
- reset (:108): in `{module, key, expectedVersion:int>=1}`; out `{removed}`.
- Errors: unknown module/key NOT_FOUND; not tenantEditable FORBIDDEN; invalid VALIDATION (issues path `value.<path>`); stale CONFLICT `{reason:'version'}`.
- NO procedure lists modules. Server list: MODULE_SETTINGS SV/settings-module/modules.ts:9 (also moduleSettingsRegistry().modules(), not exposed). One module today: `shell`.
- Preset layer: `tenant_overrides.setting_preset` else `plan:<planKey>` (SV/settings-module/resolver.ts:35); staff.settingPresets.* (AC admin contract.ts:107-142); no preset name is returned to the client.

### me.get (AC/contract/me.ts:10-77; SV/procedures/me.ts:54)
- core, lockExempt, read, no input. `{user, tenant:{id,name,subdomain}, roles, grants, features:string[] (ON keys only), permissionsVersion, configVersion, billingAlert:{pastDueSince, lockAt|null, daysLeft}|null, locked, stage?, readOnlyAt?, shutAt?, state?, trialEndsAt?, support, signIn?, inbox?, approvals?, navigation?:{desktop,mobile}}`.
- billingAlert only for billing user and only when past due. No trial days-left field anywhere (only trialEndsAt; server `daysLeft` helper exists in SV/billing).

## 2. Feature keys and switching (packages/config/src/features.ts)
- core (:15): billing.status/portal/checkout, limits.status, signup.*, me.get. Always in plans.
- billing.self_service (:218): off by default. settings.module (:242): off by default.
- Standard seed plan (tools/seed/platform.mjs:15-29) has: core, builder, editor.visual, records.csv, ai.chat, domains.custom, records.pdf, records.search. Neither of the two above. No e2e or dev seed grants billing.self_service (only tools/kpi/billing*.{mjs,ts}).
- A key is on through the plan (platform.plan_features) or tenant override (platform.tenant_overrides.features). Staff: plans.setFeature (AC admin contract ~:1141), tenant overrides setFeature (~:517). Staff screen /plans/$planKey exists. In e2e: setFeatureOverride(subdomain, key, bool) e2e/db.ts:84.
- "Off" for a new key = no plan has it until given.

## 3. What stands in apps/client
### Router and lazy loading
- CL/router.tsx: routes :106-~455, tree at createRouter. Workspace: /login, /accept-invitation, then auth layout: /, /p/$pageId, /builder, /settings/{members,staff-access,navigation,design,organisation,groups,domain,email,connections,device}, /billing. app.<domain>: /login, /signup, /signup/done, / (picker).
- No /settings/usage route or view. No generic /settings/$module route. No settings index page.
- Lazy pages: `pageChunk(() => import(...), m => m.Page)` (CL/page-chunk.tsx:48): own chunk; route `loader: () => X.load()` waits for chunk + module's `loadData(me, queryClient, deps)`; pendingComponent from `chunkPending(ns,key)` (router.tsx:74). Used by members, domain, groups, email, connections.
- Statically imported (in shell chunk): billing, design, device, navigation, org-pages, staff-access, signup, signup done. Comment in router: settings pages kept out of first load (K6 shell budget).
- Pages read with the app `queryClient` (the shell's page runtime has its own client); `loadFresh` CL/page-data.ts:21; each page checks access itself (`mayOpen`) and renders NotFound otherwise.
- CL/host.ts: isAppHost, redeemUrl (hand-off).
### How a settings entry is registered
No registry. By hand: (1) route in router.tsx; (2) an item in the `userMenu` array CL/views/shell.tsx:214-312 with feature+grant condition. Current conditions: members=manageMembers; organisation/groups=org.units+manageMembers; navigation=settings.module+customize; design=design.packs+customize; domain=domains.custom+customize; email=email.domains+customize; connections=connectors.core+config.edit.workflows; device=device.copy+customize.
- /billing has NO userMenu item: reached only from BillingAlert, ReadOnlyBanner, or the forced redirect of a locked workspace.
### Settings pages today
- views/settings/: navigation.tsx (the only user of settings.module.*; hand-made UI for `shell`; reads get, calls set with `expectedVersion: tenantVersion ?? null`, CONFLICT message; never calls reset; shows no layer/source/inherited) :77-130; design.tsx (radio cards); members.tsx (seats line :240-246 `data-slot="seats"`, SEAT_LIMIT message :61); device, domain, email, connections, groups, organisation, staff-access.
### Billing and non-payment today
- views/billing/billing.tsx (146 lines): title, plan key, seats used/limit, state text, "Open the payment page" (portal) for billing user, payer line when overdue; polls status 5 s. No plans, preview, change, checkout, trial or days left. Also exports LockedLayout.
- billing-data.tsx (loader/pending), billing-alert.tsx (dismissable, billing user), read-only-banner.tsx. Shell: banner :322, alert :325, locked redirect ~:141-156.
- A card-less trial therefore has no in-app way to pay (no caller of billing.checkout in apps/client).
### Signup and sign-in
- views/signup/signup.tsx: steps checking|email|code|workspace (the `code` step is the SIGN-IN code, not the trial code). Fields name, subdomain, seats; api.signup.start at :101 with {workspaceName, subdomain, seats} only.
- :106 `if (!started.checkoutUrl) throw` -> a card-less trial offer ends in the "generic" error. signup.verify is never called. Trial terms never shown.
- Route validateSearch keeps only `cancelled` (router.tsx signupRoute): `?offer=`, plan and seats in the link are dropped. No plan choice.
- ISSUE_PROBLEMS map lacks planKey/*, email/too_many_codes, signup/self_signup_off (-> generic).
- views/signup/done.tsx: polls signup.status 500 ms, follows handoffUrl; ignores `checkoutUrl` of a refused trial. views/signup/rules.ts: subdomain checks, issuesOf.
- views/login.tsx, settings/accept-invitation.tsx; layout AuthLayout (@erp/ui).
### Error toasts already wired
CL/api.ts:82-175: read retry on RATE_LIMITED/TENANT_BUSY (twice), events `read-only-refused`, `limits-refused`; toasts in views/root.tsx (ids tenant-read-only, service-unavailable, limits-refused). No import dialog uses them yet.

## 4. Blocks, hooks, UI parts
- Settings, billing and signup pages do not use @erp/blocks at all: plain React + @erp/ui + TanStack Query + `api` (CL/api.ts). @erp/blocks is imported only by shell.tsx, page-data.ts, device.ts. No block for billing, usage or module settings exists.
- Blocks: packages/blocks/src/standard.ts registers list, form, detail, board, figure, chart, text, tabs, button, chat, calendar. A block = `defineBlock({type, version, feature, settings (zod), migrate, data, slots, component: lazy})` (contract.ts:141-202); `feature` must be in FEATURES or it throws. Hooks (hooks.ts) give records, record, totals, money context, labels, actions, CSV, ask, people, timeline; none for billing, limits or settings. CLAUDE.md: blocks get data only through these hooks.
- @erp/ui (packages/ui/src/index.ts): Alert(+Title, Description; variants default|destructive), Avatar*, Badge (variants incl. default, destructive), Breadcrumb*, Button, Calendar, Card(+Action, Content, Description, Footer, Header, Title), Checkbox, Collapsible*, Command*, Dialog*, DropdownMenu*, Form(+Control, Description, Field, Item, Label, Message, useFormField; react-hook-form), Input, Label, Popover*, ScrollArea, Select*, Separator, Sheet* (drawer; side top|end|bottom|start, default end), Sidebar*, Skeleton, Toaster/toast, Switch, Table*, Tabs*, Textarea, Tooltip*, useIsMobile, AppShell, AuthLayout, BrandMark, DesignPreview, DesignSwatches, in-app link, cn, design/theme.
- NOT in @erp/ui: meter/progress bar, empty state, radio group, money/date/number formatting, confirm (alert) dialog component.
- Native `<select>` with a shared class string is used in navigation.tsx (const SELECT).

## 5. Text, money, dates
- One catalog per language: packages/i18n/locales/en.json and ar-XB.json (top level = namespace). Languages: en, ar-XB (generated RTL test language; `pnpm i18n:test-language`, never by hand). Switch shown outside production (language-switch.tsx).
- NAMESPACES packages/i18n/src/init.ts:5: common, auth, shell, records, builder, billing, admin, emails, connectors, calendar, formula, email, device, workflows, print, reports, limits, offlineQueue. No `settings` namespace. en.json also has `knowledge`, not in NAMESPACES.
- billing:* today: plan, upgrade (defined), signup.*, readOnly.*, alert.* (plural), page.*. No keys for plans, preview, confirm, trial, days left, usage, trial code step.
- limits:* today: rate.write, quota.records.count, quota.storage.bytes, quota.ai.tokens_month, quota.other. No names for rate.tenant, rate.user, db.concurrent, datasources.calls_month, no usage page texts.
- Checks: tools/checks/literal-text.mjs fails on literal JSX text/title/placeholder/aria-label/alt/label in apps/**/src and packages/{ui,blocks,runtime,builder}/src; missing/unused KEY check only for server e-mails. packages/i18n/test/i18n.test.ts:43-66 keeps ar-XB in step with en. No check found that a client `t()` key or a setting labelKey exists in en.json. `pnpm check` also runs logical-css, design-colors, feature-keys.
- Money: packages/money has currency codes/digits/convert only; no formatter. Formatters in packages/blocks/src/fields/format.ts (exported by @erp/blocks): formatMoney({amount,currency}, lang) :77, formatNumber :69, formatDate :86, formatDateTime ~:97, minorDigits :14.
  - currencyDigits(money/src/currencies.ts:241) looks up the code as given (upper case table, default 2); billing procedures return LOWER case codes (e.g. 'jpy' would get 2 digits).
- billing.tsx and read-only-banner format dates inline with Intl.DateTimeFormat(i18n.language,{dateStyle:'medium'}).

## 6. Module settings declarations
- Package packages/settings-registry/src: define.ts (defineSetting :60, defineModule :122, layers :10), fields.ts (`f` :604, FieldDescription :104), validate.ts (MAX_VALUE_BYTES 16384 :7), names.ts, resolve.ts, docs.ts. Pure, browser-safe; api-contract does not import it (field arrives as plain JSON).
- Spec: {module, key, field, default, scopes (def preset+tenant), tenantEditable (def false), labelKey, helpKey?, sensitive?}.
- Kinds and description shape:
  - boolean
  - text {format: plain|email|url|color|slug|domain, multiline, minLength, maxLength (200 / 2000 multiline)}
  - number {integer, min, max, step|null, unitKey|null}
  - choice {multiple, options:[{value,labelKey}], minItems, maxItems}
  - list {item:desc, itemLabelKey|null, minItems, maxItems (def 100), unique: bool|propName}
  - object {properties:[{name,labelKey,helpKey|null,field}]}
  - nullable {inner, nullLabelKey}
  - money {currencies:string[]|null, min|null, max|null (minor units)}
  - duration {unit:'second', min, max}
  - time {format:'HH:MM'}
- Helpers: blankValue(field), walkField, describeField (English, for docs). Problems are codes (zod codes or custom: single_line, unsavable_character, duplicate, currency), worded by the screen from a catalog (no such catalog keys exist yet).
- Labels are catalog keys `ns:dotted.path`, not language maps.
- Modules with declarations: only `shell` (SV/shell/settings.ts): navigation.desktop, navigation.mobile (choice side|bottom|both, default side), navigation.members (list max 100 of {user: text 36, desktop/mobile: nullable choice}; scopes tenant only). All tenantEditable; labels in `shell:navigation.*`. `user` is a bare user id with no "member picker" kind in the description.
- docs/SETTINGS.md generated by `pnpm settings:docs` (check settings-docs).

## 7. Tests
- playwright.config.ts: testDir e2e, 1 worker, Desktop Chrome, webServer tools/dev/stack.mjs --target e2e; DB reset erp_e2e each run (tools/e2e/reset.mjs). No mobile project; phone width set per test.
- Relevant specs: e2e/signup.spec.ts (4 tests: pay, failed payment, taken subdomain, no signup on workspace host; no trial), seats.spec.ts (seats bought at signup, members page), nonpayment.spec.ts (alert, read-only, shut payment page), navigation.spec.ts (grants settings.module to globex by override; setViewportSize 390x800 :93), design-pickers.spec.ts (staff + client design), signin.spec.ts, rtl.spec.ts (test-language text check on login, CRM, form, builder, admin; no settings/billing/signup pages).
- e2e/a11y: files admin, calendar, client, connections, email-settings, org-units, role-apps, scan (self test), search. scan.ts: `scanBoth(page,label)` = axe in en, then ar-XB (asserts dir=rtl), serious/critical fail (soft). It needs the language `<select>` on the page. A page is added by a test in client.spec.ts or an own a11y/<x>.spec.ts; no list file.
  - client.spec.ts: viewport 1600x1000; covers login, picker, signup (3 steps), CRM, record drawer, billing + members + staff-access, builder, data-on-devices, read-only + shut payment page. Not: navigation or design settings. Phone width is not scanned there.
- Helpers: e2e/helpers.ts (tenantHost :18, call :148, signIn :164, unique :188, apiSignIn :201), ui.ts (emailedCode :27, signInOnPage :43, messagesTo), db.ts (subscriptionIdOf, movePastDueBack, setFeatureOverride, tenantIdOf, setStripeCustomer), plan.ts `withPlan(page, host, features, run)` (temporary plan with exactly these features; up to 30 s delay), e2e/README.md.
- Payment test mode: tools/stripe-mock/server.mjs on 127.0.0.1:12111 (STRIPE_MOCK_URL, empty STRIPE_SECRET_KEY): /checkout/:id page with "Pay"/"Fail", billing portal, subscriptions update, invoices/create_preview, POST /mock/subscriptions/:id/{quantity,invoice,cancel,trial-end}, POST /mock/prices (second plan's price). No e2e creates a trial offer or a second public plan.
- Server tests to read: packages/server/test/{billing,billing-stage,signup,limits,settings-module,shell}.

## 8. What was put off, and where code differs
Status of the rule: REQUIREMENTS.md section 23 (:304-313): deferred screens are now built (owner, 22-23 Dec 2026), from mockups autobuild/designs/vanyre/; no matching mockup = same parts and tokens. Mockups there have no usage, billing, signup-trial or generic settings screen (closest: SignIn, NavSettingsV2, DesignClient, Components). The "no new screen" lines in the archived step files predate this.

### autobuild/archive/T06B/steps/T06BS10.md
It is NOT a screen step: it is "Deleting a tenant cancels its subscriptions" (server-admin). The customer-screen demand under that id is the UI_DEFERRED.md:35 row (old step numbering) and docs/design/part-06.md:782-787:
- billing.tsx with billing.self_service: plan list, seat field, preview, confirm step; without it the page of today.
- state trialing: days left shown to holders of manageMembers; "add payment" (checkout) to the billing user.
- signup: offer from `?offer=`, trial terms, six-digit code step.
- procedures listed: billing.status/plans/preview/change/checkout/portal, signup.start(offer), signup.verify.
- part-06.md:935: "A trial shows its days left to admins."
Code differs: none of it is in apps/client (section 3). /billing has no menu entry and no grant gate, so a manageMembers non-billing user has no link to it. me.get gives no trial days-left.
### autobuild/archive/T06C/steps/T06CS07.md (+ UI_DEFERRED.md:36, part-06.md:691-698, :930)
- Demanded: limits.status + client handling (done); view CL/views/settings/usage.tsx, route /settings/usage, holders of manageMembers, "items of limits.status as used and limit" plus mode; admins "see used and limit under Settings -> Usage".
- Out of scope then: that view and the import dialog (UI_DEFERRED.md:37: progress every 2 s, errors, cancel).
- Code differs: no view, route or menu item; contract as specified; quota list now has a fourth (datasources.calls_month) with no catalog name; UI_DEFERRED.md:39 wants `billedBeyond` shown, which limits.status does not return.
### UI_DEFERRED.md:275-282 (TSETS07) and TSET/SPEC.md "Screens for later" (:83-88)
- Demanded: "A generic settings form per module drawn from the declarations (kind, limits, options, units), showing which layer each value comes from (default, preset, workspace), the inherited value, with save (version check) and reset": settings.module.get/set/reset. Staff presets screen is the second row (staff app).
- TSET/SPEC.md: Q37.123 get/set/reset need grant customize, only tenantEditable; feature settings.module off; Q37.125 invalid stored value falls back and is reported (`issues`); :75-76 moving existing settings (inbox, email, branding) onto the registry is out of scope; SPEC row omits "units" and "inherited value" (the UI_DEFERRED row has them).
- Code differs: no generic form; only the hand-made shell page (no source/inherited/reset); no procedure lists modules; no preset name; no catalog for problem codes, source names, reset; `sensitive` not sent.
### Module not in the company's plan
- REQUIREMENTS.md:312: shown in the menu with a lock; opening it says what it does and what it costs to add.
- Nothing exists for it: me.get lists only ON keys; no procedure lists locked features/modules, gives a tenant-facing name or description (FeatureInfo.description is "platform data, not shown to tenants"), or a per-module/add-on price. No "module" or add-on object in contract or billing.
- Nearest: billing.plans (billing user only, needs billing.self_service) gives each public plan's per-seat price and feature KEYS. The shell hides menu items whose feature is off; a disabled procedure answers NOT_FOUND.
