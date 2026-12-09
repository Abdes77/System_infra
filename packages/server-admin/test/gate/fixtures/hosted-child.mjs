// Child process of ../entry.test.ts: loads the hosted function of the admin project
// (apps/admin/api/index.ts) with the environment the test gives it, calls it the way the host
// does and prints what it answers. Run with `node --import tsx`.
import entry from '../../../../../apps/admin/api/index.ts';

const answers = [];
for (const path of ['/api/health', '/api/rpc/tenants/list', '/api/auth/get-session']) {
  const res = await entry.fetch(new Request(`https://admin.example.test${path}`));
  answers.push({ path, status: res.status, body: await res.text() });
}
console.log(`ANSWERS ${JSON.stringify(answers)}`);
process.exit(0);
