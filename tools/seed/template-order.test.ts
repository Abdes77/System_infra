// The order of a release that adds a one-way member to a template (chain F, review R8 of repairs 8,
// M1; docs/RUNBOOK.md, "Release the rule that the lines of a quote follow the quote"). A build from
// before `via.action` refuses the whole configuration that holds it, so `pnpm seed:templates` does
// not publish such a version over one without it until it is told that the new build serves. The
// refusal comes before anything is written. No database: the template store is replaced, the
// version "before" is the CRM template of today with `action` taken out of its link rules.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  oneWayMembers,
  readTemplate,
  refusedMembers,
  SeedOrderError,
  seedArgs,
  seedTemplate,
  templatesDir,
} from './templates.mjs';

type Doc = { schemaVersion: number; objects: { id: string; kind: string; body: unknown }[] };
const crmFolder = join(templatesDir, 'crm');
const crm = readTemplate(crmFolder) as { id: string; key: string; doc: Doc };

/** The document without `action` on any entry of a link rule: what a build of before can read. */
const withoutAction = (value: unknown, key?: string): unknown => {
  if (Array.isArray(value)) {
    return value.map((entry) => {
      if (key === 'via' && entry !== null && typeof entry === 'object') {
        const { action: _action, ...rest } = entry as Record<string, unknown>;
        return rest;
      }
      return withoutAction(entry);
    });
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, withoutAction(v, k)] as const),
    );
  }
  return value;
};
const before = withoutAction(crm.doc) as Doc;

/** A platform with `published` as the newest version of the CRM template (null: none yet). */
const platform = (published: Doc | null) => {
  const written: string[] = [];
  const conn = {
    query: async (text: string) => {
      if (text.includes('pg_advisory')) return [];
      if (text.includes('from platform.templates')) return [{ id: crm.id }];
      if (text.includes('from platform.template_versions')) return [{ doc: published }];
      throw new Error(`unexpected query: ${text}`);
    },
  };
  const store = {
    createTemplate: async () => {
      throw new Error('the template exists');
    },
    getTemplateDraft: async () => ({ baseVersion: published === null ? null : 3 }),
    saveTemplateDraft: async () => {
      written.push('draft');
    },
    publishTemplateVersion: async () => {
      written.push('publish');
      return { version: published === null ? 1 : 4 };
    },
  };
  return { conn, store, written };
};
const actor = { userId: null, staffId: null, requestId: 'template-order-test' };

describe('oneWayMembers', () => {
  it('the CRM template holds `via.action`; the same document without it holds none', () => {
    expect(oneWayMembers(crm.doc)).toEqual(['via.action']);
    expect(oneWayMembers(before)).toEqual([]);
    // Only an entry of `via` counts, wherever the rule stands; `action` elsewhere is no member.
    expect(oneWayMembers({ a: [{ b: { via: [{ field: 'x', action: 'read' }] } }] })).toEqual([
      'via.action',
    ]);
    expect(
      oneWayMembers({ via: [{ field: 'x' }], action: 'update', steps: [{ action: 'x' }] }),
    ).toEqual([]);
  });

  it('refusedMembers: only a new member, only over a published version, only when not serving', () => {
    expect(refusedMembers(before, crm.doc, false)).toEqual(['via.action']);
    expect(refusedMembers(before, crm.doc, true)).toEqual([]);
    expect(refusedMembers(before, crm.doc, undefined)).toEqual([]);
    expect(refusedMembers(null, crm.doc, false)).toEqual([]);
    expect(refusedMembers(crm.doc, crm.doc, false)).toEqual([]);
    expect(refusedMembers(crm.doc, before, false)).toEqual([]);
  });
});

describe('seedTemplate and the order of a release', () => {
  it('refuses the version with the new member before anything is written', async () => {
    const { conn, store, written } = platform(before);
    const refusal = await seedTemplate(conn, actor, crmFolder, {
      newBuildServes: false,
      store,
    }).catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(SeedOrderError);
    expect((refusal as SeedOrderError).members).toEqual(['via.action']);
    expect((refusal as Error).message).toContain('--new-build-serves');
    expect((refusal as Error).message).toContain('docs/RUNBOOK.md');
    expect(written).toEqual([]);
  });

  it('publishes it once the new build serves', async () => {
    const { conn, store, written } = platform(before);
    const result = await seedTemplate(conn, actor, crmFolder, { newBuildServes: true, store });
    expect(result).toEqual({ key: 'crm', published: true, version: 4 });
    expect(written).toEqual(['draft', 'publish']);
  });

  it('a caller that says nothing seeds as before (tests, the development seed)', async () => {
    const { conn, store, written } = platform(before);
    expect(await seedTemplate(conn, actor, crmFolder, { store })).toEqual({
      key: 'crm',
      published: true,
      version: 4,
    });
    expect(written).toEqual(['draft', 'publish']);
  });

  it('nothing to refuse: the member is published already, or no version is', async () => {
    // The same content: unchanged, nothing written.
    const same = platform(crm.doc);
    expect(
      await seedTemplate(same.conn, actor, crmFolder, { newBuildServes: false, store: same.store }),
    ).toEqual({ key: 'crm', published: false, version: 3 });
    expect(same.written).toEqual([]);
    // Another change over a version that holds the member already.
    const other: Doc = { ...crm.doc, objects: crm.doc.objects.slice(1) };
    expect(oneWayMembers(other)).toEqual(['via.action']);
    const changed = platform(other);
    expect(
      (
        await seedTemplate(changed.conn, actor, crmFolder, {
          newBuildServes: false,
          store: changed.store,
        })
      ).published,
    ).toBe(true);
    // A first version: no build reads the template yet.
    const first = platform(null);
    expect(
      (
        await seedTemplate(first.conn, actor, crmFolder, {
          newBuildServes: false,
          store: first.store,
        })
      ).published,
    ).toBe(true);
  });
});

describe('seedArgs', () => {
  it('the command refuses by default and serves with the flag; anything else is no argument', () => {
    expect(seedArgs([])).toEqual({ newBuildServes: false });
    expect(seedArgs(['--new-build-serves'])).toEqual({ newBuildServes: true });
    expect(() => seedArgs(['--force'])).toThrow(/usage/);
    expect(() => seedArgs(['--new-build-serves=no'])).toThrow(/usage/);
  });
});
