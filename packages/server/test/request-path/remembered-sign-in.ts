// A sign-in instance for a test that sends hundreds of requests of one session while nothing about
// that session changes. The request path asks the sign-in library twice per request (whose session
// is this cookie, is that user a member), which costs nine statements on the platform database and
// most of the request's processor time; the library's answer to one question (same endpoint, same
// headers, same query) is asked for once here and then remembered. Everything the request path does
// with the answers still runs for every request.
import { type ClientAuth, createAuth } from '../../src/auth/index.ts';
import { instanceOf } from '../../src/auth/instance.ts';

export interface RememberedSignIn {
  /** For `testApp({ auth })`. An instance of its own: the shared one stays as it is. */
  auth: ClientAuth;
  /** The next request asks the library again: call it when something may have changed a session. */
  forget(): void;
}

type Ask = (input: { headers: Headers; query?: unknown }) => unknown;

export function rememberedSignIn(): RememberedSignIn {
  const auth = createAuth({});
  const answers = new Map<string, unknown>();
  const remember = (api: Record<string, unknown>, name: string): void => {
    const ask = api[name] as Ask | undefined;
    if (!ask) throw new Error(`the sign-in instance has no ${name} endpoint`);
    api[name] = Object.assign((input: Parameters<Ask>[0]) => {
      const question = JSON.stringify([name, [...input.headers], input.query]);
      // The promise itself is kept, so requests that arrive together ask once.
      if (!answers.has(question)) answers.set(question, ask(input));
      return answers.get(question);
    }, ask);
  };
  // The two places the request path asks at: `getSession` of the auth module (on the library's
  // own instance) and `memberOf` of middleware/session.ts.
  remember(instanceOf(auth).api as Record<string, unknown>, 'getSession');
  remember(auth.api as Record<string, unknown>, 'listMembers');
  return { auth, forget: () => answers.clear() };
}
