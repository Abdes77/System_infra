// The one source of databases of the copy tools: the list form, what stays out of every output,
// and an entry whose address could not be found.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { backupSecrets, backupSources, parseDatabases } from '../databases.mjs';
import { runRestore } from '../restore.mjs';
import { runBackup } from '../run.mjs';
import { openStore } from '../store.mjs';
import { verifyCopies } from '../verify.mjs';
import { assertPgDumpMatchesServer, collector, scratch, superUrl, tempFolder } from './support.ts';

const dbs = scratch('databases');
let db = '';
let target = '';
let dir = '';
let remove = () => {};
const NOW = () => new Date('2026-12-07T02:00:00.000Z');
const PASSWORD = 'S3cret-Pw-%40-9917';
const URL_A = `postgres://u:${PASSWORD}@h.example/a`;

beforeAll(async () => {
  assertPgDumpMatchesServer();
  await dbs.dropLeftovers();
  db = await dbs.create('source');
  target = await dbs.create('target', { empty: true });
  const t = tempFolder('databases');
  dir = t.dir;
  remove = t.remove;
}, 60_000);
afterAll(async () => {
  remove();
  await dbs.dropLeftovers();
}, 60_000);

const lost = (env: Record<string, string>) => async () => ({
  databases: [
    { name: 'lost', error: `no address (${env.LEARNED})` },
    { name: 'good', url: superUrl(db) },
  ],
  secrets: [env.LEARNED],
});

