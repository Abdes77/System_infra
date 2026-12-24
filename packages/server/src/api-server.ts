import type { ServerOptions } from 'node:http';

/**
 * What every API server of the product is started with (the three `apps/<app>/server/index.ts`, as
 * `serve({ ..., serverOptions: API_SERVER_OPTIONS })`).
 *
 * A proxy in front of a server keeps connections open and sends the next request on one of them.
 * When the server closes an idle connection first, a request already on its way is lost and its
 * caller gets a 502; Node's default closes after 5 seconds, sooner than hosted proxies do. So the
 * server keeps an idle connection longer than the proxy: the proxy closes it, and nothing is lost.
 * `headersTimeout` is longer still: it also ends a connection a proxy opened ahead of its first
 * request, and must not do so while the proxy may still use it.
 *
 * A stopping server does not wait for this: `shutdown` closes the idle connections. A hosted
 * function (`server/hosted.ts`) has no server of ours; its host keeps the connections.
 */
export const API_SERVER_OPTIONS = {
  keepAliveTimeout: 120_000,
  headersTimeout: 125_000,
} as const satisfies ServerOptions;
