# Staff screens: facts (repo /home/user/System_infra, HEAD 9afd3f0a, 23 Dec 2026)
Short paths: C = packages/api-contract-admin/src/contract.ts; P = packages/server-admin/src/procedures; A = apps/admin/src

## 0. Status of the work
- "No new UI until mockups" is over: docs/DECISIONS.md:7830, REQUIREMENTS.md section 23 (~l.306), builder rule 16 (autobuild/RULES.md). Every screen needs loading/empty/error/no-permission states, phone width, keyboard, screen reader, catalog texts, browser test + `pnpm test:a11y`; shared shell changed only by track TUI01.
- These screens are already a planned track: TUI08 (autobuild/tracks/part-59.json; docs/design/part-59-screens-first-cut.md:387-412; 10 steps; needs T06B, T06C, TSET). Steps 1-5 and 10 are staff; mockups named: list (13), form (25), figures (26) (numbers of BRIEF.md, not files; autobuild/designs/vanyre/mockups has no admin list/form file except DesignAdmin.dc.html).
- TOF3 (part-42.json, "Offers and trials worked by staff: missing procedures and plain pages") overlaps TUI08 steps 1-4 (first-cut l.132).

## 1. Procedures
Every one: feature `admin.core`, permission via `adminProcedure(p)` (api-contract-admin/src/meta.ts:19). Errors declared = ADMIN_ERRORS (all tenant codes + NOT_IMPLEMENTED); real ones listed. Gate (server-admin/src/gate.ts): no session or no 2nd factor UNAUTHENTICATED; lacks permission FORBIDDEN (no data). VALIDATION data `{issues:[{path,code}]}`; CONFLICT data `{reason}`.
Roles (api-contract-admin/src/roles.ts:35-55): owner = all; support = tenants.read, templates.read, support.signin, audit.read, usage.read, **billing.override**, credits.read, jobs.read, fleet.read, alerts.manage. So plans.write is owner-only (as seeded); roles are editable rows. Permissions cached 30 s (staff-roles.ts).

### plans.* (schemas C:1096-1148; handlers P/plans.ts)
- `plans.list` tenants.read; no input -> `{plans: Plan[]}` ordered sort,key; unpaged. P/plans.ts:173
- `plans.get` tenants.read; `{key}` -> Plan. VALIDATION key: invalid_key | unknown_plan (not NOT_FOUND). :175
- Plan = `{key,name,description:Record<lang,string>,status:'active'|'retired',public:bool,sort:int,seatMin:int,seatMax:int|null,billingPolicy:string|null,features:string[],limits:Record<string,number>,tenantCount:int}` (tenantCount includes closed tenants).
- `plans.save` plans.write; `{key,name,description,public,sort,seatMin,seatMax,billingPolicy,status}` (no features/limits) -> Plan. :179
  - Upsert: no "new vs edit" flag, **no version/conflict check**; saving an existing key overwrites it.
  - VALIDATION: key invalid_key (`^[a-z][a-z0-9_-]{0,39}$`), name required|too_long(200), description.<tag> invalid_language|too_long(2000), sort/seatMin/seatMax out_of_range (seatMax >= seatMin, max 1e6), billingPolicy unknown_policy. CONFLICT plan_in_use (retire a plan with any tenant, closed too).
- `plans.setFeature` plans.write; `{key,feature,on}` -> Plan. VALIDATION invalid_key, unknown_feature (admin.core too), override_only (`staff` when on), unknown_plan. :251
- `plans.setLimit` plans.write; `{key,limitKey,value:int|null}` -> Plan. VALIDATION key/limitKey invalid_key, value out_of_range (<0), unknown_plan. null removes. :266. Any key matching P/limit-key.ts is accepted (no catalogue check).
- No delete; retire via save.

