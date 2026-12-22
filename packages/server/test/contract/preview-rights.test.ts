// configuration.md §8.3 (T12DS06a): a preview of the whole draft shows its screens, types and
// fields, and never gives the previewer more than their live roles do. The previewer here holds
// `config.edit.roles`, `config.edit.data` and `config.publish`, so they can widen their own role in
// the draft; publishing that is refused (§7.14), and previewing it opens nothing either. Through
// the API, on a tenant in storage 1 (one document per version) and one in storage 2 (rows).
import type { ConfigObject, DraftOp } from '@erp/config';
import { applyDraftOps, discardDraft, getDraft } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { toRows } from '../../../config/src/server/convert.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

const BUILDER = '0190f300-0000-7000-8000-00000000d6a1';
/** Only publishes: no grant to edit record types. */
const PUBLISHER = '0190f300-0000-7000-8000-00000000d6a3';
const SECRET = '0190f300-0000-7000-8000-00000000d6a2';
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const en = (text: string) => ({ en: text });
const allow = { allow: true };
const deny = { allow: false };
const all = { read: allow, create: allow, update: allow, delete: allow };
const nameIs = (value: string) => ({
  v: 1,
  root: { op: 'eq', left: { field: NAME }, right: { value } },
});
/** Reads and updates the deals named `open`, exports none, sees nothing tagged `secret`. */
const BUILDER_BODY = {
  name: en('Builder'),
  grants: { 'config.edit.roles': true, 'config.edit.data': true, 'config.publish': true },
  rules: {
    [DEAL]: {
      read: { allow: true, when: nameIs('open') },
      update: { allow: true, when: nameIs('open') },
      actions: { export: deny },
    },
  },
  tagRules: { secret: 'hidden' },
};
const secretBody = { typeId: DEAL, name: en('Secret'), order: 90, type: 'text' };
const extra = [
  { id: BUILDER, kind: 'role', key: 'x_builder', rev: 1, body: BUILDER_BODY },
  {
    id: PUBLISHER,
    kind: 'role',
    key: 'x_publisher',
    rev: 1,
    body: { name: en('Publisher'), grants: { 'config.publish': true }, rules: {} },
  },
  {
    id: SECRET,
    kind: 'field',
    key: 'x_secret',
    rev: 1,
    body: { ...secretBody, tags: ['secret'] },
  },
] as unknown as ConfigObject[];

type Headers = Record<string, string>;
type Res = { status: number; data: unknown };
interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface Resolved {
  recordTypes: {
    id: string;
    fields: { id: string }[];
    access: Record<string, { allow: boolean } | undefined>;
  }[];
}
const READ_ONLY: Headers = { 'x-config-preview': '1' };
const LIVE: Headers = { 'x-config-preview': 'live' };
const EVERY: Headers[] = [{}, READ_ONLY, LIVE];
const PREVIEWS = [READ_ONLY, LIVE];
const seed = { userId: null, staffId: null, requestId: 'preview-rights' };

