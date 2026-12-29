// The fence of tools/standby/fence.mjs without a database (docs/design/part-31.md 2.7, 2.9): its
// statements live in one file that both callers can import (no import cycle), what they do on a
// recorded connection, and what the disaster fence says of each kind of error: `unreachable` only
// when no server answered, else `failed`. The connections are stand-ins, or addresses on this
// machine that refuse, stay silent or answer an error; no cluster is started.
import { once } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import {
  endApplicationBackends,
  FENCE_ALLOWED,
  fenceDatabase,
  noServerAnswered,
  openApplicationRoles,
  SWITCH_APPLICATION_ROLES,
} from '../fence.mjs';
import { runSwitch } from '../switch.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const here = dirname(fileURLToPath(import.meta.url));
const standby = resolve(here, '..');

describe('one fence', () => {
  const files = readdirSync(standby).filter((f) => f.endsWith('.mjs'));
  const text = (file: string) => readFileSync(join(standby, file), 'utf8');

  it('has its statements in fence.mjs alone', () => {
    const holding = files.filter((f) => /revoke connect on database/i.test(text(f)));
    expect(holding).toEqual(['fence.mjs']);
    expect(files.filter((f) => text(f).includes('pg_terminate_backend(pid)'))).toEqual([
      'fence.mjs',
    ]);
  });

  it('leaves no import cycle among the standby tools', () => {
    const imports = new Map(
      files.map((f) => [
        f,
        [...text(f).matchAll(/^(?:import|\} from|export .* from)[^'\n]*'\.\/([\w-]+\.mjs)'/gm)].map(
          (m) => m[1] as string,
        ),
      ]),
    );
    expect(imports.get('switch.mjs')).toContain('fence.mjs');
    expect(imports.get('setup.mjs')).toContain('fence.mjs');
    const cycles: string[] = [];
    const visit = (file: string, path: string[]) => {
      if (path.includes(file)) {
        cycles.push([...path.slice(path.indexOf(file)), file].join(' > '));
        return;
      }
      for (const next of imports.get(file) ?? []) visit(next, [...path, file]);
    };
    for (const file of files) visit(file, []);
    expect(cycles).toEqual([]);
  });
});

/** A tagged-template connection that records its statements; `answer` gives each one's rows. */
function recorded(answer: (text: string) => unknown[]) {
  const statements: string[] = [];
  const given: unknown[] = [];
  const run = async (text: string) => {
    statements.push(text);
    return answer(text);
  };
  const sql = Object.assign(
    (parts: TemplateStringsArray, ...values: unknown[]) => {
      given.push(...values);
      return run(parts.join('?'));
    },
    { unsafe: run },
  );
  return { statements, given, sql };
}

describe('fenceDatabase and endApplicationBackends', () => {
  const answers = (open: string[]) => (text: string) => {
    if (text.includes('as db')) return [{ db: 'a "b"' }];
    if (text.includes('aclexplode')) return [{ role: 'erp_client' }, { role: 'erp_backup' }];
    if (text.includes('has_database_privilege')) return open.map((rolname) => ({ rolname }));
    if (text.includes('pg_roles where rolname')) return FENCE_ALLOWED.map((r) => ({ rolname: r }));
    return [];
  };

  it('revokes from public and every other holder, then grants to the three', async () => {
    const { sql, statements } = recorded(answers([]));
    await fenceDatabase(sql as never, 'x');
    expect(statements.filter((s) => /^(revoke|grant)/.test(s))).toEqual([
      'revoke connect on database "a ""b""" from public',
      'revoke connect on database "a ""b""" from "erp_client"',
      'grant connect on database "a ""b""" to "erp_migrator", "erp_replicator", "erp_backup"',
    ]);
    expect(SWITCH_APPLICATION_ROLES).toEqual([
      'erp_client',
      'erp_admin',
      'erp_dispatch',
      'erp_ops',
    ]);
  });

  it('refuses while an application role keeps a way in', async () => {
    const { sql } = recorded(answers(['erp_admin']));
    await expect(fenceDatabase(sql as never, 'the standby of "main"')).rejects.toThrow(
      'the fence of the standby of "main" leaves erp_admin able to connect',
    );
  });

  it('judges sessions and roles by the allowed list, not by the application roles alone', async () => {
    const ended = recorded(() => []);
    await endApplicationBackends(ended.sql as never, 'x', 1_000);
    expect(ended.given).toContainEqual([...FENCE_ALLOWED]);
    // The session of a dropped role has no role row; `fence.slow.test.ts` ends a real one.
    expect(ended.statements[0]).toMatch(
      /left join pg_catalog\.pg_roles r [\s\S]*r\.rolname is null/,
    );
    const open = recorded(() => []);
    await openApplicationRoles(open.sql as never);
    expect(open.given).toContainEqual([...FENCE_ALLOWED]);
  });

  it('ends what is there, and asks once when nothing is', async () => {
    const none = recorded(() => []);
    expect(await endApplicationBackends(none.sql as never, 'x', 1_000)).toBe(0);
    expect(none.statements).toHaveLength(1);
    let left = 2;
    const some = recorded(() => Array.from({ length: left-- }, (_, i) => ({ pid: 7 + i })));
    expect(await endApplicationBackends(some.sql as never, 'x', 5_000)).toBe(2);
    const stuck = recorded(() => [{ pid: 7 }]);
    await expect(endApplicationBackends(stuck.sql as never, 'x', 1)).rejects.toMatchObject({
      code: 'FENCE',
    });
  });
});

const error = (code: string, extra: object = {}) =>
  Object.assign(new Error(code), { code, ...extra });

describe('what the disaster fence says of an error', () => {
  const folders: string[] = [];
  const servers: Server[] = [];
  const sockets: Socket[] = [];
  afterAll(() => {
    for (const s of sockets) s.destroy();
    for (const s of servers) s.close();
    for (const dir of folders) rmSync(dir, { recursive: true, force: true });
  });

  const url = (role: string, port: number, db: string, host = '127.0.0.1') =>
    `postgres://${role}:pw-local@${host}:${port}/${db}?connect_timeout=1`;

  /** Stage `fence` alone, over `primary`; its recorded result and the printed lines. */
  async function fenceOf(
    primary: string,
    options: { connect?: (u: string) => unknown; fenceMs?: number } = {},
  ) {
    const cwd = mkdtempSync(join(tmpdir(), 'standby-fence-'));
    folders.push(cwd);
    const lines: string[] = [];
    const code = await runSwitch({
      argv: ['--disaster', '--confirm', 'main'],
      env: {
        MIGRATOR_PLATFORM_DATABASE_URL: primary,
        MIGRATOR_TENANT_DATABASE_URL: primary,
        STANDBY_URLS: `main=${url('erp_migrator', 2, 'st')}`,
        STANDBY_REPLICATOR_URLS: `main=${url('erp_replicator', 2, 'st')}`,
      },
      cwd,
      stageFns: { preflight: async () => ({ dataUpTo: null }) },
      stopAfter: 'fence',
      ...(options.connect ? { connect: options.connect } : {}),
      waits: { fenceMs: options.fenceMs ?? 10_000, terminateMs: 50 },
      log: (l: string) => lines.push(l),
    });
    expect(code, lines.join('\n')).toBe(0);
    const state = JSON.parse(readFileSync(join(cwd, 'standby-switch.json'), 'utf8'));
    const result = state.stages.at(-1).result.main as { result: string; reason?: string };
    return { ...result, text: lines.join('\n') };
  }

  async function server(onSocket: (s: Socket) => void): Promise<number> {
    const s = createServer((socket) => {
      sockets.push(socket);
      socket.on('error', () => {});
      onSocket(socket);
    });
    servers.push(s);
    s.listen(0, '127.0.0.1');
    await once(s, 'listening');
    return (s.address() as { port: number }).port;
  }

  /** A connection that answers `select 1` and then does `begin`. */
  const answering = (begin: () => Promise<unknown>) => () =>
    Object.assign(async () => [{ one: 1 }], { begin, end: async () => {} });

  it('unreachable: refused, an unknown name, silence until the connect timeout or the deadline', async () => {
    expect(await fenceOf(url('m', 1, 'x'))).toMatchObject({
      result: 'unreachable',
      reason: expect.stringMatching(/ECONNREFUSED/),
    });
    const unknown = () => {
      const fail = async () => {
        throw error('ENOTFOUND', { syscall: 'getaddrinfo' });
      };
      return Object.assign(fail, { begin: fail, end: async () => {} });
    };
    expect((await fenceOf(url('m', 1, 'x'), { connect: unknown })).result).toBe('unreachable');
    const silent = await server(() => {});
    const timeout = await fenceOf(url('m', silent, 'x'));
    expect(timeout).toMatchObject({
      result: 'unreachable',
      reason: expect.stringMatching(/CONNECT_TIMEOUT/),
    });
    expect(timeout.text).not.toMatch(/may still take writes/);
    const deadline = await fenceOf(url('m', silent, 'x'), { fenceMs: 50 });
    expect(deadline).toMatchObject({
      result: 'unreachable',
      reason: expect.stringMatching(/did not finish within/),
    });
  });

  it('failed: a server that answers an error, or fails once it had answered', async () => {
    const message = Buffer.from('SFATAL\0VFATAL\0C57P03\0Mthe database is starting up\0\0', 'utf8');
    const head = Buffer.alloc(5);
    head.write('E', 0, 'ascii');
    head.writeInt32BE(message.length + 4, 1);
    const port = await server((s) => s.once('data', () => s.end(Buffer.concat([head, message]))));
    const starting = await fenceOf(url('m', port, 'x'));
    expect(starting).toMatchObject({ result: 'failed', reason: 'the database is starting up' });
    expect(starting.text).toMatch(
      /fence main: failed \(the database is starting up\); it is up and may still take writes, so stop its writers now/,
    );
    for (const begin of [
      async () => {
        throw error('ECONNRESET', { syscall: 'read' });
      },
      async () => {
        throw new Error('the fence of x leaves erp_admin able to connect');
      },
      () => new Promise(() => {}),
    ]) {
      const r = await fenceOf(url('m', 1, 'x'), { connect: answering(begin), fenceMs: 200 });
      expect(r.result).toBe('failed');
    }
  });

  it('noServerAnswered takes socket, name and connect-timeout errors only', () => {
    for (const code of [
      'ECONNREFUSED',
      'EHOSTUNREACH',
      'EAI_AGAIN',
      'ETIMEDOUT',
      'CONNECT_TIMEOUT',
    ]) {
      expect(noServerAnswered(error(code)), code).toBe(true);
    }
    // A connection accepted and closed again (a proxy, a pooler): something is there.
    for (const code of [
      'CONNECTION_CLOSED',
      '57P03',
      '28P01',
      '53300',
      '42501',
      'SELF_SIGNED_CERT',
    ]) {
      expect(noServerAnswered(error(code)), code).toBe(false);
    }
    expect(noServerAnswered('ECONNREFUSED')).toBe(false);
  });
});