### billingPolicies.* (C:1151-1196; P/billing-policies.ts)
- `list` tenants.read -> `{policies: BillingPolicy[]}` (`default` first). :115
- BillingPolicy = `{key,name,graceDays,shutDays,trialReadonlyDays,reminderDays:int[],trialReminderDays:int[],readonlyFeatures:string[]|null,updatedAt,updatedBy:string|null,plans:string[]}` (`default.plans` includes plans with null policy). updatedBy is a staff id, no name.
- `save` plans.write; same fields without updatedBy/plans, plus `expectedUpdatedAt:'new'|<updatedAt>` -> BillingPolicy. :119. **Has version check**: CONFLICT policy_exists | stale.
  - VALIDATION: key invalid_key|unknown_policy, name required|too_long, graceDays 0..365, shutDays graceDays..730, trialReadonlyDays 0..365, reminderDays(.i) too_many(20)|out_of_range, readonlyFeatures.i unknown_feature, expectedUpdatedAt invalid_date. No delete.

### trials.* (C:1197-1275; P/trials.ts)
- `offers.list` tenants.read; `{scope?,status?,planKey?}` (object required, `{}` ok) -> `{offers: TrialOffer[]}` newest first, unpaged. :86
- TrialOffer = `{id,scope:'campaign'|'plan'|'prospect',code|null,planKey,email|null,days,cardRequired,featuresOff:string[],limits:Record,maxUses|null,uses,validUntil|null,status:'active'|'ended',createdBy (staff id),createdAt}`
- `offers.save` plans.write; `{id?,scope,code?,planKey,email?,days,cardRequired,featuresOff?,limits?,maxUses?,validUntil?,status?}` -> TrialOffer. :145. **No version check**. Omitted featuresOff/limits unchanged; omitted maxUses/validUntil on edit are set to NULL (l.232-233).
  - VALIDATION: id invalid_id|unknown_offer; code required|invalid_code(`^[a-z0-9-]{4,40}$`, campaign only)|not_allowed; email required|invalid_email|not_allowed (prospect only); planKey unknown_plan|plan_retired; days 1..90; featuresOff unknown_feature; limits.<k> invalid_key|out_of_range; maxUses 1..1e6; validUntil invalid_date; scope immutable.
  - CONFLICT plan_offer_exists | code_taken. validUntil may be in the past (not checked). status 'active' reactivates an ended offer.
- `offers.end` plans.write; `{id}` -> TrialOffer; NOT_FOUND; VALIDATION invalid_id. :257
- `extend` **billing.override**; `{tenantId,until:ISO,reason:string}` -> Overrides. :282. VALIDATION tenantId invalid_id|no_trial, until invalid_date|not_future, reason required|too_long(500); NOT_FOUND. Card-less trial only (running, or ended and still read-only; tenant not closed; never subscribed). No upper bound on until. No version check. Writes override_reason/by/at (same columns as setStage).

### overrides.* (C:444-560; P/overrides.ts)
- `get` tenants.read `{tenantId}` -> Overrides; NOT_FOUND, VALIDATION invalid_id. :248
- `setPlan` plans.write `{tenantId,planKey}`; unknown_plan; **retired plans accepted**. :253
- `setFeature` plans.write `{tenantId,key,enabled:bool|null}`; unknown_feature. :269
- `setLimit` plans.write `{tenantId,key,value:int|null}`; invalid_key, value out_of_range. :292
- `setGrace` billing.override `{tenantId,graceDays?,shutDays?,graceUntil?:string|null,shutUntil?:string|null}`; required (nothing given), out_of_range (>3650), invalid_date. **No reason, no future check, does not write override_reason/by/at.** :312
- `setStage` billing.override `{tenantId,policy?:string|null,graceDays?:int|null,shutDays?:int|null,graceUntil?,shutUntil?,reason?}`; policy required|unknown_policy; days 0..3650; until invalid_date|not_future; reason required with an until (and checked whenever sent), too_long. :370. Exists; **no screen calls it**.
- setPlan/Feature/Limit/Grace contract output is `opaque`; setStage output is overridesSchema. All answer the fresh Overrides. No version checks. Effect within 30 s.
- Overrides = `{tenantId,planKey,planName,features:[{key,description|null,inPlan,override:bool|null,enabled,source:'plan'|'override_on'|'override_off'}],limits:[{key,plan|null,override|null,effective}],billing:{state,pastDueSince,graceDays,graceUntil,lockAt,daysLeft,locked,shutDays,shutUntil,stage:'ok'|'past_due'|'restricted'|'shut',restrictedAt,shutAt,billingState:'trialing'|'active'|'past_due'|'restricted'|'shut'|'closed',trialEndsAt,policy|null,effectivePolicy,override:{reason|null,by|null,at}|null}}`
  - `state` only ever ok|grace|restricted|shut (P/overrides.ts:~190). `effective` is 0 when neither plan nor override sets a key.
  - Not in the answer: close_at, seats, subscription/Stripe status, price, trial offer used, offer's trial limits/features_off, assigned setting preset.
  - billing_state (packages/db/migrations/platform/0645_billing_races.sql): card-less trial running -> state trialing, stage ok; ended -> restricted until close, then closed; card trial -> trialing from the subscription. pastDueSince is null in all of these.

