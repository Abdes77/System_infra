// The tenant contract against docs/ARCHITECTURE.md section 10: the same procedures, the meta the
// table names, a feature key from FEATURES on every procedure, every error code declared.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FEATURES as CONFIG_FEATURES } from '@erp/config';
import { GRANT_KEYS } from '@erp/permissions';
import { isContractProcedure } from '@orpc/contract';
import { describe, expect, it } from 'vitest';
import {
  contract,
  ERROR_CODES,
  ERROR_STATUS,
  ERRORS,
  eachProcedure,
  FEATURES,
  type ProcedureMeta,
  procedurePaths,
  SCOPES,
  schemas,
} from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');

interface Row {
  group: string;
  procedures: string[];
  note: string;
  detail: string;
}

/** The rows of the procedure table of ARCHITECTURE section 10. */
function architectureTable(): Row[] {
  const doc = readFileSync(join(root, 'docs', 'ARCHITECTURE.md'), 'utf8');
  const start = doc.indexOf('## 10. API contracts');
  const section = doc.slice(start, doc.indexOf('\n## ', start + 1));
  const rows: Row[] = [];
  for (const line of section.split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    if (cells.length < 4 || !cells[1]?.startsWith('`')) continue;
    const [, groupCell = '', procCell = ''] = cells;
    const ticks = (t: string) => [...t.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? '');
    const paren = procCell.indexOf('(');
    rows.push({
      group: ticks(groupCell)[0] ?? '',
      note: groupCell.slice(groupCell.indexOf(' ') + 1),
      procedures: ticks(paren < 0 ? procCell : procCell.slice(0, paren)),
      detail: paren < 0 ? '' : procCell.slice(paren + 1, procCell.lastIndexOf(')')),
    });
  }
  return rows;
}

/** A row of a design document's procedure table: `| \`path\` | \`feature\` | who, effect | ...`. */
interface DesignRow {
  path: string;
  feature: string;
  /** `admin` means `grant: 'customize'`; `member` means no grant. */
  who: 'admin' | 'member';
  effect: string;
  source: string;
}

/**
 * The design procedure tables whose rows name each procedure's feature, grant and effect. Each
 * procedure of the contract that is a row of one gets exactly that meta; section 10 of
 * ARCHITECTURE still names every procedure.
 */
const PART_14 = {
  file: 'docs/design/part-14.md',
  header: '| Procedure | Feature | Who, effect |',
  row: /^\| `([\w.]+)` \| `([\w.]+)` \| (admin|member), (\w+) \|/,
};
const DESIGN_TABLES = [
  { ...PART_14, heading: '### 4.3 ' },
  { ...PART_14, heading: '### 4.6 ' },
  { ...PART_14, file: 'docs/design/part-15.md', heading: '### 4.4 ' },
  // Part 20 names the grant itself; its rows without one (`member`) are read, `portalLinks.*`.
  {
    file: 'docs/design/part-20.md',
    heading: '### 4.4 ',
    header: '| Procedure | Track | Feature, grant, effect |',
    row: /^\| `([\w.]+)` \| \w+ \| `([\w.]+)`, (member), (\w+) \|/,
  },
];

function designRows(): DesignRow[] {
  const rows: DesignRow[] = [];
  for (const { file, heading, header, row } of DESIGN_TABLES) {
    const doc = readFileSync(join(root, file), 'utf8');
    const start = doc.indexOf(heading);
    expect(start, `${file} ${heading}`).toBeGreaterThanOrEqual(0);
    const section = doc.slice(start, doc.indexOf('\n#', start + 1));
    expect(section, `${file} ${heading}`).toContain(header);
    for (const line of section.split('\n')) {
      const m = row.exec(line);
      if (!m) continue;
      rows.push({
        path: m[1] ?? '',
        feature: m[2] ?? '',
        who: m[3] as DesignRow['who'],
        effect: m[4] ?? '',
        source: `${file} ${heading.trim()}`,
      });
    }
  }
  return rows;
}

