// The domain the workspaces live under, from `APP_DOMAIN`: lower case, without a port. A local
// stack sets `localhost:3000`, while request hostnames never carry a port, so every comparison
// with a hostname (`app.<domain>`, secure cookies on `localhost`) uses the domain without it.

/** `APP_DOMAIN` trimmed, in lower case and without a port; `fallback` when it is unset or blank. */
export function appDomain(fallback = ''): string {
  const domain = (process.env.APP_DOMAIN ?? '').trim().toLowerCase().replace(/:\d+$/, '');
  return domain === '' ? fallback : domain;
}
