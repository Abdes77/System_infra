// The instance option of docs/design/part-05.md 4.2 that changes code delivery: `emailOTP`'s
// `sendVerificationOTP` also delivers the `forget-password` code, but only when it is asked for at
// the password route `POST /email-otp/request-password-reset`. Asked for at today's code route
// `POST /email-otp/send-verification-otp`, such a code is still not sent (today's route behaves
// as before). The password route is dormant behind the router (`password` is not built), so the
// password case calls the library itself, as server code may.
import { describe, expect, it } from 'vitest';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import { authRouter, createAuth } from '../../src/auth/index.ts';
import { platformAppHost } from '../../src/domain.ts';
import { post, unique } from './support.ts';

describe('the client instance: which codes are delivered', () => {
  const sent: { email: string; code: string }[] = [];
  const auth = createAuth({ sendCode: async (m) => void sent.push(m) });
  const router = authRouter(auth);
  const host = platformAppHost('localhost');
  const sentTo = (email: string) => sent.filter((m) => m.email === email).map((m) => m.code);

  async function signedUp(email: string): Promise<void> {
    const send = { email, type: 'sign-in' };
    expect((await router.fetch(post(host, '/email-otp/send-verification-otp', send))).status).toBe(
      200,
    );
    const otp = sentTo(email).at(-1);
    const signIn = await router.fetch(post(host, '/sign-in/email-otp', { email, otp }));
    expect(signIn.status).toBe(200);
  }

  it('the code that sets a password is delivered at the password route', async () => {
    const email = `${unique('pw-code')}@example.test`;
    await signedUp(email);
    const before = sentTo(email).length;
    const res = await auth.handler(post(host, '/email-otp/request-password-reset', { email }));
    await afterAnswerDone();
    expect(res.status).toBe(200);
    const after = sentTo(email);
    expect(after).toHaveLength(before + 1);
    expect(after.at(-1)).toMatch(/^\d{6}$/);
  });

  it('asked for at the code route, a password code is not delivered, as before', async () => {
    const email = `${unique('pw-code-route')}@example.test`;
    await signedUp(email);
    const before = sentTo(email).length;
    const send = { email, type: 'forget-password' };
    const res = await router.fetch(post(host, '/email-otp/send-verification-otp', send));
    expect(res.status).toBe(200);
    expect(sentTo(email)).toHaveLength(before);
  });
});
