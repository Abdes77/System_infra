// A local stand-in of the Vercel REST calls the switch-over's driver makes (tools/standby/hosting.mjs):
// an HTTP server on 127.0.0.1 that records every call (method, path, query, body, authorization) and
// answers like the API: project variables upserted, listed (`env`), removed and taken from an environment, the project's function region set, the newest
// production deployment listed, a redeploy created in the region the project names (or in the
// region `placeIn` gives, to exercise the command-line fallback), a deployment read as READY with its
// regions (it is the production deployment from then on), a cancel accepted. `fail` makes one call answer with a status and a body that echoes the request,
// so a test sees that the driver's message does not carry the token or a value. Nothing reaches
// Vercel; any token is accepted.
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface VercelCall {
  method: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
  authorization: string | undefined;
}

/** A variable of a project as the list gives it, its value included. */
export interface FakeVariable {
  id: string;
  key: string;
  value: string;
  target?: string | string[];
  customEnvironmentIds?: string[];
}

export interface FakeVercelOptions {
  /** The variables each project has before the first call; default none. */
  env?: (project: string) => FakeVariable[];
  /** What the list of variables says about further pages; default nothing. */
  pagination?: { next: number | null };
  /** The first call whose method and path match answers `status` with an echo of the request. */
  fail?: { method: string; path: RegExp; status: number };
  /** The regions a created deployment of `project` reports; default the project's set region. */
  placeIn?: (project: string) => string[] | undefined;
  /** The commit of each project's production deployment; default a fixed sha. */
  commit?: string | null;
  /** The regions each project's first production deployment reports; default `['fra1']`. */
  regions?: (project: string) => string[] | undefined;
}

export interface FakeVercel {
  url: string;
  calls: VercelCall[];
  /** The variables the project has now, but those the driver set. */
  variables(project: string): FakeVariable[];
  /** The regions the project's production deployment runs in. */
  production(project: string): string[] | undefined;
  stop(): Promise<void>;
}

export const FAKE_COMMIT = '0123456789abcdef0123456789abcdef01234567';

export async function startFakeVercel(options: FakeVercelOptions = {}): Promise<FakeVercel> {
  const calls: VercelCall[] = [];
  const regions = new Map<string, string[]>();
  const deployments = new Map<string, { project: string; regions: string[] | undefined }>();
  const production = new Map<string, string>();
  const variables = new Map<string, FakeVariable[]>();
  const variablesOf = (project: string): FakeVariable[] => {
    const known = variables.get(project) ?? options.env?.(project) ?? [];
    variables.set(project, known);
    return known;
  };
  let failed = false;
  let created = 0;

  const productionOf = (project: string): string => {
    const known = production.get(project);
    if (known) return known;
    const id = `dpl_prod_${project}`;
    production.set(project, id);
    const first = options.regions ? options.regions(project) : ['fra1'];
    deployments.set(id, { project, regions: first });
    return id;
  };

  const send = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks).toString('utf8');
    const u = new URL(req.url ?? '/', 'http://127.0.0.1');
    const call: VercelCall = {
      method: req.method ?? 'GET',
      path: u.pathname,
      query: Object.fromEntries(u.searchParams),
      body: raw === '' ? undefined : JSON.parse(raw),
      authorization: req.headers.authorization,
    };
    calls.push(call);
    const f = options.fail;
    if (f && !failed && f.method === call.method && f.path.test(call.path)) {
      failed = true;
      // Echo what was sent, as a careless API error would.
      return send(res, f.status, {
        error: { message: `refused ${req.headers.authorization} ${raw}` },
      });
    }
    let m = /^\/v10\/projects\/([^/]+)\/env$/.exec(call.path);
    if (m && call.method === 'POST') return send(res, 201, { created: { key: 'k' } });
    if (m && call.method === 'GET') {
      const envs = variablesOf(decodeURIComponent(m[1] ?? ''));
      return send(res, 200, { envs, pagination: options.pagination });
    }
    m = /^\/v9\/projects\/([^/]+)\/env\/([^/]+)$/.exec(call.path);
    if (m && (call.method === 'DELETE' || call.method === 'PATCH')) {
      const project = decodeURIComponent(m[1] ?? '');
      const id = decodeURIComponent(m[2] ?? '');
      const found = variablesOf(project).find((v) => v.id === id);
      if (!found) return send(res, 404, { error: { message: 'not found' } });
      if (call.method === 'PATCH') Object.assign(found, call.body);
      else {
        variables.set(
          project,
          variablesOf(project).filter((v) => v !== found),
        );
      }
      return send(res, 200, found);
    }
    m = /^\/v9\/projects\/([^/]+)$/.exec(call.path);
    if (m && call.method === 'PATCH') {
      const body = call.body as { resourceConfig?: { functionDefaultRegions?: string[] } };
      regions.set(
        decodeURIComponent(m[1] ?? ''),
        body.resourceConfig?.functionDefaultRegions ?? [],
      );
      return send(res, 200, { id: m[1] });
    }
    if (call.path === '/v7/deployments' && call.method === 'GET') {
      const project = call.query.projectId ?? '';
      const commit = options.commit === undefined ? FAKE_COMMIT : options.commit;
      return send(res, 200, {
        deployments: [
          {
            uid: productionOf(project),
            name: `erp-${project}`,
            projectId: project,
            target: 'production',
            readyState: 'READY',
            meta: commit ? { githubCommitSha: commit } : {},
          },
        ],
        pagination: { count: 1 },
      });
    }
    if (call.path === '/v13/deployments' && call.method === 'POST') {
      const body = call.body as { project: string };
      created += 1;
      const placed = options.placeIn?.(body.project) ?? regions.get(body.project) ?? ['fra1'];
      deployments.set(`dpl_new_${created}`, { project: body.project, regions: placed });
      return send(res, 200, {
        id: `dpl_new_${created}`,
        regions: placed,
        readyState: 'QUEUED',
      });
    }
    m = /^\/v13\/deployments\/([^/]+)$/.exec(call.path);
    if (m && call.method === 'GET') {
      const id = m[1] ?? '';
      const found = deployments.get(id);
      if (found) production.set(found.project, id);
      return send(res, 200, { id, readyState: 'READY', regions: found?.regions });
    }
    m = /^\/v12\/deployments\/([^/]+)\/cancel$/.exec(call.path);
    if (m && call.method === 'PATCH') return send(res, 200, { id: m[1], readyState: 'CANCELED' });
    return send(res, 404, { error: { message: 'not found' } });
  };

  const server = createServer((req, res) => {
    handle(req, res).catch(() => send(res, 500, { error: { message: 'stand-in failed' } }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    calls,
    variables: variablesOf,
    production: (project) => deployments.get(productionOf(project))?.regions,
    stop: () =>
      new Promise<void>((done) => {
        server.closeAllConnections();
        server.close(() => done());
      }),
  };
}