### usage.daily (C:617-633; P/usage.ts:15)
usage.read; `{tenantId,from,to}` YYYY-MM-DD -> `{days:[{day,apiCalls,seats,records,metrics?:Record}]}`. VALIDATION invalid_id, invalid_date, before_from, range_too_long (366). NOT_FOUND. `over.<limitKey>` metrics come through in `metrics`. No `meter` field (design part-06 l.803 names one for T06D).

### limits.report (C:634-652; P/limits.ts:8)
usage.read; `{days}` 1..30 -> `{rows:[{tenantId,name,planKey,key,over,lastDay}]}`; VALIDATION days out_of_range; most `over` first, max 500, no paging/filter. It counts how often a limit would have acted (mode observe; packages/server/src/limits/mode.ts:48). It does not give the limit value or the usage. **No separate "use beyond limit"/billedBeyond staff procedure.**

### staff.settingPresets.* (C:89-138; P/setting-presets.ts)
- `list` tenants.read `{preset,cursor?,limit=100(1..200)}` -> `{rows:[{preset,module,key,value,updatedAt,updatedBy|null}],nextCursor|null,presets:string[](<=500)}`. VALIDATION invalid_preset, invalid_cursor. :63. A preset name is required; `presets` = names that have >=1 row.
- `set` plans.write `{preset,module,key,value}` -> `{preset,module,key}`. VALIDATION invalid_preset, unknown_setting, scope_not_allowed, value.<path> <codes>, unknown_plan. Upsert, no version check. :104
- `remove` plans.write `{preset,module,key}` -> `{removed}`; invalid_module|invalid_key. :147
- `assign` plans.write `{tenantId,preset:string|null}` -> echo; VALIDATION invalid_id, plan_preset_not_assignable, invalid_preset; NOT_FOUND. :169. Does not check the named preset has rows.
- Preset names: `plan:<key>` or `^[a-z][a-z0-9_-]{0,39}$`. Value redacted in staff audit (server-admin/src/audit.ts:164).
- **No staff procedure answers a tenant's assigned preset** (column platform.tenant_overrides.setting_preset is read by nothing on the staff side).
- **No staff procedure answers the setting declarations** (field kinds, options, labels, defaults, scopes). They are in packages/server/src/settings-module/modules.ts (only `shell`: packages/server/src/shell/settings.ts: navigation.desktop, navigation.mobile preset-able; navigation.members tenant-only). The only declaration-shaped answer is the tenant API `settings.module.get` (packages/api-contract/src/contract/settings.ts:~60), not callable by staff. apps/admin does not depend on @erp/server or @erp/settings-registry directly (package.json; it does on @erp/server-admin, which is server code).

