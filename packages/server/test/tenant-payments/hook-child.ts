// A client app of its own process that takes one event of Stripe (hook.test.ts), so that the test
// can kill it with SIGKILL. Started as `node --import tsx hook-child.ts '<json>'` with the
// environment of the tests and STRIPE_MOCK_URL set to the test's stand-in. `{ payload, headers,
// killed }`: the request, and where the process ends: `reading` (the test kills it while the stand-in
// holds its question), `handler` (it kills itself in the handler of the purpose, with the event,
// the state and the effect written and not committed) or `committed` (when the app has its answer
// and it has not left the process). It prints `receiving <pid>` first; a line `answered` means that
// nothing killed it.
import { PAYMENTS_HOOK_PATH } from '../../src/routes/payments-hook.ts';
import { testApp } from '../../src/testing.ts';
import { onEffect } from './payments-rig.ts';

const { payload, headers, killed } = JSON.parse(process.argv[2] ?? '{}') as {
  payload: string;
  headers: Record<string, string>;
  killed: 'reading' | 'handler' | 'committed';
};
/** Not left after the signal: the event loop does not turn again. */
const end = () => {
  process.kill(process.pid, 'SIGKILL');
  return new Promise<void>((resolve) => setTimeout(resolve, 1_000));
};
if (killed === 'handler') onEffect(end);
const app = testApp();
console.log(`receiving ${process.pid}`);
const answer = await app.fetch(
  new Request(`https://app.erp.test${PAYMENTS_HOOK_PATH}`, {
    method: 'POST',
    headers,
    body: payload,
  }),
);
if (killed === 'committed' && answer.status === 200) await end();
console.log(`answered ${answer.status}`);
process.exit(0);