describe.each(['storage 1', 'storage 2'])(
  'a preview gives no more than the live roles: %s',
  (s) => {
    let ws: Workspace;
    let app: ReturnType<typeof testApp>;
    let open: Row;
    let closed: Row;
    const builder = () => ws.members.limited;
    const admin = () => ws.members.admin;
    const sales = () => ws.members.sales;

    const call = async (m: Member, path: string, input?: unknown, headers: Headers = {}) => {
      const res = await app.fetch(
        new Request(`https://${ws.host}/api/rpc/${path.split('.').join('/')}`, {
          method: 'POST',
          headers: {
            origin: `https://${ws.host}`,
            cookie: m.session.cookie,
            'content-type': 'application/json',
            ...headers,
          },
          body: JSON.stringify({ json: input }),
        }),
      );
      const body = (await res.json()) as { json?: unknown };
      return { status: res.status, data: body.json ?? {} } satisfies Res;
    };
    const ok = async <T>(res: Promise<Res>): Promise<T> => {
      const r = await res;
      expect(r.status, JSON.stringify(r.data)).toBe(200);
      return r.data as T;
    };
    const status = async (path: string, input: unknown, headers: Headers) =>
      (await call(builder(), path, input, headers)).status;
    const discard = async () => {
      const d = await getDraft(ws.db);
      if (d?.open) await discardDraft(ws.db, seed, { expectedRev: d.rev });
    };
    /** The draft is the published configuration with these operations, and nothing else. */
    const draftWith = async (...ops: unknown[]) => {
      await discard();
      const d = await getDraft(ws.db);
      await applyDraftOps(ws.db, seed, { expectedRev: d?.rev ?? 0, ops: ops as DraftOp[] });
    };
    const builderAs = (body: Record<string, unknown>) => ({
      op: 'update',
      id: BUILDER,
      body: { ...BUILDER_BODY, ...body },
    });
    const newType = (id: string) => ({
      op: 'add',
      object: {
        id,
        kind: 'record_type',
        key: `x_t_${id.slice(-8)}`,
        body: { name: en('Trial'), pluralName: en('Trials'), storage: 'json' },
      },
    });
    const typeOf = async (typeId: string, headers: Headers) => {
      const { config } = await ok<{ config: Resolved }>(
        call(builder(), 'config.resolved', undefined, headers),
      );
      return config.recordTypes.find((t) => t.id === typeId);
    };

    beforeAll(async () => {
      ws = await crmWorkspace('standard', extra);
      if (s === 'storage 2') await toRows(ws.db);
      await overrideFeatures(ws.tenantId, {
        'builder.role_preview': true,
        'records.csv': true,
        'records.history': true,
      });
      app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
      await setUserRoles(ws.db, seed, builder().userId, [BUILDER]);
      await setUserRoles(ws.db, seed, sales().userId, [ROLE_IDS.sales, PUBLISHER]);
      const deal = (name: string) =>
        ok<Row>(
          call(admin(), 'records.create', {
            typeId: DEAL,
            values: { [NAME]: name, [STAGE]: 'lead', [SECRET]: `secret of ${name}` },
          }),
        );
      open = await deal('open');
      closed = await deal('closed');
      await ok(
        call(admin(), 'records.create', { typeId: COMPANY, values: { [COMPANY_NAME]: 'C' } }),
      );
    }, 120_000);

    it('a type the live role may not read stays closed when the draft widens the role', async () => {
      await draftWith(builderAs({ rules: { ...BUILDER_BODY.rules, [COMPANY]: all, [DEAL]: all } }));
      for (const headers of EVERY) {
        const label = JSON.stringify(headers);
        expect(await status('records.list', { typeId: COMPANY }, headers), label).toBe(403);
        const count = { typeId: COMPANY, measures: [{ fn: 'count' }] };
        expect(await status('records.totals', count, headers), label).toBe(403);
        const company = { typeId: COMPANY, values: { [COMPANY_NAME]: 'mine' } };
        expect(await status('records.create', company, headers), label).toBe(403);
        expect(await typeOf(COMPANY, headers), label).toBeUndefined();
        // Actions the live role does not have on a type it reads.
        const deal = { typeId: DEAL, values: { [NAME]: 'open', [STAGE]: 'lead' } };
        expect(await status('records.create', deal, headers), label).toBe(403);
        const gone = { typeId: DEAL, id: open.id, expectedVersion: open.version };
        expect(await status('records.remove', gone, headers), label).toBe(403);
      }
    });

    it('a widened condition and a widened export open no record and no file', async () => {
      await draftWith(builderAs({ rules: { [DEAL]: all } }));
      for (const headers of EVERY) {
        const label = JSON.stringify(headers);
        const { rows } = await ok<{ rows: Row[] }>(
          call(builder(), 'records.list', { typeId: DEAL }, headers),
        );
        expect(
          rows.map((r) => r.id),
          label,
        ).toEqual([open.id]);
        const other = await call(
          builder(),
          'records.get',
          { typeId: DEAL, id: closed.id },
          headers,
        );
        expect(JSON.stringify(other.data), label).not.toContain(closed.id);
        expect(await status('records.exportCsv', { typeId: DEAL }, headers), label).toBe(403);
        expect((await typeOf(DEAL, headers))?.access, label).toMatchObject({
          create: deny,
          delete: deny,
        });
        // Not a missing feature: the admin exports.
        expect((await call(admin(), 'records.exportCsv', { typeId: DEAL }, headers)).status).toBe(
          200,
        );
        const change = {
          id: closed.id,
          expectedVersion: closed.version,
          values: { [NAME]: 'open' },
        };
        const update = await status('records.update', { typeId: DEAL, ...change }, headers);
        expect(update, label).not.toBe(200);
      }
      // What the live role may do still works in a live preview.
      const saved = await ok<Row>(
        call(
          builder(),
          'records.update',
          { typeId: DEAL, id: open.id, expectedVersion: open.version, values: { [STAGE]: 'won' } },
          LIVE,
        ),
      );
      open = saved;
    });

    it.each([
      ['the tag of the field', { op: 'update', id: SECRET, body: secretBody }],
      [
        'the tag rule of the role',
        { op: 'update', id: BUILDER, body: { ...BUILDER_BODY, tagRules: {} } },
      ],
    ])('a hidden field stays hidden when the draft removes %s', async (_what, op) => {
      await draftWith(op);
      for (const headers of EVERY) {
        const label = JSON.stringify(headers);
        const about = { typeId: DEAL, id: open.id };
        for (const [path, input] of [
          ['records.list', { typeId: DEAL }],
          ['records.get', about],
          ['records.history', about],
        ] as const) {
          const got = await ok(call(builder(), path, input, headers));
          expect(JSON.stringify(got), `${path} ${label}`).not.toContain('secret of');
        }
        const filter = { v: 1, root: { op: 'eq', left: { field: SECRET }, right: { value: 'x' } } };
        expect(await status('records.list', { typeId: DEAL, filter }, headers), label).toBe(422);
        const shown = (await typeOf(DEAL, headers))?.fields.map((f) => f.id);
        expect(shown, label).toContain(NAME);
        expect(shown, label).not.toContain(SECRET);
      }
    });

    it('a field the draft tags is hidden in the preview', async () => {
      const amount = objectOf('field', 'amount', DEAL).body as Record<string, unknown>;
      await draftWith({ op: 'update', id: AMOUNT, body: { ...amount, tags: ['secret'] } });
      expect((await typeOf(DEAL, {}))?.fields.map((f) => f.id)).toContain(AMOUNT);
      for (const headers of PREVIEWS) {
        expect((await typeOf(DEAL, headers))?.fields.map((f) => f.id)).not.toContain(AMOUNT);
      }
    });

    it('a preview as roles stays within the live roles too', async () => {
      const wide = newId();
      await draftWith(builderAs({ rules: { [DEAL]: all, [COMPANY]: all }, tagRules: {} }), {
        op: 'add',
        object: {
          id: wide,
          kind: 'role',
          key: 'x_wide',
          body: { name: en('Wide'), grants: {}, rules: { [DEAL]: all, [COMPANY]: all } },
        },
      });
      for (const preview of PREVIEWS) {
        for (const role of [BUILDER, wide, ROLE_IDS.admin]) {
          const headers = { ...preview, 'x-config-preview-roles': role };
          const label = JSON.stringify(headers);
          expect(await status('records.list', { typeId: COMPANY }, headers), label).toBe(403);
          expect(await typeOf(COMPANY, headers), label).toBeUndefined();
          const { rows } = await ok<{ rows: Row[] }>(
            call(builder(), 'records.list', { typeId: DEAL }, headers),
          );
          expect(
            rows.map((r) => r.id),
            label,
          ).toEqual([open.id]);
          expect(JSON.stringify(rows), label).not.toContain('secret of');
          const shown = await typeOf(DEAL, headers);
          expect(
            shown?.fields.map((f) => f.id),
            label,
          ).not.toContain(SECRET);
          expect(shown?.access, label).toMatchObject({ create: deny, delete: deny });
        }
      }
    });

    it('a type only the draft has is usable until another person wrote a record of it', async () => {
      const typeId = newId();
      const ops = [
        newType(typeId),
        builderAs({ rules: { ...BUILDER_BODY.rules, [typeId]: all } }),
        { op: 'update', id: ROLE_IDS.admin, body: await adminWith(typeId) },
      ];
      await draftWith(...ops);
      // Nobody else's records: the previewer tries their new type, their own records included.
      await ok(call(builder(), 'records.create', { typeId, values: {} }, LIVE));
      for (const headers of PREVIEWS) {
        const { rows } = await ok<{ rows: Row[] }>(
          call(builder(), 'records.list', { typeId }, headers),
        );
        expect(rows).toHaveLength(1);
        expect((await typeOf(typeId, headers))?.access).toMatchObject({
          read: allow,
          create: allow,
        });
      }
      // The builder wrote it, so it is another person's record to the admin.
      for (const headers of PREVIEWS) {
        expect((await call(admin(), 'records.list', { typeId }, headers)).status).toBe(403);
        const made = await call(admin(), 'records.create', { typeId, values: {} }, headers);
        expect(made.status).toBe(403);
      }
      // Drafted again after a discard, the records are still somebody's.
      await draftWith(...ops);
      expect((await call(admin(), 'records.list', { typeId }, READ_ONLY)).status).toBe(403);
      expect((await call(builder(), 'records.list', { typeId }, READ_ONLY)).status).toBe(200);
    });

    it('a type only the draft has is closed to a publisher who may not edit record types', async () => {
      const typeId = newId();
      const body = objectOf('role', 'sales').body as { rules: object };
      await draftWith(newType(typeId), {
        op: 'update',
        id: ROLE_IDS.sales,
        body: { ...body, rules: { ...body.rules, [typeId]: all } },
      });
      for (const headers of PREVIEWS) {
        expect((await call(sales(), 'records.list', { typeId }, headers)).status).toBe(403);
        const made = await call(sales(), 'records.create', { typeId, values: {} }, headers);
        expect(made.status).toBe(403);
        // The rest of the draft is theirs to preview as before.
        expect((await call(sales(), 'records.list', { typeId: DEAL }, headers)).status).toBe(200);
      }
    });

    async function adminWith(typeId: string): Promise<Record<string, unknown>> {
      const body = structuredClone(objectOf('role', 'admin').body) as { rules: object };
      return { ...body, rules: { ...body.rules, [typeId]: all } };
    }
  },
);
