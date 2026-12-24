// Repair of T15K-F4, two further losses of packages/server/src/shutdown.ts as it was on main 507155d4f.
// Run: node autobuild/reports/shutdown-repair.repro.mjs (`asis`: the file; `fixed`: T15K's candidate, two setImmediate rounds)
// backlog: N fresh connections with a request arrive while the loop is blocked; big: a finished, unflushed answer to a slow reader
import { fork } from 'node:child_process';
import { createServer, request } from 'node:http';
import { connect } from 'node:net';
const [, , mode, kind, what] = process.argv;
const settle = () => new Promise(r => setImmediate(() => setImmediate(r)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
if (mode === 'server') {
  const { shutdown } = await import('../../packages/server/src/shutdown.ts');
  const body = Buffer.alloc(20e6, 'x');
  const s = createServer((q, r) => { r.end(q.url === '/big' ? body : 'ok'); });
  const fixed = async server => { await settle(); await new Promise(d => { const i = setInterval(() => settle().then(() => server.closeIdleConnections()), 100); server.close(() => { clearInterval(i); d(); }); }); };
  s.listen(0, '127.0.0.1', () => process.send(s.address().port));
  process.on('message', () => { process.send('blocking'); if (what === 'backlog') { const t = Date.now(); while (Date.now() - t < 400); } (kind === 'fixed' ? fixed(s) : shutdown(s)).then(() => process.exit(0)); });
} else {
  const start = async (k, w) => { const c = fork(process.argv[1], ['server', k, w], { execArgv: ['--experimental-strip-types', '--no-warnings'] }); return [c, await new Promise(r => c.once('message', r))]; };
  await Promise.all(['asis', 'fixed'].map(async k => {
    { const [c, port] = await start(k, 'backlog'); const b = new Promise(r => c.once('message', r)); c.send('stop'); await b; await sleep(50);
      const out = await Promise.all(Array.from({ length: 20 }, () => new Promise(r => request({ host: '127.0.0.1', port, agent: false }, a => { a.resume(); a.on('end', () => r('ok')); }).on('error', e => r(e.code)).end())));
      console.log(k, 'backlog of 20 new connections:', out.filter(x => x !== 'ok').length, 'lost'); }
    { const [c, port] = await start(k, 'big'); let got = 0; const s = connect(port, '127.0.0.1'); s.write('GET /big HTTP/1.1\r\nhost: x\r\n\r\n'); await new Promise(r => s.once('readable', r)); await sleep(100); c.send('stop'); await sleep(500);
      s.on('data', d => got += d.length); s.on('error', () => {}); await new Promise(r => s.on('close', r)); console.log(k, 'answer of 20,000,000 bytes to a slow reader: got', got); }
  }));
}
