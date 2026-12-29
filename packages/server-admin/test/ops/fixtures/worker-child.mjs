// Child process of ../missing.test.ts: the staff worker as it is (apps/admin/server/worker.ts), and
// beside its jobs one that says as which role it was given its tenant. Run with `node --import tsx`.
import { defineJob } from '@erp/jobs';

defineJob({
  name: 'staff.missing_probe',
  queue: 'staff',
  feature: 'admin.core',
  async handler(ctx) {
    const [row] = await ctx.db.read((tx) => tx.query('select current_user::text as role'));
    console.log(`PROBE ${row.role}`);
  },
});
await import('../../../../../apps/admin/server/worker.ts');
