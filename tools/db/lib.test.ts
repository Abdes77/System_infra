// The psql helpers that do not hold this process up. `drop database` waits for every backend of the
// server to answer, one that is still signing its client in included; when that client is another
// connection of this process, only a drop that lets the process go on can end before the server's
// `authentication_timeout` (60 s). A scratch database of this file; the shared ones are not touched.
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { connect, type Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { dropDatabase, literal, psql, psqlAsync, psqlCommandName, superuser } from './lib.mjs';

const made: string[] = [];
let client: Socket | null = null;

afterEach(async () => {
  client?.destroy();
  client = null;
  for (const name of made.splice(0)) await dropDatabase(name);
});

const exists = (name: string) =>
  psql(`select count(*) from pg_database where datname = ${literal(name)}`) === '1';

/** A connection as far as the server's question for the password, which it leaves open. */
async function halfSignedIn(): Promise<Socket> {
  const socket = connect(5432, 'localhost');
  await once(socket, 'connect');
  const names = Buffer.from(`user\0${superuser.name}\0database\0postgres\0\0`);
  const head = Buffer.alloc(8);
  head.writeInt32BE(names.length + 8, 0);
  head.writeInt32BE(3 << 16, 4); // protocol 3.0
  socket.write(Buffer.concat([head, names]));
  const [question] = (await once(socket, 'data')) as [Buffer];
  expect(question.toString('latin1', 0, 1)).toBe('R'); // an authentication request
  expect(question.readInt32BE(5)).not.toBe(0); // and not "signed in"
  return socket;
}

describe('dropDatabase', () => {
  it('ends while a connection of this process is still signing in', async () => {
    const name = `erp_dblib_${randomBytes(4).toString('hex')}`;
    psql(`create database "${name}"`);
    made.push(name);
    client = await halfSignedIn();
    let ended = false;
    const drop = dropDatabase(name).finally(() => {
      ended = true;
    });
    // The server holds the drop back for that connection...
    const waits = `select count(*) from pg_stat_activity
      where wait_event = 'ProcSignalBarrier' and query like ${literal(`%${name}%`)}
        and pid <> pg_backend_pid()`;
    while ((await psqlAsync(waits)) !== '1') expect(ended).toBe(false);
    expect(ended).toBe(false);
    // ...which this process can still serve (here: end it).
    client.destroy();
    await drop;
    expect(exists(name)).toBe(false);
  }, 30_000);

  it('drops a database that has a client', async () => {
    const name = `erp_dblib_${randomBytes(4).toString('hex')}`;
    psql(`create database "${name}"`);
    made.push(name);
    const inside = psqlAsync('select pg_sleep(60)', { db: name }).catch((e: Error) => e.message);
    const clients = `select count(*) from pg_stat_activity where datname = ${literal(name)}`;
    while ((await psqlAsync(clients)) !== '1');
    await dropDatabase(name);
    expect(exists(name)).toBe(false);
    expect(await inside).toContain('terminating connection');
  }, 30_000);

  it('passes over a name that does not exist, and quotes the name', async () => {
    await expect(dropDatabase('erp_dblib_"none"; select 1')).resolves.toBeUndefined();
  });
});

describe('the command psql', () => {
  it('is psql itself where it is there, else what the path has, also for a named cluster', () => {
    const itself = '/usr/lib/postgresql/16/bin/psql';
    const seen: string[] = [];
    const there = (path: string) => seen.push(path) > 0;
    expect(psqlCommandName({}, there)).toBe(itself);
    expect(seen).toEqual([itself]);
    expect(psqlCommandName({ PGCLUSTER: '15/main' }, there)).toBe('psql');
    expect(psqlCommandName({}, () => false)).toBe('psql');
  });

  it('reaches the server of the run', () => {
    expect(psql('select current_user, inet_server_addr() is null')).toMatch(/^postgres\|[tf]$/);
  });
});

describe('psqlAsync', () => {
  it('answers as psql does, and one call after the other in one session', async () => {
    const queries = ["set application_name = 'erp lib'", 'show application_name', "select 'é', 2"];
    expect(await psqlAsync(queries)).toBe(psql(queries));
    expect(await psqlAsync(queries)).toBe('erp lib\né|2');
  });

  it('fails with the words of psql', async () => {
    await expect(psqlAsync('select 1/0')).rejects.toThrow(
      /^psql failed: ERROR: {2}division by zero/,
    );
    await expect(psqlAsync('select 1', { db: 'erp_no_such_db' })).rejects.toThrow('erp_no_such_db');
  });
});
