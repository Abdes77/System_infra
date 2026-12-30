STATUS: BLOCKED

# TIP8S06: Several pins in the stores

The code of the step is built and its own tests pass. What blocks: **six existing test files write lists of pins that the frozen clause 7.16 refuses**, and this step may not change them (five are under `packages/server` and `packages/server-admin` in `protect`; the sixth is an existing test of `packages/config`, which the brief says passes unchanged). They fail alone too, every time, so no `pnpm verify` can end with 0 and **no whole verify was run**.

## What is wrong with the files

| File | What it does | Refused as |
| --- | --- | --- |
| `packages/config/test/server/layers.test.ts` (`memory: two companies share one text`) | provisions on a module without a base | `invalid_order` |
| `packages/server/test/packs/layers.test.ts` | the same | `invalid_order` |
| `packages/server-admin/test/layers/readers.test.ts` | the same | `invalid_order` |
| `packages/server/test/procedures/builder-data-sources.test.ts` | an upgrade that puts another template in the place of the pinned CRM template | `pin_removed` |
| `packages/server/test/procedures/builder-access-rules.test.ts` (through `builder-last-known.cases.ts`) | the same | `pin_removed` |
| `packages/server/test/procedures/builder-rollback-features.test.ts` | the same | `pin_removed` |

The run shows only `ValidationError` from `layersToPin`; the codes are read from the lists each file writes. The frozen cases `pin issues: a module or a pack without a base` and `pin issues: a pin of before that is gone, ahead of an older version` hold exactly these lists, so the code cannot give way. The first three files are from TIP8S05, written while a store took one pin; the other three are older.

## What unblocks it

The patch at the end of this report (also `.tmp/tip8s06-tests.patch`; `git apply --check` takes it on this working tree). It changes nine test files and no product code. Modules get an empty base under them; the three builder files start their workspace on their own template instead of moving it there. No assertion is dropped or loosened: the reader for country packs now stores the pack's pin for real instead of pretending it, `plan.pins` names the base too, and one case reads its module at the second place.

Proved in a copy of the repository outside the tree, since deleted: `packages/config/test/layers`, `packages/config/test/server/layers.test.ts`, `readers.test.ts`, `packs/layers.test.ts` and all of `packages/server/test/{procedures,permissions}`: 119 files, 1860 tests passed, 0 failed; biome is clean on the nine files. After an unused import was removed from it, `builder-rollback-features.test.ts` ran once more: 27 passed.

Needed from the chain session: apply the patch, or take these nine paths out of `protect` for this step. Then one whole `pnpm verify`.

## Built

- `PINS_MAX` 40; `packages/config/src/pins.ts` with `pinIssues`, exported from `@erp/config`.
- `layersToPin` of `tenant-store.ts`, called by `commitVersion` of both stores, refuses in the order of 7.16: number, unknown version, then `pinIssues` against the pins read under the lock. Only then are layers composed.
- `docs/contracts/configuration.md`: the sentence in 3.7, step 3, and the corrected deviation on 7.10 and 10.7, under one record line. Read in `compose.ts`: the whole text takes the neutral words, not the one word alone, and a text in `settings` has no limit; the sentence says both.

## Done when

