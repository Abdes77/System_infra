// Fixtures of the report tests: a deal type with a field of each kind a report groups or measures
// by, a walk with the report definitions (and the person's record types and time zone), and a
// paper catalog with the English texts of the server.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BlockNode, ResolvedField, ResolvedRecordType } from '@erp/config';
import type { Scope } from '@erp/records/expr';
import { registerReportBlocks } from '../../src/report/index.ts';
import { createPrintRegistry, type PrintWalk } from '../../src/walk.ts';
import { COMPANY, type FakeOptions, fakeCtx, RECORD_TYPES } from '../blocks/fake-ctx.ts';

export const DEAL = '50000000-0000-4000-8000-000000000001';

export const D = {
  stage: '60000000-0000-4000-8000-000000000001',
  amount: '60000000-0000-4000-8000-000000000002',
  qty: '60000000-0000-4000-8000-000000000003',
  owner: '60000000-0000-4000-8000-000000000004',
  company: '60000000-0000-4000-8000-000000000005',
  closed: '60000000-0000-4000-8000-000000000006',
  closedAt: '60000000-0000-4000-8000-000000000007',
  won: '60000000-0000-4000-8000-000000000008',
  name: '60000000-0000-4000-8000-000000000009',
  /** A field of the deal type the person cannot see: not in their resolved type. */
  margin: '60000000-0000-4000-8000-000000000010',
} as const;

export const OPEN = '70000000-0000-4000-8000-000000000001';
export const WON = '70000000-0000-4000-8000-000000000002';
export const LOST = '70000000-0000-4000-8000-000000000003';

const access = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
} as unknown as ResolvedRecordType['access'];

function field(
  id: string,
  type: ResolvedField['type'],
  name: Record<string, string>,
  more: Partial<ResolvedField> = {},
): ResolvedField {
  return {
    id,
    key: `d_${id.slice(-2)}`,
    typeId: DEAL,
    type,
    name,
    order: 0,
    readonly: false,
    ...more,
  };
}

export const DEAL_TYPE: ResolvedRecordType = {
  id: DEAL,
  key: 'deal',
  name: { en: 'Deal' },
  pluralName: { en: 'Deals' },
  storage: 'json',
  access,
  fields: [
    field(
      D.stage,
      'choice',
      { en: 'Stage', nl: 'Fase' },
      {
        options: [
          { id: OPEN, label: { en: 'Open', nl: 'Open' } },
          { id: WON, label: { en: 'Won', nl: 'Gewonnen' } },
          { id: LOST, label: { en: 'Lost', nl: 'Verloren' } },
        ],
      },
    ),
    field(D.amount, 'money', { en: 'Amount' }),
    field(D.qty, 'number', { en: 'Quantity' }),
    field(D.owner, 'user', { en: 'Owner' }),
    field(D.company, 'reference', { en: 'Company' }, { targetTypeId: COMPANY }),
    field(D.closed, 'date', { en: 'Closed on' }),
    field(D.closedAt, 'dateTime', { en: 'Closed at' }),
    field(D.won, 'boolean', { en: 'Won' }),
    field(D.name, 'text', { en: 'Name' }),
  ],
};

/** The person's record types: the print fixtures and the deal type. */
export const REPORT_TYPES: ResolvedRecordType[] = [...RECORD_TYPES, DEAL_TYPE];

export const ACME_ID = '30000000-0000-4000-8000-000000000002';
export const GLOBEX = '30000000-0000-4000-8000-000000000009';

export const SCOPE: Scope = {
  user: { id: 'u1' },
  now: '2026-03-05T10:00:00.000Z',
  today: '2026-03-05',
  page: {},
  vars: { from: '2026-03-01', to: '2026-03-31' },
};

/** A walk with the report definitions, the feature `reports.pages` and the person's types. */
export function reportWalk(scope: Scope = SCOPE, more: Partial<PrintWalk> = {}): PrintWalk {
  const registry = createPrintRegistry();
  registerReportBlocks(registry);
  return {
    registry,
    features: ['reports.pages'],
    scope,
    recordTypes: REPORT_TYPES,
    timeZone: 'Europe/Amsterdam',
    ...more,
  };
}

let n = 0;
/** A block node with a fresh id. */
export function node(type: string, settings: unknown, more: Partial<BlockNode> = {}): BlockNode {
  n += 1;
  return { id: `n${n}`, type, v: 1, settings, ...more } as BlockNode;
}

const here = dirname(fileURLToPath(import.meta.url));

type Catalog = { [key: string]: string | Catalog };

/** The server's paper catalog (`packages/server/src/print/locales/en.json`). */
export const SERVER_CATALOG = JSON.parse(
  readFileSync(resolve(here, '../../../server/src/print/locales/en.json'), 'utf8'),
) as Catalog;

/** The paper text of `key` (`reports:grandTotal`) in the server's catalog; `undefined` when missing. */
export function serverText(key: string): string | undefined {
  const at = key.indexOf(':');
  let node: string | Catalog | undefined = SERVER_CATALOG;
  for (const part of [key.slice(0, at), ...key.slice(at + 1).split('.')]) {
    if (node === undefined || typeof node === 'string' || !Object.hasOwn(node, part)) {
      return undefined;
    }
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

/** The server's catalog flattened for the fake context, each key once. */
export function paperCatalog(): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (prefix: string, c: Catalog) => {
    for (const [k, v] of Object.entries(c)) {
      if (typeof v === 'string') out[prefix + k] = v;
      else walk(`${prefix}${k}.`, v);
    }
  };
  for (const [ns, c] of Object.entries(SERVER_CATALOG)) {
    if (typeof c !== 'string') walk(`${ns}:`, c);
  }
  return out;
}

/** A fake context with the deal type, the paper texts of the server, and `more` options. */
export function reportCtx(more: FakeOptions = {}) {
  return fakeCtx({
    scope: SCOPE,
    recordTypes: REPORT_TYPES,
    catalog: paperCatalog(),
    empty: '—',
    labels: { [`${COMPANY}:${ACME_ID}`]: 'Acme B.V.' },
    people: { u1: 'Ann Smith' },
    ...more,
  });
}