/**
 * Procedures of the contract that ARCHITECTURE section 10 does not name yet, each by its exact
 * path: steps that may not change `docs/ARCHITECTURE.md` (T14ES06, T20DS03a, T20DS03b) list theirs here, and each
 * must be a row of a design table (whose feature, grant and effect the case below checks). The
 * track's documentation step adds them to section 10 and empties this list.
 */
const AWAITING_SECTION_10: readonly string[] = [];

const metas = new Map<string, ProcedureMeta>();
const errorMaps = new Map<string, Record<string, { status?: number } | undefined>>();
eachProcedure(contract, (path, p) => {
  if (!isContractProcedure(p)) return;
  metas.set(path.join('.'), p['~orpc'].meta as ProcedureMeta);
  errorMaps.set(path.join('.'), p['~orpc'].errorMap);
});

describe('tenant contract', () => {
  const table = architectureTable();

  it('reads the table of ARCHITECTURE section 10', () => {
    expect(table.map((r) => r.group)).toContain('records');
    expect(table.length).toBeGreaterThanOrEqual(9);
  });

  it('has exactly the procedures of ARCHITECTURE section 10', () => {
    const named = table.flatMap((r) => r.procedures.map((p) => `${r.group}.${p}`));
    // A procedure named here is not in section 10 yet; it must be a row of a design table.
    for (const path of AWAITING_SECTION_10) {
      expect(named, path).not.toContain(path);
      expect(
        designRows().map((r) => r.path),
        path,
      ).toContain(path);
    }
    const expected = [...named, ...AWAITING_SECTION_10].sort();
    expect(procedurePaths(contract)).toEqual(expected);
  });

  it('gives each procedure built from a design table the feature, grant and effect of its row', () => {
    const rows = designRows();
    expect(rows.map((r) => r.path)).toContain('money.context');
    expect(rows.map((r) => r.path)).toContain('money.numbering.setNext');
    expect(rows.map((r) => r.path)).toContain('portalLinks.create');
    for (const row of rows) {
      // A row of a later step is not in the contract yet.
      const meta = metas.get(row.path);
      if (meta === undefined) continue;
      const at = `${row.path} (${row.source})`;
      expect(meta.scope, at).toBe('tenant');
      expect(meta.feature, at).toBe(row.feature);
      expect(meta.grant, at).toBe(row.who === 'admin' ? 'customize' : undefined);
      expect(meta.effect, at).toBe(row.effect);
    }
  });

  it('gives each group the scope, feature, grant and lock exemption the table names', () => {
    for (const row of table) {
      const scope = /scope `(\w+)`/.exec(row.note)?.[1] ?? 'tenant';
      const feature = /feature `([\w.]+)`/.exec(row.note)?.[1] ?? 'core';
      const grant = /grant `(\w+)`/.exec(row.note)?.[1];
      const exempt = row.note.includes('lock-exempt');
      for (const p of row.procedures) {
        const meta = metas.get(`${row.group}.${p}`);
        expect(meta?.scope, `${row.group}.${p}`).toBe(scope);
        expect(meta?.feature, `${row.group}.${p}`).toBe(feature);
        if (grant) expect(meta?.grant, `${row.group}.${p}`).toBe(grant);
        if (exempt) expect(meta?.lockExempt, `${row.group}.${p}`).toBe(true);
      }
    }
  });

  it('answers me.get with every member the table lists', () => {
    const row = table.find((r) => r.group === 'me');
    const keys = [...(row?.detail ?? '').matchAll(/`(\w+)`|\b(\w+)\b/g)].map((m) => m[1] ?? m[2]);
    const shape = Object.keys(
      (contract.me.get['~orpc'].outputSchema as typeof import('../src/contract/me.ts').meSchema)
        .shape,
    ).sort();
    expect(shape).toEqual([...new Set(keys)].sort());
  });

  it('names a feature key of FEATURES on every procedure', () => {
    const keys = new Set<string>(FEATURES.map((f) => f.key));
    expect(metas.size).toBe(procedurePaths(contract).length);
    for (const [path, meta] of metas) {
      expect(keys.has(meta.feature), `${path}: feature ${meta.feature}`).toBe(true);
      expect(SCOPES, path).toContain(meta.scope);
      if (meta.grant !== undefined) {
        // One key, or a list that means "any of them"; an empty list would refuse everyone.
        const keys = typeof meta.grant === 'string' ? [meta.grant] : meta.grant;
        expect(keys.length, path).toBeGreaterThan(0);
        for (const key of keys) expect(GRANT_KEYS, path).toContain(key);
      }
    }
  });

  it('keeps me.get answering while the tenant is locked', () => {
    expect(metas.get('me.get')?.lockExempt).toBe(true);
  });

  it('declares every error code with its status on every procedure', () => {
    for (const [path, map] of errorMaps) {
      expect(Object.keys(map).sort(), path).toEqual([...ERROR_CODES].sort());
      for (const code of ERROR_CODES)
        expect(map[code]?.status, `${path} ${code}`).toBe(ERROR_STATUS[code]);
    }
  });
});

