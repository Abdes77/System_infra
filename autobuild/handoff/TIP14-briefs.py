import sys,json
R='/home/user/System_infra/autobuild/'
p=R+'steps/TIP14S04.md'; s=open(p).read()
A='''## Recipes (checked by reading against the code; where they differ from the points above, these hold)

**Seconds to save.** Sharing a sign-in saves about 1 s; the cost is the wait in "Data on devices": `setDeviceCopy` polls until the server's 30 s copy of a tenant's features has run out. Switch off in `afterAll`, as e2e/device/settings.spec.ts:20-27 does: `let deviceCopyOn = false;`, set to `true` before `setDeviceCopy([DEVICE_HOST], true)`, no `try/finally` in the test, and `test.afterAll(async () => { if (!deviceCopyOn) return; test.setTimeout(120_000); await setDeviceCopy([DEVICE_HOST], false); });`. The last test asks nothing of acme for over 30 s, so the switch shows at once. The new test goes directly after "a record form in a drawer…"; the device test stays second to last, the read-only test last; no acme test after the device test. Every assertion and scan stays. The first wait is 0 to 30 s by chance: measure the wall-clock seconds of the same command before and after and give the device test's own time both times; if only that first wait explains a rise, say so and measure once more.

**Samples by `page.route`.** Set the route after `signIn` and before the one `page.goto` of the record page (a route switches the browser cache off).

```ts
const SAMPLE_PANELS = `
;(() => {
  const loads = (window.__panelLoads = {});
  const sample = (key, order, label, { needs, failsOnce = false } = {}) => {
    let fail = failsOnce;
    loads[key] = 0;
    registerRecordPanel({ on: 'customer', key, order, needs, feature: 'core',
      labelKey: 'records:module_panels.settings.' + label,
      Component: async () => {
        loads[key] += 1;
        if (fail) { fail = false; throw new Error('sample'); }
        return { default: () => 'Sample ' + key };
      } });
  };
  sample('first', 10, 'on'); sample('second', 20, 'order');
  sample('third', 30, 'hidden', { failsOnce: true });
  sample('absent', 40, 'typeId', { needs: { fields: ['no_such_field'] } });
})();
`;
await page.route('**/packages/blocks/src/panels.ts*', async (route) => {
  const url = new URL(route.request().url());
  url.hostname = '127.0.0.1'; // *.localhost does not resolve in Node
  const original = await route.fetch({ url: url.href });
  await route.fulfill({ contentType: 'text/javascript', body: `${await original.text()}\\n${SAMPLE_PANELS}` });
});
```

- Scope every locator to `page.locator('[data-slot="module-panels-block"]')`: the page's own `tabs` block has tabs and tab panels around it.
- `scanBoth` at the wide size, then `setViewportSize({ width: 360, height: 800 })` without a reload, then compare `document.documentElement.scrollWidth` with `clientWidth`; check once first that the page without samples does not scroll sideways at 360 px.
- In the existing test, attach `page.on('request')` before the `goto`.
- Point 6 allows the temporary picture spec too.

**module-panels.test.tsx.** `config()` of packages/runtime/test/render/helpers.tsx has `recordTypes: []` and `mountApp` uses `testRegistry()`, so the test could pass and prove nothing. Give a registry made with `createRegistry()` and `registerStandardBlocks()` and a configuration with the company type and `access.read.allow: true`; spy on `component` of `module_panels`. Counter-check in the same file: with one registered panel the block is drawn and the spy called. Replace ids of `useId` before comparing the HTML.

**Database test**, after crm-upgrade.test.ts:111-166: `createTestTenant()`; `commitVersion(getTenantDb(tenantId), actor, { source: 'provision', expectedVersion: null, pins: [{ templateId, version: 1 }], doc: { schemaVersion, objects: [] }, storage: 1 | 2 })`; `applyDraftOps`, `publish`; `upgrades.plan` and `upgrades.apply` take `{ tenantIds, target: { templateId, version: 2 } }`, both tenants in one call; the users' page from `loadAccess(...)`, `.config.pages`. Storage 2 is shown in test/upgrades/upgrades.test.ts:103-118. Expected: `company_detail` `merged` (storage 2) or `kept`, reason `overridden` (storage 1); `contact_detail` and `deal_detail` `changed`; nothing else.

**Pure test:** `diffBody(kind, base, edited)` (merge.ts:1303), `applyOps(target, ops)` with `patches: true` (ops.ts:205), `planUpgrade(current, target, choices?)` (diff.ts:195). Raise `rev` by hand on the three changed pages, as crm-inbox-upgrade.test.ts:49-65 does. For "keeps that at a next upgrade" version 3 must itself change `company_detail`, else the page is not in the plan and nothing is proven; make the second patch against the body and `rev` of version 2.

**Report lines** start at the beginning of the line, without bullet or backtick, with plain seconds (`Browser: client.spec.ts 143.2 s before, …`), not `2.4m`. The new test's title is in single quotes: `test('panels of modules on a record page'`.

'''
assert s.count('## Done when\n')==1
s=s.replace('## Done when\n',A+'## Done when\n')
old="by sharing one signed-in page between tests of the same person, or by fewer page loads."
assert s.count(old)==1; s=s.replace(old,"by the recipe below.")
P=R+'plan.json'; pl=json.load(open(P)); st=[x for x in pl['steps'] if x['id']=='TIP14S04'][0]
c=st['checks'][0]; print(c)
assert c['cmd'].count('pnpm test')==1
c['cmd']=c['cmd'].replace('pnpm test','test -f packages/config/test/templates/crm-panels.test.ts && test -f packages/runtime/test/render/module-panels.test.tsx && test -f packages/server-admin/test/crm-panels-upgrade.test.ts && pnpm test')
if '--dry' not in sys.argv:
    open(p,'w').write(s); open(P,'w').write(json.dumps(pl,indent=2,ensure_ascii=False)+'\n')
print('ok')
