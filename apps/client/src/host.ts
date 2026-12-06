// Which kind of address the app was opened on: a workspace (`acme.<domain>`) or the shared
// address (`app.<domain>`), where a user of several workspaces picks one.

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