describe('feature keys', () => {
  it('has core, builder, the staff key admin.core and the extras editor.visual, records.csv, records.pdf, ai.chat, domains.custom, records.search, builder.role_preview, builder.role_apps and builder.theme and calendar.view, records.history and files.attachments, the extra device.copy, the tenant key staff, the connector keys connectors.core, connectors.http and connectors.slack, the extras org.units and access.rules, the workflow keys workflows.core, workflows.schedule, workflows.incoming, workflows.approvals and workflows.connectors, the extras notifications.inbox, notifications.email and notifications.push, records.comments, records.formulas, then email.domains and design.packs, then print.templates and print.emails, and the inbox keys inbox.core, inbox.email, inbox.test, inbox.whatsapp, inbox.meta and inbox.widget, then the tenant restore key tenant_restore, then the billing key billing.self_service, then the sign-in keys signin.methods and signin.policy, then the offline key offline.use, then the view key views.core, then settings.module, then the OAuth key connectors.oauth, then the schedule keys schedule.core, schedule.calendly and schedule.calendars, then reports.pages and reports.export, then the knowledge keys knowledge.core and knowledge.crawl, then the AI reply key inbox.ai.reply, then the API key api.keys, then the change feed key changes.feed, then the portal keys portal, portal.links and portal.domains, then the AI route key ai.route_eu, then the workflow AI key workflows.ai, then money.entities, money.currencies and money.numbering, then the builder help key ai.builder, then the intake key intake.core, then the tenant payments key payments.tenant, then the explain key access.explain, then the audit key audit.log, then the sign-in key signin.network, then the AI history key ai.history, then the data source keys datasources.core and imports.scheduled, then money.packs, then the tests key experiments.core, then the playbook key knowledge.playbooks, then the assistant file key assistant.files, then the screen key assistant.screens, then the webhook key webhooks.core, then the stored totals key totals.rollups, then the import keys intake.pipedrive, intake.airtable, intake.airtable_token, intake.notion and intake.jobber, then the AI actions key ai.actions, then the intake AI key intake.ai, then the advertising keys advertising.core, advertising.google, advertising.meta, advertising.microsoft, advertising.tiktok, advertising.linkedin and advertising.managed, then the ad text key advertising.text, then the tax key finance.tax, then the staff-only key lifecycle.auto_delete, then the period lock key finance.periods, then the voice key assistant.voice, then the import key intake.monday, then the document intake key intake.documents, then the share key assistant.share, then the import keys intake.google_sheets and intake.google_contacts, then the import key intake.microsoft_contacts, then the automation keys automations.trials and automations.replay, then the keys of the personal layer personal.layout, personal.fields, personal.pages and personal.share, then the general blocks key blocks.general, then the lead qualification key inbox.ai.leads, re-exported unchanged from @erp/config', () => {
    expect(FEATURES).toBe(CONFIG_FEATURES);
    expect(FEATURES.map((f) => f.key)).toEqual([
      'core',
      'builder',
      'admin.core',
      'editor.visual',
      'records.csv',
      'records.pdf',
      'ai.chat',
      'domains.custom',
      'records.search',
      'builder.role_preview',
      'builder.role_apps',
      'builder.theme',
      'calendar.view',
      'records.history',
      'files.attachments',
      'device.copy',
      'staff',
      'connectors.core',
      'connectors.http',
      'connectors.slack',
      'org.units',
      'access.rules',
      'workflows.core',
      'workflows.schedule',
      'workflows.incoming',
      'workflows.approvals',
      'workflows.connectors',
      'notifications.inbox',
      'notifications.email',
      'notifications.push',
      'records.comments',
      'records.formulas',
      'email.domains',
      'design.packs',
      'print.templates',
      'print.emails',
      'inbox.core',
      'inbox.email',
      'inbox.test',
      'inbox.whatsapp',
      'inbox.meta',
      'inbox.widget',
      'tenant_restore',
      'billing.self_service',
      'signin.methods',
      'signin.policy',
      'signin.sso',
      'signin.scim',
      'offline.use',
      'views.core',
      'settings.module',
      'connectors.oauth',
      'schedule.core',
      'schedule.calendly',
      'schedule.calendars',
      'reports.pages',
      'reports.export',
      'knowledge.core',
      'knowledge.crawl',
      'inbox.ai.reply',
      'api.keys',
      'changes.feed',
      'portal',
      'portal.links',
      'portal.domains',
      'ai.route_eu',
      'advertising.funds',
      'workflows.ai',
      'money.entities',
      'money.currencies',
      'money.numbering',
      'ai.builder',
      'intake.core',
      'payments.tenant',
      'access.explain',
      'audit.log',
      'signin.network',
      'ai.history',
      'datasources.core',
      'imports.scheduled',
      'money.packs',
      'experiments.core',
      'knowledge.playbooks',
      'assistant.files',
      'assistant.screens',
      'webhooks.core',
      'totals.rollups',
      'intake.pipedrive',
      'intake.airtable',
      'intake.airtable_token',
      'intake.notion',
      'intake.jobber',
      'ai.actions',
      'intake.ai',
      'advertising.core',
      'advertising.google',
      'advertising.meta',
      'advertising.microsoft',
      'advertising.tiktok',
      'advertising.linkedin',
      'advertising.managed',
      'advertising.text',
      'finance.tax',
      'assistant.core',
      'assistant.autosave',
      'lifecycle.auto_delete',
      'finance.periods',
      'assistant.voice',
      'intake.monday',
      'intake.documents',
      'assistant.share',
      'intake.google_sheets',
      'intake.google_contacts',
      'intake.microsoft_contacts',
      'automations.trials',
      'automations.replay',
      'personal.layout',
      'personal.fields',
      'personal.pages',
      'personal.share',
      'blocks.general',
      'inbox.ai.leads',
    ]);
    for (const f of FEATURES) {
      expect(f.key).toMatch(/^[a-z][a-z0-9_.]{0,39}$/);
      expect(f.description.length).toBeGreaterThan(0);
    }
  });
});

