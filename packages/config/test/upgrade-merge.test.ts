// Upgrades with patch overrides (T04S16, design part 4, 3.4, configuration.md §10.2 row 4 and 6).
// On generated edits of every kind: a tenant's patch and the template's change of the same object
// are planned with `planUpgrade` without choices, and every unit the tenant changed still has the
// tenant's value in the live object of the upgraded stack; when the template drops the object, the
// tenant keeps the whole body it had. The plan's issues are only those the template's own change
// causes (or that the tenant's stack had before). Then the fixture `tenant-page-patch.json` on the
// apps template. With KF9_FULL=1 1000 cases for each kind, otherwise 100 (in `pnpm verify`).
import { describe, expect, it } from 'vitest';
import {
  type ConfigDoc,
  type ConfigIssue,
  type ConfigLayer,
  diffBody,
  effectiveConfig,
  type MergeUnit,
  OBJECT_KINDS,
  type ObjectBody,
  type ObjectKind,
  type ObjectPatch,
  planUpgrade,
  stackIssues,
  type UpgradeCurrent,
} from '../src/index.ts';
import { fixture } from './contract/helpers.ts';
import {
  canon,
  deepFreeze,
  edit,
  focusOf,
  genBody,
  hashOf,
  Rng,
  tenantValueHolds,
  unitNames,
} from './gen.ts';

type Obj = Record<string, unknown>;
const FULL = process.env.KF9_FULL === '1';
const CASES = FULL ? 1000 : 100;
const SEED = 0x0f9a_2016;
const TEMPLATE = '0190f916-0000-7000-8000-00000000a001';
const OBJECT = '0190f916-0000-7000-8000-000000000001';
const KEY: Record<ObjectKind, string> = {
  record_type: 'thing',
  field: 'size',
  nav_item: 'start',
  page: 'start',
  role: 'agent',
  theme: 'theme',
  workflow: 'follow_up',
  view: 'open_tickets',
  data_source: 'customer_invoices',
};

const layer = (kind: ObjectKind, version: number, body: Obj | null): ConfigLayer => ({
  templateId: TEMPLATE,
  version,
  doc: {
    schemaVersion: 2,
    objects: body ? [{ id: OBJECT, kind, key: KEY[kind], rev: version, body }] : [],
  },
});
const patchDoc = (kind: ObjectKind, patch: ObjectPatch): ConfigDoc =>
  ({
    schemaVersion: 2,
    objects: [
      { id: OBJECT, kind, key: KEY[kind], rev: 1, base: { layer: TEMPLATE, rev: 1 }, patch },
    ],
  }) as unknown as ConfigDoc;
const EMPTY: ConfigDoc = { schemaVersion: 2, objects: [] };
const pair = (i: ConfigIssue) => `${i.path} ${i.code}`;

function check(ok: boolean, what: string, detail: () => unknown): void {
  if (!ok) throw new Error(`${what}\n${JSON.stringify(detail(), null, 1).slice(0, 6000)}`);
}

function runKind(kind: ObjectKind): { merged: number; dropped: number } {
  const rng = new Rng(SEED ^ hashOf(`upgrade:${kind}`));
  let merged = 0;
  let dropped = 0;
  for (let i = 0; merged < CASES && i < CASES * 8; i++) {
    const where = `${kind} case ${i}`;
    const base = deepFreeze(genBody(kind, rng));
    const mine = deepFreeze(edit(kind, base, rng));
    const patch = diffBody(kind, base as unknown as ObjectBody, mine as unknown as ObjectBody);
    if (!patch) continue;
    const drop = rng.chance(0.15);
    const template = deepFreeze(edit(kind, base, rng, 3, focusOf(patch)));
    if (!drop && canon(template) === canon(base)) continue;
    const from = layer(kind, 1, base);
    const target = layer(kind, 2, drop ? null : template);
    const current: UpgradeCurrent = { layers: [from], doc: patchDoc(kind, patch) };
    const plan = planUpgrade(current, target);
    const live = effectiveConfig({ layers: [target], doc: plan.doc }).objects.find(
      (o) => o.id === OBJECT,
    );
    const item = plan.items.find((x) => x.id === OBJECT);
    const detail = () => ({ base, mine, template: drop ? null : template, patch, plan, live });
    check(live !== undefined, `live ${where}`, detail);
    const body = live?.body as unknown as Obj;
    if (drop) {
      // Row 6: an orphan holding the body the patch made; nothing of the tenant's is lost.
      check(item?.change === 'kept' && item.reason === 'overridden', `row 6 ${where}`, detail);
      check(canon(body) === canon(mine), `orphan body ${where}`, detail);
      dropped += 1;
    } else {
      // Row 4: merged unit by unit; every unit the tenant changed keeps the tenant's value.
      check(item?.change === 'merged' && Array.isArray(item.units), `row 4 ${where}`, detail);
      const units = (item?.units ?? []) as MergeUnit[];
      const named = new Set(units.map((u) => u.unit));
      for (const name of unitNames(patch)) {
        const settings = name.replace(/^(node:[^/]+\/settings)\/.*$/, '$1');
        check(named.has(name) || named.has(settings), `unit ${name} missing ${where}`, detail);
      }
      for (const unit of units) {
        check(unit.take === 'tenant', `take ${unit.unit} ${where}`, detail);
        const why = tenantValueHolds(unit, mine, body);
        check(why === null, `${why} ${where}`, detail);
      }
      merged += 1;
    }
    // Issues: only what the template's own change causes, or what the tenant had before.
    const allowed = new Set([
      ...planUpgrade({ layers: [from], doc: EMPTY }, target).issues.map(pair),
      ...stackIssues(current).map(pair),
    ]);
    // Two units of a role are judged together (T20BS01): when one side turned the role into a portal
    // role, which is refused as `audience_changed` already, a grant of the other side meets it.
    if (allowed.has(`objects.${OBJECT} audience_changed`)) {
      allowed.add(`objects.${OBJECT} portal_role_grant`);
    }
    const extra = plan.issues.filter((x) => !allowed.has(pair(x)));
    check(extra.length === 0, `issues ${JSON.stringify(extra)} ${where}`, detail);
  }
  return { merged, dropped };
}

