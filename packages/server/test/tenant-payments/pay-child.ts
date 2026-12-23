// A client app of its own process that opens one pay address (open.test.ts), so that the test can
// kill it with SIGKILL. Started as `node --import tsx pay-child.ts '<json>'` with the environment
// of the tests and STRIPE_MOCK_URL set to the test's stand-in. `{ url, killed }`: the address, and
// where the process ends: `provider` (the test kills it while the stand-in holds the request) or
// `committed` (it kills itself when the page is stored and the answer has not left it). It prints
// `opening <pid>` first; a line `answered` means that nothing killed it.
import { setPaymentSeamsForTests } from '../../src/tenant-payments/seams.ts';
import { testApp } from '../../src/testing.ts';
import { testSeams } from './support.ts';

const { url, killed } = JSON.parse(process.argv[2] ?? '{}') as {
  url: string;
  killed: 'provider' | 'committed';
};
setPaymentSeamsForTests(testSeams);
const app = testApp();
console.log(`opening ${process.pid}`);
const answer = await app.fetch(new Request(url));
if (killed === 'committed' && answer.status === 303) process.kill(process.pid, 'SIGKILL');
// Not reached after the signal: the event loop does not turn again.
await new Promise((resolve) => setTimeout(resolve, 1_000));
console.log(`answered ${answer.status}`);
process.exit(0);