describe('error codes', () => {
  it('maps each code to its HTTP status', () => {
    expect(ERROR_STATUS).toEqual({
      UNAUTHENTICATED: 401,
      FORBIDDEN: 403,
      NOT_FOUND: 404,
      VALIDATION: 422,
      CONFLICT: 409,
      TENANT_LOCKED: 402,
      TENANT_READ_ONLY: 402,
      REFRESH_REQUIRED: 409,
      SEAT_LIMIT: 402,
      QUERY_LIMIT: 422,
      SIGNIN_REQUIRED: 403,
      AI_DECLINED: 422,
      AI_UNAVAILABLE: 503,
      RATE_LIMITED: 429,
      TENANT_BUSY: 429,
      QUOTA_EXCEEDED: 402,
      NETWORK_NOT_ALLOWED: 403,
      TENANT_MOVING: 503,
      SERVICE_UNAVAILABLE: 503,
      RECORD_TYPE_MOVING: 503,
    });
  });

  it('RECORD_TYPE_MOVING carries the type and the wait and nothing else', () => {
    expect(ERROR_CODES.at(-1)).toBe('RECORD_TYPE_MOVING');
    expect(ERRORS.RECORD_TYPE_MOVING.message).toBe('Saving is paused for a few seconds');
    const data = { typeId: '0190a0b0-0000-7000-8000-000000000002', retryAfterSeconds: 5 };
    const schema = ERRORS.RECORD_TYPE_MOVING.data;
    expect(schema.parse(data)).toEqual(data);
    expect(Object.keys(schema.shape).sort()).toEqual(['retryAfterSeconds', 'typeId']);
    expect(schema.safeParse({ typeId: data.typeId }).success).toBe(false);
    expect(schema.safeParse({ retryAfterSeconds: 5 }).success).toBe(false);
  });

  it('carries the reason, the methods and the second factor on SIGNIN_REQUIRED', () => {
    const data = { reason: 'policy', methods: ['email-code', 'passkey'], secondFactor: true };
    expect(ERRORS.SIGNIN_REQUIRED.data.parse(data)).toEqual(data);
    expect(ERRORS.SIGNIN_REQUIRED.data.parse({ reason: 'fresh' })).toEqual({ reason: 'fresh' });
    expect(ERRORS.SIGNIN_REQUIRED.data.safeParse({ reason: 'other' }).success).toBe(false);
  });

  it('carries the model on AI_DECLINED and the reason, route, provider or config, on AI_UNAVAILABLE', () => {
    expect(ERRORS.AI_DECLINED.data.parse({ model: 'm' })).toEqual({ model: 'm' });
    expect(ERRORS.AI_DECLINED.data.safeParse({}).success).toBe(false);
    for (const reason of ['route', 'provider', 'config']) {
      expect(ERRORS.AI_UNAVAILABLE.data.parse({ reason })).toEqual({ reason });
    }
    expect(ERRORS.AI_UNAVAILABLE.data.safeParse({ reason: 'other' }).success).toBe(false);
  });

  it('types the data of the three limit errors', () => {
    expect(ERRORS.RATE_LIMITED.data.parse({ scope: 'user', retryAfterSeconds: 3 })).toEqual({
      scope: 'user',
      retryAfterSeconds: 3,
    });
    for (const scope of ['tenant', 'user', 'key', 'portal'])
      expect(ERRORS.RATE_LIMITED.data.safeParse({ scope, retryAfterSeconds: 1 }).success).toBe(
        true,
      );
    expect(ERRORS.RATE_LIMITED.data.safeParse({ scope: 'ip', retryAfterSeconds: 1 }).success).toBe(
      false,
    );
    expect(ERRORS.TENANT_BUSY.data.parse({ retryAfterSeconds: 2 })).toEqual({
      retryAfterSeconds: 2,
    });
    const quota = { key: 'records.count', used: 10, limit: 10 };
    expect(ERRORS.QUOTA_EXCEEDED.data.parse(quota)).toEqual(quota);
    expect(ERRORS.QUOTA_EXCEEDED.data.safeParse({ key: 'records.count' }).success).toBe(false);
  });

  it('carries the seconds to wait on SERVICE_UNAVAILABLE, a whole number', () => {
    expect(ERRORS.SERVICE_UNAVAILABLE.data.parse({ retryAfterSeconds: 60 })).toEqual({
      retryAfterSeconds: 60,
    });
    expect(ERRORS.SERVICE_UNAVAILABLE.data.safeParse({ retryAfterSeconds: 1.5 }).success).toBe(
      false,
    );
    expect(ERRORS.SERVICE_UNAVAILABLE.data.safeParse({}).success).toBe(false);
  });

  it('carries the code, the type and the field on QUERY_LIMIT, and never a count', () => {
    const typeId = '0190a0b0-0000-7000-8000-000000000002';
    for (const code of ['FILTER_NOT_INDEXED', 'FILTER_INDEX_FILLING', 'QUERY_TOO_SLOW']) {
      const data = { code, typeId, field: '0190a0b0-0000-7000-8000-000000000003' };
      expect(ERRORS.QUERY_LIMIT.data.parse(data)).toEqual(data);
    }
    // QUERY_TOO_SLOW without a field that would help.
    expect(ERRORS.QUERY_LIMIT.data.parse({ code: 'QUERY_TOO_SLOW', typeId })).toEqual({
      code: 'QUERY_TOO_SLOW',
      typeId,
    });
    expect(ERRORS.QUERY_LIMIT.data.safeParse({ code: 'TOO_MANY', typeId }).success).toBe(false);
    // A count is no part of the data: an extra key is dropped.
    expect(
      ERRORS.QUERY_LIMIT.data.parse({ code: 'QUERY_TOO_SLOW', typeId, count: 60_000 }),
    ).toEqual({ code: 'QUERY_TOO_SLOW', typeId });
  });

  it('carries the current row on CONFLICT and the issues on VALIDATION', () => {
    const current = {
      id: '0190a0b0-0000-7000-8000-000000000001',
      typeId: '0190a0b0-0000-7000-8000-000000000002',
      ownerId: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      createdBy: null,
      updatedAt: '2026-01-02T00:00:00.000Z',
      updatedBy: null,
      version: 3,
      values: { a: 'x', b: { amount: 1050, currency: 'EUR' }, c: ['p', 'q'] },
    };
    expect(ERRORS.CONFLICT.data.parse({ current })).toEqual({ current });
    expect(ERRORS.CONFLICT.data.safeParse({ current: { id: 1 } }).success).toBe(false);
    const issues = [{ path: 'limit', code: 'out_of_range' }];
    expect(ERRORS.VALIDATION.data.parse({ issues })).toEqual({ issues });
    expect(ERRORS.SEAT_LIMIT.data.parse({ used: 5, limit: 5 })).toEqual({ used: 5, limit: 5 });
  });
});

