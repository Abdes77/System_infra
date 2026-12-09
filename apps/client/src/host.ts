// Which kind of address the app was opened on: a workspace (`acme.<TENANT_DOMAIN>`, for example
// `acme.ws.localhost`) or the shared address (`app.<APP_DOMAIN>`), where a user of several
// workspaces picks one. The two domains differ in production; a name directly under the tenant
// domain can never be `app` (reserved), so the first label alone tells them apart.

/** True on `app.<domain>`. */
export function isAppHost(hostname: string = window.location.hostname): boolean {
  return hostname.toLowerCase().split('.')[0] === 'app';
}

/**
 * The address that redeems a hand-off. The API names the workspace host with `https` and without
 * a port; the browser goes there with the scheme and the port it is using now (local stacks run
 * on `http` and a port, production on `https`).
 */
export function redeemUrl(handoffUrl: string, here: Location = window.location): string {
  const url = new URL(handoffUrl);
  url.protocol = here.protocol;
  if (!url.port && here.port) url.port = here.port;
  return url.toString();
}
