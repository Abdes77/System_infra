// K2, part 15, invoicing (docs/design/part-15.md section 5, "K2 cases"). Settings: every member
// reads the invoicing settings of an entity, bank accounts included; only the grant `customize`
// sets them, no other grant and no template role without it; with `invoicing.core` off both are
// NOT_FOUND, for an admin too. Two workspaces on the CRM template, each with a legal entity:
// `granted`, with the feature on and one role per grant, and `bare`, without the feature (it is in
// no plan). Documents and payments (cases 4 to 6): what a role may do and may not learn, through the
// API, in a third workspace whose roles are all published with it; one member takes each in turn.
// Every amount carries the tag `financial` (T15IS17): the roles `byTag` and `byTypeTag` hide by it.
// The server's test helpers are imported by relative path.

import { newId } from '@erp/db/id';
import type { ValuesPatch } from '@erp/records';
import { ensureDefaultEntity } from '@erp/records/entities';
import { effectivePolicy } from '@erp/records/model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigObject } from '../../../config/src/index.ts';
import { applyDraftOps, publish, resetLoaderCaches } from '../../../config/src/server/index.ts';
import { inTenant } from '../../../db/test/contract/support.ts';
import { documentWrite, must } from '../../../db/test/documents/support.ts';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '../../../jobs/src/testing.ts';
import { HORIZON_HOOK_MS, horizonPast } from '../../../records/test/rollup/support.ts';
import { setMockFixtures } from '../../../server/src/adapters/model.ts';
import { createSupportSession } from '../../../server/src/auth/handoff.ts';
import { lockPeriod } from '../../../server/src/finance/periods.ts';
import { registerInvoicingJobs } from '../../../server/src/invoicing/jobs.ts';
import { testApp } from '../../../server/src/testing.ts';
import { keyFor, v1 } from '../../../server/test/api-keys/support.ts';
import {
  adminWithout,
  type DocumentMaker,
  documentMaker,
  fieldId,
  type InvoicingWorkspace,
  invoicingWorkspace,
  memberOf,
  postByCall,
  SEK,
  type Stored,
  sql,
  storedInvoice,
  storedRows,
  TYPES,
  type TypeName,
  templateRole,
  textWithoutIds,
} from '../../../server/test/invoicing/support.ts';
import { redeemedSupportHandoff } from '../../../server/test/notifications/support.ts';
import {
  GRANT_SETS,
  type GrantWorkspace,
  grantWorkspace,
  overrideFeatures,
} from '../../../server/test/permissions/support.ts';
import {
  crmWorkspace,
  type Member,
  objectOf,
  ROLE_NAMES,
  type Workspace,
} from '../../../server/test/procedures/support.ts';
import { buildAccessPolicy, type RoleDef } from '../../src/index.ts';
import { createRoleCache, setUserRoles } from '../../src/server/index.ts';

const GET = 'invoicing.settings.get';
const SET = 'invoicing.settings.set';
const seedActor = { userId: null, staffId: null, requestId: 'k2-part-15-invoicing-seed' };
const ACCOUNTS = [{ kind: 'bankgiro', account: '50501055' }];

let granted: GrantWorkspace;
let bare: Workspace;
/** The legal entity of each workspace. */
let entityId: string;
let bareEntityId: string;

const entityOf = async (ws: Workspace): Promise<string> =>
  (await ensureDefaultEntity(ws.db, seedActor, { name: 'K2 company' })).id;

beforeAll(async () => {
  [granted, bare] = await Promise.all([
    grantWorkspace({ features: { 'invoicing.core': true } }),
    crmWorkspace(),
  ]);
  [entityId, bareEntityId] = await Promise.all([entityOf(granted.ws), entityOf(bare)]);
}, 180_000);

interface Settings {
  version: number;
  accounts: unknown;
  paymentTermsDays: number;
}
const code = (res: { data: unknown }) => (res.data as { code?: string }).code;
const get = async (m: Member): Promise<Settings> => {
  const res = await granted.call(m, GET, { legalEntityId: entityId });
  expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as Settings;
};
let days = 0;
/** A set that changes the settings, valid when the caller may make it. */
const set = async (m: Member) => {
  const { version } = await get(granted.ws.members.admin);
  days = (days % 300) + 1;
  return granted.call(m, SET, {
    legalEntityId: entityId,
    expectedVersion: version,
    patch: { paymentTermsDays: days, accounts: ACCOUNTS },
  });
};

describe('part 15 K2 invoicing settings: who may read and set them', () => {
  it.each(ROLE_NAMES.map((r) => [r]))(
    'part 15 K2 invoicing settings: %s reads them, and sets them only as an admin',
    async (role) => {
      const admin = granted.ws.members.admin;
      const saved = await set(admin);
      expect(saved.status, JSON.stringify(saved.data)).toBe(200);
      const before = await get(admin);
      expect(before.accounts).toEqual(ACCOUNTS);
      const m = granted.ws.members[role];
      expect(await get(m), role).toEqual(before);

      const res = await set(m);
      if (role === 'admin') {
        expect(res.status, JSON.stringify(res.data)).toBe(200);
      } else {
        expect(res.status, JSON.stringify(res.data)).toBe(403);
        expect(code(res)).toBe('FORBIDDEN');
        expect(await get(admin), 'nothing was written').toEqual(before);
      }
    },
  );

  it.each(GRANT_SETS.map((s) => [s]))(
    'part 15 K2 invoicing settings: a role with the grant %s alone reads them, and sets them only with customize',
    async (grant) => {
      await granted.hold(grant);
      const admin = granted.ws.members.admin;
      const before = await get(admin);
      expect(await get(granted.ws.mover), grant).toEqual(before);

      const res = await set(granted.ws.mover);
      if (grant === 'customize') {
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        expect((await get(admin)).version).toBe(before.version + 1);
      } else {
        expect(res.status, JSON.stringify(res.data)).toBe(403);
        expect(code(res)).toBe('FORBIDDEN');
        expect(await get(admin), 'nothing was written').toEqual(before);
      }
    },
  );

  it.each([[GET], [SET]])(
    'part 15 K2 invoicing settings: %s with the feature off is NOT_FOUND, for an admin too',
    async (path) => {
      const app = testApp();
      const input = {
        legalEntityId: bareEntityId,
        ...(path === SET ? { patch: { paymentTermsDays: 14 } } : {}),
      };
      for (const role of ROLE_NAMES) {
        const res = await app.as(bare.members[role].session, bare.host).call(path, input);
        expect(res.status, `${role} ${JSON.stringify(res.data)}`).toBe(404);
        expect(code(res), role).toBe('NOT_FOUND');
      }
    },
  );
});

// ---------- documents and payments ----------

