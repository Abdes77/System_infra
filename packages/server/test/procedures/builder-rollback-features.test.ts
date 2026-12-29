// TUI02-F2 (design part 12, 2.12, 4.1): `builder.rollback` is held to the rule of TUI02-F1. With
// `access.tags` or `access.rules` off, a rollback takes away or changes no part the key governs,
// compared with the last body known under each id: the one live in the published version; for an id
// that version does not have, the one the newest version that had it had. Such a rollback is
// VALIDATION `feature_off` at `objects.<id>`, the key as its `message`, and writes nothing. Parts that
// only come back pass, and so does an object the target version does not have. `builder.role_apps`,
// which governs layout, is not asked. Everyone is asked, staff without a user too (TUI02-F3). Through the API in both storages, and on `rollbackFeatureIssues`.
import type { ConfigDoc, EffectiveConfig } from '@erp/config';
import {
  applyDraftOps,
  commitVersion,
  getDraft,
  getPublished,
  listVersions,
  loadConfigInput,
  publish,
  rollback,
} from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache } from '@erp/permissions/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { storageOf, toDocuments, toRows } from '../../../config/src/server/convert.ts';
import {
  ACCESS_RULES_FEATURE,
  ACCESS_TAGS_FEATURE,
  PORTAL_FEATURE,
  ROLE_APPS_FEATURE,
  rollbackFeatureIssues,
} from '../../src/config-edit-rules.ts';
import { publishCheck } from '../../src/procedures/publishing.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { unique } from '../request-path/support.ts';
import {
  add,
  type Body,
  GOVERNING_KEYS,
  type Governed,
  type GovernedKey,
  KEYS,
  type Op,
  remove,
  renamed,
  restore,
  update,
} from './builder-last-known.cases.ts';
import { crmWorkspace, DEAL, type Member, type Workspace } from './support.ts';

const ACCESS_KEYS = [ACCESS_TAGS_FEATURE, ACCESS_RULES_FEATURE];
const actor = { userId: null, staffId: null, requestId: 'builder-rollback-features' };
const specOf = (feature: string): GovernedKey => {
  const spec = KEYS[feature];
  if (!spec) throw new Error(`no objects for ${feature}`);
  return spec;
};
/** A role whose read rule on deals has its role variable and no link: other parts, all sound. */
const withoutLink = (body: Body): Body => {
  const { [DEAL]: rule, ...rules } = body.rules as Record<string, { read: Body }>;
  const { via: _via, ...read } = rule?.read ?? {};
  return { ...body, rules: { ...rules, [DEAL]: { ...rule, read } } };
};
/**
 * The objects of a key as versions of one id may have them. A field never changes its type between
 * two versions, so an `orgUnit` field without its default stands for the field without parts; and
 * a link rule has to lead somewhere, so the other link rule is one without the link.
 */
const versionedOf = (feature: string): Governed[] =>
  specOf(feature).objects.map((o) => {
    if (feature !== ACCESS_RULES_FEATURE) return { ...o };
    return o.kind === 'field' ? { ...o, bare: o.other } : { ...o, other: withoutLink(o.held) };
  });
const fresh = (objects: readonly Governed[]) => objects.map((o) => ({ ...o, id: newId() }));
type Own = ReturnType<typeof fresh>[number];
const issuesAt = (feature: string, ids: string[]) =>
  [...ids].sort().map((id) => ({ path: `objects.${id}`, code: 'feature_off', message: feature }));