1. **The new test files and the changed `lifecycle.test.ts` pass with the counts: yes.** `pnpm exec vitest run packages/config/ packages/server-admin/test/upgrades packages/server-admin/test/contract` (the gate's command): `pin issues:` 11 (7 wanted), `stored: storage 1` 8, `stored: storage 2` 8. The slowest test of `stores.test.ts` took 125 ms.
2. **`pnpm verify` exits 0: no.** Not run, for the reason above. `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side: 0, 0, 0.
3. **`node tools/checks/frozen.mjs`: yes**, `frozen ok: 60 frozen files match the manifest`. **All other tests of `packages/config` and `packages/server-admin/test/{upgrades,contract}` unchanged: all but one.** Of the 2320 tests in the run of point 1, only `memory: two companies share one text` is red.

Looked for further files of this kind: every test file under `packages/*/test` and `tools` that calls `commitVersion` or `applyUpgrade`, with the folders `isolation`, `finance`, `billing`, `schedule` and `print` of `packages/server/test`: 276 files, 8526 tests passed, 5 files red, the five in the table outside `packages/config`. The rest of the repository, the browser tests and the KPI runs were not run, so a red test that comes from the merged main (44b7b2e62c) could still be there.

Rule 14: nothing generic, no search.

Deviations:
- `lifecycle.test.ts` changes in one more place than the brief says: the `beforeAll` of the store part also publishes the fixture `nested-nav-template`. The case of two bases needs a second published base; the old case was refused for its number before anything was looked up.
- `packages/config/src/index.ts` (the export of `pinIssues`) and `tools/contract-frozen.json` (written by `pnpm contract:record`) are not under "Owns".

Skipped: none.

For other tracks:
- **A rollback of a module is not guarded yet.** Until TIP8S07 a rollback can take a module or a pack away, or lower it, while the company has data in it. This branch does not go to `main` before the closing.
- A company's list of pins starts with a base, and an upgrade never takes out a template that is pinned. A test that needs a template of its own starts its workspace on it.

For the chain session:
- TIP8-F06-1: the six files above, with the patch below.
- TIP8-F06-2 (for TIP8S07 and TIP8S11): `builder-rollback-features.test.ts` rolls back between versions of a base, which must go on as today. With the patch its template stays a base.
- TIP8-F06-3 (for TIP8S08): the stores now accept several pins, so TIP8-F05-1 can really happen: `planUpgrade` shows the other layers as they were composed before the upgrade.

## The patch

```diff
--- a/packages/config/test/layers/publish.ts
+++ b/packages/config/test/layers/publish.ts
@@ -54,6 +54,19 @@
   return found as unknown as Record<string, any>;
 }
 
+/** A base without objects under a key of its own: what every list with a module or a pack starts with. */
+export function emptyBase(): RawLayer {
+  return {
+    templateId: newId(),
+    version: 1,
+    kind: 'base',
+    key: `base_${newId().replaceAll('-', '').slice(-10)}`,
+    doc: { schemaVersion: 2, objects: [] },
+    manifest: null,
+    pack: null,
+  };
+}
+
 export interface OwnSamples {
   alpha: RawLayer;
   beta: RawLayer;
--- a/packages/config/test/server/layers.test.ts
+++ b/packages/config/test/server/layers.test.ts
@@ -168,13 +168,13 @@
   });
 
   it('memory: two companies share one text', async () => {
-    const list = pins(own.alpha);
+    const list = pins(plain, own.alpha);
     const [a, b] = [await tenantWith(EMPTY, list), await tenantWith(EMPTY, list, 2)];
     asked();
     const [mine, theirs] = [await loadConfigInput(a.tenantId), await loadConfigInput(b.tenantId)];
     expect(asked()).toEqual([]);
-    expect(text(mine.layers[0])).toContain('All units');
-    expect(mine.layers[0]).toBe(theirs.layers[0]);
+    expect(text(mine.layers[1])).toContain('All units');
+    expect(mine.layers[1]).toBe(theirs.layers[1]);
   });
 
   it('memory: another version of the pack gives another text', async () => {
--- a/packages/server-admin/test/layers/readers.test.ts
+++ b/packages/server-admin/test/layers/readers.test.ts
@@ -1,7 +1,7 @@
 // The readers of a company's layers in the staff app get the composed text (Q48.804; docs/design/
 // part-48.md D3): the plan of an upgrade in its three places, the roles a restore compares, and the
-// names an import profile is judged by. Each tenant is pinned to a sample module, whose texts hold
-// placeholders for words; a store takes one pin until TIP8S06, so the words are the neutral ones.
+// names an import profile is judged by. The tenant is pinned to a base and a sample module, whose texts
+// hold placeholders for words; it has no pack, so the words are the neutral ones.
 // Version 2 changes one text: a plan against the raw version would list every object with a word.
 import type { ChangeItem, Pin } from '@erp/config';
 import { commitVersion } from '@erp/config/server';
@@ -11,6 +11,7 @@
 import { afterAll, beforeAll, describe, expect, it } from 'vitest';
 import {
   changed,
+  emptyBase,
   objectOf,
   ownSamples,
   pinOf,
@@ -24,6 +25,7 @@
 
 const app = staffApp();
 const actor = { userId: null, staffId: newId(), requestId: 'layers-readers-test' };
+const base = emptyBase();
 const { alpha } = ownSamples();
 const next = changed(alpha, 2, (copy) => {
   objectOf(copy, 'alpha_units').body.title.en = 'Every $t(words:unit.one)';
@@ -42,13 +44,14 @@
 
 beforeAll(async () => {
   owner = await signInStaff('owner');
+  await publishLayer(base);
   await publishLayer(alpha);
   await publishLayer(next);
   ({ tenantId } = await createTestTenant());
   await commitVersion(getTenantDb(tenantId), actor, {
     source: 'provision',
     expectedVersion: null,
-    pins: [pinOf(alpha)],
+    pins: [pinOf(base), pinOf(alpha)],
     doc: { schemaVersion: 2, objects: [] },
   });
 });
@@ -71,7 +74,7 @@
     expect(shown).toContain('All units');
     expect(shown).not.toContain('$t(words:');
     expect(plan.items).toMatchObject([PAGE]);
-    expect(plan.pins).toEqual([target]);
+    expect(plan.pins).toEqual([pinOf(base), target]);
     expect(plan.issues).toEqual([]);
   });
 
--- a/packages/server/test/packs/layers.test.ts
+++ b/packages/server/test/packs/layers.test.ts
@@ -2,42 +2,30 @@
 // come from the composed layers (Q48.804): the field for the class of a unit has the classes of the
 // industry pack beside the neutral one.
 import { commitVersion } from '@erp/config/server';
-import { getTenantDb, type TenantReadTx } from '@erp/db';
+import { getTenantDb } from '@erp/db';
 import { createTestTenant, purgeTenant } from '@erp/db/testing';
 import { afterAll, beforeAll, expect, it } from 'vitest';
-import { ownSamples, pinOf, publishLayer } from '../../../config/test/layers/publish.ts';
+import { emptyBase, ownSamples, pinOf, publishLayer } from '../../../config/test/layers/publish.ts';
 import { publishedSchemaIn } from '../../src/packs/index.ts';
 
+const base = emptyBase();
 const { alpha, pack } = ownSamples();
+const actor = { userId: null, staffId: null, requestId: 'packs-layers-test' };
+const doc = { schemaVersion: 2, objects: [] };
 let tenantId = '';
 
 beforeAll(async () => {
-  await publishLayer(alpha);
-  await publishLayer(pack);
+  for (const layer of [base, alpha, pack]) await publishLayer(layer);
   ({ tenantId } = await createTestTenant());
-  await commitVersion(
-    getTenantDb(tenantId),
-    { userId: null, staffId: null, requestId: 'packs-layers-test' },
-    {
-      source: 'provision',
-      expectedVersion: null,
-      pins: [pinOf(alpha)],
-      doc: { schemaVersion: 2, objects: [] },
-    },
-  );
+  await commitVersion(getTenantDb(tenantId), actor, {
+    source: 'provision',
+    expectedVersion: null,
+    pins: [pinOf(base), pinOf(alpha)],
+    doc,
+  });
 });
 afterAll(() => purgeTenant(tenantId));
 
-/** `tx` where the published version pins the pack too: a store takes one pin until TIP8S06. */
-const withPack = (tx: TenantReadTx): TenantReadTx =>
-  ({
-    tenantId: tx.tenantId,
-    query: async (text: string, params?: unknown[]) =>
-      (await tx.query(text, params)).map((row) =>
-        Object.hasOwn(row, 'pins') ? { ...row, pins: [pinOf(alpha), pinOf(pack)] } : row,
-      ),
-  }) as unknown as TenantReadTx;
-
 it('reader: the schema for a country pack has the options of the class', async () => {
   const optionsIn = (schema: Awaited<ReturnType<typeof publishedSchemaIn>>) =>
     schema.types
@@ -46,6 +34,15 @@
       ?.options?.map((option) => option.id);
   const db = getTenantDb(tenantId);
   expect(optionsIn(await db.read(publishedSchemaIn))).toEqual(['other']);
-  const composed = await db.read((tx) => publishedSchemaIn(withPack(tx)));
-  expect(optionsIn(composed)).toEqual(['sam_transporter', 'sam_lift', 'other']);
+  await commitVersion(db, actor, {
+    source: 'upgrade',
+    expectedVersion: 1,
+    pins: [pinOf(base), pinOf(alpha), pinOf(pack)],
+    doc,
+  });
+  expect(optionsIn(await db.read(publishedSchemaIn))).toEqual([
+    'sam_transporter',
+    'sam_lift',
+    'other',
+  ]);
 });
--- a/packages/server/test/permissions/support.ts
+++ b/packages/server/test/permissions/support.ts
@@ -1,6 +1,7 @@
 // Helpers of the builder permission tests: the CRM workspace of the procedure tests with one
 // published tenant role per grant set (none, and each of the seven keys alone), and the `mover`
 // member, whose role a test sets to one of them.
+import type { Pin } from '@erp/config';
 import { getDraft } from '@erp/config/server';
 import { newId } from '@erp/db/id';
 import { withConn } from '@erp/db/testing';
@@ -99,12 +100,13 @@
 
 /**
  * The CRM workspace with the roles of `GRANT_SETS` published (by the admin, through the API).
- * `features`: overrides set before the app is made (a feature added later starts off).
+ * `features`: overrides set before the app is made (a feature added later starts off). `on`: the
+ * template it starts on, when not the CRM's.
  */
 export async function grantWorkspace(
-  options: { features?: Record<string, boolean> } = {},
+  options: { features?: Record<string, boolean>; on?: Pin } = {},
 ): Promise<GrantWorkspace> {
-  const ws = await crmWorkspace();
+  const ws = await crmWorkspace(undefined, undefined, options.on);
   if (options.features) await overrideFeatures(ws.tenantId, options.features);
   // The tenant-state cache's clock stands still: without it the state is read again 30 s after
   // the first request, and what a test changed meanwhile (a limit override) would reach the
--- a/packages/server/test/procedures/support.ts
+++ b/packages/server/test/procedures/support.ts
@@ -2,7 +2,7 @@
 // with one user per role, each signed in, and a client per user.
 import { join } from 'node:path';
 import type { ConfigDoc, ConfigObject, Pin } from '@erp/config';
-import { commitVersion } from '@erp/config/server';
+import { commitVersion, layersOf } from '@erp/config/server';
 import { getTenantDb, type TenantDb } from '@erp/db';
 import { withConn } from '@erp/db/testing';
 import { setUserRoles } from '@erp/permissions/server';
@@ -107,15 +107,25 @@
   return seededVersion;
 }
 
+const crmPin = async (): Promise<Pin> => ({ templateId: crm.id, version: await crmVersion() });
+/** The document of the seeded CRM template, for a test that publishes a template made of it. */
+export async function crmDoc(): Promise<ConfigDoc> {
+  const [layer] = await layersOf([await crmPin()]);
+  if (!layer) throw new Error('the CRM template is not published');
+  return layer.doc as ConfigDoc;
+}
+
 /**
  * A tenant provisioned on the seeded CRM template, with one member per role, on plan `plan`;
- * `extra` objects of the tenant's own are published with the role `limited`.
+ * `extra` objects of the tenant's own are published with the role `limited`. `on`: a template of the
+ * test that holds the CRM's objects, in its place; no later version may take a pinned one out.
  */
 export async function crmWorkspace(
   plan = 'standard',
   extra: ConfigObject[] = [],
+  on?: Pin,
 ): Promise<Workspace> {
-  const pin: Pin = { templateId: crm.id, version: await crmVersion() };
+  const pin = on ?? (await crmPin());
   const emails = Object.fromEntries(
     [...ROLE_NAMES, 'mover'].map((r) => [r, `${unique(r)}@example.test`]),
   ) as Record<RoleName | 'mover', string>;
--- a/packages/server/test/procedures/builder-data-sources.test.ts
+++ b/packages/server/test/procedures/builder-data-sources.test.ts
@@ -3,7 +3,7 @@
 // manages connections, and the feature `datasources.core`; `config.resolved` gives one to the
 // holders of its roles only, and to nobody with the feature off.
 import type { ConfigObject } from '@erp/config';
-import { applyDraftOps, commitVersion, getDraft, loadConfigInput } from '@erp/config/server';
+import { applyDraftOps, getDraft } from '@erp/config/server';
 import { newId } from '@erp/db/id';
 import { withConn } from '@erp/db/testing';
 import { afterAll, beforeAll, describe, expect, it } from 'vitest';
@@ -11,7 +11,7 @@
 import { testApp } from '../../src/testing.ts';
 import { type GrantWorkspace, grantWorkspace, overrideFeatures } from '../permissions/support.ts';
 import { unique } from '../request-path/support.ts';
-import { answer, crmWorkspace, type Member, ROLE_IDS, type Workspace } from './support.ts';
+import { answer, crmDoc, crmWorkspace, type Member, ROLE_IDS, type Workspace } from './support.ts';
 
 const sourceBody = (name = 'Orders') => ({
   name: { en: name },
@@ -45,9 +45,8 @@
 /** The CRM template with one data source more, published for this file. */
 const TEMPLATE = newId();
 const FROM_TEMPLATE = newId();
-async function publishTemplate(g: GrantWorkspace): Promise<void> {
-  const crm = (await loadConfigInput(g.ws.tenantId)).layers[0]?.doc;
-  if (!crm) throw new Error('the workspace has no template');
+async function publishTemplate(): Promise<void> {
+  const crm = await crmDoc();
   const doc = {
     ...crm,
     objects: [
@@ -69,17 +68,6 @@
     );
   });
 }
-/** Moves the workspace to that template (a tenant has one pin); its own objects stay. */
-async function pinTemplate(g: GrantWorkspace): Promise<void> {
-  const view = await getDraft(g.ws.db);
-  if (!view || view.open) throw new Error('the workspace has no configuration, or an open draft');
-  await commitVersion(g.ws.db, seedActor, {
-    source: 'upgrade',
-    expectedVersion: view.baseVersion,
-    pins: [{ templateId: TEMPLATE, version: 1 }],
-    doc: view.doc,
-  });
-}
 
 function on(g: GrantWorkspace) {
   /** `draftApply` as the mover on the current draft; the draft before the call. */
@@ -128,13 +116,13 @@
 let off: GrantWorkspace;
 let keyed: GrantWorkspace;
 beforeAll(async () => {
-  off = await grantWorkspace({ features: { 'workflows.core': true } });
+  await publishTemplate();
+  const on = { templateId: TEMPLATE, version: 1 };
+  off = await grantWorkspace({ features: { 'workflows.core': true }, on });
   keyed = await grantWorkspace({
     features: { 'workflows.core': true, [DATA_SOURCES_FEATURE]: true },
+    on,
   });
-  await publishTemplate(off);
-  await pinTemplate(off);
-  await pinTemplate(keyed);
 }, 180_000);
 afterAll(async () => {
   await off?.discard();
--- a/packages/server/test/procedures/builder-rollback-features.test.ts
+++ b/packages/server/test/procedures/builder-rollback-features.test.ts
@@ -5,14 +5,13 @@
 // VALIDATION `feature_off` at `objects.<id>`, the key as its `message`, and writes nothing. Parts that
 // only come back pass, and so does an object the target version does not have. `builder.role_apps`,
 // which governs layout, is not asked. Everyone is asked, staff without a user too (TUI02-F3). Through the API in both storages, and on `rollbackFeatureIssues`.
-import type { ConfigDoc, EffectiveConfig } from '@erp/config';
+import type { EffectiveConfig } from '@erp/config';
 import {
   applyDraftOps,
   commitVersion,
   getDraft,
   getPublished,
   listVersions,
-  loadConfigInput,
   publish,
   rollback,
 } from '@erp/config/server';
@@ -44,7 +43,7 @@
   restore,
   update,
 } from './builder-last-known.cases.ts';
-import { crmWorkspace, DEAL, type Member, type Workspace } from './support.ts';
+import { crmDoc, crmWorkspace, DEAL, type Member, type Workspace } from './support.ts';
 
 const ACCESS_KEYS = [ACCESS_RULES_FEATURE];
 const actor = { userId: null, staffId: null, requestId: 'builder-rollback-features' };
@@ -261,9 +260,7 @@
   const others = Object.fromEntries(GOVERNING_KEYS.map((k) => [k, k !== feature]));
 
   beforeAll(async () => {
-    ws = await crmWorkspace();
-    const crm = (await loadConfigInput(ws.tenantId)).layers[0]?.doc as ConfigDoc | undefined;
-    if (!crm) throw new Error('the workspace has no template');
+    const crm = await crmDoc();
     const laid = (all: typeof grown, body: (o: Governed) => Body) =>
       all.map((o) => ({ id: o.id, kind: o.kind, key: o.key, rev: 1, body: body(o) }));
     const bare = laid(spare, (o) => o.bare);
@@ -288,7 +285,7 @@
         );
       }
     });
-    await upgrade(1);
+    ws = await crmWorkspace(undefined, undefined, { templateId: TEMPLATE, version: 1 });
     if (storage === 2) await toRows(ws.db);
     expect(await storageOf(ws.db)).toBe(storage);
     await withFeatures(others);
--- a/packages/server/test/procedures/builder-last-known.cases.ts
+++ b/packages/server/test/procedures/builder-last-known.cases.ts
@@ -11,7 +11,7 @@
 // calls the cases. The objects are those of `builder-rollback-features.test.ts` too, which
 // holds `builder.rollback`.
 import type { ConfigObject } from '@erp/config';
-import { commitVersion, getDraft, loadConfigInput } from '@erp/config/server';
+import { commitVersion, getDraft } from '@erp/config/server';
 import { getTenantDb } from '@erp/db';
 import { newId } from '@erp/db/id';
 import { withConn } from '@erp/db/testing';
@@ -28,6 +28,7 @@
 import { overrideFeatures } from '../permissions/support.ts';
 import { unique } from '../request-path/support.ts';
 import {
+  crmDoc,
   crmWorkspace,
   DEAL,
   type Member,
@@ -630,11 +631,8 @@
     }
 
     beforeAll(async () => {
-      ws = await crmWorkspace();
-      // The workspace's template with two more objects, which have governed parts of their own.
-      const crm = (await loadConfigInput(ws.tenantId)).layers[0]?.doc;
-      const view = await getDraft(ws.db);
-      if (!crm || !view) throw new Error('the workspace has no template');
+      // The CRM template with more objects, which have governed parts of their own.
+      const crm = await crmDoc();
       const objects = [
         ...crm.objects,
         ...below.map(({ id, kind, key, held }) => ({ id, kind, key, rev: 1, body: held })),
@@ -653,12 +651,7 @@
           [TEMPLATE, JSON.stringify({ ...crm, objects })],
         );
       });
-      await commitVersion(ws.db, actor, {
-        source: 'upgrade',
-        expectedVersion: view.baseVersion,
-        pins: [{ templateId: TEMPLATE, version: 1 }],
-        doc: view.doc,
-      });
+      ws = await crmWorkspace(undefined, undefined, { templateId: TEMPLATE, version: 1 });
       if (storage === 2) await toRows(ws.db);
       expect(await storageOf(ws.db)).toBe(storage);
       // With every key, the tenant publishes its own objects and its change of a template object.
```
