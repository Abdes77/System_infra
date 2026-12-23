// What installing a chart into a pack's accounts would do (docs/design/part-18.md L1, L3): which
// accounts to add, which numbers exist and which roles to map. No database, nothing changed.

export interface ChartPlanIssue {
  path: string;
  code: 'duplicate_number' | 'unknown_account';
}

export function chartPlan<A extends { number: string }>(
  chart: { accounts: readonly A[]; roles: Readonly<Record<string, string>> }, // role key -> account number
  existingNumbers: ReadonlySet<string>, // live accounts of this pack
  existingRoles: Readonly<Record<string, string>>, // role key -> account id, mapped already
): {
  add: A[];
  skipped: string[];
  roles: Record<string, string>;
  issues: ChartPlanIssue[];
} {
  const add: A[] = [];
  const skipped: string[] = [];
  const issues: ChartPlanIssue[] = [];
  const seen = new Set<string>();
  chart.accounts.forEach((account, i) => {
    if (seen.has(account.number)) {
      issues.push({ path: `accounts.${i}.number`, code: 'duplicate_number' });
      return;
    }
    seen.add(account.number);
    if (existingNumbers.has(account.number)) skipped.push(account.number);
    else add.push(account);
  });

  const roles: [string, string][] = [];
  for (const [role, number] of Object.entries(chart.roles)) {
    if (Object.hasOwn(existingRoles, role)) continue;
    if (existingNumbers.has(number) || seen.has(number)) roles.push([role, number]);
    else issues.push({ path: `roles.${role}`, code: 'unknown_account' });
  }
  return { add, skipped, roles: Object.fromEntries(roles), issues };
}