describe.each(ACCESS_KEYS)('rollbackFeatureIssues without %s', (feature) => {
  const spec = specOf(feature);
  const off = GOVERNING_KEYS.filter((k) => k !== feature);
  const live = (...objects: [string, string, Body][]) =>
    ({
      objects: objects.map(([id, kind, body]) => ({ id, kind, key: `k${id}`, rev: 1, body })),
    }) as unknown as EffectiveConfig;
  const asked = (answer: [string, string, Body][] = []) =>
    vi.fn(
      async (_ids: readonly string[]) =>
        new Map(answer.map(([id, kind, body]) => [id, { kind, body }] as const)),
    );

  it('asks the history once, only for the ids that come back, and never with the keys on', async () => {
    const [o] = spec.objects;
    const [stays, back, gone] = [newId(), newId(), newId()];
    const before = live([stays, o.kind, o.held], [gone, o.kind, o.held]);
    const after = live([stays, o.kind, o.held], [back, o.kind, o.bare]);
    const lastHeld = asked([[back, o.kind, o.held]]);
    expect(await rollbackFeatureIssues(before, after, off, lastHeld)).toEqual(
      issuesAt(feature, [back]),
    );
    expect(lastHeld.mock.calls).toEqual([[[back]]]);

    const unasked = asked([[back, o.kind, o.held]]);
    expect(await rollbackFeatureIssues(before, after, GOVERNING_KEYS, unasked)).toEqual([]);
    const same = live([stays, o.kind, o.held]);
    expect(await rollbackFeatureIssues(before, same, off, unasked)).toEqual([]);
    const bare = live([stays, o.kind, o.bare]);
    expect(await rollbackFeatureIssues(before, bare, off, unasked)).toEqual(
      issuesAt(feature, [stays]),
    );
    expect(await rollbackFeatureIssues(before, bare, GOVERNING_KEYS, unasked)).toEqual([]);
    expect(unasked).not.toHaveBeenCalled();
  });

  it('the published body comes before the history, and an object of another kind has none of the parts', async () => {
    for (const o of spec.objects) {
      const id = newId();
      const was = live([id, o.kind, o.held]);
      const history = asked([[id, o.kind, o.other]]);
      const judged = (after: EffectiveConfig) => rollbackFeatureIssues(was, after, off, history);
      expect(await judged(live([id, o.kind, renamed(o.kind, o.held)]))).toEqual([]);
      expect(await judged(live([id, o.kind, o.other]))).toEqual(issuesAt(feature, [id]));
      const kind = o.kind === 'role' ? 'field' : 'role';
      const other = spec.objects.find((x) => x.kind === kind) as Governed;
      expect(await judged(live([id, kind, other.bare]))).toEqual(issuesAt(feature, [id]));
      expect(await judged(live())).toEqual([]);
      expect(history).not.toHaveBeenCalled();
    }
  });
});

