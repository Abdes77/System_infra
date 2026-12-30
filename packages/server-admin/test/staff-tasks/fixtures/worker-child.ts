// Child process of ../request.test.ts: the staff worker as it is (apps/admin/server/worker.ts), which
// also knows the test kinds. Run with `node --import tsx`.
import { registerTestKinds } from './kinds.ts';

registerTestKinds();
await import('../../../../../apps/admin/server/worker.ts');