### staff.me, tenants.*
- `staff.me` tenants.read (C:139; P/staff-me.ts:4) -> `{staffId,roleKey,permissions:string[]}`. This is how the app learns rights (A/api.ts `meQuery`, staleTime 30 s). No name/email. A role without tenants.read cannot use the app at all.
- `tenants.list` tenants.read `{search?,limit?,offset?,cursor?,status?,planKey?,region?,databaseId?,health?,sort?}` -> `{tenants:[{id,name,subdomain,status,planKey,createdAt?,region?,databaseId?,lastActiveDay?,health?}],total,nextCursor}` (P/tenants.ts:116). No billing/trial state, no trial filter.
- `tenants.get` `{tenantId}` -> summary + `{planName,closedAt,hostnames[],billing:{pastDueSince,graceDays,graceUntil,locked,billingUserId},features[],limits,members[],config}` (C:49; P/tenants.ts:216). No trial/state/policy fields.
- `tenants.plans` -> `{plans:[{key,name}]}`, all plans incl. retired, ordered by key (:209). tenants.create also accepts any existing plan (:311).
- Full plan/billing/trial state of one tenant: only `overrides.get`.

### Where offers, prices, trial terms live
- Offers: table platform.trial_offers (migration platform/0642_billing_offers.sql); only via trials.offers.*.
- Prices: in Stripe, looked up by lookup_key = plan key (packages/server/src/billing/checkout.ts:111, events.ts:140). No staff procedure reads or sets a price; platform.plans.stripe_price_id column exists (db/src/schema/platform.ts:96) and no staff code uses it.
- Trial terms: days/cardRequired/featuresOff/limits on the offer; read-only days and reminders on the billing policy; the trial's end in platform.tenant_billing.trial_ends_at.
- overrides.setStage: P/overrides.ts:370 (the `overrides` group, not billingPolicies/trials).
- None of plans.save/get/list, setLimit, billingPolicies.*, trials.*, setStage, limits.report, settingPresets.* has any caller in apps/ (only server tests). Screens call: plans.list/get/setFeature, tenants.plans, overrides.get/setPlan/setFeature/setLimit/setGrace, usage.daily.

