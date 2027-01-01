// The person whose requests KWS7 (./kws7.mjs) times: the administrator of the demo workspace `acme`
// (tools/seed/index.mjs), signed in by a code from the fake inbox as a browser would be.
import { codeFor, cookieOf, hostRequest, inboxFor } from '../../rehearse/lib.mjs';

export const HOST = 'acme.localhost';
export const ADMIN = 'admin@acme.test';

/**
 * Signs in at the client API on `port` and gives `send({ path, body })`, which resolves to
 * `{ status, text }`: a call of the API with `body`, without one a `GET`.
 */
export async function signIn({ port, inbox, agent }) {
  const host = `${HOST}:${port}`;
  const send = ({ path, body }, cookie = '') =>
    hostRequest(port, host, path, {
      agent,
      headers: { ...(cookie && { cookie }), ...(body && { 'content-type': 'application/json' }) },
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
    });
  const good = async (request) => {
    const answer = await send(request);
    if (answer.status !== 200) throw new Error(`${request.path} answered ${answer.status}`);
    return answer;
  };
  const before = inboxFor(inbox, ADMIN).length;
  const asked = { email: ADMIN, type: 'sign-in' };
  await good({ path: '/api/auth/email-otp/send-verification-otp', body: asked });
  const otp = await codeFor(inbox, ADMIN, before);
  const { headers } = await good({
    path: '/api/auth/sign-in/email-otp',
    body: { email: ADMIN, otp },
  });
  const cookie = cookieOf(headers['set-cookie']);
  if (!cookie) throw new Error('the sign-in gave no session');
  return (request) => send(request, cookie);
}

/** The request of a procedure of the client API, as the browser sends it. */
export const callOf = (procedure, input) => ({
  path: `/api/rpc/${procedure.replaceAll('.', '/')}`,
  body: { json: input },
});
