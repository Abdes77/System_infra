// Run by attacks.test.ts in a child process started with NODE_USE_ENV_PROXY=1 and HTTPS_PROXY
// pointing at the port given as the first argument: a fake proxy listens there and counts the
// connections it gets. The gate calls a local test server; then a request through Node's global
// agent shows the proxy of the environment is live in this process. Prints one JSON line.
import https from 'node:https';
import net from 'node:net';
import { createTestEgress, startTestServer } from '../../src/testing.ts';

const proxyPort = Number(process.argv[2]);
let proxied = 0;
const proxy = net.createServer((socket) => {
  proxied++;
  socket.destroy();
});
await new Promise((resolve) => proxy.listen(proxyPort, '127.0.0.1', resolve));
const server = await startTestServer(() => ({ status: 200, body: 'reached' }));
const egress = createTestEgress({
  resolve: { 'api.example.com': ['127.0.0.1'] },
  allowAddresses: ['127.0.0.1'],
});
const res = await egress.request(
  { method: 'GET', url: `https://api.example.com:${server.port}/` },
  { hosts: ['api.example.com'], ports: [server.port] },
);
const gateProxied = proxied;
const gateConnections = server.connections;
const control = await new Promise((resolve) => {
  const req = https.request({ hostname: 'api.example.com', port: server.port, path: '/' });
  req.on('error', (e) => resolve(e.code ?? 'error'));
  req.on('response', (r) => resolve(`direct ${r.statusCode}`));
  req.end();
});
console.log(
  JSON.stringify({
    status: res.status,
    gateProxied,
    gateConnections,
    controlProxied: proxied - gateProxied,
    control,
  }),
);
await server.close();
proxy.close();
