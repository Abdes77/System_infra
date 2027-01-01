// Which look at suspicious websites a process has set, for register.test.ts, which asks it in a child
// process without a company. A save for a tenant that cannot exist: the stand-in passes any document,
// so the save goes on and ends at the change; the real look has nobody to count for and says so.
import type { TenantDb } from '@erp/db';
import { LOOK_UNFINISHED, saveVersion } from '../../src/sites/index.ts';
import { docOf, person } from './store-support.ts';

const nobody = {
  tenantId: 'no-tenant',
  read: async () => new Set<string>(),
} as unknown as TenantDb;

export async function lookOf(): Promise<'real' | 'stand-in' | 'none'> {
  const input = { siteId: 'no-site', doc: docOf(1), origin: 'person' as const, basedOn: null };
  try {
    await saveVersion(nobody, person(), input, []);
  } catch (error) {
    const { issues } = error as { issues?: { code: string }[] };
    return issues?.[0]?.code === LOOK_UNFINISHED ? 'real' : 'stand-in';
  }
  return 'none';
}
