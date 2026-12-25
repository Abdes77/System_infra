// A client app of its own process, with the seams as shipped (stranger.test.ts). Started as
// `node --import tsx stranger-child.ts '<json>'` with the environment of the tests: `{ url,
// address, times }`. It opens `url` for that sender `times` over and prints `statuses <json>`.
import { testApp } from '../../src/testing.ts';

const { url, address, times } = JSON.parse(process.argv[2] ?? '{}') as {
  url: string;
  address: string;
  times: number;
};
const app = testApp({ openRouteLimits: [] });
const statuses: number[] = [];
for (let i = 0; i < times; i += 1) {
  const headers = { 'x-forwarded-for': address };
  statuses.push((await app.fetch(new Request(url, { headers }))).status);
}
console.log(`statuses ${JSON.stringify(statuses)}`);
process.exit(0);
