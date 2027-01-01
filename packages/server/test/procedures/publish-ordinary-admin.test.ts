// What the check of `builder.publish` and `builder.rollback` must let pass (configuration.md §7.14):
// the ordinary administrator of a small company, who holds the CRM template's own admin role and
// with it every right. The whole of `publishCheck` runs on stacks given to it, with every role id
// answered as still held by somebody, which is the strictest answer the database can give.
import { join } from 'node:path';
import {
  type ConfigDoc,
  type ConfigObject,
  type ConfigStack,
  effectiveConfig,
  toSchemaView,
} from '@erp/config';
import { type PublishCheckInput, type PublishCheckTx, rolesOf } from '@erp/config/server';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { openedBeyond, type RoleDef } from '@erp/permissions';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { galleryOps, readPageFiles } from '../../../../tools/seed/gallery.mjs';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { publishCheck } from '../../src/procedures/publishing.ts';
import { COMPANY, DEAL, ROLE_IDS } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const USER = newId();
const en = (text: string) => ({ en: text });
const template = (readTemplate(join(templatesDir, 'crm')) as { doc: ConfigDoc }).doc;
const objects = template.objects as ConfigObject[];

const stackOf = (layer: readonly ConfigObject[], own: readonly object[] = []): ConfigStack =>
  ({
    layers: [{ templateId: newId(), version: 1, doc: { schemaVersion: 1, objects: layer } }],
    doc: { schemaVersion: 1, objects: own },
  }) as unknown as ConfigStack;

/** The issues of a write by a member who holds `roleId`, as `path code message`. */
async function judged(before: ConfigStack, after: ConfigStack, roleId: string = ROLE_IDS.admin) {
  const input: PublishCheckInput = {
    before,
    after,
    roleIdsOf: async () => [roleId],
    inTransaction: async (run) => {
      const query = async (sql: string, params: unknown[] = []) => {
        // Somebody has every two roles together.
        if (sql.includes('as mapped')) {
          const all = [before, after].flatMap((side) => effectiveConfig(side).objects);
          const ids = all.filter((o) => o.kind === 'role').map((o) => o.id);
          return [{ role_ids: [...new Set(ids)], mapped: true }];
        }
        if (sql.includes('tenant.user_roles u'))
          return (params[1] as string[]).map((id) => ({ id }));
        // Every record type holds records of others; no field has old values under its id.
        if (sql.includes('tenant.record_versions')) {
          return (params[1] as string[]).map((id) => ({ id }));
        }
        return [];
      };
      return run({ tenantId: newId(), query } as unknown as PublishCheckTx);
    },
    neverHeld: async () => [],
    lastFields: async () => new Map(),
    lastHeld: async () => new Map(),
  };
  // Who publishes is in no unit and no group.
  const db = { read: async (run: (tx: object) => unknown) => run({ query: async () => [] }) };
  const check = publishCheck({ userId: USER, staffId: null }, {}, db as unknown as TenantDb);
  return check(input).then(
    () => [],
    (error: { issues?: { path: string; code: string; message?: string }[] }) => {
      if (error.issues === undefined) throw error;
      return error.issues.map((i) => [i.path, i.code, i.message].filter(Boolean).join(' '));
    },
  );
}

/** Both ways: the publish, and the rollback of it. */
async function passes(before: ConfigStack, after: ConfigStack): Promise<void> {
  expect(await judged(before, after)).toEqual([]);
  expect(await judged(after, before)).toEqual([]);
}

const bodyOf = (id: string) =>
  structuredClone(objects.find((o) => o.id === id)?.body) as unknown as Record<string, unknown>;
const change = (id: string, body: object): object => {
  const { kind, key } = objects.find((o) => o.id === id) as ConfigObject;
  return { id, kind, key, rev: 1, body: { ...bodyOf(id), ...body } };
};
const role = (id: string, key: string, body: object) => ({
  id,
  kind: 'role',
  key,
  rev: 1,
  body: { name: en(key), grants: {}, ...body },
});
const field = (id: string, key: string, body: object) => ({
  id,
  kind: 'field',
  key,
  rev: 1,
  body: { name: en(key), order: 90, type: 'text', ...body },
});

