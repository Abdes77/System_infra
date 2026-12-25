// Which sign-in methods the client's deployment offers now (J-3). `SIGNIN_METHODS` is a setting of the
// client project, not of this one, so the client is asked: the public `GET /api/signin/options` of
// the platform address (packages/server/src/routes/signin.ts) lists the first factors that are
// deployed, passkey included, and says as `authenticator` whether `totp` is. Any other answer
// throws: nobody may take silence for "no methods".
import { platformAppHost } from '@erp/server/domain';

/** Shorter than the time a tick has. */
export const CLIENT_WAIT_MS = 3_000;

const PATH = '/api/signin/options';

export interface AskClientOptions {
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  timeoutMs?: number;
}

/** The address of the client's platform host; plain HTTP, with the port, on a local run only. */
function optionsUrl(host: string): string {
  const local = host.endsWith('.localhost');
  const port = local ? (/:(\d+)\.?$/.exec((process.env.APP_DOMAIN ?? '').trim())?.[0] ?? '') : '';
  return `${local ? 'http' : 'https'}://${host}${port.replace(/\.$/, '')}${PATH}`;
}

const isText = (v: unknown): v is string => typeof v === 'string';

/** The methods the client's deployment offers, as `deployedMethods()` gives them there. */
export async function askClientMethods(options: AskClientOptions = {}): Promise<string[]> {
  const host = platformAppHost();
  if (host === '') throw new Error('sign-in methods: APP_DOMAIN is not set');
  const ask = options.fetch ?? ((url: string, init: RequestInit) => fetch(url, init));
  const response = await ask(optionsUrl(host), {
    headers: { accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(options.timeoutMs ?? CLIENT_WAIT_MS),
  });
  if (response.status !== 200) {
    throw new Error(`sign-in methods: the client answered ${response.status}`);
  }
  const body = (await response.json()) as Record<string, unknown> | null;
  const methods = body?.methods;
  // The platform address always accepts the emailed code; a workspace's host speaks for itself only.
  if (
    body?.platformDomain !== host ||
    body.workspace !== null ||
    typeof body.authenticator !== 'boolean' ||
    !Array.isArray(methods) ||
    !methods.every(isText) ||
    !methods.includes('email-code')
  ) {
    throw new Error('sign-in methods: the answer is not that of the platform address');
  }
  return [...methods.filter((m) => m !== 'email-code'), ...(body.authenticator ? ['totp'] : [])];
}
