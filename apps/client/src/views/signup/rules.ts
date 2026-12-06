// What the signup form checks while the visitor types. The server repeats every check
// (`signupIssues` of the client API) and also refuses a subdomain that is taken; these only
// tell the visitor early.
const SUBDOMAIN = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const RESERVED = new Set(['admin', 'app', 'api', 'www', 'staging']);

export type SubdomainProblem = 'invalid' | 'reserved';

/** A subdomain from a company name: lower case letters and digits, words joined by `-`. */
export function suggestSubdomain(name: string): string {
  return name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

/** Why a subdomain cannot be used, or null when it looks usable. */
export function subdomainProblem(subdomain: string): SubdomainProblem | null {
  if (!SUBDOMAIN.test(subdomain)) return 'invalid';
  if (RESERVED.has(subdomain)) return 'reserved';
  return null;
}

/** The issues the API lists for a refused `signup.start`: `{ path, code }` each. */
export function issuesOf(error: unknown): { path: string; code: string }[] {
  const data = (error as { data?: { issues?: unknown } } | null)?.data;
  const issues = Array.isArray(data?.issues) ? data.issues : [];
  return issues.filter(
    (i): i is { path: string; code: string } =>
      typeof (i as { path?: unknown })?.path === 'string' &&
      typeof (i as { code?: unknown })?.code === 'string',
  );
}