describe('the sources of the copy tools', () => {
  it('sources-list: the names, addresses and secrets of the list', async () => {
    const env = { BACKUP_DATABASES: ` a=${URL_A} , b-2=postgresql://v@h/b,` };
    expect(await backupSources(env)).toEqual({
      databases: [
        { name: 'a', url: URL_A },
        { name: 'b-2', url: 'postgresql://v@h/b' },
      ],
      secrets: [],
    });
    expect(backupSecrets(env).filter((s) => s !== '')).toEqual([
      URL_A,
      PASSWORD,
      'S3cret-Pw-@-9917',
      'postgresql://v@h/b',
    ]);
  });

  it('sources-malformed: refused by all three commands, no output holds any part', async () => {
    const lists = [
      `Bad=${URL_A}`,
      URL_A,
      `postgres://u:${PASSWORD}@h.example/a?sslmode=require`,
      `a=${URL_A},a=${URL_A}`,
      // A password with an unencoded comma and `=`.
      'main=postgres://u:Zq81-left,zq82right=zq83@h.example/a',
      'main=postgres://u:Zq81-left,zq82right=zq83://@h.example/a',
    ];
    for (const list of lists) {
      expect(() => backupSecrets({ BACKUP_DATABASES: list })).not.toThrow();
      await expect(backupSources({ BACKUP_DATABASES: list }, { optional: true })).rejects.toThrow(
        /BACKUP_DATABASES/,
      );
      const out = collector();
      const env = { BACKUP_DATABASES: list, BACKUP_STORE: `file:${dir}` };
      expect(await runBackup({ env, log: out.log })).toBe(1);
      expect(await verifyCopies({ env, log: out.log })).toBe(1);
      expect(await runRestore({ argv: ['--to', superUrl(target)], env, log: out.log })).toBe(1);
      expect(out.lines).toHaveLength(3);
      const text = out.lines.join('\n');
      for (const part of ['S3cret', '9917', 'Zq81', 'zq82', 'zq83', 'h.example']) {
        expect(text, list).not.toContain(part);
      }
    }
  });

  it('sources-entry-named: the first entry by name, a later one by number, under any label; never a piece of a password', () => {
    const said = (list: string, label?: string): string => {
      try {
        parseDatabases(list, label);
      } catch (e) {
        return (e as Error).message;
      }
      return '';
    };
    // Unencoded `,`, `/`, `?`, `@` and `=` in a password: a comma cuts the entry in two.
    const passwords = [
      'Zq81-left,zq82right',
      'Zq81-left,zq82right=zq83',
      'Zq81-left,zq82right=zq83://x',
      'Zq81-left,,zq82right=zq83',
      'Zq81/zq82right',
      'Zq81?zq82right',
      'Zq81@zq82right',
      'Zq81=zq82right',
    ];
    for (const label of [undefined, 'STANDBY_URLS']) {
      const variable = label ?? 'BACKUP_DATABASES';
      for (const password of passwords) {
        const broken = `postgres://u:${password}@h.example/a`;
        const other = `mysql://u:${password}@h.example/a`;
        const lists = [
          broken,
          `main=${broken}`,
          `main=${broken},b=${URL_A}`,
          `a=${URL_A},b=${broken}`,
          `a=${URL_A},b=${broken},c=${URL_A}`,
          `main=${other}`,
          `a=${URL_A},b=${other}`,
        ];
        for (const list of lists) {
          const message = said(list, label);
          for (const part of ['Zq81', 'zq82', 'zq83', 'S3cret', '9917', 'h.example']) {
            expect(message, list).not.toContain(part);
          }
          if (message !== '') expect(message.startsWith(`${variable} `), list).toBe(true);
        }
        // The piece after the comma stands where a name would: it is counted, not named.
        if (password.includes(',')) {
          expect(said(`main=${broken}`, label), password).toMatch(/ entry 2 /);
          expect(said(`a=${URL_A},b=${broken}`, label), password).toMatch(/ entry 3 /);
        }
      }
      expect(said('main=mysql://u:p@h/erp', label)).toBe(
        `${variable} entry "main" has no postgres:// URL`,
      );
      expect(said(`main=${URL_A},b=mysql://u:p@h/erp`, label)).toBe(
        `${variable} entry 2 has no postgres:// URL`,
      );
    }
  });

  it('sources-unset: run and verify refuse, restore --name goes on', async () => {
    await expect(backupSources({})).rejects.toThrow('names no database');
    expect(await backupSources({}, { optional: true })).toEqual({ databases: [], secrets: [] });
    const out = collector();
    const env = { BACKUP_STORE: `file:${dir}` };
    expect(await runBackup({ env, log: out.log })).toBe(1);
    expect(await verifyCopies({ env, log: out.log })).toBe(1);
    for (const line of out.lines) expect(line).toContain('BACKUP_DATABASES names no database');
    const restore = collector();
    const argv = ['--to', superUrl(target), '--name', 'nothing'];
    expect(await runRestore({ argv, env, log: restore.log })).toBe(1);
    // It got as far as the store: there is no copy of that name.
    expect(restore.lines.join('\n')).toMatch(/copy/);
    expect(restore.lines.join('\n')).not.toContain('BACKUP_DATABASES');
  });

  it('sources-one-place: parseDatabases is called in databases.mjs only', () => {
    const read = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8');
    for (const file of ['run.mjs', 'verify.mjs', 'restore.mjs']) {
      expect(read(file), file).not.toMatch(/parseDatabases\s*\(/);
      expect(read(file), file).toContain('backupSources');
    }
    expect(read('databases.mjs')).toMatch(/parseDatabases\(raw\)/);
    expect(parseDatabases(`a=${URL_A}`)).toHaveLength(1);
  });

  it('sources-one-fails: the other database is copied, exit 1, no heartbeat', async () => {
    const env = {
      BACKUP_STORE: `file:${dir}`,
      BACKUP_HEARTBEAT_URL: 'http://hb.example/ping/token',
      BACKUP_VERIFY_HEARTBEAT_URL: 'http://hb.example/ping/token',
      BACKUP_SCRATCH_URL: superUrl(target),
      LEARNED: 'Learned-On-The-Way-55',
    };
    let beats = 0;
    const fetch = async () => {
      beats += 1;
      return new Response('ok');
    };
    const out = collector();
    const sources = lost(env);
    expect(await runBackup({ env, now: NOW, log: out.log, fetch, sources })).toBe(1);
    expect(await openStore(`file:${dir}`).list()).toEqual([
      'good/daily/2026-12-07.dump',
      'good/daily/2026-12-07.dump.json',
    ]);
    expect(out.lines.join('\n')).toContain('backup lost: FAILED: no address (***)');

    const verify = collector();
    expect(await verifyCopies({ env, log: verify.log, fetch, sources })).toBe(1);
    expect(verify.lines.join('\n')).toContain('verify good: ok');
    expect(verify.lines.join('\n')).toContain('verify lost: FAILED: no address (***)');

    const restore = collector();
    const argv = ['--to', superUrl(target), '--name', 'good'];
    expect(await runRestore({ argv, env, log: restore.log, sources })).toBe(1);
    expect(restore.lines.join('\n')).toContain('cannot compare the target with lost');
    expect(restore.lines.join('\n')).toContain('restore good: ok');

    expect(beats).toBe(0);
    const all = [...out.lines, ...verify.lines, ...restore.lines].join('\n');
    expect(all).not.toContain(env.LEARNED);
  });
});
