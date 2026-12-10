// Frozen contract test: docs/contracts/configuration.md §10.7 with §7.7 and §7.15 (R17). Template
// upgrades of real tenants: the scenario of R17 end to end, several tenants in one call, a failing
// tenant that stops nobody and is reported, the rebase of an open draft, rollback per tenant, and
// staff's choices on merged patch overrides, each tenant judged with its own (design part 4, 3.4).
import { effectiveConfig } from '@erp/config';
import {
  applyDraftOps,
  getDraft,
  getPublished,
  listVersions,
  publish,
  rollback,
} from '@erp/config/server';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addedTrace,
  CRM,
  docOf,
  id,
  invalid,
  layerOf,
  NAV,
  publishFixtures,
  publishVersion,
  purgeTenants,
  refuses,
  STAFF,
  staffActor,
  tenantWith,
  traceOf,
  userActor,
} from '../../../config/test/contract/helpers.ts';
import { applyUpgrade, type UpgradeOutcome } from '../../src/config/index.ts';

const P1 = { templateId: CRM, version: 1 };
const P2 = { templateId: CRM, version: 2 };
/** Version 3 changes the type of the field notes: no tenant can take it (§4.4, §4.5). */
const P3 = { templateId: CRM, version: 3 };
const customized = () => docOf('tenant-customized');
const ids = (doc: { objects: { id: string }[] } | null | undefined) =>
  doc?.objects.map((o) => o.id);
const ok = (o: UpgradeOutcome | undefined) => o as Extract<UpgradeOutcome, { ok: true }>;

