// The portal contract (docs/design/part-20.md 4.3): exactly these procedures, each with its feature
// key, access rule and effect; the name is trimmed and 1 to 100 characters; records and files take
// and answer what the member procedures of the same name do, a total without `convert`; only the
// signed-in portal user writes, and no `meta` names a quota (the handler asks).
import { describe, expect, it } from 'vitest';
import {
  contract,
  contractToJson,
  PORTAL_ACCESS,
  type PortalProcedureMeta,
  portalContract,
  portalProfileSetInputSchema,
  portalTotalsInputSchema,
} from '../src/index.ts';
import { portalLinkOpenSchema } from '../src/portal/contract.ts';

const write = { access: 'session', effect: 'change', feature: 'portal' };
const read = { access: 'session-or-link', effect: 'read', feature: 'portal' };
/** The schemas a procedure of either contract was made with. */
const schemasOf = (procedure: unknown) =>
  (procedure as { '~orpc': { inputSchema?: unknown; outputSchema?: unknown } })['~orpc'];

describe('portalContract', () => {
  it('holds exactly these procedures with their metas', () => {
    const procedures = contractToJson(portalContract).procedures.map((p) => ({
      path: p.path,
      meta: p.meta,
    }));
    expect(procedures).toEqual([
      { path: 'portal.config', meta: read },
      { path: 'portal.files.download', meta: read },
      { path: 'portal.files.info', meta: read },
      { path: 'portal.linkOpen', meta: { ...read, feature: 'portal.links' } },
      { path: 'portal.me', meta: read },
      { path: 'portal.profileSet', meta: write },
      { path: 'portal.records.computed', meta: read },
      { path: 'portal.records.create', meta: write },
      { path: 'portal.records.get', meta: read },
      { path: 'portal.records.labels', meta: read },
      { path: 'portal.records.list', meta: read },
      { path: 'portal.records.remove', meta: write },
      { path: 'portal.records.totals', meta: read },
      { path: 'portal.records.update', meta: write },
    ]);
  });

  // Literal lists: a new procedure fails here until someone decides who may call it.
  it('each access value names exactly its procedures', () => {
    const procedures = contractToJson(portalContract).procedures.map((p) => ({
      path: p.path,
      meta: p.meta as unknown as PortalProcedureMeta,
    }));
    const pathsOf = (access: string) =>
      procedures.filter((p) => p.meta.access === access).map((p) => p.path);
    expect({
      'session-or-link': pathsOf('session-or-link'),
      session: pathsOf('session'),
      none: pathsOf('none'),
    }).toEqual({
      'session-or-link': [
        'portal.config',
        'portal.files.download',
        'portal.files.info',
        'portal.linkOpen',
        'portal.me',
        'portal.records.computed',
        'portal.records.get',
        'portal.records.labels',
        'portal.records.list',
        'portal.records.totals',
      ],
      session: [
        'portal.profileSet',
        'portal.records.create',
        'portal.records.remove',
        'portal.records.update',
      ],
      none: [],
    });
    expect(PORTAL_ACCESS).toHaveLength(3);
    // A link reads and never writes.
    for (const { path, meta } of procedures) {
      if (meta.access === 'session-or-link') expect(meta.effect, path).toBe('read');
    }
  });

  it('portal.linkOpen takes nothing and answers the link of the header, without its token', () => {
    const { inputSchema } = schemasOf(portalContract.portal.linkOpen);
    expect(inputSchema).toBeUndefined();
    expect(Object.keys(portalLinkOpenSchema.shape.link.shape)).toEqual([
      'id',
      'expiresAt',
      'typeId',
      'recordId',
      'pageId',
      'paramName',
    ]);
  });

  it('reads records with the schemas of the member procedures, and totals without convert', () => {
    for (const name of ['list', 'get', 'totals', 'labels', 'computed'] as const) {
      const [ours, theirs] = [portalContract.portal.records[name], contract.records[name]];
      expect(schemasOf(ours).outputSchema, name).toBe(schemasOf(theirs).outputSchema);
      if (name === 'totals') continue;
      expect(schemasOf(ours).inputSchema, name).toBe(schemasOf(theirs).inputSchema);
    }
    expect(schemasOf(portalContract.portal.records.totals).inputSchema).toBe(
      portalTotalsInputSchema,
    );
    const query = { typeId: 't', measures: [{ fn: 'count' as const }], fresh: true };
    expect(portalTotalsInputSchema.parse({ ...query, convert: { currency: 'SEK' } })).toEqual(
      query,
    );
  });

  it('writes records and reads files with the schemas of the member procedures', () => {
    const { records, files } = portalContract.portal;
    const pairs = [
      ...(['create', 'update', 'remove'] as const).map((n) => [n, records[n], contract.records[n]]),
      ...(['info', 'download'] as const).map((n) => [n, files[n], contract.files[n]]),
    ] as const;
    for (const [name, ours, theirs] of pairs) {
      expect(schemasOf(ours).inputSchema, String(name)).toBe(schemasOf(theirs).inputSchema);
      expect(schemasOf(ours).outputSchema, String(name)).toBe(schemasOf(theirs).outputSchema);
    }
  });

  it('trims the name of profileSet and takes 1 to 100 characters', () => {
    expect(portalProfileSetInputSchema.parse({ name: '  Ada  ' })).toEqual({ name: 'Ada' });
    expect(portalProfileSetInputSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(portalProfileSetInputSchema.safeParse({ name: 'x'.repeat(100) }).success).toBe(true);
    expect(portalProfileSetInputSchema.safeParse({ name: 'x'.repeat(101) }).success).toBe(false);
    expect(portalProfileSetInputSchema.safeParse({}).success).toBe(false);
  });
});
