// The rule every staff procedure must meet, as a function the tests call on a contract: it names
// the feature `admin.core` and a permission of the seeded roles' vocabulary.
import { contractToJson } from '@erp/api-contract';
import type { AnyContractRouter } from '@orpc/contract';
import { ROLE_VOCABULARY } from './roles.ts';

/** One line for each procedure of `router` without a valid feature key or permission. */
export function permissionProblems(router: AnyContractRouter): string[] {
  const problems: string[] = [];
  for (const p of contractToJson(router).procedures) {
    const meta = (p.meta ?? {}) as { feature?: unknown; permission?: unknown };
    if (meta.feature !== 'admin.core') problems.push(`${p.path}: the feature is not admin.core`);
    if (typeof meta.permission !== 'string' || meta.permission === '') {
      problems.push(`${p.path}: names no permission`);
    } else if (!ROLE_VOCABULARY.has(meta.permission)) {
      problems.push(`${p.path}: permission ${meta.permission} is held by no seeded role`);
    }
  }
  return problems;
}