describe('rollbackFeatureIssues and portal roles', () => {
  const { objects } = specOf(ACCESS_RULES_FEATURE);
  const [, linked] = objects;
  const id = newId();
  const one = (body: Body) =>
    ({ objects: [{ id, kind: 'role', key: 'k', rev: 1, body }] }) as unknown as EffectiveConfig;
  const portalOf = (body: Body): Body => ({ ...body, audience: 'portal' });
  const judge = (was: Body, to: Body, features: string[]) =>
    rollbackFeatureIssues(one(was), one(to), features, async () => new Map());

  it('portal stands in for access.rules on a portal role, and never for a member role or for tags', async () => {
    const withPortal = [ACCESS_TAGS_FEATURE, PORTAL_FEATURE];
    const toBare = [portalOf(linked.held), portalOf(linked.bare)] as const;
    expect(await judge(...toBare, withPortal)).toEqual([]);
    expect(await judge(...toBare, [ACCESS_TAGS_FEATURE])).toEqual(
      issuesAt(ACCESS_RULES_FEATURE, [id]),
    );
    expect(await judge(linked.held, linked.bare, withPortal)).toEqual(
      issuesAt(ACCESS_RULES_FEATURE, [id]),
    );
    expect(await judge(linked.held, portalOf(linked.bare), withPortal)).toEqual(
      issuesAt(ACCESS_RULES_FEATURE, [id]),
    );
    // Of another audience: a portal role is free with `portal` only, a member role never.
    const [portalHeld, memberBare] = [portalOf(linked.held), linked.bare];
    expect(await judge(portalHeld, memberBare, withPortal)).toEqual([]);
    expect(await judge(portalHeld, memberBare, [ACCESS_TAGS_FEATURE])).toEqual(
      issuesAt(ACCESS_RULES_FEATURE, [id]),
    );
    expect(await judge(linked.held, portalOf(linked.bare), [ACCESS_TAGS_FEATURE])).toEqual(
      issuesAt(ACCESS_RULES_FEATURE, [id]),
    );
    // The parts of a member role stay with its id: no portal role comes in its place, whatever
    // parts that one has. Those of a portal role may come back under a member role.
    for (const features of [withPortal, [ACCESS_TAGS_FEATURE]]) {
      expect(await judge(linked.held, portalHeld, features)).toEqual(
        issuesAt(ACCESS_RULES_FEATURE, [id]),
      );
      expect(await judge(portalHeld, linked.held, features)).toEqual([]);
      expect(await judge(linked.held, portalHeld, [...features, ACCESS_RULES_FEATURE])).toEqual([]);
    }
    // A member role without them may give way to a portal role.
    expect(await judge(linked.bare, portalOf(linked.bare), [ACCESS_TAGS_FEATURE])).toEqual([]);
    expect(await judge(linked.bare, portalHeld, withPortal)).toEqual([]);
    const tagged = specOf(ACCESS_TAGS_FEATURE).objects[1];
    const tags = issuesAt(ACCESS_TAGS_FEATURE, [id]);
    // The audience changes nothing for tags: the same parts are taken from nobody.
    for (const features of [[ACCESS_RULES_FEATURE], [ACCESS_RULES_FEATURE, PORTAL_FEATURE]]) {
      expect(await judge(tagged.held, portalOf(tagged.held), features)).toEqual([]);
      expect(await judge(portalOf(tagged.held), tagged.held, features)).toEqual([]);
      expect(await judge(tagged.held, portalOf(tagged.bare), features)).toEqual(tags);
      expect(await judge(portalOf(tagged.held), portalOf(tagged.bare), features)).toEqual(tags);
    }
    // Both keys off and parts of both gone: one issue, which names the first key.
    const both = { ...linked.held, tagRules: tagged.held.tagRules };
    expect(await judge(both, linked.bare, [])).toEqual(issuesAt(ACCESS_RULES_FEATURE, [id]));
    expect(await judge(both, linked.held, [])).toEqual(tags);
  });
});

const PLACES = ACCESS_KEYS.flatMap((feature) =>
  ([1, 2] as const).map((storage) => [feature, storage] as const),
);