type Rule = RoleDef['rules'][string];
const only = (type: TypeName, key: string, op: 'eq' | 'ne', value: string | number) => ({
  allow: true,
  when: { v: 1 as const, root: { op, left: { field: fieldId(type, key) }, right: { value } } },
});
/** The template's admin with one part of its rule on a type replaced. */
function patched(type: TypeName, patch: Record<string, unknown>): RoleDef {
  const role = adminWithout({});
  role.rules[TYPES[type]] = { ...role.rules[TYPES[type]], ...patch } as Rule;
  return role;
}
const yes = { allow: true };
const no = { allow: false };
const actions = (post: unknown, pay: unknown) => ({ actions: { post, pay } });

/** Rows whose reference says this are no business of the roles with a row rule. */
const SECRET = 'k2 secret';
const TAG = 'k2_figures';
const viewerRules = templateRole('viewer').rules;
/** Every figure of the three types: what the template hides from its viewer. */
const FIGURES = (['invoice', 'line', 'tax'] as const).flatMap((type) =>
  Object.keys(viewerRules[TYPES[type]]?.fields ?? {}),
);
/** The amounts of the invoice types and of the product, by type: the fields with the tag `financial`. */
const AMOUNTS = {
  invoice: [
    ...['net_total', 'tax_total', 'total', 'net_total_base', 'tax_total_base', 'total_base'],
    ...['paid_amount', 'credited_amount', 'open_amount'],
  ],
  line: ['unit_price', 'net_amount', 'net_base'],
  tax: ['taxable', 'tax', 'taxable_base', 'tax_base'],
  product: ['unit_price'],
} as const;
const amountsOf = (type: keyof typeof AMOUNTS) => AMOUNTS[type].map((key) => fieldId(type, key));
const AMOUNT_IDS = (['invoice', 'line', 'tax', 'product'] as const).flatMap(amountsOf);
/** Reads as the viewer, holds `manageMembers`, posts and pays. */
const blindRole = (invoice: Record<string, unknown> = {}): RoleDef => ({
  id: newId(),
  grants: { manageMembers: true },
  rules: {
    ...viewerRules,
    [TYPES.invoice]: { ...viewerRules[TYPES.invoice], ...actions(yes, yes), ...invoice } as Rule,
  },
});

/** Every role of cases 4 to 6; `held` below gives one to the member. */
const ROLES = {
  noPost: patched('invoice', actions(no, yes)),
  noPay: patched('invoice', actions(yes, no)),
  // `customize` and `manageMembers` come with the template's admin.
  noActions: patched('invoice', { actions: {} }),
  grantsAlone: {
    id: newId(),
    grants: { customize: true, manageMembers: true },
    rules: {},
  } as RoleDef,
  noRead: patched('invoice', { read: no }),
  someRows: patched('invoice', {
    read: only('invoice', 'order_reference', 'ne', SECRET),
    ...actions(
      only('invoice', 'order_reference', 'eq', 'ok'),
      only('invoice', 'order_reference', 'eq', 'ok'),
    ),
  }),
  // `someRows` after the rule was changed: the rows it admitted are none of its rows now.
  otherRows: patched('invoice', {
    ...actions(
      only('invoice', 'order_reference', 'eq', 'other'),
      only('invoice', 'order_reference', 'eq', 'other'),
    ),
  }),
  notSecret: patched('invoice', { read: only('invoice', 'order_reference', 'ne', SECRET) }),
  createsInvoices: patched('invoice', { create: only('invoice', 'kind', 'eq', 'invoice') }),
  createsNoLines: patched('line', { create: no }),
  createsPairs: patched('line', { create: only('line', 'quantity', 'eq', 2) }),
  // Reads the lines of drafts, and none that was posted.
  noPostedLines: patched('line', { read: only('line', 'posted_tax_code', 'ne', 'S25') }),
  noVatNumber: adminWithout({ company: ['vat_number'] }),
  noCountry: adminWithout({ company: ['country'] }),
  noTaxCode: adminWithout({ product: ['tax_code'] }),
  noTotal: adminWithout({ invoice: ['total'] }),
  noBuyerNumber: adminWithout({ invoice: ['buyer_vat_number'] }),
  noUnitPrice: adminWithout({ line: ['unit_price'] }),
  noPaidAmount: adminWithout({ invoice: ['paid_amount'] }),
  tagged: { ...adminWithout({}), tagRules: { [TAG]: 'hidden' } } as RoleDef,
  // Hide by the tag of the template alone: of every type, and of the invoice only.
  byTag: { ...adminWithout({}), tagRules: { financial: 'hidden' } } as RoleDef,
  byTypeTag: patched('invoice', { tags: { financial: 'hidden' } }),
  blind: blindRole(),
  blindSomeRows: blindRole({ read: only('invoice', 'order_reference', 'ne', SECRET) }),
} satisfies Record<string, RoleDef>;
type RoleKey = keyof typeof ROLES;
type TemplateRole = Parameters<typeof templateRole>[0];

const roleObjects = Object.entries(ROLES).map(
  ([key, { id, ...body }], n) =>
    ({
      id,
      kind: 'role',
      key: `x_k2_${n}`,
      rev: 1,
      body: { name: { en: key }, ...body },
    }) as ConfigObject,
);

interface Res {
  status: number;
  data: unknown;
}
const issuesOf = (res: Res) =>
  (res.data as { data?: { issues?: { path: string; code: string }[] } }).data?.issues;

