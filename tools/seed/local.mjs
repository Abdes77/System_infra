// Which database addresses are on this machine: the parts of the seed that make demo data write
// nowhere else (`localUrlsProblem` of index.mjs, `seedInboxDemo` of inbox-demo.mjs).
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** Whether the database URL points at this machine; throws when it is no URL. */
export function isOnThisMachine(databaseUrl) {
  const url = new URL(databaseUrl);
  // The driver connects to a `host` of the query instead of the URL's own.
  const hosts = [url.hostname, ...url.searchParams.getAll('host')];
  return hosts.every((h) => LOCAL_HOSTS.has(h));
}
