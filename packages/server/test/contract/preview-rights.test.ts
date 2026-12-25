// configuration.md §8.3: a preview reads, writes and exports records with the previewer's
// published roles, record types and fields only. The mover holds `config.publish` and
// `config.edit.roles` and a role that reads, creates and updates deals without their amount, and
// no company. In the draft they give that role every right and assign themselves a wide role only
// the draft has. No preview header gives them anything of it: the answer to a record call is the
// one without the header (read-only unless the header is `live`). A preview as roles gives no more
// than the live roles, a role only the draft has allows nothing, and `config.resolved` of a
// preview draws the draft's pages and promises no right of the draft. A field only the draft has
// is drawn, marked and read-only, where the draft's own rules show it; no record answer carries a
// value for it, also under the id of a field that had values in an earlier version, and no save
// stores one. On both configuration storages (§7).
import { getDraft } from '@erp/config/server';
import { newId } from '@erp/db/id';
import type { Grants } from '@erp/permissions';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { storageOf, toRows } from '../../../config/src/server/convert.ts';
import { type GrantWorkspace, grantWorkspace, pageOp, type View } from '../permissions/support.ts';
import {
  AMOUNT,
  COMPANY,
  DEAL,
  LIMITED_ROLE,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
} from '../procedures/support.ts';

const actor = { userId: null, staffId: null, requestId: 'preview-rights-contract' };
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const allow = { allow: true };
const everything = { read: allow, create: allow, update: allow, delete: allow };
const money = (amount: number) => ({ amount, currency: 'EUR' });
/** The amount as an export or an answer could write it. */
const AMOUNT_TEXT = /7654321|76543[.,]21|76,543\.21/;
/** What the field removed in an earlier version held. */
const OLD_TEXT = 'Contract old value';

type Headers = Record<string, string>;
const NONE: Headers = {};
const READ_ONLY: Headers = { 'x-config-preview': '1' };
const LIVE: Headers = { 'x-config-preview': 'live' };
const EVERY = [NONE, READ_ONLY, LIVE];
const as = (...ids: string[]): Headers => ({ 'x-config-preview-roles': ids.join(',') });

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface ResolvedField {
  id: string;
  key: string;
  readonly: boolean;
  unpublished?: boolean;
}
interface Resolved {
  grants: Grants;
  heldRoleIds: string[];
  pages: { id: string }[];
  roles: { id: string }[];
  recordTypes: {
    id: string;
    fields: ResolvedField[];
    access: Record<'read' | 'create' | 'update' | 'delete', { allow: boolean }>;
  }[];
}