describe('part 15 K2 invoices and payments', () => {
  const app = testApp({ roles: createRoleCache({ ttlMs: 0 }), now: () => 0 });
  let w: InvoicingWorkspace;
  let to: DocumentMaker;
  let tenantId = '';
  let seller = '';
  const actor = { userId: null, staffId: null, requestId: 'k2-part-15-documents' };

  beforeAll(async () => {
    w = await invoicingWorkspace(roleObjects);
    tenantId = w.ws.tenantId;
    await overrideFeatures(tenantId, {
      'audit.log': true,
      'records.csv': true,
      'records.search': true,
      'records.history': true,
      'records.comments': true,
      'changes.feed': true,
      'ai.chat': true,
      'api.keys': true,
      builder: true,
      'builder.role_preview': true,
    });
    // The two figures `tagged` may not see carry a tag of the workspace's own.
    const ops = ['total', 'paid_amount'].map((key) => {
      const { id, body } = objectOf('field', key, TYPES.invoice);
      const { tags } = body as { tags: string[] };
      return { op: 'update', id, body: { ...body, tags: [...tags, TAG] } };
    });
    const draft = await applyDraftOps(w.ws.db, actor, { expectedRev: 0, ops: ops as never });
    await publish(w.ws.db, actor, { baseVersion: 1, expectedRev: draft.rev });
    resetLoaderCaches();
    to = documentMaker(w, await memberOf(w, templateRole('admin')));
    seller = await to.sweden();
  }, 180_000);

  const as = (session: { cookie: string }, path: string, input?: unknown): Promise<Res> =>
    app.as(session, w.ws.host).call(path, input);
  const byAdmin = (path: string, input?: unknown) => as(w.ws.members.admin.session, path, input);
  const byMember = (path: string, input?: unknown) => as(w.ws.mover.session, path, input);
  /** Gives the member this role, or a role of the template, and nothing else. */
  const hold = (role: RoleKey | TemplateRole) =>
    setUserRoles(w.ws.db, actor, w.ws.mover.userId, [
      role in ROLES ? ROLES[role as RoleKey].id : templateRole(role as TemplateRole).id,
    ]);
  const done = async <T = { id: string }>(call: Promise<Res>): Promise<T> => {
    const res = await call;
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data as T;
  };

  const invoice = (id: string): Promise<Stored> => storedInvoice(tenantId, id);
  const draft = async (header: ValuesPatch = {}, lines?: ValuesPatch[]) =>
    (await to.draft({ legal_entity: seller, buyer_name: 'Kim Berg', ...header }, lines)).id;
  type By = typeof byMember;
  const post = async (by: By, id: string): Promise<Res> => {
    const input = { id, expectedVersion: (await invoice(id)).version, commandId: newId() };
    return postByCall(tenantId, { call: by }, input as { id: string });
  };
  const credit = (by: By, id: string) =>
    by('invoicing.documents.credit', { id, commandId: newId() });
  const paymentOf = (documentId: string, amount: number) => ({
    documentId,
    paidOn: '2026-06-20',
    amount: SEK(amount),
    method: 'bank',
    commandId: newId(),
  });
  const pay = (by: By, documentId: string, amount = 100) =>
    by('invoicing.payments.record', paymentOf(documentId, amount));
  const voided = (by: By, id: string) => by('invoicing.payments.void', { id, reason: 'k2' });
  const calculate = (by: By, id: string) => by('invoicing.documents.calculate', { id });
  const payments = (by: By, documentId: string) => by('invoicing.payments.list', { documentId });
  /** A posted invoice of 125.00 SEK. */
  const sale = async (header: ValuesPatch = {}, lines?: ValuesPatch[]) => {
    const id = await draft(header, lines);
    await done(post(byAdmin, id));
    return id;
  };

  const FORBIDDEN = { status: 403, data: { code: 'FORBIDDEN' } };
  const NOT_FOUND = { status: 404, data: { code: 'NOT_FOUND' } };
  /** Everything a refused call could have left. */
  const counts = async () =>
    (
      await sql(
        tenantId,
        `select (select count(*) from tenant.rt_invoice)::int as invoices,
                (select count(*) from tenant.rt_invoice_line)::int as lines,
                (select count(*) from tenant.rt_invoice_tax)::int as taxes,
                (select count(*) from tenant.invoicing_payments)::int as payments,
                (select count(*) from tenant.invoicing_payments where voided_at is not null)::int
                  as voided,
                (select count(*) from tenant.rt_invoice where status = 'posted')::int as posted,
                (select count(*) from tenant.command_log)::int as commands,
                (select coalesce(sum(next_value), 0) from tenant.record_counter_scopes)::text
                  as numbers`,
      )
    )[0];

  // ---------- case 4 ----------

  describe('who posts and who pays', () => {
    let open = '';
    let paid = '';
    let payment = '';
    let waiting = '';
    beforeAll(async () => {
      [open, paid, waiting] = [await sale(), await sale(), await draft()];
      payment = (await done(pay(byAdmin, paid))).id;
    });

    it('part 15 K2 case 4: without the action `post` nobody posts or credits, and without `pay` nobody records or voids', async () => {
      const before = await counts();
      const ofPosting = [() => post(byMember, waiting), () => credit(byMember, open)];
      const ofPaying = [() => pay(byMember, open), () => voided(byMember, payment)];
      for (const [role, calls] of [
        ['noPost', ofPosting],
        ['noPay', ofPaying],
        // The two greatest grants open neither.
        ['noActions', [...ofPosting, ...ofPaying]],
        ['viewer', [...ofPosting, ...ofPaying]],
      ] as const) {
        await hold(role);
        for (const [n, call] of calls.entries()) {
          expect(await call(), `${role} ${n}`).toMatchObject(FORBIDDEN);
        }
      }
      expect(await counts()).toEqual(before);

      // Each action opens its own two calls: `post` alone never pays, `pay` alone never posts.
      await hold('noPay');
      const mine = await draft();
      await done(post(byMember, mine));
      await done(credit(byMember, mine));
      await hold('noPost');
      const made = await done(pay(byMember, open));
      await done(voided(byMember, made.id));
    });

    it('part 15 K2 case 4: with the actions but without read of the invoice every call is NOT_FOUND, as for no invoice', async () => {
      const before = await counts();
      for (const role of ['noRead', 'grantsAlone'] as const) {
        await hold(role);
        for (const [name, call, id] of [
          ['calculate', calculate, waiting],
          [
            'post',
            (by: By, target: string) =>
              by('invoicing.documents.post', {
                id: target,
                expectedVersion: 1,
                commandId: newId(),
              }),
            waiting,
          ],
          ['credit', credit, open],
          ['list', payments, paid],
          ['record', pay, open],
          ['void', voided, payment],
        ] as [string, (by: By, id: string) => Promise<Res>, string][]) {
          const real = await call(byMember, id);
          expect(real, `${role} ${name}`).toMatchObject(NOT_FOUND);
          // `grantsAlone` has no invoice type at all, and is told so, with every id.
          expect(await call(byMember, newId()), `${role} ${name}`).toEqual(real);
        }
      }
      expect(await counts()).toEqual(before);
    });

    it('part 15 K2 case 4: an action with a condition admits the one invoice and not the other', async () => {
      const [good, bad] = [await draft({ order_reference: 'ok' }), await draft()];
      await hold('someRows');
      expect(await post(byMember, bad)).toMatchObject(FORBIDDEN);
      await done(post(byMember, good));
      await done(post(byAdmin, bad));
      const paidByAdmin = await done(pay(byAdmin, bad));
      const before = await counts();
      expect(await credit(byMember, bad)).toMatchObject(FORBIDDEN);
      expect(await pay(byMember, bad)).toMatchObject(FORBIDDEN);
      expect(await voided(byMember, paidByAdmin.id)).toMatchObject(FORBIDDEN);
      expect(await counts()).toEqual(before);
      const own = await done(pay(byMember, good));
      await done(voided(byMember, own.id));
      await done(credit(byMember, good));
    });

    it('part 15 K2 case 4: a create rule whose condition the copy does not meet, on the invoice or on a line, makes no credit note', async () => {
      const mixed = await sale({}, [{ quantity: 2 }, { quantity: 1 }]);
      const pairs = await sale({}, [{ quantity: 2 }]);
      const before = await counts();
      await hold('createsInvoices');
      expect(await credit(byMember, pairs)).toMatchObject(FORBIDDEN);
      await hold('createsPairs');
      expect(await credit(byMember, mixed)).toMatchObject(FORBIDDEN);
      expect(await counts()).toEqual(before);
      // Nor does one who may not see all that is copied: nothing is left out in silence.
      // Its copy would show a posted line their rules leave out.
      for (const role of ['noBuyerNumber', 'noUnitPrice', 'noPostedLines'] as const) {
        await hold(role);
        expect(await credit(byMember, pairs), role).toMatchObject(FORBIDDEN);
      }
      expect(await counts()).toEqual(before);
      await hold('createsPairs');
      await done(credit(byMember, pairs));
    });

    it('part 15 K2 case 4: a command sent again asks today`s rights on the type, not on the row: who sent it gets their own first answer where the rule no longer admits the row, and another person gets nothing of it', async () => {
      await hold('someRows');
      const id = await draft({ order_reference: 'ok' });
      const { version: expectedVersion } = await invoice(id);
      const posting = { id, expectedVersion, commandId: newId() };
      const crediting = { id, commandId: newId() };
      const paying = paymentOf(id, 100);
      const commands: [string, (by: By) => Promise<Res>, RoleKey][] = [
        ['post', (by) => postByCall(tenantId, { call: by }, posting), 'noPost'],
        ['credit', (by) => by('invoicing.documents.credit', crediting), 'noPost'],
        ['record', (by) => by('invoicing.payments.record', paying), 'noPay'],
      ];
      const first: unknown[] = [];
      for (const [, send] of commands) first.push(await done<unknown>(send(byMember)));
      const before = await counts();
      // A rule that admits other rows now: nothing new is taken, and the first answers stand.
      await hold('otherRows');
      expect(await credit(byMember, id)).toMatchObject(FORBIDDEN);
      expect(await pay(byMember, id)).toMatchObject(FORBIDDEN);
      for (const [n, [name, send]] of commands.entries()) {
        const again = await done<{ id: string }>(send(byMember));
        // The posted invoice has been paid on since; the other two answers are the same whole.
        if (name === 'post') expect(again.id).toBe(id);
        else expect(again, name).toEqual(first[n]);
      }
      expect(await counts()).toEqual(before);
      for (const [n, [name, send, without]] of commands.entries()) {
        await hold('someRows');
        const again = await done<{ id: string }>(send(byMember));
        expect(again.id, name).toBe((first[n] as { id: string }).id);
        await hold(without);
        expect(await send(byMember), name).toMatchObject(FORBIDDEN);
        await hold('noRead');
        expect(await send(byMember), name).toMatchObject(NOT_FOUND);
        expect(issuesOf(await send(byAdmin)), name).toEqual([
          { path: 'commandId', code: 'key_reused' },
        ]);
      }
      // A credit asks for the right to create as well, of the lines too.
      for (const role of ['createsNoLines', 'noUnitPrice'] as const) {
        await hold(role);
        const again = await byMember('invoicing.documents.credit', crediting);
        expect(again, role).toMatchObject(FORBIDDEN);
      }
      expect(await counts()).toEqual(before);
    });

    it('part 15 K2 case 4: a preview as an admin neither posts nor pays', async () => {
      const before = await counts();
      const headers = {
        'x-config-preview': '1',
        'x-config-preview-roles': templateRole('admin').id,
      };
      const calls: [string, Record<string, unknown>][] = [
        [
          'invoicing.documents.post',
          { id: waiting, expectedVersion: (await invoice(waiting)).version },
        ],
        ['invoicing.documents.credit', { id: open }],
        [
          'invoicing.payments.record',
          { documentId: open, paidOn: '2026-06-20', amount: SEK(1), method: 'bank' },
        ],
        ['invoicing.payments.void', { id: payment, reason: 'k2' }],
      ];
      for (const [path, input] of calls) {
        const commandId = path.endsWith('void') ? {} : { commandId: newId() };
        const res = await app.fetch(
          new Request(`https://${w.ws.host}/api/rpc/${path.replaceAll('.', '/')}`, {
            method: 'POST',
            headers: {
              origin: `https://${w.ws.host}`,
              cookie: w.ws.members.admin.session.cookie,
              'content-type': 'application/json',
              ...headers,
            },
            body: JSON.stringify({ json: { ...input, ...commandId } }),
          }),
        );
        const { json } = (await res.json()) as { json: { code: string } };
        expect([res.status, json.code], path).toEqual([403, 'FORBIDDEN']);
      }
      expect(await counts()).toEqual(before);
    });

    it('part 15 K2 case 4: staff in a support session act with the rights of the user, and the log names them', async () => {
      await hold('noPay');
      const { id: handoffId, staffId } = await redeemedSupportHandoff(w.ws.mover.userId, tenantId);
      const session = await createSupportSession(w.ws.mover.userId, tenantId, handoffId, staffId);
      const cookie = session.setCookie.split(';')[0] as string;
      const support: By = (path, input) => as({ cookie }, path, input);
      expect(await pay(support, open)).toMatchObject(FORBIDDEN);
      const id = await draft();
      await done(post(support, id));
      const rows = await sql(
        tenantId,
        `select actor_user_id::text as "user", actor_staff_id::text as staff
           from (select * from tenant.audit_log union all select * from tenant.audit_log_v2) a
          where object_id = $1 and action = 'invoicing.document.post'`,
        [id],
      );
      expect(rows).toEqual([{ user: w.ws.mover.userId, staff: staffId }]);
    });
  });

  // ---------- case 5 ----------

  describe('a posting rests only on what its poster sees', () => {
    /** The answer to posting `id` by who holds `role`, with the id of its line put out. */
    const answerOf = async (role: RoleKey, id: string) => {
      await hold(role);
      const res = await post(byMember, id);
      const [line] = await storedRows(tenantId, 'rt_invoice_line', id);
      return JSON.parse(JSON.stringify(res).replaceAll(line?.id ?? id, 'line')) as Res;
    };

    it('part 15 K2 case 5: a hidden VAT number of the customer is not copied at home, and is asked for where reverse charge needs it, whether there is one or not', async () => {
      const home = await to.company({ country: 'SE', vat_number: 'SE556677889901' });
      const [seen, unseen] = [await draft({ customer: home }), await draft({ customer: home })];
      await done(post(byAdmin, seen));
      expect(await invoice(seen)).toMatchObject({ buyer_vat_number: 'SE556677889901' });
      expect((await answerOf('noVatNumber', unseen)).status).toBe(200);
      expect(await invoice(unseen)).toMatchObject({
        status: 'posted',
        buyer_country: 'SE',
        buyer_vat_number: null,
        total: 12_500,
      });

      const abroad = await Promise.all(
        ['DE123456788', null].map(async (vat_number) =>
          draft({ customer: await to.company({ country: 'DE', vat_number }) }),
        ),
      );
      const answers = [];
      for (const id of abroad) answers.push(await answerOf('noVatNumber', id));
      expect(issuesOf(answers[0] as Res)).toEqual([
        { path: 'buyer_vat_number', code: 'buyer_vat_required' },
      ]);
      expect(answers[1]).toEqual(answers[0]);
      // Who sees it posts the first with reverse charge.
      await done(post(byAdmin, abroad[0] as string));
      const [line] = await storedRows(tenantId, 'rt_invoice_line', abroad[0] as string);
      expect(line?.tax_category).toBe('AE');
    });

    it('part 15 K2 case 5: a hidden country of the customer and a hidden tax code of the product are asked for, whether there is one or not', async () => {
      const byCountry = [];
      for (const country of ['US', null]) {
        const customer = await to.company({ country });
        byCountry.push(await answerOf('noCountry', await draft({ customer })));
      }
      expect(issuesOf(byCountry[0] as Res)).toEqual([{ path: 'buyer_country', code: 'required' }]);
      expect(byCountry[1]).toEqual(byCountry[0]);

      const byCode = [];
      for (const tax_code of ['S12', null]) {
        const product = await to.product({ tax_code });
        byCode.push(await answerOf('noTaxCode', await draft({}, [{ product }])));
      }
      expect(issuesOf(byCode[0] as Res)).toEqual([
        { path: 'lines.line', code: 'tax_code_required' },
      ]);
      expect(byCode[1]).toEqual(byCode[0]);
    });

    it('part 15 K2 case 5: a hidden field of the invoice stops no sound posting, and an unsound one is told `hidden_field` alone, whatever the cause', async () => {
      await hold('noTotal');
      const sound = await draft();
      const res = await done<{ values: Record<string, unknown> }>(post(byMember, sound));
      expect(await invoice(sound)).toMatchObject({ status: 'posted', total: 12_500 });
      expect(res.values).toHaveProperty(fieldId('invoice', 'net_total'));
      expect(res.values).not.toHaveProperty(fieldId('invoice', 'total'));

      const causes = [
        await draft({}, []),
        await draft({}, [{ tax_code: 'S99' }]),
        await draft({}, [{}, { unit_price: { amount: 1, currency: 'EUR' } }]),
        await draft({ currency: 'XQQ' }),
      ];
      const before = await counts();
      for (const role of ['noBuyerNumber', 'noUnitPrice'] as const) {
        await hold(role);
        const told = [];
        for (const id of causes) told.push(await post(byMember, id));
        for (const one of told) {
          expect(issuesOf(one), role).toEqual([{ path: 'id', code: 'hidden_field' }]);
          expect(one, role).toEqual(told[0]);
        }
      }
      expect(await counts()).toEqual(before);
      // No refusal rests on the total, so who misses only that is told each cause, as an admin is.
      const causesTold = await Promise.all(causes.map((id) => post(byAdmin, id)));
      const codes = causesTold.map((one) => issuesOf(one)?.[0]?.code);
      await hold('noTotal');
      for (const [n, id] of causes.entries())
        expect(await post(byMember, id)).toEqual(causesTold[n]);
      expect(codes).not.toContain('hidden_field');
      expect(new Set(codes).size).toBe(codes.length);
    });
  });

  // ---------- case 6 ----------

  describe('a credit note rests on an invoice its reader may read', () => {
    it('part 15 K2 case 6: a credit note of an invoice a row rule hides is computed and posted as one of nothing, and the invoice stays as it is', async () => {
      const id = await sale({ order_reference: SECRET });
      const note = (await done(credit(byAdmin, id))).id;
      const nowhere = (await done(credit(byAdmin, id))).id;
      await inTenant(
        'admin',
        'tenant',
        tenantId,
        async (c) => {
          await documentWrite(c, true);
          await must(c, 'update tenant.rt_invoice set credits_id = $2::uuid where id = $1::uuid', [
            nowhere,
            newId(),
          ]);
        },
        true,
      );
      const before = [await counts(), await invoice(id), await invoice(note)];
      await hold('notSecret');
      const issues = [{ path: 'credits', code: 'credit_mismatch' }];
      const told = [];
      for (const one of [note, nowhere]) {
        const { lines: _lines, ...figures } = await done<{ lines: unknown }>(
          calculate(byMember, one),
        );
        expect(figures).toMatchObject({ total: null, breakdown: [], issues });
        const refusal = await post(byMember, one);
        expect(refusal).toMatchObject({ status: 422, data: { data: { issues } } });
        told.push([figures, refusal]);
      }
      expect(told[0]).toEqual(told[1]);
      expect([await counts(), await invoice(id), await invoice(note)]).toEqual(before);
      // The control: who reads the invoice posts the same draft, and that settles it.
      await done(post(byAdmin, note));
      expect(await invoice(id)).toMatchObject({ status: 'reversed', open_amount: 0 });
    });
  });

  describe('a hidden figure is shown nowhere', () => {
    // Amounts nobody could take for an id, a version or a count.
    const PRICE = 7_654_321;
    const NUMBERS = {
      net: PRICE,
      tax: 1_913_580,
      total: 9_567_901,
      paid: 4_321_987,
      left: 5_245_914,
    };
    let one = '';
    let hidden = '';
    let note = '';
    let sketch = '';
    let payment = '';

    /** Posts, pays, voids, pays and credits an invoice of its own; answers what it made. */
    async function story(header: ValuesPatch) {
      const id = await sale(header, [{ unit_price: SEK(PRICE), description: 'k2figures' }]);
      const first = (await done(pay(byAdmin, id, NUMBERS.paid))).id;
      await done(voided(byAdmin, first));
      const kept = (await done(pay(byAdmin, id, NUMBERS.paid))).id;
      const credited = (await done(credit(byAdmin, id))).id;
      await done(post(byAdmin, credited));
      return { id, note: credited, payment: kept };
    }
    beforeAll(async () => {
      const seen = await story({});
      [one, note, payment] = [seen.id, seen.note, seen.payment];
      hidden = (await story({ order_reference: SECRET })).id;
      sketch = await draft({}, [{ unit_price: SEK(PRICE) }]);
      resetJobs();
      registerInvoicingJobs();
      const ran = await runJobsUntilIdle({ tenantIds: [tenantId] });
      expect(ran.filter((run) => run.outcome !== 'done')).toEqual([]);
      expect(await invoice(sketch)).toMatchObject({ total: NUMBERS.total });
    }, 60_000);
    afterAll(async () => {
      resetJobs();
      setMockFixtures([]);
      await closeJobsHarness();
    });

    /** No figure and no id of a field that holds one. */
    const expectNoFigure = (answer: unknown, name: string) => {
      const [text, amounts] = [JSON.stringify(answer), textWithoutIds(answer)];
      for (const amount of Object.values(NUMBERS)) {
        expect(amounts, `${name}: ${amount}`).not.toContain(String(amount));
      }
      for (const id of [...FIGURES, ...AMOUNT_IDS]) {
        expect(text, `${name}: field ${id}`).not.toContain(id);
      }
    };

    it('part 15 K2 case 6: calculate and payments.list are FORBIDDEN to who may not see a figure they show, also by a tag, and NOT_FOUND for an invoice a row rule hides', async () => {
      for (const [role, figures, list] of [
        ['noTotal', false, true],
        ['noUnitPrice', false, true],
        ['noPaidAmount', true, false],
        ['tagged', false, false],
        ['byTag', false, false],
        ['byTypeTag', false, false],
        ['blind', false, false],
        ['viewer', false, false],
      ] as const) {
        await hold(role);
        for (const id of [one, sketch]) {
          const answer = await calculate(byMember, id);
          expect(answer.status, `${role} calculate`).toBe(figures ? 200 : 403);
          if (!figures) expect(answer, role).toMatchObject(FORBIDDEN);
        }
        const listed = await payments(byMember, one);
        expect(listed.status, `${role} list`).toBe(list ? 200 : 403);
        if (!list) {
          expect(listed, role).toMatchObject(FORBIDDEN);
          // The answer of a void shows the payment too.
          expect(await voided(byMember, payment), role).toMatchObject(FORBIDDEN);
        }
      }
      for (const role of ['someRows', 'blindSomeRows'] as const) {
        await hold(role);
        for (const call of [calculate, payments, credit, pay]) {
          const answer = await call(byMember, hidden);
          expect(answer, role).toMatchObject(NOT_FOUND);
          expect(await call(byMember, newId()), role).toEqual(answer);
        }
      }
      await hold('someRows');
      expect((await calculate(byMember, one)).status).toBe(200);
    });

    interface Item {
      objectId: string;
      objectKind: string;
      action: string;
      detail: unknown;
    }
    const ACTIONS = [
      'invoicing.document.post',
      'invoicing.document.credit',
      'invoicing.payment.record',
      'invoicing.payment.void',
    ];
    /** The log of the workspace by both ways, as `session` reads it. */
    async function log(session: { cookie: string }): Promise<Record<'list' | 'export', Item[]>> {
      const list: Item[] = [];
      let cursor: string | null = null;
      do {
        const page: { items: Item[]; nextCursor: string | null } = await done(
          as(session, 'audit.list', { limit: 100, ...(cursor === null ? {} : { cursor }) }),
        );
        list.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor !== null);
      const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString();
      const query = new URLSearchParams({ from: day(-1), to: day(1), format: 'jsonl' });
      const res = await app.as(session, w.ws.host).get(`/api/audit/export?${query}`);
      expect(res.status).toBe(200);
      const text = (await res.text()).trim().split('\n');
      return { list, export: text.map((line) => JSON.parse(line) as Item) };
    }
    const ours = [() => one, () => note, () => sketch, () => hidden];

    it('part 15 K2 case 6: the log and its export show no hidden figure of a posting, a credit, a payment, a void or the job, and nothing of an invoice a row rule hides', async () => {
      const all = await log(w.ws.members.admin.session);
      await hold('blindSomeRows');
      const cut = await log(w.ws.mover.session);
      for (const way of ['list', 'export'] as const) {
        const of = (items: Item[], id: string) => items.filter((item) => item.objectId === id);
        for (const id of ours.map((get) => get())) {
          const [whole, seen] = [of(all[way], id), of(cut[way], id)];
          expect(whole.length, way).toBeGreaterThan(0);
          expect(seen.map((item) => item.action)).toEqual(whole.map((item) => item.action));
          expect(textWithoutIds(whole)).toContain(String(NUMBERS.total));
          if (id === hidden) for (const item of seen) expect(item.detail, item.action).toEqual({});
          else expect(seen.some((item) => JSON.stringify(item.detail) !== '{}')).toBe(true);
        }
        const known = new Set(all[way].map((item) => item.action));
        for (const action of ACTIONS) expect(known, way).toContain(action);
        // The job writes one entry for its draft.
        expect(of(all[way], sketch).map((item) => item.action)).toContainEqual(
          expect.stringMatching(/recalc/),
        );
        // The log of the configuration names the fields a builder changed, never a value.
        expectNoFigure(
          cut[way].filter((item) => item.objectKind === 'record'),
          way,
        );
        const others = textWithoutIds(cut[way].filter((item) => item.objectKind !== 'record'));
        for (const amount of Object.values(NUMBERS)) expect(others).not.toContain(String(amount));
        expect(JSON.stringify(cut[way])).not.toContain(SECRET);
      }
      // A tag hides like a rule.
      await hold('tagged');
      const tagged = (await log(w.ws.mover.session)).list.filter((item) => item.objectId === one);
      for (const key of ['total', 'paid_amount']) {
        expect(JSON.stringify(tagged)).not.toContain(fieldId('invoice', key));
      }
      expect(JSON.stringify(tagged)).toContain(fieldId('invoice', 'net_total'));
      await hold('byTag');
      for (const [way, items] of Object.entries(await log(w.ws.mover.session))) {
        const shown = items.filter((item) => item.objectKind === 'record');
        expect(shown.map((item) => item.objectId)).toContain(one);
        expectNoFigure(shown, `${way} by the tag`);
      }
    });

    it('part 15 K2 case 6: the log names the check of the VAT number of a buyer only to who sees that number on the invoice', async () => {
      const customer = await to.company({ country: 'DE', vat_number: 'DE123456788' });
      const id = await draft({ customer });
      await done(post(byAdmin, id));
      for (const [role, told] of [
        ['noTotal', true],
        ['noBuyerNumber', false],
      ] as const) {
        await hold(role);
        for (const [way, items] of Object.entries(await log(w.ws.mover.session))) {
          const rows = items.filter((i) => i.objectId === id && i.action === ACTIONS[0]);
          expect(rows, `${role} ${way}`).toHaveLength(1);
          // Whether there is a check says whether there is a number.
          expect(Object.keys(rows[0]?.detail as object).includes('vatCheck'), way).toBe(told);
        }
      }
    });

    it('part 15 K2 case 6: no refusal tells a hidden figure: too much, another currency, a refund, a draft, a credit note, a reversed invoice, a closed day and one to come answer alike', async () => {
      const id = await sale({}, [{ unit_price: SEK(PRICE) }]);
      // A company of its own, closed to the end of March, for the day in a locked period.
      const own = await to.sweden();
      const closed = await sale({ legal_entity: own }, [{ unit_price: SEK(PRICE) }]);
      const through = { legalEntityId: own, area: 'sales', through: '2026-03-31' };
      await lockPeriod({ ...w.ctx, now: () => new Date('2026-06-30T12:00:00Z') }, through);
      const reversed = await sale({}, [{ unit_price: SEK(PRICE) }]);
      const full = (await done(credit(byAdmin, reversed))).id;
      await done(post(byAdmin, full));
      const others: [string, unknown][] = [
        ['not_payable', paymentOf(full, 1)],
        ['overpayment', paymentOf(reversed, 1)],
        ['period_locked', { ...paymentOf(closed, 1), paidOn: '2026-03-15' }],
        ['in_future', { ...paymentOf(id, 1), paidOn: '9998-01-01' }],
      ];
      // Each is refused for its own reason, as who sees the figures is told.
      for (const [cause, input] of others) {
        const told = issuesOf(await byAdmin('invoicing.payments.record', input));
        expect(told?.map((issue) => issue.code)).toEqual([cause]);
      }
      await hold('blind');
      const answers: Res[] = [];
      for (const amount of [NUMBERS.total + 1, -1, 99_999_999]) {
        answers.push(await pay(byMember, id, amount));
      }
      const euros = { ...paymentOf(id, 1), amount: { amount: 1, currency: 'EUR' } };
      answers.push(await byMember('invoicing.payments.record', euros));
      answers.push(await pay(byMember, sketch));
      for (const [, input] of others) {
        answers.push(await byMember('invoicing.payments.record', input));
      }
      for (const answer of answers) {
        expect(issuesOf(answer)).toEqual([{ path: 'documentId', code: 'hidden_field' }]);
        expect(answer).toEqual(answers[0]);
      }
      expectNoFigure(answers, 'refusals');
      const credited = await credit(byMember, one);
      expect(credited).toMatchObject(FORBIDDEN);
      expectNoFigure(credited, 'credit');
      // A sound payment is taken, and its answer is what they sent.
      const made = await done<{ amount: unknown }>(pay(byMember, id, 1));
      expect(made.amount).toEqual(SEK(1));
      expectNoFigure(made, 'payment');
    });

    it.each(['noTotal', 'byTag', 'byTypeTag'] as const)(
      'part 15 K2 case 6: who may not see the total is not told whether the one they name is right (%s)',
      async (role) => {
        const id = await draft({}, [{ unit_price: SEK(PRICE) }]);
        const input = { id, expectedVersion: (await invoice(id)).version };
        const before = await counts();
        await hold(role);
        const answers: Res[] = [];
        for (const amount of [NUMBERS.total, NUMBERS.total + 1]) {
          const command = { ...input, commandId: newId(), expectedTotal: SEK(amount) };
          answers.push(await postByCall(tenantId, { call: byMember }, command));
        }
        expect(issuesOf(answers[0] as Res)).toEqual([
          { path: 'expectedTotal', code: 'hidden_field' },
        ]);
        expect(answers[1]).toEqual(answers[0]);
        expect(await counts()).toEqual(before);
      },
    );

    it('part 15 K2 case 6: who may pay but not see the paid amount gets the payment they made, also again, and learns nothing of its void', async () => {
      const id = await sale();
      for (const [role, listed] of [
        ['noPaidAmount', false],
        ['noTotal', true],
      ] as const) {
        await hold(role);
        const sent = paymentOf(id, 100);
        const send = () => byMember('invoicing.payments.record', sent);
        const made = await done<{ id: string }>(send());
        expect(made).toMatchObject({ amount: SEK(100), voidedAt: null, voidReason: null });
        await done(byAdmin('invoicing.payments.void', { id: made.id, reason: 'k2 unseen' }));
        const again = await done<Record<string, unknown>>(send());
        if (listed) expect(again, role).toMatchObject({ id: made.id, voidReason: 'k2 unseen' });
        else expect(again, role).toEqual(made);
      }
    });

    const AMOUNT_TYPES = ['invoice', 'line', 'tax', 'product'] as const;
    /** A sum, a condition and an order over each amount of the type. */
    const over = (type: (typeof AMOUNT_TYPES)[number]) => {
      const typeId = TYPES[type];
      return amountsOf(type).flatMap((field): [string, object][] => {
        const root = { op: 'gt', left: { field }, right: { value: SEK(1) } };
        return [
          ['records.totals', { typeId, measures: [{ fn: 'sum', field }] }],
          ['records.list', { typeId, filter: { v: 1, root } }],
          ['records.list', { typeId, sort: [{ field, dir: 'desc' }] }],
        ];
      });
    };
    it.each(AMOUNT_TYPES)(
      'part 15 K2 case 6: no sum, condition or order over an amount of the type %s is answered to the viewer or by the tag',
      async (type) => {
        for (const role of ['viewer', 'byTag'] as const) {
          await hold(role);
          for (const [path, input] of over(type)) {
            const { status } = await byMember(path, input);
            expect(status, `${role} ${path} ${JSON.stringify(input)}`).toBe(422);
          }
        }
        // The control: they are sound questions.
        for (const [path, input] of over(type)) await done(byAdmin(path, input));
      },
    );

    it('part 15 K2 case 6: an API key of the viewer, or of a role that hides by the tag, reads none of them', async () => {
      for (const role of [templateRole('viewer').id, ROLES.byTag.id]) {
        const { key } = await keyFor(w.ws, role);
        for (const typeId of [TYPES.invoice, TYPES.line, TYPES.tax, TYPES.product]) {
          const { status, body } = await v1(app, w.ws.host, key, 'records/list', { typeId });
          expect(status, JSON.stringify(body)).toBe(200);
          expectNoFigure(body, `API key ${typeId}`);
        }
      }
    });

    it.each(['viewer', 'byTag'] as const)(
      'part 15 K2 case 6: lists, exports, search, history, the feed, comments and the assistant show %s none of them',
      async (role) => {
        const { cursor } = await done<{ cursor: string }>(
          byAdmin('changes.since', { cursor: null }),
        );
        const later = await sale({}, [{ unit_price: SEK(PRICE), description: 'k2figures' }]);
        setMockFixtures([
          {
            match: 'k2 invoices',
            steps: [
              {
                toolCalls: [TYPES.invoice, TYPES.line, TYPES.tax, TYPES.product].map((typeId) => ({
                  name: 'list_records',
                  input: { typeId },
                })),
              },
              { text: 'Read: {{last}}' },
            ],
          },
        ]);
        const [line] = await storedRows(tenantId, 'rt_invoice_line', one);
        const product = await to.product({ unit_price: SEK(PRICE) });
        const reads: [string, Record<string, unknown>][] = [
          ...[TYPES.invoice, TYPES.line, TYPES.tax, TYPES.product].flatMap(
            (typeId): typeof reads => [
              ['records.list', { typeId }],
              ['records.exportCsv', { typeId }],
            ],
          ),
          ['records.search', { query: 'k2figures' }],
          ['records.search', { query: 'Kim' }],
          ['records.get', { typeId: TYPES.invoice, id: one }],
          ['records.history', { typeId: TYPES.invoice, id: one, limit: 100 }],
          ['records.history', { typeId: TYPES.line, id: line?.id as string, limit: 100 }],
          ['records.get', { typeId: TYPES.product, id: product }],
          ['records.history', { typeId: TYPES.product, id: product, limit: 100 }],
          ['comments.list', { typeId: TYPES.invoice, recordId: one, limit: 50 }],
          ['changes.since', { cursor }],
          ['ai.ask', { messages: [{ role: 'user', content: 'k2 invoices' }] }],
        ];
        // The control: the admin finds the figures in the same places.
        const listed = await done(byAdmin('records.list', { typeId: TYPES.invoice }));
        expect(JSON.stringify(listed)).toContain(String(NUMBERS.total));
        await hold(role);
        // The feed holds back what an open transaction of another file may still change.
        await horizonPast(w.ws.db);
        for (const [path, input] of reads) {
          expectNoFigure(
            await done<unknown>(byMember(path, input)),
            `${path} ${JSON.stringify(input)}`,
          );
        }
        const feed = await done<{ types: { typeId: string; ids: string[] }[] }>(
          byMember('changes.since', { cursor }),
        );
        expect(feed.types.find((t) => t.typeId === TYPES.invoice)?.ids).toContain(later);

        // A row rule leaves the invoice out of each of them.
        await hold('blindSomeRows');
        for (const [path, input] of [
          ['records.list', { typeId: TYPES.invoice }],
          ['records.exportCsv', { typeId: TYPES.invoice }],
          ['records.search', { query: 'Kim' }],
        ] as const) {
          const answer = await done<{ rows: { id: string }[] | number }>(byMember(path, input));
          expect(JSON.stringify(answer), path).not.toContain(SECRET);
          // Its credit note, which they may read, names it by its id alone.
          if (Array.isArray(answer.rows))
            expect(answer.rows.map((r) => r.id)).not.toContain(hidden);
        }
        for (const path of ['records.history', 'comments.list']) {
          const at = path === 'comments.list' ? { recordId: hidden } : { id: hidden };
          expect(await byMember(path, { typeId: TYPES.invoice, ...at }), path).toMatchObject(
            NOT_FOUND,
          );
        }
      },
      HORIZON_HOOK_MS,
    );
  });

  // ---------- the tag `financial` ----------

  describe('the amounts carry the tag `financial`', () => {
    it('part 15 K2 tag: who may not see it posts without a total, is shown no amount, and credits only when all that is copied is seen', async () => {
      for (const role of ['byTag', 'byTypeTag'] as const) {
        const id = await draft();
        await hold(role);
        const { values } = await done<{ values: object }>(post(byMember, id));
        expect(await invoice(id)).toMatchObject({ status: 'posted', total: 12_500 });
        expect(Object.keys(values)).toContain(fieldId('invoice', 'number'));
        for (const field of amountsOf('invoice')) expect(values, role).not.toHaveProperty(field);
        const before = await counts();
        const credited = await credit(byMember, id);
        if (role === 'byTypeTag') {
          // A credit note copies the lines, whose amounts this role sees, and no total.
          expect(credited).toEqual({ status: 200, data: { id: expect.any(String) } });
          continue;
        }
        expect(credited, role).toMatchObject(FORBIDDEN);
        expect(await counts()).toEqual(before);
      }
    });

    it('part 15 K2 tag: a rule on the tag of the invoice alone hides its nine amounts, and none of a line, a tax row or a product', async () => {
      const id = await sale();
      const [line] = await storedRows(tenantId, 'rt_invoice_line', id);
      const [tax] = await storedRows(tenantId, 'rt_invoice_tax', id);
      const product = await to.product({ unit_price: SEK(500) });
      const seen = async (type: keyof typeof AMOUNTS, record: unknown) => {
        const input = { typeId: TYPES[type], id: record };
        const { values } = await done<{ values: object }>(byMember('records.get', input));
        return amountsOf(type).filter((field) => field in values);
      };
      await hold('byTypeTag');
      expect(await seen('invoice', id)).toEqual([]);
      expect(await seen('line', line?.id)).toEqual(amountsOf('line'));
      expect(await seen('tax', tax?.id)).toEqual(amountsOf('tax'));
      expect(await seen('product', product)).toEqual(amountsOf('product'));
    });

    it('part 15 K2 tag: no role of the template sees more or less than it did without the tags', async () => {
      const { schema } = await memberOf(w, templateRole('admin'));
      const plain = {
        ...schema,
        types: schema.types.map((type) => ({
          ...type,
          fields: type.fields.map(({ tags: _tags, ...field }) => field),
        })),
      };
      const user = { id: newId() };
      for (const key of ['admin', 'finance', 'sales', 'viewer'] as const) {
        const policy = buildAccessPolicy([templateRole(key)], user);
        const [now, was] = [effectivePolicy(policy, schema), effectivePolicy(policy, plain)];
        for (const type of ['invoice', 'line', 'tax', 'product'] as const) {
          const [at, before] = [now.types[TYPES[type]], was.types[TYPES[type]]];
          expect([...(at?.hidden ?? [])].sort(), key).toEqual([...(before?.hidden ?? [])].sort());
          expect([...(at?.readonly ?? [])].sort(), key).toEqual(
            [...(before?.readonly ?? [])].sort(),
          );
          const hidden = amountsOf(type).filter((field) => at?.hidden.includes(field));
          expect(hidden, `${key} ${type}`).toEqual(key === 'viewer' ? amountsOf(type) : []);
        }
      }
    });

    it('part 15 K2 tag: sales drafts and computes, finance and admin also post, credit and pay with every amount in the answer', async () => {
      const byKey = (type: TypeName, values: ValuesPatch) =>
        Object.fromEntries(Object.entries(values).map(([key, v]) => [fieldId(type, key), v]));
      const create = async (type: TypeName, values: ValuesPatch) =>
        (
          await done(
            byMember('records.create', { typeId: TYPES[type], values: byKey(type, values) }),
          )
        ).id;
      for (const role of ['sales', 'finance', 'admin'] as const) {
        await hold(role);
        const id = await create('invoice', {
          ...{ legal_entity: seller, buyer_name: 'Kim Berg', issue_date: '2026-06-15' },
        });
        await create('line', {
          ...{ invoice: id, description: 'Work', quantity: 1, unit_price: SEK(10_000) },
        });
        expect(await done(calculate(byMember, id)), role).toMatchObject({
          ...{ netTotal: 10_000, taxTotal: 2_500, total: 12_500, issues: [] },
        });
        const total = async (one: string) => ({
          ...{ id: one, commandId: newId(), expectedVersion: (await invoice(one)).version },
          expectedTotal: SEK(12_500),
        });
        if (role === 'sales') {
          expect(await byMember('invoicing.documents.post', await total(id))).toMatchObject(
            FORBIDDEN,
          );
          expect(await credit(byMember, id)).toMatchObject(FORBIDDEN);
          expect(await pay(byMember, id)).toMatchObject(FORBIDDEN);
          continue;
        }
        const send = async (one: string) =>
          done<{ values: Record<string, unknown> }>(
            postByCall(tenantId, { call: byMember }, await total(one)),
          );
        const { values } = await send(id);
        expect(values, role).toMatchObject(
          byKey('invoice', {
            ...{ net_total: SEK(10_000), tax_total: SEK(2_500), total: SEK(12_500) },
            ...{ net_total_base: SEK(10_000), tax_total_base: SEK(2_500), total_base: SEK(12_500) },
            ...{ paid_amount: SEK(0), credited_amount: SEK(0), open_amount: SEK(12_500) },
          }),
        );
        const made = await done(pay(byMember, id, 500));
        expect(JSON.stringify(await done(payments(byMember, id)))).toContain(made.id);
        await done(voided(byMember, made.id));
        await send((await done(credit(byMember, id))).id);
        expect(await invoice(id)).toMatchObject({ status: 'reversed', open_amount: 0 });
      }
    });
  });
});
