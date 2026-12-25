// server child: answers, then blocks its loop; meanwhile a request arrives on a kept-alive socket; then shutdown runs.
import { fork } from 'node:child_process';
import { createServer, Agent, request } from 'node:http';
const mode = process.argv[2];
const settle = () => new Promise(r => setImmediate(() => setImmediate(r)));
if (mode === 'server') {
  const fixed = process.argv[3] === 'fixed';
  const { shutdown } = await import('/home/user/System_infra/packages/server/src/shutdown.ts');
  const s = createServer((q, r) => { r.end('ok'); });
  const shutdownFixed = async (server) => {       // same steps, idle closed only after a full poll
    server.on('request', (_q, res) => { if (!res.headersSent) res.setHeader('connection', 'close'); });
    await settle();
    await new Promise(done => {
      const idle = setInterval(() => settle().then(() => server.closeIdleConnections()), 100);
      server.close(() => { clearInterval(idle); done(); });
    });
  };
  s.listen(0, () => process.send({ port: s.address().port }));
  process.on('message', () => { process.send('blocking'); const t = Date.now(); while (Date.now() - t < 400); (fixed ? shutdownFixed(s) : shutdown(s)).then(() => process.exit(0)); });
} else {
  for (const kind of ['asis', 'fixed']) {
    let bad = 0, codes = new Set();
    for (let i = 0; i < 10; i++) {
      const c = fork(process.argv[1], ['server', kind], { execArgv: ['--experimental-strip-types', '--no-warnings'] });
      const port = (await new Promise(r => c.once('message', r))).port;
      const agent = new Agent({ keepAlive: true });
      const get = () => new Promise(r => request({ port, agent }, a => { a.resume(); a.on('end', () => r('ok')); }).on('error', e => r(e.code)).end());
      await get(); await new Promise(r => setTimeout(r, 20));
      const blocked = new Promise(r => c.once('message', r)); c.send('stop'); await blocked;
      await new Promise(r => setTimeout(r, 100));
      const x = await get(); if (x !== 'ok') { bad++; codes.add(x); }
      agent.destroy(); if (c.exitCode === null) await new Promise(r => c.once('exit', r));
    }
    console.log(kind, `${bad} of 10 requests failed`, [...codes].join());
  }
}
