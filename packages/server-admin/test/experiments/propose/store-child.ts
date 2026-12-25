// A process that store.test.ts and tenant-store.test.ts kill: it begins or finishes one question of the
// platform's home, or of the home of `tenantId`, says so on its output and stays alive. Its argument is
// `{ do, subject, holder, now, held?, tenantId? }` as JSON.
import { getTenantDb } from '@erp/db';
import { platformHome } from '../../../src/experiments/propose/store.ts';
import { tenantHome } from '../../../src/experiments/propose/tenant-store.ts';
import { KIND, TENANT_KIND, useStoreKinds, written } from './store-kinds.ts';

const input = JSON.parse(process.argv[2] ?? '');
const now = new Date(input.now);
useStoreKinds();
const { tenantId } = input;
const home = tenantId ? tenantHome(getTenantDb(tenantId, 'admin')) : platformHome();
const kind = tenantId ? TENANT_KIND : KIND;
const done =
  input.do === 'begin'
    ? await home.begin({ kind, subject: input.subject }, input.holder, now)
    : await home.finish(input.held, written({ words: 'of the process' }), now);
console.log(typeof done === 'object' && done !== null ? 'saved' : `not saved: ${done}`);
setInterval(() => {}, 60_000);
