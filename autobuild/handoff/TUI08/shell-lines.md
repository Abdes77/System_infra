# Track TUI08: entries for the shell's registry (S16b; main has no registerShellEntries, nothing changed)

Source: apps/client/src/views/plan-pages/entries.ts (PLAN_ENTRIES). Feature module settings is sold apart in S16b's brief: soldApart { aboutKey }.

Line for the shell: key billing, place user, label billing:links.billing, route /billing, feature core, right billingUser, order 20 (10 is the builder's; registered in packages/server/src/procedures/billing.ts) (register the entry only; the route stays in router.tsx)
Line for the shell: key usage, place settings, label billing:links.usage, route /settings/usage, feature core, right manageMembers, order 20
Line for the shell: key modules, place settings, label billing:links.modules, route /settings/modules, feature settings.module, right customize, order 30

The cost of a locked module is not proven until these are registered (locked.tsx shows no price).

## Rows of autobuild/UI_DEFERRED.md that are done (the chain session strikes them)

- T06BS05: staff pages /plans, /plans/$planKey, /billing-policies, /trials and the billing fields of the customer's plan and billing tabs are built.
- T06BS10: /billing with plan and seat change, preview and confirm, trial days and "Add payment"; signup shows the offer's terms and the code step.
- T06CS07: /settings/usage is built.
- T06CS09: staff page /limits and the over.* metrics in the customer's usage tab.
- TSETS07 (both rows): the module settings form for customers; presets and named presets for staff (/setting-presets, preset on the plan tab).
- T09FS11, one row only (admin plan tab): datasources.calls_month and imports.schedules are offered in apps/admin/src/views/tenants/plan.tsx. The other T09FS11 rows stay.
- Stays: T06DS03 (billedBeyond, metered amounts).
