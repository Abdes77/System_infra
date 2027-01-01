// "A yes that holds" stands in SQL twice (TWS1S10): `YES_HOLDS` (packages/server/src/sites/holds.ts)
// for one given yes, and `YES_HOLDS_IN_MAX` (pages.ts), written another way for speed, for all of a
// version. Both are put here to the same rows, as those who use them do. Tenants of this file only.
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { YES_HOLDS } from '../../src/sites/holds.ts';
import { YES_HOLDS_IN_MAX } from '../../src/sites/pages.ts';
import { rowsOf } from './store-support.ts';
import {
  decisionStatement,
  OTHER_SHA,
  siteStatement,
  tenantSql,
  versionStatement,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
let t: TestTenant;
beforeAll(async () => {
  t = await createTestTenant();
});
afterAll(async () => {
  if (t) await purgeTenant(t.tenantId);
  await closeConnections();
  vi.resetModules();
});

type Decision = [decision: 'yes' | 'withdrawn' | 'feedback', ago: string, sha256?: string];

/**
 * How many yeses to a version with these decisions hold, and since when: by either text. The
 * migrator writes them in one transaction, so two with the same `ago` stand at the same moment.
 */
async function held(decisions: Decision[]) {
  const [siteId, versionId] = [newId(), newId()];
  await tenantSql(t, 'migrator', [
    siteStatement(t.tenantId, siteId),
    versionStatement(t.tenantId, siteId, versionId),
    ...decisions.map(([decision, ago, sha256]) =>
      decisionStatement(t.tenantId, siteId, versionId, newId(), decision, {
        ago,
        ...(sha256 ? { sha256 } : {}),
      }),
    ),
  ]);
  const by = async (condition: string) => {
    const [row] = await rowsOf<{ yeses: number; newest: string | null }>(
      t,
      `select count(*)::int as yeses, max(a.at)::text as newest
         from tenant.site_versions v
         join tenant.site_approvals a
           on a.tenant_id = v.tenant_id and a.site_id = v.site_id and a.version_id = v.id
        where v.tenant_id = $1::uuid and v.id = $2::uuid and ${condition}`,
      [t.tenantId, versionId],
    );
    return row;
  };
  const [one, inMax] = [await by(YES_HOLDS), await by(YES_HOLDS_IN_MAX)];
  expect(inMax).toEqual(one);
  return one?.yeses;
}

describe('a yes that holds, by the text for one yes and by the text for all of a version', () => {
  const CASES: [string, number, Decision[]][] = [
    ['never withdrawn', 1, [['yes', '1 hour']]],
    [
      'withdrawn before it',
      1,
      [
        ['withdrawn', '2 hours'],
        ['yes', '1 hour'],
      ],
    ],
    [
      'withdrawn at the same moment',
      0,
      [
        ['yes', '1 hour'],
        ['withdrawn', '1 hour'],
      ],
    ],
    [
      'withdrawn after it',
      0,
      [
        ['yes', '2 hours'],
        ['withdrawn', '1 hour'],
      ],
    ],
    [
      'given again after a withdrawal',
      1,
      [
        ['yes', '3 hours'],
        ['withdrawn', '2 hours'],
        ['yes', '1 hour'],
      ],
    ],
    [
      'given twice',
      2,
      [
        ['yes', '2 hours'],
        ['yes', '1 hour'],
      ],
    ],
    [
      'only spoken about since',
      1,
      [
        ['yes', '2 hours'],
        ['feedback', '1 hour'],
      ],
    ],
    ['to another content', 0, [['yes', '1 hour', OTHER_SHA]]],
    ['no yes at all', 0, [['withdrawn', '1 hour']]],
  ];
  it.each(CASES)('%s: %i', async (_name, yeses, decisions) => {
    expect(await held(decisions)).toBe(yeses);
  });
});
