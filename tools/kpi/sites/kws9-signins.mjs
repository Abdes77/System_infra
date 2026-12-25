// KWS9 (./kws9.mjs), part (e): the people who sign in, at an even rate from the first second to the
// last, whatever else goes on. Started by ./kws9-load.ts with an IPC channel:
// `node tools/kpi/sites/kws9-signins.mjs <json>` with `{ minutes, port, host, inbox }`; says
// `{ ready: true }`, waits for `{ start }` and answers `{ result: { signIns, failed, latestMs } }`.
//
// A sign-in is a code asked for, read from the fake inbox and entered, through the real API, by a
// person of their own, from an address of their own. Only the two requests are timed.
import { readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { Agent } from 'node:http';
import { join } from 'node:path';
import { cookieOf, hostRequest, sleep } from '../../rehearse/lib.mjs';
import { homeOf, loadPlan, mailOf } from './kws9-load-plan.mjs';

const { minutes, port, host, inbox } = JSON.parse(process.argv[2] ?? '{}');
const plan = loadPlan(minutes);
/** Everybody comes with a connection of their own, as strangers do. */
const agent = new Agent({ keepAlive: false });
const codes = new Map();

/** The code sent to `email`. What was read is deleted: a folder of thousands is slow to list. */
async function codeOf(email) {
  for (let tries = 0; tries < 200; tries += 1) {
    for (const name of readdirSync(inbox)) {
      if (!name.endsWith('.json')) continue;
      const { to, subject } = JSON.parse(readFileSync(join(inbox, name), 'utf8'));
      codes.set(to.toLowerCase(), /\b(\d{6})\b/.exec(subject)?.[1]);
      unlinkSync(join(inbox, name));
    }
    const code = codes.get(email);
    codes.delete(email);
    if (code) return code;
    await sleep(50);
  }
  throw new Error('no code arrived');
}

async function signIn(n) {
  const email = mailOf(n);
  const post = async (path, body) => {
    const began = performance.now();
    const answer = await hostRequest(port, host, `/api/auth/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': homeOf(n) },
      body: JSON.stringify(body),
      agent,
    });
    const ms = performance.now() - began;
    if (answer.status !== 200) throw new Error(`${path} answered ${answer.status}`);
    return { answer, ms };
  };
  const asked = await post('email-otp/send-verification-otp', { email, type: 'sign-in' });
  const otp = await codeOf(email);
  const entered = await post('sign-in/email-otp', { email, otp });
  if (!cookieOf(entered.answer.headers['set-cookie'])) throw new Error('no session cookie');
  return { ask: asked.ms, enter: entered.ms };
}

async function run(start) {
  const signIns = [];
  const failed = {};
  let latestMs = 0;
  const all = [];
  for (let n = 0; n < plan.signIns; n += 1) {
    const at = n / plan.signInsPerSecond;
    const due = start + at * 1000;
    for (let left = due - Date.now(); left > 0; left = due - Date.now()) await sleep(left);
    latestMs = Math.max(latestMs, Date.now() - due);
    all.push(
      signIn(n).then(
        (times) => signIns.push({ at, ...times }),
        (error) => {
          failed[error.message] = (failed[error.message] ?? 0) + 1;
        },
      ),
    );
  }
  await Promise.all(all);
  return { signIns, failed, latestMs };
}

process.once('message', ({ start }) => {
  run(start).then(
    (result) => process.send({ result }, () => process.exit(0)),
    (error) => {
      console.error(`kws9-signins: ${error.stack}`);
      process.exit(1);
    },
  );
});
process.once('disconnect', () => process.exit(1));
process.send({ ready: true });