describe('applyUpgrade (§10.7)', () => {
  beforeAll(async () => {
    await publishFixtures('crm-template-v1', 'crm-template-v2', 'nested-nav-template');
    const v3 = docOf('crm-template-v2');
    const notes = v3.objects.find((o) => o.id === id('206')) as {
      rev: number;
      body: { type: string };
    };
    notes.rev = 2;
    notes.body.type = 'text';
    await publishVersion(CRM, 3, v3);
  });
  afterAll(() => purgeTenants());

  it('refuses the whole call for a bad list or an unknown target (§10.7)', async () => {
    const list = (n: number) => Array.from({ length: n }, () => newId());
    const range = invalid(['tenantIds', 'out_of_range']);
    await refuses(() => applyUpgrade([], P2, staffActor), range);
    await refuses(() => applyUpgrade(list(101), P2, staffActor), range);
    const unknown = { templateId: CRM, version: 99 };
    await refuses(
      () => applyUpgrade(list(1), unknown, staffActor),
      invalid(['target', 'unknown_template_version']),
    );
  });

  it('R17: a field the tenant added and a page it edited survive the upgrade (§10.7, §10.6, R17)', async () => {
    const t = await tenantWith(customized());
    const before = await traceOf(t);
    const [outcome] = await applyUpgrade([t.tenantId], P2, staffActor);
    expect(outcome).toMatchObject({ tenantId: t.tenantId, ok: true, version: 2 });
    expect(ok(outcome).plan.items).toEqual([
      { id: id('207'), kind: 'field', key: 'probability', change: 'added', toRev: 1 },
      {
        id: id('402'),
        kind: 'page',
        key: 'deal_list',
        change: 'kept',
        reason: 'overridden',
        fromRev: 1,
        toRev: 2,
      },
    ]);
    const published = await getPublished(t.db);
    expect(published).toMatchObject({
      version: 2,
      source: 'upgrade',
      pins: [P2],
      doc: { ...docOf('tenant-customized-on-v2'), schemaVersion: 2 },
    });
    const live = effectiveConfig({
      layers: [layerOf('crm-template-v2')],
      doc: published?.doc,
    }).objects;
    expect(live.find((o) => o.id === id('402'))).toEqual(
      customized().objects.find((o) => o.id === id('402')),
    );
    expect(ids({ objects: live })).toEqual(expect.arrayContaining([id('a01'), id('207')]));
    expect(ids({ objects: live })).not.toContain(id('301'));
    const added = await addedTrace(t, before);
    expect(added.audit).toMatchObject([
      { action: 'config.upgrade', staff: STAFF, detail: { version: 2, pins: [P2] } },
    ]);
    expect(added.events).toEqual([
      { topic: 'config.published', payload: { version: 2, source: 'upgrade' } },
    ]);
  });

  it('upgrades several tenants in one call, once each, and rolls back per tenant (§10.7, §7.15, R17)', async () => {
    const a = await tenantWith(customized());
    const b = await tenantWith(docOf('tenant-drawer'));
    const outcomes = await applyUpgrade([a.tenantId, b.tenantId, a.tenantId], P2, staffActor);
    expect(outcomes.map((o) => [o.tenantId, o.ok, ok(o).version])).toEqual([
      [a.tenantId, true, 2],
      [b.tenantId, true, 2],
    ]);
    expect(await rollback(a.db, staffActor, { toVersion: 1 })).toMatchObject({
      version: 3,
      source: 'rollback',
      pins: [P1],
    });
    expect(await getPublished(a.db)).toMatchObject({
      version: 3,
      pins: [P1],
      doc: { ...customized(), schemaVersion: 2 },
    });
    expect(await getPublished(b.db)).toMatchObject({
      version: 2,
      source: 'upgrade',
      pins: [P2],
      doc: { ...docOf('tenant-drawer'), schemaVersion: 2 },
    });
  });

  it('a failing tenant stops nobody, is reported and has nothing written (§10.7)', async () => {
    const good = await tenantWith(customized());
    const bare = await tenantWith(null);
    const other = await tenantWith({ schemaVersion: 1, objects: [] }, [
      { templateId: NAV, version: 1 },
    ]);
    const unknown = newId();
    const outcomes = await applyUpgrade(
      [bare.tenantId, good.tenantId, unknown, other.tenantId],
      P2,
      staffActor,
    );
    expect(outcomes.map((o) => [o.tenantId, o.ok ? o.version : o.code])).toEqual([
      [bare.tenantId, 'CONFLICT'],
      [good.tenantId, 2],
      [unknown, 'TENANT_NOT_FOUND'],
      [other.tenantId, 'CONFIG_FORMAT'],
    ]);
    for (const o of outcomes.filter((x) => !x.ok))
      expect(o).toMatchObject({ message: expect.any(String) });
    expect(outcomes[3]).toMatchObject({ issues: [{ path: 'target', code: 'not_pinned' }] });
    expect(await getPublished(bare.db)).toBeNull();
    expect(await listVersions(other.db)).toHaveLength(1);
  });

  it('a plan with issues fails that tenant with VALIDATION and its issues (§10.7, §10.4, §4.5)', async () => {
    const t = await tenantWith(customized());
    const [outcome] = await applyUpgrade([t.tenantId], P3, staffActor);
    expect(outcome).toMatchObject({ tenantId: t.tenantId, ok: false, code: 'VALIDATION' });
    const issues = (outcome as { issues?: { path: string; code: string }[] }).issues ?? [];
    expect(issues.map(({ path, code }) => ({ path, code }))).toContainEqual({
      path: `objects.${id('206')}`,
      code: 'type_changed',
    });
    expect(await listVersions(t.db)).toHaveLength(1);
  });

  it('an upgrade rebases an open draft, which stays open (§10.7, §7.7, §10.5, R15, R17)', async () => {
    const t = await tenantWith(customized());
    const body = { typeId: id('102'), type: 'number', name: { en: 'Budget' }, order: 60 };
    const field = { id: id('a05'), kind: 'field' as const, key: 'x_budget', body };
    await applyDraftOps(t.db, userActor, {
      expectedRev: 0,
      ops: [{ op: 'add', object: field } as never],
    });
    const [outcome] = await applyUpgrade([t.tenantId], P2, staffActor);
    expect(outcome).toMatchObject({ ok: true, version: 2 });
    expect(ids(ok(outcome).plan.draft)).toContain(id('a05'));
    const draft = await getDraft(t.db);
    expect(draft).toMatchObject({ open: true, baseVersion: 2, pins: [P2], rev: 2, issues: [] });
    expect(ids(draft?.doc)).toEqual(['301', '402', 'a01', 'a05'].map(id));
  });

  /** A storage-2 tenant on version 1 whose published page deal_list is a patch (title, button). */
  async function patched(title: string) {
    const t = await tenantWith({ schemaVersion: 2, objects: [] }, [P1], 2);
    const page = layerOf('crm-template-v1').doc.objects.find(
      (o) => o.id === id('402'),
    ) as unknown as {
      body: { title: { en: string }; root: { children: { settings: Record<string, unknown> }[] } };
    };
    const body = structuredClone(page.body);
    body.title.en = title;
    (body.root.children[1] as { settings: { label: unknown } }).settings.label = {
      en: 'Add a deal',
    };
    const draft = await applyDraftOps(t.db, userActor, {
      expectedRev: 0,
      ops: [{ op: 'update', id: id('402'), body } as never],
    });
    await publish(t.db, userActor, { baseVersion: 1, expectedRev: draft.rev });
    const stored = (await getPublished(t.db))?.doc.objects.find((o) => o.id === id('402'));
    expect(stored).toHaveProperty('patch');
    return t;
  }
  const liveOf = async (t: { db: Parameters<typeof getPublished>[0] }, objectId: string) => {
    const published = await getPublished(t.db);
    const live = effectiveConfig({ layers: [layerOf('crm-template-v2')], doc: published?.doc });
    return live.objects.find((o) => o.id === objectId) as unknown as {
      body: { title: { en: string }; root: { children: { settings: { label?: unknown } }[] } };
    };
  };

  it("choices reach the tenant they name; another tenant's object or a unit it lacks fails only that tenant (§10.7, 3.4)", async () => {
    // Two tenants on one template share its object ids: the same page is patched in both.
    const a = await patched('Our deals');
    const b = await patched('Their deals');
    const bare = await tenantWith({ schemaVersion: 2, objects: [] }, [P1], 2);
    const choices = {
      [a.tenantId]: { [id('402')]: { '/title/en': 'template' as const } },
      // `bare` has no patch on the page: a choice for it names another tenant's merged object.
      [bare.tenantId]: { [id('402')]: { '/title/en': 'template' as const } },
    };
    const outcomes = await applyUpgrade(
      [a.tenantId, b.tenantId, bare.tenantId],
      P2,
      staffActor,
      choices,
    );
    expect(outcomes.map((o) => [o.tenantId, o.ok ? o.version : o.code])).toEqual([
      [a.tenantId, 3],
      [b.tenantId, 3],
      [bare.tenantId, 'CONFIG_FORMAT'],
    ]);
    expect(outcomes[2]).toMatchObject({ issues: [{ path: 'choices', code: 'invalid_shape' }] });
    expect(await listVersions(bare.db)).toHaveLength(1);
    // `a` gave its title up and kept its button; `b`, without a choice, kept both.
    const units = (o: UpgradeOutcome | undefined) =>
      ok(o).plan.items.find((i) => i.id === id('402'));
    expect(units(outcomes[0])).toMatchObject({ change: 'merged', fromRev: 1, toRev: 2 });
    expect(units(outcomes[0])?.units).toContainEqual({
      unit: '/title/en',
      status: 'both',
      take: 'template',
      base: 'Deals',
      template: 'Pipeline',
      tenant: 'Our deals',
    });
    expect(units(outcomes[1])?.units).toContainEqual({
      unit: '/title/en',
      status: 'both',
      take: 'tenant',
      base: 'Deals',
      template: 'Pipeline',
      tenant: 'Their deals',
    });
    const [pageA, pageB] = [await liveOf(a, id('402')), await liveOf(b, id('402'))];
    expect(pageA.body.title.en).toBe('Pipeline');
    expect(pageB.body.title.en).toBe('Their deals');
    for (const page of [pageA, pageB]) {
      expect(page.body.root.children[1]?.settings.label).toEqual({ en: 'Add a deal' });
    }
  });

  it('a unit choice the status does not allow fails that tenant; a choice for a tenant outside the call refuses it (§10.7, 3.4)', async () => {
    const a = await patched('Our deals');
    const b = await patched('Their deals');
    const [refused, fine] = await applyUpgrade([a.tenantId, b.tenantId], P2, staffActor, {
      [a.tenantId]: { [id('402')]: { '/title/en': 'drop' } },
    });
    expect(refused).toMatchObject({ tenantId: a.tenantId, ok: false, code: 'CONFIG_FORMAT' });
    expect(fine).toMatchObject({ tenantId: b.tenantId, ok: true, version: 3 });
    expect(await listVersions(a.db)).toHaveLength(2);
    const outside = newId();
    await refuses(
      () =>
        applyUpgrade([a.tenantId], P2, staffActor, {
          [outside]: { [id('402')]: { '/title/en': 'template' } },
        }),
      invalid(['choices', 'invalid_shape']),
    );
    expect(await listVersions(a.db)).toHaveLength(2);
  });
});