describe(`upgrade with patches on generated edits (${CASES} merged cases for each kind)`, () => {
  for (const kind of OBJECT_KINDS) {
    it(`${kind}: without choices nothing the tenant changed is lost, merged or dropped`, () => {
      const { merged, dropped } = runKind(kind);
      expect(merged).toBe(CASES);
      expect(dropped).toBeGreaterThan(0);
    }, 120_000);
  }
});

describe('the fixture tenant-page-patch.json on the apps template', () => {
  const v1 = fixture<{ templateId: string; version: number; doc: ConfigDoc }>(
    'apps-template-v1',
    'v2',
  );
  const v2 = fixture<{ templateId: string; version: number; doc: ConfigDoc }>(
    'apps-template-v2',
    'v2',
  );
  const tenant = fixture<{ doc: ConfigDoc }>('tenant-page-patch', 'v2').doc;
  const id = (n: string) => `0190f100-0000-7000-8000-00000000${n}`;
  const HOME = id('3401');
  const pageOf = (doc: ConfigDoc) =>
    structuredClone(doc.objects.find((o) => o.id === HOME)) as unknown as {
      rev: number;
      body: { root: { children: { id: string; settings: Obj }[] } };
    };
  const homeLive = (layers: ConfigLayer[], doc: ConfigDoc) =>
    effectiveConfig({ layers, doc }).objects.find((o) => o.id === HOME)?.body;

  it('version 2 leaves the page home as it is: no item for it, the patch is kept and its page is the same', () => {
    const plan = planUpgrade({ layers: [v1], doc: tenant }, v2);
    expect(plan.issues).toEqual([]);
    expect(plan.items.find((i) => i.id === HOME)).toBeUndefined();
    expect(plan.items.some((i) => i.change === 'merged')).toBe(false);
    expect(plan.doc).toEqual(tenant);
    expect(homeLive([v2], plan.doc)).toEqual(homeLive([v1], tenant));
  });

  it('a version that changes the page home merges the patch: the expected units, and the tenant keeps them', () => {
    // Version 2 with home changed: the text of 3604 (which the tenant changed and moved first)
    // and the removal of 3603 (after which the tenant placed its own node 3651).
    const doc = structuredClone(v2.doc);
    const home = pageOf(doc);
    home.rev = 2;
    const children = home.body.root.children;
    const welcome = children.find((c) => c.id === id('3604'));
    if (welcome) welcome.settings = { text: { en: 'Welcome, new' } };
    home.body.root.children = children.filter((c) => c.id !== id('3603'));
    doc.objects = doc.objects.map((o) => (o.id === HOME ? (home as unknown as typeof o) : o));
    const target: ConfigLayer = { templateId: v2.templateId, version: 3, doc };

    const plan = planUpgrade({ layers: [v1], doc: tenant }, target);
    expect(plan.issues).toEqual([]);
    const item = plan.items.find((i) => i.id === HOME);
    expect(item).toMatchObject({ kind: 'page', key: 'home', change: 'merged', fromRev: 1 });
    expect(item?.toRev).toBe(2);
    expect(item?.units?.map((u) => [u.unit, u.status, u.take])).toEqual([
      [`node:${id('3604')}/place`, 'tenant', 'tenant'],
      [`node:${id('3604')}/settings/text`, 'both', 'tenant'],
      [`node:${id('3651')}`, 'tenant', 'tenant'],
    ]);
    expect(item?.units?.[1]).toMatchObject({
      base: { en: 'Welcome' },
      template: { en: 'Welcome, new' },
      tenant: { en: 'Welcome back' },
    });
    // The live page: the tenant's text, first, and its own node where it put it, whose sibling
    // 3603 is gone: after the nearest earlier sibling that survives.
    const before = homeLive([v1], tenant) as { root: { children: { id: string }[] } };
    const after = homeLive([target], plan.doc) as {
      root: { children: { id: string; settings: Obj }[] };
    };
    expect(before.root.children.map((c) => c.id)).toEqual(
      [id('3604'), id('3602'), id('3603'), id('3651')].map(String),
    );
    expect(after.root.children.map((c) => c.id)).toEqual([id('3604'), id('3602'), id('3651')]);
    expect(after.root.children[0]?.settings).toEqual({ text: { en: 'Welcome back' } });
    // The rewritten entry is based on the new version and its rev is one higher.
    const entry = plan.doc.objects.find((o) => o.id === HOME) as unknown as Obj;
    expect(entry).toMatchObject({ rev: 2, base: { layer: v2.templateId, rev: 2 } });
    expect(entry).toHaveProperty('patch');
  });
});