describe('the administrator of a company on the CRM template', () => {
  it("publishes and takes back the template's own upgrades", async () => {
    // Every record type of the template, its links that delete along included, comes in one upgrade.
    const types = objects.filter((o) => o.kind === 'record_type').map((o) => o.id);
    const links = toSchemaView(effectiveConfig(stackOf(objects))).types.flatMap((t) =>
      t.fields.filter((f) => f.onDelete === 'cascade'),
    );
    expect(links.length).toBeGreaterThan(0);
    for (const typeId of types) {
      const without = objects.filter((o) => {
        const { typeId: home, targetTypeId } = o.body as { typeId?: string; targetTypeId?: string };
        return ![o.id, home, targetTypeId].includes(typeId);
      });
      await passes(stackOf(without), stackOf(objects));
    }
    // One in which every link of the template first deleted nothing along.
    const cleared = objects.map((o) => {
      const { onDelete: _rule, ...body } = o.body as { onDelete?: string };
      return { ...o, body } as unknown as ConfigObject;
    });
    await passes(stackOf(cleared), stackOf(objects));
  });

  it('publishes and takes back the gallery', async () => {
    const byKey = new Map(objects.map((o) => [o.key, o]));
    const { ops } = galleryOps({ existing: [], template: byKey, pages: readPageFiles() });
    const own = (ops as { op: string; id?: string; body?: object; object?: object }[]).map((op) =>
      op.op === 'add'
        ? { ...op.object, rev: 1 }
        : change(op.id as string, op.body as Record<string, unknown>),
    );
    // Its record type is new; the admin role covers it once it is live, so what follows is theirs.
    const live = stackOf(objects, own);
    const plain = own.filter((o) => (o as { kind: string }).kind !== 'page');
    await passes(stackOf(objects, plain), live);
  });

  it('changes what conditions, links, defaults and roles do', async () => {
    const [region, link, north, linked, portal] = [newId(), newId(), newId(), newId(), newId()];
    const when = {
      v: 1,
      root: { op: 'eq', left: { field: region }, right: { value: 'north' } },
    };
    const own = [
      field(region, 'x_region', { typeId: COMPANY }),
      field(link, 'x_co', { typeId: DEAL, type: 'reference', targetTypeId: COMPANY }),
      role(north, 'x_north', {
        rules: {
          [COMPANY]: { read: { allow: true, when }, update: { allow: true, when } },
        },
      }),
      role(linked, 'x_linked', {
        rules: { [DEAL]: { read: { allow: true, via: [{ field: link, action: 'update' }] } } },
      }),
      role(portal, 'x_portal', { rules: { [DEAL]: { read: { allow: true } } } }),
    ];
    const before = stackOf(objects, own);
    const after = (over: Record<string, object | null>) =>
      stackOf(
        objects,
        own.flatMap((o) => (o.id in over ? (over[o.id] ? [over[o.id] as object] : []) : [o])),
      );
    const all = { read: { allow: true }, update: { allow: true } };
    const start = { typeId: COMPANY, defaultValue: { formula: '"north"' } };
    const cases: Record<string, object | null>[] = [
      { [region]: field(region, 'x_region', start) },
      {
        [region]: field(region, 'x_region', {
          ...start,
          defaultValue: undefined,
          computed: start.defaultValue,
        }),
      },
      { [north]: role(north, 'x_north', { rules: { [COMPANY]: all } }) },
      { [north]: null },
      {
        [portal]: role(portal, 'x_portal', {
          audience: 'portal',
          rules: { [DEAL]: { read: { allow: true } } },
        }),
      },
      {
        [link]: field(link, 'x_co', {
          typeId: DEAL,
          type: 'reference',
          targetTypeId: COMPANY,
          onDelete: 'cascade',
        }),
      },
    ];
    for (const over of cases) await passes(before, after(over));
    // The same changes are not for somebody who may only read companies and deals.
    const reader = role(newId(), 'x_reader', {
      grants: { 'config.edit.data': true, 'config.edit.roles': true, 'config.publish': true },
      rules: { [COMPANY]: { read: { allow: true } } },
    });
    const with_ = (s: ConfigStack): ConfigStack =>
      ({
        ...s,
        doc: { schemaVersion: 1, objects: [...(s.doc as ConfigDoc).objects, reader] },
      }) as ConfigStack;
    for (const over of cases) {
      expect(await judged(with_(before), with_(after(over)), reader.id)).not.toEqual([]);
    }
  });

  it('gives every role of the template beside every other', () => {
    const live = effectiveConfig(stackOf(objects));
    const ids = live.objects.filter((o) => o.kind === 'role').map((o) => o.id);
    const schema = toSchemaView(live);
    const roles = new Map(rolesOf(live, ids, () => schema, 'any').map((r) => [r.id, r]));
    const give = (actor: string, held: string, given: string) =>
      openedBeyond(
        [...(roles.has(actor) ? [roles.get(actor) as RoleDef] : [])],
        [roles.get(held) as RoleDef],
        [roles.get(held) as RoleDef, roles.get(given) as RoleDef],
        'anywhere',
      ).length;
    const pairs = ids.flatMap((held) => ids.map((given) => [held, given] as const));
    // The template's viewer does not see some fields that the others show, so there is something to judge.
    expect(pairs.some(([held, given]) => give(newId(), held, given) > 0)).toBe(true);
    for (const [held, given] of pairs) expect(give(ROLE_IDS.admin, held, given)).toBe(0);
  });

  it('changes a role whose rules depend on where its holder is', async () => {
    const [unit, team] = [newId(), newId()];
    const root = { op: 'in', left: { field: unit }, right: [{ var: 'user.orgUnits' }] };
    const ofMyUnits = { allow: true, when: { v: 1, root } };
    const own = (rules: object) =>
      stackOf(objects, [
        field(unit, 'x_unit', { typeId: DEAL, type: 'orgUnit', orgUnitDefault: 'creator' }),
        role(team, 'x_team', { rules: { [DEAL]: rules } }),
      ]);
    const before = own({ read: ofMyUnits });
    for (const rules of [{}, { read: { allow: true } }, { read: ofMyUnits, update: ofMyUnits }]) {
      await passes(before, own(rules));
    }
  });
});
