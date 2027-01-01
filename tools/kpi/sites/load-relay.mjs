// The way of the website server to its database, for KWS5 (./kws5.mjs) and KWS7 (./kws7.mjs), a
// process of its own: `node tools/kpi/sites/load-relay.mjs <json>` with `{ to: { host, port } }`.
// What it is asked:
//
//   { open: <name> }     a new way; answers its port
//   { count: <name> }    the statements that went over it so far
//   { silence: <name> }  from now on nothing goes over it, in neither direction, and no connection
//                        ends: a database that does not answer. New connections are taken and left
//
// So a database is gone for one app alone, and nobody else on this PostgreSQL server notices.
import { once } from 'node:events';
import { connect, createServer } from 'node:net';
import { pathToFileURL } from 'node:url';
import { answering } from './load-processes.mjs';

/** The first letters of the two messages that run a statement: `Query` and `Execute`. */
const RUNS = new Set([0x51, 0x45]);

/**
 * Counts the statements in what a client sends to PostgreSQL, however it is cut into pieces. Each
 * message is a letter, its length (four bytes, which count themselves) and so much more; the very
 * first one of a connection has no letter.
 */
export function statementCounter() {
  let count = 0;
  let head = Buffer.alloc(0);
  let skip = 0;
  let first = true;
  return {
    add(chunk) {
      let at = 0;
      while (at < chunk.length) {
        if (skip > 0) {
          const step = Math.min(skip, chunk.length - at);
          skip -= step;
          at += step;
          continue;
        }
        const size = first ? 4 : 5;
        const part = chunk.subarray(at, at + size - head.length);
        head = Buffer.concat([head, part]);
        at += part.length;
        if (head.length < size) return;
        if (!first && RUNS.has(head[0])) count += 1;
        skip = head.readUInt32BE(size - 4) - 4;
        head = Buffer.alloc(0);
        first = false;
      }
    },
    count: () => count,
  };
}

async function openWay(to) {
  const way = { counters: [], silent: false, sockets: new Set(), port: 0 };
  const server = createServer((near) => {
    way.sockets.add(near);
    near.on('error', () => {});
    near.once('close', () => way.sockets.delete(near));
    near.setNoDelay(true);
    if (way.silent) {
      near.pause();
      return;
    }
    const far = connect(to);
    far.setNoDelay(true);
    far.on('error', () => near.destroy());
    far.once('close', () => near.destroy());
    near.once('close', () => far.destroy());
    const counter = statementCounter();
    way.counters.push(counter);
    near.on('data', (chunk) => {
      if (way.silent) return;
      counter.add(chunk);
      far.write(chunk);
    });
    far.on('data', (chunk) => {
      if (!way.silent) near.write(chunk);
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  way.port = server.address().port;
  return way;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { to } = JSON.parse(process.argv[2] ?? '{}');
  const ways = new Map();
  answering(async ({ open, count, silence }) => {
    if (open !== undefined) {
      const way = await openWay(to);
      ways.set(open, way);
      return way.port;
    }
    const way = ways.get(count ?? silence);
    if (silence !== undefined) way.silent = true;
    return way.counters.reduce((sum, counter) => sum + counter.count(), 0);
  });
}
