// A process that store.test.ts kills: it begins or finishes one question of the platform's home, says
// so on its output and stays alive. Its argument is `{ do, subject, holder, now, held? }` as JSON.
import { platformHome } from '../../../src/experiments/propose/store.ts';
import { KIND, useStoreKinds, written } from './store-kinds.ts';

const input = JSON.parse(process.argv[2] ?? '');
const now = new Date(input.now);
useStoreKinds();
const home = platformHome();
const done =
  input.do === 'begin'
    ? await home.begin({ kind: KIND, subject: input.subject }, input.holder, now)
    : await home.finish(input.held, written({ words: 'of the process' }), now);
console.log(typeof done === 'object' && done !== null ? 'saved' : `not saved: ${done}`);
setInterval(() => {}, 60_000);