## 2. apps/admin as it stands
- Router A/router.tsx: code-based; routes added as createRoute then listed in `addChildren` (l.268-290). `loadAll([loadFresh(query)])` + `gcTime:0` load before draw. /plans l.196, /plans/$planKey l.204, tenant route l.109 (loads tenants.get, overrides.get, tenants.plans), /design, /credits, /credits/$month.
- No routes for billing-policies, trials, limits, presets.
- Menu: A/views/shell.tsx `nav=[{key:'main',items:[{key,label:t(..),href,active:section(..)}]}]`, conditional spread on `me.data.permissions.includes(..)` (plans l.67 and design l.70 need tenants.read). Test: A/views/shell.test.tsx and apps/admin/test/shell-navigation.test.tsx.
- /plans (A/routes/plans/page.tsx, queries.ts): list table (name,key,status badge,#features,#workspaces) with no create button; plan page = one Switch per FEATURES entry except admin.core/staff, label = raw feature key + English description from @erp/config. No edit of name/description/public/sort/seats/policy/status, no limits (limits are not shown at all). `storePlan()` writes the answer into ['plans','list'] and ['plans','plan',key] (not ['tenants','plans']). Without plans.write: switches disabled + note `plansPage.readOnly`.
- /credits (A/routes/credits/*): the pattern for no permission (role="alert" `creditsPage.notAllowed`), `useInfiniteQuery` + "Load more", confirm Dialog (month.tsx apply), confirm-with-reason (month.tsx `WaiveButton`: Dialog + `Input maxLength 500`, confirm disabled while empty, error `t(issueKey(error))`), `issueKey()`/`formatMinor()`/`when()` (queries.ts:~45-80).
- /design (A/routes/design/page.tsx): cards, read-only note with aria-describedby, setQueryData on success.
- Tenant page A/views/tenants/detail.tsx: tabs overview, members, configuration, plan, billing, audit (audit.read), usage (usage.read). **Tab is local useState, not in the URL** (no link straight to the plan tab).
  - overview.tsx: addresses, plan name, billing line (locked | pastDue | paid), template pins, config version, dates; close/export/delete (Dialog; delete needs typed subdomain).
  - members.tsx: member list, sign in as (support.signin). configuration.tsx: builder on the draft (config.edit; upgrades.run). audit.tsx: audit.list with filters.
  - plan.tsx (canWrite = plans.write): plan `<select>` + "Change plan" (no confirm); feature table with Switch on/Switch off/Use the plan; limits table default|plan|override|in force + "Remove override"; free-text limit key + number form. Defaults shown only for CONFIG_LIMIT_KEYS (@erp/config); limit keys are raw.
  - billing.tsx (canWrite = billing.override): dl facts state, pastDueSince, stage, restrictedAt, shutAt, shutDays, shutUntil, lockAt, daysLeft, graceDays, graceUntil. Edits all via `overrides.setGrace`: extend by N days (sets graceUntil from lockAt), grace days, shut days, fixed shut date (datetime-local). **Not shown: billingState, trialEndsAt, policy, effectivePolicy, override reason/by/at.** A trialing tenant therefore reads "Paid"; an ended card-less trial reads "Read-only" with "No payment is overdue".
  - usage.tsx: date range (default 30 days), SVG bar chart of api_calls, table with one column per metric; label `t('usage.metric.<m>',{defaultValue:m})`, so over.* columns show raw keys.
- Data: A/api.ts `api` (oRPC client typed by AdminContract), `queryClient` retry:false; query factories `xQuery()=queryOptions(..)`; `errorCode(e)`, `issuesOf(e)`; UNAUTHENTICATED event -> /login. Tenant changes invalidate ['tenants'] (overridesQuery key ['tenants','overrides',id], views/tenants/overrides-query.ts).
- UI parts from @erp/ui (packages/ui/src/index.ts): Table*, Dialog*, Input, Label, Button, Badge, Switch, Tabs*, Textarea (staff/roles.tsx, email/page.tsx), also Select, Form, Alert, Card, Skeleton, Sheet, Checkbox, Tooltip, sonner. Forms are plain `<form onSubmit>` + useState; selects are native `<select className="h-9 rounded-md border bg-transparent px-3 text-sm">`.
- Toast: A/routes/operations/toast.tsx (`Toast`, `ToastMessage`), used on /operations only; elsewhere inline `<p role="alert" className="text-sm text-destructive">`.
- Empty state: `EmptyState` in A/views/shell.tsx:119. Loading: `<span role="status">{t('common:loading')}</span>` (often `return null` in tenant tabs). No-permission: EmptyState (staff/roles.tsx:50, users.tsx:55) or alert (credits).
- Money: only formatMinor (credits/queries.ts). Dates: three styles: `toLocaleString(lang)` (billing, overview, credits), Intl medium UTC (tenants/list.tsx:132), medium+time UTC `useFormat()` (operations/format.ts). Dates are sent as `new Date(x).toISOString()` from `datetime-local` (local time).
- Texts: packages/i18n/locales/en.json (namespace `admin` from l.1420) and generated ar-XB.json (`pnpm i18n:test-language`; packages/i18n/test/i18n.test.ts:43 fails if stale). Languages: en, ar-XB only. Served at /locales/<lng>.json (apps/admin/vite.config.ts). `useTranslation('admin')`, shared `common:*`.
  - Existing: admin.plans, admin.design; admin.plansPage.{title,intro,failed,empty,name,key,status,features,tenants,statusValue.*,notFound,back,planIntro_one/_other,saveFailed,readOnly,feature,onPlan} (l.2252); admin.planTab.* (l.1850); admin.billingTab.{state,states.ok/grace/restricted/shut/locked,stage,stages.ok/past_due/restricted/shut,...,extend,failed,delay} (l.1882); admin.overview.{plan,billing,locked,pastDue,paid}; admin.usage.metric.*; admin.permissions.*.
  - Missing: any admin key for trials, offers, billing policies, limits report, presets; billingState values. Top-level namespace `limits` (l.3142) holds client refusals (rate, quota) only.
- Checks: tools/checks/literal-text.mjs covers apps/**/src and packages/{ui,blocks,runtime,builder}/src (NOT blocks-staff); logical-css covers apps and packages; design-colors includes blocks-staff/src. apps/admin/test/staff-catalog.test.ts: every staff permission has en + ar-XB label and description.

## 3. packages/blocks-staff
- Only src/index.ts and src/marker.ts. `registerStaffBlocks(_registry)` is empty: **no staff block exists**, no example, no tests. package.json depends only on @erp/blocks (no ui, i18n, react, api-contract-admin).
- Registered in A/blocks.ts (createRegistry, registerStandardBlocks, registerStaffBlocks), used for templates/tenant configuration builder; admin pages themselves are plain React routes.
- How standard blocks are made: docs/HOWTO.md (add a block), docs/BLOCKS.md, packages/blocks/src. Track TUI22/T19S is what would turn admin screens into `console.<screen>` staff blocks (first-cut l.59: cheapest after TUI08).
- STAFF_ONLY_MARKER checked by tools/checks/markers.mjs; staff-only code stays in blocks-staff, api-contract-admin, server-admin, apps/admin. T06B/T06C design says components in blocks-staff (part-06.md:704, 781); existing /plans is in apps/admin.

## 4. Tests
- e2e/admin/: connectors, credits, email, export-delete, operations, overrides, plans, signin, staff-roles, templates, tenants-list, tenants, upgrade-review, upgrades .spec.ts + helpers.ts.
  - helpers.ts: `ADMIN='admin.localhost:3001'`, `CLIENT`, `STAFF.{owner,support}` (owner@staff.test / support@staff.test, fixed TOTP secrets, made by `pnpm seed`), `signInStaff(page,'owner'|'support')` (email code from fake inbox + TOTP), `totpCode`, `emailStep`, `firstSignInStaff`.
  - e2e/helpers.ts: `call(page,ADMIN,'group.proc',input)` -> {status,data}; `unique(prefix)`, `tenantHost`, `apiSignIn(email,host)`, `signIn`, `browserFetch`, `runCron`.
  - plans.spec.ts: changes seeded plan `standard` and restores in `finally`; a new plan would stay and tenants.plans lists by key (comment at top). No plan delete exists. Uses `scanBoth(page,'plans'|'plan')`, `[data-plan]`, `[data-feature]`, `[data-slot=plan-features]`.
  - overrides.spec.ts: local `makeTenant(page,label)`, `overdueFor(tenantId,days)` (writes platform.tenant_billing via MIGRATOR_PLATFORM_DATABASE_URL), `openTab`; selectors `[data-slot="billing-state|billing-stage|billing-days-left|billing-lock-at|billing-shut-days|feature-source|feature-state"]`; button names "Switch off", "Extend", "Save the shut period"; support sees no plan buttons but may extend grace.
  - playwright.config.ts: workers 1, DB reset per run, viewport set to 1600x1000 in admin specs.
- e2e/a11y/admin.spec.ts: admin sign-in, tenants list, tenant detail (+members tab only), template versions, upgrade screen + change list, staff roles (+form), staff users (+form), operations. Plan/billing tabs, plans pages (only in admin/plans.spec.ts), credits, design are not in it (connectors.spec.ts scans too).
- RTL test language: `scanBoth(page,label)` (e2e/a11y/scan.ts:~40) scans in en, picks `ar-XB` in the header `select[aria-label]` (LanguageSwitch), checks html dir=rtl, scans, returns to en. e2e/rtl.spec.ts is client-side.
- Unit (apps/admin/test): page-data.test.tsx (real router, fake `createORPCClient`; `CALLS` list l.18-28 and `ANSWERS` must name every call a page makes: staff.me, tenants.*, overrides.get, staffRoles/Users.list, templates.*; no plans.*), shell-navigation.test.tsx, design-switch.test.tsx, staff-catalog.test.ts, template-source.test.ts, upgrade-choices.test.ts; also src/views/shell.test.tsx, src/routes/credits/queries.test.ts, src/routes/operations/page.test.tsx.
- `removeSupportStaff` is not an e2e or admin-app helper: packages/server/test/support/staff-member.ts; server tests that call `supportStaffMember()` must `afterAll(removeSupportStaff)` (shared DB; enforced by staff-member.test.ts).
- API tests already present: packages/server-admin/test/plans/{plans,billing-policies}.test.ts, trials/trials.test.ts, overrides/set-stage.test.ts, settings-presets/setting-presets.test.ts.

## 5. The put-off specs and where the code differs
Note: the two step files named are NOT the screen specs; steps were renumbered when screens were removed (autobuild/archive/T06B/SPEC.md:192, T06C/SPEC.md:160).
- archive/T06B/steps/T06BS05.md = "Stripe calls and the stand-in" (update/preview/cancel/trial days; "No screen, no browser test"). Demands nothing of staff screens.
- archive/T06C/steps/T06CS09.md = "Isolation hardening of the limits". Only staff item: attack 9, limits.report unreachable from tenant host/client API. "No new screen."
- The real demands: "old T06BS05" (T06B/SPEC.md:189, Q6.33-35 l.63-70, Q6.42 l.104-110; UI_DEFERRED.md:34; design part-06.md:761-781) and "old T06CS09" (T06C/SPEC.md:93-96,158; UI_DEFERRED.md:38; part-06.md:698-705).

Demands, T06B: routes `plans`, `billing-policies`, `trials`; list/edit plans, policies, offers for three scopes; extend a trial with a reason; new fields in tenant plan and billing views; plan.tsx/billing.tsx show state, trial end, policy and the stage form (part-06.md:780); catalog texts; staff-only code in staff packages; components in blocks-staff.
Differences now:
1. Built since: /plans list and plan page (features only; plans.list/get/setFeature). Not built: plans.save/setLimit UI, create/retire.
2. billing-policies and trials routes: absent.
3. billing.tsx shows no billingState/trialEndsAt/policy/effectivePolicy/override; no stage form; uses setGrace (no reason, no future check) where Q6.34 puts dates with reason on setStage. Its "fixed shut date" and "extend" set until dates without a reason.
4. UI_DEFERRED.md:34 lists overrides.setStage; SPEC.md:189 does not (design does).
5. Overrides lacks close_at; a UI cannot tell from it for sure that a `restricted` tenant is a card-less trial (infer: billingState restricted + trialEndsAt set + pastDueSince null). no_trial is the server's answer.
6. Components: design says blocks-staff; package is empty and /plans lives in apps/admin.

Demands, T06C: route apps/admin/src/routes/limits: per tenant and limit key how often a limit would have acted in 1..30 days, link to the tenant's plan view (where setLimit raises it); `over.*` in the tenant's usage view; components in blocks-staff.
Differences: no route; `over.*` already appear in usage.tsx as raw-key columns (generic metrics); no URL reaches the plan tab; report rows carry planKey but no limit value.
Also UI_DEFERRED.md:39 (T06D): staff usage view shows metered amounts reported for the month; usage.daily has no such field. UI_DEFERRED.md:56 (T08ES15), :67 (T09FS11), :88 (T12C) ask limit keys in the staff plan tab (tab already takes any key by free text). Known quota keys: QUOTA_KEYS (packages/api-contract/src/quota.ts:23); rate keys rate.tenant/user/key/portal (packages/server/src/limits/rate.ts:195); CONFIG_LIMIT_KEYS (packages/config/src/limits.ts:25).

Demands, TSET (archive/TSET/SPEC.md "Screens for later" l.83-88; UI_DEFERRED.md:282; Q37.123 l.43-47): staff presets per plan and named, per module, values validated against the declarations; assign a named preset to a workspace; procedures staff.settingPresets.*. (UI_DEFERRED row adds "with the values validated against the declarations"; the tenant row :281 asks layer display, version check, reset.)
Differences: all four procedures exist (the SPEC names match; list is `.list`); no declarations API for staff; no read of a workspace's assignment; no list of preset names without querying one; no version check on preset writes.