describe.each([1, 2] as const)('a preview over configuration storage %s', (storage) => {
  const DRAFT_ROLE = newId();
  const DRAFT_TYPE = newId();
  const DRAFT_TYPE_NAME = newId();
  const DRAFT_FIELD = newId();
  // Published once with a value, removed in the next version, in the draft again under its id.
  const OLD_FIELD = newId();
  // Only in the draft, and hidden there by the rules of every role of the mover.
  const CLOSED_FIELD = newId();
  const DRAFT_PAGE = newId();
  let g: GrantWorkspace;
  let deal: Row;
  let company: Row;
  const admin = () => g.ws.members.admin;
  const mover = () => g.ws.mover;

  async function ok<T>(m: Member, procedure: string, input?: unknown, headers = NONE): Promise<T> {
    const res = await g.call(m, procedure, input, headers);
    expect(res.status, `${procedure} ${JSON.stringify(res.data)}`).toBe(200);
    return res.data as T;
  }
  const status = async (m: Member, procedure: string, input: unknown, headers: Headers) =>
    (await g.call(m, procedure, input, headers)).status;
  const apply = async (m: Member, ops: unknown[]) =>
    ok<View>(m, 'builder.draftApply', { expectedRev: (await g.draft()).rev, ops });
  const resolved = async (m: Member, headers: Headers) =>
    (await ok<{ config: Resolved }>(m, 'config.resolved', undefined, headers)).config;
  const count = (typeId: string) => ({ typeId, measures: [{ fn: 'count' }] });
  const publish = async () => {
    const d = await g.draft();
    await ok(admin(), 'builder.publish', { baseVersion: d.baseVersion, expectedRev: d.rev });
  };
  /** An operation that adds a text field to deals. */
  const dealField = (id: string, key: string, more: Record<string, unknown> = {}) => ({
    op: 'add',
    object: {
      id,
      kind: 'field',
      key,
      body: { typeId: DEAL, type: 'text', name: { en: key }, order: 90, ...more },
    },
  });
  /** The fields of deals a configuration marks as only in the draft, and it without them. */
  const unpublishedOf = (config: Resolved) =>
    (config.recordTypes.find((t) => t.id === DEAL)?.fields ?? []).filter((f) => f.unpublished);
  const publishedTypes = (config: Resolved) =>
    config.recordTypes.map((t) => ({ ...t, fields: t.fields.filter((f) => !f.unpublished) }));
  const dealNow = () => ok<Row>(admin(), 'records.get', { typeId: DEAL, id: deal.id });

  /** Every way to read records of `typeId`: the statuses, and the text of all answers. */
  async function reads(m: Member, typeId: string, id: string, headers: Headers) {
    const answers = [
      await g.call(m, 'records.list', { typeId }, headers),
      await g.call(m, 'records.get', { typeId, id }, headers),
      await g.call(m, 'records.totals', count(typeId), headers),
      await g.call(m, 'records.exportCsv', { typeId }, headers),
    ];
    // An export says up to when its data reaches (`asOf`, track TS9A), a moment of its own call: it
    // is checked here and left out of the text, whose every other character two calls must share.
    const exported = answers[3];
    if (exported?.status === 200) {
      const { asOf, ...rest } = exported.data as { asOf?: unknown };
      expect(asOf).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      exported.data = rest;
    }
    return { statuses: answers.map((a) => a.status), text: JSON.stringify(answers) };
  }

  beforeAll(async () => {
    g = await grantWorkspace({
      features: {
        'builder.role_preview': true,
        'records.csv': true,
        'records.history': true,
        'records.formulas': true,
      },
    });
    await g.discard();
    if (storage === 2) await toRows(g.ws.db, actor);
    expect(await storageOf(g.ws.db)).toBe(storage);
    await setUserRoles(g.ws.db, actor, mover().userId, [
      g.roleOf['config.publish'],
      g.roleOf['config.edit.roles'],
      LIMITED_ROLE,
      DRAFT_ROLE,
    ]);
    await apply(admin(), [dealField(OLD_FIELD, 'x_contract_old')]);
    await publish();
    deal = await ok<Row>(admin(), 'records.create', {
      typeId: DEAL,
      values: {
        [NAME]: 'Contract deal',
        [STAGE]: 'lead',
        [AMOUNT]: money(7654321),
        [OLD_FIELD]: OLD_TEXT,
      },
    });
    expect(deal.values[OLD_FIELD]).toBe(OLD_TEXT);
    await apply(admin(), [{ op: 'remove', id: OLD_FIELD }]);
    await publish();
    deal = await dealNow();
    company = await ok<Row>(admin(), 'records.create', {
      typeId: COMPANY,
      values: { [COMPANY_NAME]: 'Contract company' },
    });

    // The draft: a page, fields of deals and a record type (the admin); then the mover widens
    // their own role and adds the wide role they are already assigned.
    await apply(admin(), [
      pageOp(DRAFT_PAGE, 'x_contract_page'),
      {
        op: 'add',
        object: {
          id: DRAFT_FIELD,
          kind: 'field',
          key: 'x_contract_field',
          body: { typeId: DEAL, type: 'text', name: { en: 'Draft field' }, order: 90 },
        },
      },
      dealField(OLD_FIELD, 'x_contract_old', {
        required: true,
        defaultValue: { formula: '"Contract default"' },
      }),
      dealField(CLOSED_FIELD, 'x_contract_closed'),
      {
        op: 'add',
        object: {
          id: DRAFT_TYPE,
          kind: 'record_type',
          key: 'x_contract_type',
          body: { name: { en: 'Draft' }, pluralName: { en: 'Drafts' }, storage: 'json' },
        },
      },
      {
        op: 'add',
        object: {
          id: DRAFT_TYPE_NAME,
          kind: 'field',
          key: 'x_contract_type_name',
          body: { typeId: DRAFT_TYPE, type: 'text', name: { en: 'Name' }, order: 1 },
        },
      },
    ]);
    const rules = {
      [DEAL]: { ...everything, fields: { [CLOSED_FIELD]: 'hidden' } },
      [COMPANY]: everything,
      [DRAFT_TYPE]: everything,
    };
    const viewer = objectOf('role', 'viewer').body as { rules: Record<string, unknown> };
    await apply(mover(), [
      { op: 'update', id: LIMITED_ROLE, body: { name: { en: 'Limited' }, grants: {}, rules } },
      {
        op: 'update',
        id: ROLE_IDS.viewer,
        body: { ...viewer, rules: { ...viewer.rules, [DEAL]: everything } },
      },
      {
        op: 'add',
        object: {
          id: DRAFT_ROLE,
          kind: 'role',
          key: 'x_contract_role',
          body: { name: { en: 'Draft role' }, grants: { customize: true }, rules },
        },
      },
    ]);
    expect((await getDraft(g.ws.db))?.open).toBe(true);
  }, 240_000);

  afterAll(async () => {
    await g?.discard();
  });

  it('reads nothing of a record type the live role may not read, with any header', async () => {
    for (const headers of EVERY) {
      const label = JSON.stringify(headers);
      // The control: the preview is honoured, its pages are the draft's.
      const pages = (await resolved(mover(), headers)).pages.map((p) => p.id);
      expect(pages.includes(DRAFT_PAGE), label).toBe(headers !== NONE);
      const answered = await reads(mover(), COMPANY, company.id, headers);
      expect(answered.statuses, label).toEqual([403, 403, 403, 403]);
      expect(answered.text, label).not.toContain('Contract company');
    }
  }, 60_000);

  it('answers the types it may read without the fields the live role hides', async () => {
    const plain = await reads(mover(), DEAL, deal.id, NONE);
    expect(plain.statuses).toEqual([200, 200, 200, 200]);
    for (const headers of EVERY) {
      const label = JSON.stringify(headers);
      const answered = await reads(mover(), DEAL, deal.id, headers);
      expect(answered, label).toEqual(plain);
      expect(answered.text, label).toContain('Contract deal');
      expect(answered.text, label).not.toContain(AMOUNT);
      expect(answered.text, label).not.toMatch(AMOUNT_TEXT);
      const sum = { typeId: DEAL, measures: [{ fn: 'sum', field: AMOUNT }] };
      const filter = {
        v: 1,
        root: { op: 'not', arg: { op: 'empty', arg: { field: AMOUNT } } },
      };
      expect(await status(mover(), 'records.totals', sum, headers), label).toBe(422);
      expect(await status(mover(), 'records.list', { typeId: DEAL, filter }, headers)).toBe(422);
    }
  }, 60_000);

  it('writes with `live` only what the live role may write, and nothing with `1`', async () => {
    const createCompany = { typeId: COMPANY, values: { [COMPANY_NAME]: 'Preview company' } };
    const updateCompany = {
      typeId: COMPANY,
      id: company.id,
      expectedVersion: company.version,
      values: { [COMPANY_NAME]: 'Changed company' },
    };
    const removeDeal = { typeId: DEAL, id: deal.id, expectedVersion: deal.version };
    const createDraftField = {
      typeId: DEAL,
      values: { [NAME]: 'Preview deal', [STAGE]: 'lead', [DRAFT_FIELD]: 'draft' },
    };
    for (const headers of EVERY) {
      const label = JSON.stringify(headers);
      expect(await status(mover(), 'records.create', createCompany, headers), label).toBe(403);
      // A record the live role may not read is not found.
      expect(await status(mover(), 'records.update', updateCompany, headers), label).toBe(404);
      expect(await status(mover(), 'records.remove', removeDeal, headers), label).toBe(403);
      const importCsv = {
        typeId: COMPANY,
        mode: 'create',
        dryRun: false,
        csv: 'name\r\nImported company\r\n',
      };
      expect(await status(mover(), 'records.importCsv', importCsv, headers), label).toBe(403);
      // A field only the draft has is unknown; `1` writes nothing at all.
      const drafted = await status(mover(), 'records.create', createDraftField, headers);
      expect(drafted, label).toBe(headers === READ_ONLY ? 403 : 422);
    }
    expect(await dealNow()).toEqual(deal);
    const companies = await ok<{ rows: Row[] }>(admin(), 'records.list', { typeId: COMPANY });
    const names = companies.rows.map((r) => r.values[COMPANY_NAME]);
    expect(names).toContain('Contract company');
    for (const name of ['Preview company', 'Changed company', 'Imported company']) {
      expect(names).not.toContain(name);
    }

    // What the live role may write is refused with `1` and done with `live`.
    const write = { typeId: DEAL, values: { [NAME]: 'Preview deal', [STAGE]: 'lead' } };
    expect(await status(mover(), 'records.create', write, READ_ONLY)).toBe(403);
    const made = await ok<Row>(mover(), 'records.create', write, LIVE);
    // A submitted value of a field the live role hides is ignored (permissions.md §4.1), on a
    // create and on an update, with `live` as without the header.
    const secret = await ok<Row>(
      mover(),
      'records.create',
      { ...write, values: { ...write.values, [AMOUNT]: money(1) } },
      LIVE,
    );
    let version = deal.version;
    for (const headers of [NONE, LIVE]) {
      const update = { typeId: DEAL, id: deal.id, expectedVersion: version };
      const values = { [AMOUNT]: money(1) };
      const after = await ok<Row>(mover(), 'records.update', { ...update, values }, headers);
      expect(Object.keys(after.values)).not.toContain(AMOUNT);
      version = after.version;
    }
    deal = await dealNow();
    expect(deal.values[AMOUNT]).toEqual(money(7654321));
    for (const row of [made, secret]) {
      const kept = await ok<Row>(admin(), 'records.get', { typeId: DEAL, id: row.id });
      expect(kept.values[AMOUNT] ?? null).toBeNull();
      expect(Object.keys(kept.values)).not.toContain(DRAFT_FIELD);
      const gone = { typeId: DEAL, id: row.id, expectedVersion: row.version };
      await ok(admin(), 'records.remove', gone);
    }
  }, 60_000);

  it('knows no record type and no field only the draft has, for any previewer', async () => {
    for (const headers of EVERY) {
      for (const m of [admin(), mover()]) {
        const label = `${m.role} ${JSON.stringify(headers)}`;
        const answered = await reads(m, DRAFT_TYPE, newId(), headers);
        expect(answered.statuses, label).toEqual([404, 404, 404, 404]);
        const filter = {
          v: 1,
          root: { op: 'eq', left: { field: DRAFT_FIELD }, right: { value: 'x' } },
        };
        expect(await status(m, 'records.list', { typeId: DEAL, filter }, headers), label).toBe(422);
      }
    }
    const create = { typeId: DRAFT_TYPE, values: { [DRAFT_TYPE_NAME]: 'x' } };
    expect(await status(admin(), 'records.create', create, LIVE)).toBe(404);
  }, 60_000);

  it('promises in `config.resolved` no right or type of the draft', async () => {
    const live = await resolved(mover(), NONE);
    expect(live.recordTypes.map((t) => t.id)).toEqual([DEAL]);
    expect(live.recordTypes[0]?.fields.map((f) => f.id)).not.toContain(AMOUNT);
    expect(live.recordTypes[0]?.access.delete.allow).toBe(false);
    for (const headers of [READ_ONLY, LIVE]) {
      const label = JSON.stringify(headers);
      const preview = await resolved(mover(), headers);
      expect(
        preview.pages.map((p) => p.id),
        label,
      ).toContain(DRAFT_PAGE);
      // Without the fields marked as only in the draft (the next case) they are the published ones.
      expect(publishedTypes(preview), label).toEqual(live.recordTypes);
      expect(preview.grants, label).toEqual(live.grants);
      expect(preview.grants.customize, label).toBe(false);
      expect(preview.roles, label).toEqual(live.roles);
    }
  }, 60_000);

  it("draws the fields only the draft has, marked and empty, where the draft's rules show them", async () => {
    const ids = (config: Resolved) => unpublishedOf(config).map((f) => f.id);
    for (const m of [admin(), mover()]) {
      expect(ids(await resolved(m, NONE)), m.role).toEqual([]);
    }
    for (const headers of [READ_ONLY, LIVE]) {
      const label = JSON.stringify(headers);
      const own = await resolved(mover(), headers);
      expect(ids(own), label).toEqual([DRAFT_FIELD, OLD_FIELD].sort());
      for (const field of unpublishedOf(own)) {
        expect(field.readonly, label).toBe(true);
        // Nothing that computes, asks for or fills a value.
        for (const member of ['required', 'defaultValue', 'computed', 'autoNumber', 'showWhen']) {
          expect(Object.keys(field), label).not.toContain(member);
        }
      }
      // A published field keeps its published answer: the draft shows the mover the amount.
      const every = own.recordTypes.flatMap((t) => t.fields.map((f) => f.id));
      expect(every, label).not.toContain(AMOUNT);
      expect(every, label).not.toContain(CLOSED_FIELD);
      const all = [DRAFT_FIELD, OLD_FIELD, CLOSED_FIELD].sort();
      expect(ids(await resolved(admin(), headers)), label).toEqual(all);
      // As roles: the draft's rules of those roles decide, whoever previews.
      const limited = { ...headers, ...as(LIMITED_ROLE) };
      expect(ids(await resolved(admin(), limited)), label).toEqual([DRAFT_FIELD, OLD_FIELD].sort());
      const viewer = { ...headers, ...as(ROLE_IDS.viewer) };
      expect(ids(await resolved(admin(), viewer)), label).toEqual(all);
      expect(ids(await resolved(admin(), { ...headers, ...as(DRAFT_ROLE) })), label).toEqual([]);
    }
  }, 60_000);

  it('gives no value for a field only the draft has, not an old one of its id either', async () => {
    const answers = async (m: Member, headers: Headers) => {
      const history = await g.call(m, 'records.history', { typeId: DEAL, id: deal.id }, headers);
      return { ...(await reads(m, DEAL, deal.id, headers)), history };
    };
    for (const m of [admin(), mover()]) {
      const plain = await answers(m, NONE);
      expect(plain.statuses).toEqual([200, 200, 200, 200]);
      expect(plain.history.status, JSON.stringify(plain.history.data)).toBe(200);
      for (const headers of EVERY) {
        const label = `${m.role} ${JSON.stringify(headers)}`;
        const answered = await answers(m, headers);
        expect(answered, label).toEqual(plain);
        const text = JSON.stringify(answered);
        expect(text, label).toContain('Contract deal');
        for (const gone of [OLD_TEXT, 'Contract default', 'x_contract_', DRAFT_FIELD, OLD_FIELD]) {
          expect(text, label).not.toContain(gone);
        }
        for (const field of [DRAFT_FIELD, OLD_FIELD]) {
          const sort = [{ field, dir: 'asc' }];
          const filter = { v: 1, root: { op: 'empty', arg: { field } } };
          const measures = [{ fn: 'count' }];
          for (const [procedure, input] of [
            ['records.list', { typeId: DEAL, sort }],
            ['records.list', { typeId: DEAL, filter }],
            ['records.exportCsv', { typeId: DEAL, sort }],
            ['records.totals', { typeId: DEAL, measures, filter }],
            ['records.totals', { typeId: DEAL, measures, groupBy: { field } }],
            ['records.totals', { typeId: DEAL, measures: [{ fn: 'sum', field }] }],
          ] as const) {
            expect(await status(m, procedure, input, headers), `${label} ${procedure}`).toBe(422);
          }
        }
      }
    }
  }, 120_000);

  it('stores nothing for a field only the draft has', async () => {
    const list = async () =>
      (await ok<{ rows: Row[] }>(admin(), 'records.list', { typeId: DEAL })).rows;
    const before = await list();
    for (const field of [DRAFT_FIELD, OLD_FIELD]) {
      const values = { [NAME]: 'With a draft field', [STAGE]: 'lead', [field]: 'Sent' };
      const update = { typeId: DEAL, id: deal.id, expectedVersion: deal.version, values };
      for (const [headers, code] of [
        [NONE, 422],
        [READ_ONLY, 403],
        [LIVE, 422],
      ] as const) {
        const label = JSON.stringify(headers);
        for (const m of [admin(), mover()]) {
          expect(await status(m, 'records.create', { typeId: DEAL, values }, headers), label).toBe(
            code,
          );
          expect(await status(m, 'records.update', update, headers), label).toBe(code);
        }
      }
    }
    expect(await list()).toEqual(before);
    // A `live` save without it works, and leaves neither a value nor the draft's default.
    const values = { [NAME]: 'Without a draft field', [STAGE]: 'lead' };
    const made = await ok<Row>(mover(), 'records.create', { typeId: DEAL, values }, LIVE);
    const kept = await ok<Row>(admin(), 'records.get', { typeId: DEAL, id: made.id }, LIVE);
    for (const field of [DRAFT_FIELD, OLD_FIELD]) {
      expect(Object.keys(kept.values)).not.toContain(field);
    }
    expect(JSON.stringify(kept)).not.toContain('Contract default');
    await ok(admin(), 'records.remove', {
      typeId: DEAL,
      id: made.id,
      expectedVersion: made.version,
    });
  }, 60_000);

  it('gives a preview as roles no more than the live roles', async () => {
    const own = await reads(mover(), DEAL, deal.id, NONE);
    for (const preview of [READ_ONLY, LIVE]) {
      // As the admin role, wider than the mover; and as the mover's own role, widened in the draft.
      for (const roleId of [ROLE_IDS.admin, LIMITED_ROLE]) {
        const headers = { ...preview, ...as(roleId) };
        const label = JSON.stringify(headers);
        const companies = await reads(mover(), COMPANY, company.id, headers);
        expect(companies.statuses, label).toEqual([403, 403, 403, 403]);
        expect(await reads(mover(), DEAL, deal.id, headers), label).toEqual(own);
        const write = { typeId: DEAL, values: { [NAME]: 'As roles', [STAGE]: 'lead' } };
        expect(await status(mover(), 'records.create', write, headers), label).toBe(403);
        const config = await resolved(mover(), headers);
        expect(config.heldRoleIds, label).toEqual([roleId]);
        expect(
          config.recordTypes.map((t) => t.id),
          label,
        ).toEqual([DEAL]);
        expect(
          config.recordTypes[0]?.fields.map((f) => f.id),
          label,
        ).not.toContain(AMOUNT);
        expect(config.grants.customize, label).toBe(false);
      }
      // The rules of the viewed roles are the published ones: the draft shows the viewer the
      // amount, the published role does not, whoever previews.
      const asViewer = await reads(admin(), DEAL, deal.id, { ...preview, ...as(ROLE_IDS.viewer) });
      expect(asViewer.statuses).toEqual([200, 200, 200, 200]);
      expect(asViewer.text).toContain('Contract deal');
      expect(asViewer.text).not.toMatch(AMOUNT_TEXT);
    }
  }, 60_000);

  it('gives nothing by a role only the draft has', async () => {
    // Assigned to the mover (above) it adds nothing. Viewed as it, a preview reads no record,
    // also for the admin, and beside a published role it adds nothing.
    for (const preview of [READ_ONLY, LIVE]) {
      for (const m of [admin(), mover()]) {
        const headers = { ...preview, ...as(DRAFT_ROLE) };
        const label = `${m.role} ${JSON.stringify(headers)}`;
        const deals = await reads(m, DEAL, deal.id, headers);
        expect(deals.statuses, label).toEqual([403, 403, 403, 403]);
        const config = await resolved(m, headers);
        expect(config.heldRoleIds, label).toEqual([DRAFT_ROLE]);
        expect(config.recordTypes, label).toEqual([]);
        expect(Object.values(config.grants).some(Boolean), label).toBe(false);
      }
      const both = { ...preview, ...as(DRAFT_ROLE, ROLE_IDS.viewer) };
      const alone = { ...preview, ...as(ROLE_IDS.viewer) };
      expect(await reads(admin(), DEAL, deal.id, both)).toEqual(
        await reads(admin(), DEAL, deal.id, alone),
      );
    }
  }, 60_000);
});