describe.each(PLACES)('builder.rollback without %s, storage %i', (feature, storage) => {
  const { changed } = specOf(feature);
  const objects = versionedOf(feature);
  const TEMPLATE = newId();
  /** Objects of the template without governed parts, which no version of it gives any. */
  const spare = objects.map((o, i) => ({ ...o, id: newId(), key: `spare${i}` }));
  /** Objects the template gives governed parts in version 2, renames in 3 and drops in 4. */
  const grown = objects.map((o, i) => ({ ...o, id: newId(), key: `grown${i}` }));
  let ws: Workspace;
  let app: ReturnType<typeof testApp>;

  async function call(m: Member, toVersion: number) {
    const res = await app.fetch(
      new Request(`https://${ws.host}/api/rpc/builder/rollback`, {
        method: 'POST',
        headers: {
          origin: `https://${ws.host}`,
          cookie: m.session.cookie,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ json: { toVersion } }),
      }),
    );
    const text = await res.text();
    return { status: res.status, data: text ? (JSON.parse(text) as { json?: unknown }).json : {} };
  }
  const head = async () => {
    const found = await getPublished(ws.db);
    if (!found) throw new Error('nothing is published');
    return found;
  };
  /** A version with `ops`, written by the store alone: no feature is asked. Gives its number. */
  async function version(...ops: Op[]): Promise<number> {
    const { rev } = (await getDraft(ws.db)) ?? { rev: 0 };
    const d = await applyDraftOps(ws.db, actor, { expectedRev: rev, ops: ops as never });
    const input = { baseVersion: d.baseVersion, expectedRev: d.rev };
    return (await publish(ws.db, actor, input)).version;
  }
  const upgrade = async (to: number): Promise<number> => {
    const { version: expectedVersion, doc } = await head();
    const pins = [{ templateId: TEMPLATE, version: to }];
    const source = 'upgrade' as const;
    return (await commitVersion(ws.db, actor, { source, expectedVersion, pins, doc })).version;
  };
  /** Everything a refused rollback must leave as it was. */
  const trace = async () => ({
    versions: await listVersions(ws.db),
    published: await head(),
    draft: await getDraft(ws.db),
    logs: await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const count = async (table: string) =>
        c.query(`select count(*)::int as n from tenant.${table} where tenant_id = $1::uuid`, [
          ws.tenantId,
        ]);
      const found = { audit: await count('audit_log'), outbox: await count('outbox') };
      await c.query('commit');
      return found;
    }),
  });
  const refused = async (toVersion: number, ids: string[], label: string) => {
    const before = await trace();
    const res = await call(ws.members.admin, toVersion);
    expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(422);
    const { code, data } = res.data as { code: string; data: { issues: { path: string }[] } };
    expect(code, label).toBe('VALIDATION');
    // Where, that and which key, and nothing of the bodies.
    expect(Object.keys(data), label).toEqual(['issues']);
    const found = [...data.issues].sort((a, b) => (a.path < b.path ? -1 : 1));
    expect(found, label).toEqual(issuesAt(feature, ids));
    expect(await trace(), `${label}: nothing written`).toEqual(before);
  };
  /** Rolled back; the live bodies are those of the target version. */
  const passes = async (toVersion: number, bodies: Record<string, unknown>, label: string) => {
    const from = (await head()).version;
    const res = await call(ws.members.admin, toVersion);
    expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(200);
    expect((await head()).version, label).toBe(from + 1);
    const entries = (await getDraft(ws.db))?.doc.objects ?? [];
    for (const [id, body] of Object.entries(bodies)) {
      const entry = entries.find((o) => o.id === id) as { body?: unknown } | undefined;
      expect(entry?.body, `${label}: ${id}`).toEqual(body);
    }
  };
  const bodiesOf = (own: Own[], body: (o: Own) => Body | undefined) =>
    Object.fromEntries(own.map((o) => [o.id, body(o)]));
  const ids = (own: { id: string }[]) => own.map((o) => o.id);
  const adding = (own: Own[], body: (o: Own) => Body) => own.map((o) => add(o.id, o.kind, body(o)));
  const updating = (own: Own[], body: (o: Own) => Body) => own.map((o) => update(o.id, body(o)));
  async function withFeatures(features: Record<string, boolean>): Promise<void> {
    await overrideFeatures(ws.tenantId, features);
    app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  }
  const others = Object.fromEntries(GOVERNING_KEYS.map((k) => [k, k !== feature]));

  beforeAll(async () => {
    ws = await crmWorkspace();
    const crm = (await loadConfigInput(ws.tenantId)).layers[0]?.doc as ConfigDoc | undefined;
    if (!crm) throw new Error('the workspace has no template');
    const laid = (all: typeof grown, body: (o: Governed) => Body) =>
      all.map((o) => ({ id: o.id, kind: o.kind, key: o.key, rev: 1, body: body(o) }));
    const bare = laid(spare, (o) => o.bare);
    const versions = [
      [...bare, ...laid(grown, (o) => o.bare)],
      [...bare, ...laid(grown, (o) => o.held)],
      [...bare, ...laid(grown, (o) => renamed(o.kind, o.held))],
      bare,
    ];
    await withConn('admin', 'platform', async (c) => {
      const key = unique('rf');
      await c.query('insert into platform.templates (id, key, name) values ($1::uuid, $2, $3)', [
        TEMPLATE,
        key,
        `Rollback ${key}`,
      ]);
      for (const [i, more] of versions.entries()) {
        await c.query(
          `insert into platform.template_versions (template_id, version, status, doc, published_at)
           values ($1::uuid, $2, 'published', $3::jsonb, now())`,
          [TEMPLATE, i + 1, JSON.stringify({ ...crm, objects: [...crm.objects, ...more] })],
        );
      }
    });
    await upgrade(1);
    if (storage === 2) await toRows(ws.db);
    expect(await storageOf(ws.db)).toBe(storage);
    await withFeatures(others);
  }, 180_000);

  it('a target without the parts, or with other parts, is refused; one with the same parts passes', async () => {
    const own = fresh(objects);
    const bare = await version(...adding(own, (o) => o.bare));
    const other = await version(...updating(own, (o) => o.other));
    const held = await version(...updating(own, (o) => o.held));
    await version(...updating(own, (o) => renamed(o.kind, o.held)));
    await refused(bare, ids(own), 'without the parts');
    await refused(other, ids(own), 'with other parts');
    await passes(
      held,
      bodiesOf(own, (o) => o.held),
      'with the same parts',
    );
    // What a rollback published is what the next one is compared with.
    await refused(bare, ids(own), 'without the parts, after a rollback');
  }, 60_000);

  it('a refused rollback leaves an open draft as it was', async () => {
    const [own] = fresh(objects) as [Own];
    const bare = await version(add(own.id, own.kind, own.bare));
    await version(update(own.id, own.held));
    const { rev } = (await getDraft(ws.db)) ?? { rev: 0 };
    const ops = [update(own.id, renamed(own.kind, own.held))] as never;
    await applyDraftOps(ws.db, actor, { expectedRev: rev, ops });
    await refused(bare, [own.id], 'with an open draft');
    await version(remove(own.id));
  }, 60_000);

  it('parts the published version lacks come back, and an object without any parts passes', async () => {
    const own = fresh(objects);
    const plain = fresh(objects);
    const before = await version(...adding(own, (o) => o.held), ...adding(plain, (o) => o.bare));
    await version(
      ...updating(own, (o) => o.bare),
      ...updating(plain, (o) => renamed(o.kind, o.bare)),
    );
    await passes(
      before,
      { ...bodiesOf(own, (o) => o.held), ...bodiesOf(plain, (o) => o.bare) },
      'the parts come back',
    );
    await version(...plain.map((o) => remove(o.id)));
    await passes(
      before,
      bodiesOf(plain, (o) => o.bare),
      'an object without parts comes back',
    );
  }, 60_000);

  it('an id removed since comes back only with the parts it last had, however it was removed', async () => {
    const own = fresh(objects);
    const none = (await head()).version;
    const bare = await version(...adding(own, (o) => o.bare));
    const held = await version(...updating(own, (o) => o.held));
    await version(...own.map((o) => remove(o.id)));
    await refused(bare, ids(own), 'removed by a publish');
    await passes(
      held,
      bodiesOf(own, (o) => o.held),
      'back as it last was',
    );
    // A target that does not have the objects removes them, which passes; the measure stays.
    await passes(
      none,
      bodiesOf(own, () => undefined),
      'the objects removed by a rollback',
    );
    await refused(bare, ids(own), 'removed by a rollback');
    await passes(
      held,
      bodiesOf(own, (o) => o.held),
      'back again',
    );
  }, 60_000);

  it('a template object keeps the parts the workspace had added, also after it removed the object', async () => {
    const own = [...spare, changed];
    const plain = (await head()).version;
    const held = await version(...own.map((o) => update(o.id, o.held)));
    await refused(plain, ids(own), 'the template’s bodies');
    // The CRM object stays: other objects of its template name it.
    await version(...spare.map((o) => remove(o.id)));
    await refused(plain, ids(own), 'the template’s bodies, removed since');
    const back = Object.fromEntries(own.map((o) => [o.id, o.held]));
    await passes(held, back, 'the workspace’s bodies');
    // The workspace gave its change up with the key: the template's body is what is published.
    const given = await version(...own.map((o) => restore(o.id)));
    await version(...own.map((o) => update(o.id, renamed(o.kind, o.bare))));
    await passes(given, {}, 'without any on either side');
  }, 60_000);

  it('a template upgraded in between: the parts it added stay, also when it dropped the object later', async () => {
    const first = (await head()).version;
    const second = await upgrade(2);
    await refused(first, ids(grown), 'before the template had them');
    const third = await upgrade(3);
    await passes(second, {}, 'an upgrade that changed no part');
    await passes(third, {}, 'and back');
    await upgrade(4);
    await refused(first, ids(grown), 'dropped by the template since');
    await passes(second, {}, 'back as they last were');
    expect((await head()).pins).toEqual([{ templateId: TEMPLATE, version: 2 }]);
  }, 60_000);

  it('with the key, any version may be published again, and nothing more is read', async () => {
    const own = fresh(objects);
    const bare = await version(...adding(own, (o) => o.bare));
    const held = await version(...updating(own, (o) => o.held));
    await version(...own.map((o) => remove(o.id)));
    // The check of the procedure in the transaction of a rollback, which then stops.
    const stop = new Error('stop');
    const admin = { userId: ws.members.admin.userId, staffId: null, requestId: actor.requestId };
    const reads = async (features: string[]) => {
      const asked: string[][] = [];
      const check = publishCheck(admin, {}, ws.db, async () => [], features);
      await expect(
        rollback(ws.db, admin, { toVersion: held }, async (given) => {
          await check({
            ...given,
            lastHeld: (wanted) => {
              asked.push([...wanted].sort());
              return given.lastHeld(wanted);
            },
          });
          throw stop;
        }),
      ).rejects.toBe(stop);
      return asked;
    };
    expect(await reads(GOVERNING_KEYS)).toEqual([]);
    expect(await reads(GOVERNING_KEYS.filter((k) => k !== feature))).toEqual([ids(own).sort()]);

    await withFeatures({ [feature]: true });
    await passes(
      bare,
      bodiesOf(own, (o) => o.bare),
      'with the key, removed since',
    );
    await version(...updating(own, (o) => o.held));
    await passes(
      bare,
      bodiesOf(own, (o) => o.bare),
      'with the key',
    );
    await withFeatures({ [feature]: false });
  }, 60_000);

  it('builder.role_apps is not asked: a version with another layout is published again', async () => {
    const own = fresh(versionedOf(ROLE_APPS_FEATURE));
    const bare = await version(...adding(own, (o) => o.bare));
    await version(...updating(own, (o) => o.held));
    await withFeatures({ [ROLE_APPS_FEATURE]: false });
    await passes(
      bare,
      bodiesOf(own, (o) => o.bare),
      'the layout of the target',
    );
    await withFeatures({ [ROLE_APPS_FEATURE]: true });
  }, 60_000);

  it('a role of another audience in the target version is held to the parts the id last had', async () => {
    const o = objects.find((x) => x.kind === 'role') as Governed;
    const portalOf = (body: Body): Body => ({ ...body, audience: 'portal' });
    /** A version with the role as `target`, then one without it, then the published `last`. */
    const history = async (target: Body, last: Body) => {
      const id = newId();
      const to = await version(add(id, 'role', target));
      await version(remove(id));
      await version(add(id, 'role', last));
      return { id, to };
    };
    const member = await history(portalOf(o.bare), o.held);
    await refused(member.to, [member.id], 'a member role had them');
    const portal = await history(o.bare, portalOf(o.held));
    await refused(portal.to, [portal.id], 'a portal role had them');
    // The parts of a member role that `access.rules` governs stay with its id, also where the
    // portal role has the same.
    const rules = feature === ACCESS_RULES_FEATURE;
    const same = rules ? await history(portalOf(o.held), o.held) : undefined;
    if (same) {
      await refused(same.to, [same.id], 'a member role had them, the portal role has the same');
    }
    await withFeatures({ [PORTAL_FEATURE]: true });
    if (same) await refused(same.to, [same.id], 'the same, with portal');
    if (rules) {
      // `portal` stands in for `access.rules` on a portal role, and on no member role.
      await passes(portal.to, { [portal.id]: o.bare }, 'a portal role, with portal');
    } else {
      await refused(portal.to, [portal.id], 'tags of a portal role, with portal');
    }
    const again = await history(portalOf(o.bare), o.held);
    await refused(again.to, [again.id], 'a member role had them, with portal');
    if (same) await refused(same.to, [same.id], 'the same, removed since, with portal');
    await withFeatures({ [PORTAL_FEATURE]: false });
  }, 60_000);

  it('who is asked: a support session as its member, and staff without a user as well', async () => {
    const own = fresh(objects);
    const bare = await version(...adding(own, (o) => o.bare));
    await version(...updating(own, (o) => o.held));
    const off = GOVERNING_KEYS.filter((k) => k !== feature);
    const stop = new Error('stop');
    /** The check of the procedure for `who`, in the transaction of a rollback, which then stops. */
    const judged = async (
      who: { userId: string | null; staffId: string | null },
      features: string[] = off,
    ) => {
      const by = { ...who, requestId: actor.requestId };
      const check = publishCheck(by, {}, ws.db, undefined, features);
      const run = rollback(ws.db, by, { toVersion: bare }, async (given) => {
        await check(given);
        throw stop;
      });
      const refusal = await run.catch((error: unknown) => error);
      if (refusal === stop) return [];
      const { issues } = refusal as { issues: { path: string; code: string }[] };
      return [...issues].sort((a, b) => (a.path < b.path ? -1 : 1));
    };
    const { userId } = ws.members.admin;
    expect(await judged({ userId, staffId: null })).toEqual(issuesAt(feature, ids(own)));
    expect(await judged({ userId, staffId: newId() })).toEqual(issuesAt(feature, ids(own)));
    expect(await judged({ userId: null, staffId: null })).toEqual(
      expect.arrayContaining(issuesAt(feature, ids(own))),
    );
    // Staff without a user: the key is asked, the delegation rule (`exceeds_own_rights`) is not,
    // which refuses the same rollback to a caller with neither user nor staff.
    const staff = { userId: null, staffId: newId() };
    expect(await judged(staff)).toEqual(issuesAt(feature, ids(own)));
    expect(await judged(staff, GOVERNING_KEYS)).toEqual([]);
    const nobody = await judged({ userId: null, staffId: null }, GOVERNING_KEYS);
    expect(nobody.map((i) => i.code)).toContain('exceeds_own_rights');
    await version(...own.map((o) => remove(o.id)));
  }, 60_000);

  it('a caller without config.publish is refused as before, whatever the target has', async () => {
    const [own] = fresh(objects) as [Own];
    const bare = await version(add(own.id, own.kind, own.bare));
    const held = await version(update(own.id, own.held));
    await version(update(own.id, renamed(own.kind, own.held)));
    const before = await trace();
    for (const toVersion of [bare, held]) {
      const res = await call(ws.members.sales, toVersion);
      expect(res.status, JSON.stringify(res.data)).toBe(403);
      expect(res.data).toMatchObject({ code: 'FORBIDDEN' });
    }
    expect(await trace()).toEqual(before);
  }, 60_000);

  it('a move to the other storage and back changes nothing of the rule', async () => {
    const own = fresh(objects);
    const gone = fresh(objects);
    const move = async () => ((await storageOf(ws.db)) === 1 ? toRows(ws.db) : toDocuments(ws.db));
    const bare = await version(...adding(own, (o) => o.bare), ...adding(gone, (o) => o.bare));
    const held = await version(...updating([...own, ...gone], (o) => o.held));
    await version(...gone.map((o) => remove(o.id)));
    for (const label of ['moved', 'moved back']) {
      await move();
      await refused(bare, ids([...own, ...gone]), label);
    }
    await move();
    await passes(
      held,
      bodiesOf([...own, ...gone], (o) => o.held),
      'moved, the same parts',
    );
    // Written in this form, judged in the other.
    await version(...gone.map((o) => remove(o.id)));
    await move();
    await refused(bare, ids([...own, ...gone]), 'removed in the other form');
  }, 90_000);
});
