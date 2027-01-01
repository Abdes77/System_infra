// The control load of KWS7 (./kws7.mjs), a process of its own in the place of the website server:
// `node tools/kpi/sites/load-control.mjs`. It is asked at the same rate by the same visitors and
// sends the database as many statements over as many connections, but each is `select 1` and nothing
// is ours. When the client app is as slow beside it as beside the websites, the machine is too small
// and not our code too slow. What it is asked:
//
//   { listen: true }         its port
//   { perRequest: <n> }      so many statements for each request from now on, on average
//   { count: true }          the statements it sent so far
import { once } from 'node:events';
import { createServer } from 'node:http';
import postgres from 'postgres';
import { JSON_TYPES } from '../../../packages/db/src/json-types.ts';
import { answering } from './load-processes.mjs';

/** What the website server may open at most (apps/site/server/index.ts). */
const CONNECTIONS = 5;
/** About as long as a page. */
const BODY = Buffer.from('nothing of ours '.repeat(800));

const sql = postgres(process.env.TENANT_DATABASE_URL ?? '', {
  max: CONNECTIONS,
  onnotice: () => {},
  types: JSON_TYPES,
});

let perRequest = 0;
let owed = 0;
let sent = 0;
const server = createServer(async (_request, response) => {
  try {
    owed += perRequest;
    // Taken at once: other requests come while this one waits.
    const mine = Math.floor(owed);
    owed -= mine;
    sent += mine;
    for (let i = 0; i < mine; i += 1) await sql.unsafe('select 1');
    response.writeHead(200, { 'content-length': BODY.length }).end(BODY);
  } catch (error) {
    console.error(error.message);
    response.writeHead(500).end();
  }
});
server.keepAliveTimeout = 120_000;

answering(async ({ listen, perRequest: next }) => {
  if (listen) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return server.address().port;
  }
  if (next !== undefined) perRequest = next;
  return sent;
});
