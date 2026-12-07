// Calls of the client API as the attacks need them: any host, any cookie, extra headers and a
// query string, which the `TestClient` of @erp/server/testing does not offer.
import type { TestApp } from '../../src/testing.ts';

export interface Answer {
  status: number;
  /** The procedure's output, or the error body when the status is not 2xx. */
  data: unknown;
}
export interface CallOptions {
  host: string;
  cookie?: string | null;
  headers?: Record<string, string>;
  /** Appended to the URL, without the `?`. */
  query?: string;
}

/** Calls a procedure by its dotted name. */
export async function callAs(
  app: TestApp,
  opts: CallOptions,
  procedure: string,
  input?: unknown,
): Promise<Answer> {
  const path = procedure.split('.').join('/');
  const url = `https://${opts.host}/api/rpc/${path}${opts.query ? `?${opts.query}` : ''}`;
  const res = await app.fetch(
    new Request(url, {
      method: 'POST',
      headers: {
        origin: `https://${opts.host}`,
        'content-type': 'application/json',
        ...(opts.cookie ? { cookie: opts.cookie } : {}),
        ...opts.headers,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return { status: res.status, data: body.json ?? body };
}

/** Statuses of a refusal: validation, sign-in, permission, not found, conflict. */
export const REFUSED = [400, 401, 403, 404, 409, 422];

/** Ids sent in an input, for `leaksOf`: every string in it. */
export function sentIds(input: unknown): string[] {
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        out.push(k);
        walk(x);
      }
    }
  };
  walk(input);
  return out;
}