describe('schemas', () => {
  it('accepts a list query with a nested filter and refuses a malformed one', () => {
    const q = {
      typeId: 't',
      filter: {
        v: 1,
        root: {
          op: 'and',
          args: [
            { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
            { op: 'not', arg: { op: 'empty', arg: { field: 'f' } } },
            { op: 'in', left: { field: 'g' }, right: [{ value: 'a' }, { var: 'page.stage' }] },
          ],
        },
      },
      sort: [{ field: 'createdAt', dir: 'desc' }],
      limit: 20,
    };
    expect(schemas.listQuerySchema.parse(q)).toEqual(q);
    const bad = { ...q, filter: { v: 1, root: { op: 'eq', left: { field: 'a' } } } };
    expect(schemas.listQuerySchema.safeParse(bad).success).toBe(false);
    const badVar = { ...q, filter: { v: 1, root: { op: 'empty', arg: { var: 'other' } } } };
    expect(schemas.listQuerySchema.safeParse(badVar).success).toBe(false);
  });

  it('accepts a list result with and without the optional notice of a guarded list', () => {
    const plain = { rows: [], nextCursor: null };
    expect(schemas.listResultSchema.parse(plain)).toEqual(plain);
    const noted = { ...plain, notice: { code: 'INDEX_SUGGESTED', fields: ['f1', 'f2'] } };
    expect(schemas.listResultSchema.parse(noted)).toEqual(noted);
    const other = { ...plain, notice: { code: 'OTHER', fields: [] } };
    expect(schemas.listResultSchema.safeParse(other).success).toBe(false);
  });

  it('accepts each draft operation form', () => {
    const page = {
      title: { en: 'Deals' },
      params: [],
      vars: [{ name: 'tab', type: 'text', initial: 'open' }],
      root: {
        id: 'n1',
        type: 'stack',
        v: 1,
        settings: { gap: 2, nested: { list: [1, null, 'x'] } },
        on: { click: { do: 'openPage', pageId: 'p2', params: { id: { field: 'id' } } } },
        children: [{ id: 'n2', type: 'text', v: 1, settings: {} }],
      },
    };
    const ops = [
      { op: 'add', object: { id: 'p1', kind: 'page', key: 'deals', body: page } },
      { op: 'update', id: 'p1', body: page },
      { op: 'remove', id: 'p1' },
      { op: 'restore', id: 'p1' },
    ];
    for (const op of ops) expect(schemas.draftOpSchema.parse(op)).toEqual(op);
    expect(schemas.draftOpSchema.safeParse({ op: 'rename', id: 'p1' }).success).toBe(false);
  });
});
