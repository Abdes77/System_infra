// Child process of ../entry.test.ts: loads the hosted function of the admin project
// (apps/admin/server/hosted.ts) with the environment the test gives it, calls it the way the host
// does (its default export is a Node `(req, res)` listener) and prints what it answers. Run with
// `node --import tsx`.
import { createServer } from 'node:http';
import listener from '../../../../../apps/admin/server/hosted.ts';

const server = createServer(listener);
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const answers = [];
for (const path of ['/api/health', '/api/rpc/tenants/list', '/api/auth/get-session']) {
  // A procedure answers `POST` only.
  const call = path.startsWith('/api/rpc/') ? { method: 'POST', body: '{}' } : {};
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    ...call,
    headers: { host: 'admin.example.test', 'content-type': 'application/json' },
  });
  answers.push({ path, status: res.status, body: await res.text() });
}
server.close();
console.log(`ANSWERS ${JSON.stringify(answers)}`);
process.exit(0);
