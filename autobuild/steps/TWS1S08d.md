# TWS1S08d · The website of a company that does not pay: a staff setting

## Outcome

Staff choose, for a plan or for one company, what happens to the websites of a company that does not pay: as today, online also after access is shut, or offline as soon as access is restricted (order 977, the owner on C45-6: "this should be possible to change from the settings, including having them keep the website"). Without a choice nothing changes.

## Needs from TWS7 and TWS18

Nothing new. From main 4117a99956, merged before this step: packages/server/src/settings-module/preset.ts (`presetNameOf`). From TWS1S08c: `fileRoutes` as it leaves them.

## Read

- docs/OPEN_QUESTIONS.md, C45-6; docs/HOWTO.md, "Declare a module setting"; autobuild/SPEC.md, Q45.106, Q45.107, Q45.115, Q45.116
- packages/server/src/sites/serve.ts (whole), pages.ts (`SITE_MODE_KEY`, the key of a kept page); `billing_state` in packages/db/migrations/platform/0641_billing_state.sql
- packages/server/src/settings-module/ (preset.ts, modules.ts, resolver.ts, store.ts), packages/server/src/shell/settings.ts (`modules.locked`, the example of a value staff alone set), packages/server/src/procedures/settings.ts, packages/server-admin/src/procedures/setting-presets.ts, `inheritedSends` in packages/server-admin/src/restore/intake.ts (a preset read without the tenant's rows)

## Owns

- packages/server/src/sites/ settings.ts (new), serve.ts, index.ts; packages/server/src/settings-module/ modules.ts, store.ts (`editableDeclaration` only); packages/server/src/procedures/settings.ts (`viewOf` only)
- packages/server/src/tenant-payments/seams.ts; packages/server/test/tenant-payments/prepare.test.ts, packages/server/test/isolation/payments.test.ts (append); docs/ARCHITECTURE.md, docs/HUMAN_TODO.md (only the lines of item 9)
- packages/settings-registry/src/define.ts; packages/i18n/locales/en.json, ar-XB.json; docs/SETTINGS.md (generated); docs/RUNBOOK.md (one section); docs/DECISIONS.md (end)
- packages/server/test/sites/ unpaid.test.ts (new), gate.test.ts, order.test.ts, keep.test.ts; packages/server/test/isolation/sites.test.ts (append); packages/server/test/procedures/settings-module.test.ts, packages/server/test/settings-module/registry.test.ts, packages/settings-registry/test/define.test.ts

## Do not change

packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs (track TWS7); packages/server/src/sites/door/**, packages/server/src/images/** (track TWS18): no change, no copy, no stand-in. A name that is missing there is reported under `For the chain session:` with what it stops, never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

**What is there.** The gate (`pass` in serve.ts) goes: host, switch, runtime, features, `runtime.status` other than `active` is `closed`, then `runtime.billing.stage`: `ok` and `past_due` serve, `restricted` (day 14) serves with `siteMode` `presentation`, `shut` (day 30) is off, then the site's own status. A company closed by staff or at the end of an unpaid trial has the *state* `closed` beside the *stage* `shut`; the status is asked first, so it never reaches the stage. **That order stays**: the setting is asked after `closed` and before the site's status, so it can bring back neither a closed or deleted company, nor a switch or feature that is off, nor a site that is paused or that staff stopped.

1. **The setting**, in sites/settings.ts (it imports `@erp/settings-registry` only): module `sites`, key `unpaid.website`, `f.choice`, default `until_shut`, `scopes: ['preset']`, not `tenantEditable`, `staffOnly: true` (item 4), texts under `admin:siteUnpaid`. The help text says that nothing new is taken after the shut and that a closed company's sites are offline with every choice.

| | `restricted` | `shut` |
| --- | --- | --- |
| `until_shut`, as today | online, `presentation` | offline |
| `keep` | online, `presentation` | online, `pages` |
| `until_restricted` | offline | offline |

   Offline is the plain 404 of every other "off", for all addresses at once: pages, style, pictures, sitemap, robots.txt, ticket, private links, forms. Online in `shut` is all of them as in `restricted`, a private link for what is left of its 7 days; only what sends something is refused (item 3).
2. **Where staff set it.** The preset layer, nothing new: `staff.settingPresets.set` with the preset `plan:<plan>` for every company of a plan, or a named preset given to one company with `staff.settingPresets.assign`; permission `plans.write`, both in the staff audit (which preset and setting; the value is redacted there). For all companies there is only the default in the code or each plan's preset. No tenant value can exist: `settings.module.set` refuses it, and this step never reads the tenant's rows.
3. **`siteMode` gets a third value, `pages`**: online after the shut. Parts find it in `site.mode` as they do today, and it is in the key of a kept page already. **`aroundSite` refuses every `POST` then**, after the part's key and before the limit, with 403, `{ "code": "site_presentation_only" }`, `no-store`; the route is not called. `SiteRoute` gets `goesOn?: true` for a `POST` that only ends or gives back (a withdrawal, a visitor's cancelling): it is let through in `pages`. No route has it today. So nothing depends on each later endpoint remembering the shut, and neither the door nor `stage.ts` changes. There is no form endpoint yet (`DOOR_RULES` is empty): the sentence for people is TWS8's.
4. **The customer neither changes nor reads it.** `settings.module.get` shows a customer's administrator today also what only staff set, value and source. `defineSetting` gets `staffOnly?: boolean` (default false; true needs `scopes` to be exactly `['preset']`, else `SettingDeclarationError`), kept in the declaration. `viewOf` leaves such settings out of `settings` and `issues`, and out of `hash` (`hashValue` of the values shown: three choices are guessed from a hash at once); a module with nothing left to show answers as an unknown one. `editableDeclaration` answers not found for them. For every module without such a setting the answer stays byte for byte, the hash too; `shell.modules.locked` stays as it is.
5. **Reading it.** In `pass`, only for `restricted` and `shut`, so a site whose company pays costs nothing more: `presetNameOf(tenantId, runtime.planKey)`, `platformApi().module_setting_presets_of(name)`, the rows of module `sites`, `resolveSetting`. Two small platform calls; **not** `createModuleSettingsReader`, which also reads the tenant's database, and a visitor of a shut site must not wake that. Kept in the gate for `SITE_RUNTIME_TTL_MS` (20 s) under tenant **and** plan key: with the network's 60 s a change shows within 80 of the 90 s (Q45.107), and a changed plan does not wait twice. Each process has its own memory and needs no signal; staff write in another process anyway.
6. **When it cannot be read.** A stored value that is not valid: the default, with one `console.warn` of tenant, key and reason, never the value. A database that does not answer throws, is not kept, and is a 5xx as for every other step of the gate: the network goes on showing what it has, and a kept site is not switched off by an error.
7. `why` gets `restricted` for the second kind of off; `shut` stays.
8. **docs/RUNBOOK.md**, "The website of a company that does not pay": the three choices; how to set them for a plan and for one company; that a named preset takes the place of the plan's **whole** preset, so the plan's other rows are copied into it first; that its name stands in the customer's export (`tenant_overrides.setting_preset`), so it says nothing about payment; that a failed payment never closes a company, so `keep` holds until staff close it, change the setting or stop the site.
9. **The address question of the tenant's payments** (track TWS9 left it for TWS1). In packages/server/src/tenant-payments/seams.ts a function takes the place of `noAddress`: true only when the gate's `live(hostname)` answers `open`, its site belongs to **that** tenant and its mode is not `pages`; an unknown host, every kind of off and another tenant's site are false; a failed reading throws. It uses one gate for the process (the one the routes have, if it can be shared without a circle of imports). `isActiveSiteAddress` of sites/host.ts is not enough: it says yes for a site that is off. Loopback names get what the gate says, nothing special. `payments.tenant` stays off. The head of seams.ts, the sentence in docs/ARCHITECTURE.md (tenant payments) and the line in docs/HUMAN_TODO.md follow.

## Done when

- `pnpm test packages/server/test/sites/unpaid.test.ts` passes, on a clock of the test, calls counted: each choice, no row and an invalid row with each of `ok`, `past_due`, `restricted`, `shut`, through `live` and `open`; **closed is offline with every choice**, closed by staff and by a trial that ended unpaid, and so are a deleted company, the switch, the feature, a paused and a stopped site (the preview of a paused one as today); the choice from the plan's preset, from a named one that wins over it, and from the plan after a change of plan; a change seen at 20 s and not before, both ways; `ok` and `past_due` ask for no preset; in `restricted` and `shut` 200 requests one after another ask once in 20 s, and an offline shut site reads nothing of the tenant's database; a failed read throws, is not kept, and the next one works; a row planted in `tenant.module_settings` changes nothing.
- `pnpm test packages/server/test/sites/gate.test.ts packages/server/test/sites/order.test.ts packages/server/test/sites/keep.test.ts` passes: `until_restricted` is one more line of the list of "off"; with `keep` in `shut` every `GET` of the list answers as in `restricted`, each `POST` is the 403 and its route saw nothing, one with `goesOn` is called, and in `restricted` both are called; a page kept as `presentation` is not given out as `pages`.
- `pnpm test packages/server/test/isolation/sites.test.ts` passes, with a new case: two companies, both shut, sites with the same ids, `keep` for one only: asked in turn and at once, the other is always the plain 404; then the choices changed round.
- `pnpm test packages/settings-registry/test packages/server/test/settings-module packages/server/test/procedures/settings-module.test.ts packages/server/test/isolation/settings-module.test.ts packages/server/test/assistant/setting-card.test.ts packages/server-admin/test/settings-presets` passes: an administrator of a company with `keep` finds neither key, value, issue nor another hash, and can neither set nor reset it; staff can set each choice and no other value.
- `pnpm test packages/server/test/tenant-payments packages/server/test/isolation/payments.test.ts` passes, with new cases on the shipped function: the own site that is online is accepted; refused are another tenant's, a pending, unknown and removed name, a paused, stopped and never published site, the switch and the feature off, `restricted` with `until_restricted`, `shut` with `keep`, a tenant of another region.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass (`pnpm i18n:test-language` and `pnpm settings:docs` were run); docs/DECISIONS.md has the lines below; the report has `Verify: exit 0`.

Test files run side by side on one database: a test writes named presets of its own (or `plan:` of a plan of its own) and removes them by the preset's name. `dropPresets(['sites'])` of settings-module/rows.ts would remove those of other files. The one old test that changes: the exact list of imports in registry.test.ts gets `../sites/settings.ts`; the report says so.

## Lines for docs/DECISIONS.md

- (order 977, C45-6) `sites.unpaid.website`, a staff setting on the preset layer: `until_shut` (default, unchanged), `keep`, `until_restricted`. A closed company, a stopped or paused site and every switch win over it.
- (deviation from "forms included" of C45-6, for `keep` after the shut only) only the pages stay; whatever is sent is refused in one place, because nobody of a shut company can read or answer it. A withdrawal and a cancelling go on (`goesOn`).
- (Q45.115) `siteMode` has a third value, `pages`: shop and booking take something new only when it is `open`, forms unless it is `pages`.
- (Q37.123) a setting may be `staffOnly`: `settings.module.get` does not show it. `shell.modules.locked` stays visible.

## For the reviewer

You did not see the work and try to break it. Look for a closed, deleted or stopped company that is online with `keep`; for a `POST` that reaches a route after the shut, by another method, path or a kept answer; for a company that gets another's choice, or its old plan's; for a way a customer reads or changes the value (the view, its hash, the issues, an error, the assistant, a planted row); for a change that shows after more than 90 s; for a read more at a site whose company pays; for a payment's way back to a site that is off or another tenant's. You never run a full verify (order 1007): you repair a small fault, run the chosen tests, typecheck, lint and check, and say so.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts).
- When all code is final, in this order: the chosen tests of "Done when", `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; only when all are green one full `pnpm verify` to its end. It lasts about 65 minutes and nothing runs beside it (no test, build, server or browser). Before it: drop the database `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, and `pnpm test apps/client/test/page-data-settings.test.tsx` until it is green (a cold cache turns it red). Then in the background: `mkdir -p .tmp; nohup setsid sh -c 'pnpm verify; echo "VERIFY EXIT $?"' > .tmp/verify-TWS1S08d.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S08d.out; do sleep 10; done'; tail -n 40 .tmp/verify-TWS1S08d.out`. The report carries the line `Verify: exit 0 in <n> s`, at the start of a line and only when it is true; the gate asks for it. Code changed afterwards: run it again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', inbox/ai/kpi.test.ts KINB9, schedule.test.ts 'TSCH attack 10', tools/db/prune-test-tenants.test.ts. Run such a file alone, name it in the report, run the full verify again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S08d: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

The report says under `For the chain session:` besides: TWS8 (no form drawn in `pages`, and the sentence), TWS2 and TWS10 (take something new only in `open`; `goesOn` for the visitor's cancelling and the withdrawal on the site); TUI08 (its staff presets page is where this setting gets a screen; its `settings.module.list` for customers leaves `staffOnly` out).

## Out of scope

Selling during the trial (C45-8); a screen (staff have the procedures until TUI08's page of presets is there); orders, bookings or forms after the shut; what the company's own people may do in `restricted` and `shut` (S09, `stage.ts`); the withdrawal by the link in the order's mail, which needs no site (TWS10); a setting for one site of several.
