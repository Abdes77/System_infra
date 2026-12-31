// The portal's server as the sign-in tests need it: the cookie nobody can see, and the answers of the
// routes, each of which a test may replace.
import {
  answer,
  BOOTSTRAP,
  configOf,
  isBootstrap,
  meOf,
  pathOf,
  refusal,
  stubFetch,
} from './support';

type Me = ReturnType<typeof meOf>;
type Reply = (body: Record<string, unknown>) => Response | Promise<Response>;

export const ANNA = meOf();
export const BO = {
  ...meOf({ id: 'user-bo', name: 'Bo Beta', email: 'bo@beta.test' }),
  record: { typeId: 'type-1', id: 'record-2', label: 'Beta Inc' },
};
const PEOPLE = [ANNA, BO];

/** What the route answers for a wrong code: plain, not in the form of a procedure's refusal. */
export const codeInvalid = (): Response =>
  Response.json(
    { code: 'CODE_INVALID', message: 'Server words nobody should read' },
    { status: 400 },
  );

export function portalServer() {
  const asked = new Map<string, string>();
  const server = {
    /** Whose session the browser's cookie holds. */
    cookie: null as Me | null,
    /** The least build it serves: a request that names an older one is refused before any route. */
    minBuild: '',
    bootstrap: (() => Response.json(BOOTSTRAP)) as Reply,
    me: (() => (server.cookie ? answer(server.cookie) : refusal(401, 'UNAUTHENTICATED'))) as Reply,
    start: (({ email }) => {
      const challengeId = `challenge-${asked.size + 1}`;
      asked.set(challengeId, String(email).trim().toLowerCase());
      return Response.json({ challengeId });
    }) as Reply,
    verify: (({ challengeId, code }) => {
      const email = asked.get(String(challengeId));
      const person = PEOPLE.find(({ portalUser }) => portalUser.email === email);
      if (!person || code !== '123456') return codeInvalid();
      server.cookie = person;
      return Response.json({ ok: true });
    }) as Reply,
    signout: (() => {
      server.cookie = null;
      return Response.json({ ok: true });
    }) as Reply,
    save: (({ json }) => answer({ name: (json as { name: string }).name })) as Reply,
    config: (() => (server.cookie ? answer(configOf()) : refusal(401, 'UNAUTHENTICATED'))) as Reply,
    /** Answers `portal.records.*` and `portal.files.*`, by the path without `rpc/portal/`. */
    data: {} as Record<string, Reply>,
    requests: [] as { path: string; body: Record<string, unknown> }[],
    /** How often a path was asked. */
    count: (path: string): number => server.requests.filter((r) => r.path === path).length,
    lastBody: (path: string) => server.requests.findLast((r) => r.path === path)?.body,
  };
  stubFetch(async (request) => {
    const path = pathOf(request);
    const text = await request.clone().text();
    const body = text ? JSON.parse(text) : {};
    server.requests.push({ path, body });
    const build = request.headers.get('x-build-id');
    if (build && build < server.minBuild)
      return refusal(409, 'REFRESH_REQUIRED', { minBuild: server.minBuild });
    if (isBootstrap(request)) return server.bootstrap(body);
    const reply =
      {
        'rpc/portal/me': server.me,
        'rpc/portal/config': server.config,
        'rpc/portal/profileSet': server.save,
        'portal/signin/start': server.start,
        'portal/signin/verify': server.verify,
        'portal/signout': server.signout,
      }[path] ?? server.data[path.replace('rpc/portal/', '')];
    if (!reply) throw new Error(`the test has no answer for ${path}`);
    return reply(body);
  });
  return server;
}

/** An answer that comes when the test says so. */
export function later(): { reply: Reply; give: (answer: Response) => void; fail: () => void } {
  let give: (answer: Response) => void = () => {};
  let fail: () => void = () => {};
  const promise = new Promise<Response>((resolve, reject) => {
    give = resolve;
    fail = () => reject(new TypeError('Failed to fetch'));
  });
  // A copy each time: the body of an answer is read once, and the page may ask twice.
  return { reply: async () => (await promise).clone(), give, fail };
}
