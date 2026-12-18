// The seams between the backup tools, the job files, the monitors and .env.example (T01CS06), and
// the command lines: an option a command does not take stops it with its usage line.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkOptions } from './args.mjs';

const root = join(__dirname, '..', '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

/** Runs a tool with no database variables, so nothing can be reached by mistake. */
function runTool(script: string, args: string[]) {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined && !/^(BACKUP_|PG|.*DATABASE_URL)/.test(name)) env[name] = value;
  }
  const r = spawnSync(process.execPath, [join(root, script), ...args], {
    cwd: root,
    env,
    encoding: 'utf8',
    timeout: 30_000,
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

describe('checkOptions', () => {
  it('accepts the allowed options and nothing else', () => {
    const lines: string[] = [];
    expect(checkOptions([], [], 'x', (l: string) => lines.push(l))).toBe(true);
    expect(checkOptions(['--log'], ['--log'], 'x', (l: string) => lines.push(l))).toBe(true);
    expect(lines).toEqual([]);
    expect(
      checkOptions(['--log', '--lgo'], ['--log'], 'cmd [--log]', (l: string) => lines.push(l)),
    ).toBe(false);
    expect(lines).toEqual(['unknown option "--lgo"', 'usage: cmd [--log]']);
  });

  it('never logs more than 20 characters of the option', () => {
    const lines: string[] = [];
    const secret = 'postgres://erp_backup:hunter2-very-secret@db.example/main';
    checkOptions([secret], [], 'cmd', (l: string) => lines.push(l));
    expect(lines.join('\n')).not.toContain('hunter2');
  });
});

describe('the command lines refuse an option they do not take', () => {
  it.each([
    ['tools/backup/run.mjs', 'usage: pnpm backup:run'],
    ['tools/backup/verify.mjs', 'usage: pnpm backup:verify [--log]'],
    ['tools/backup/live.mjs', 'usage: pnpm backup:live'],
    ['tools/rehearse/recovery.mjs', 'usage: pnpm rehearse:recovery [--log]'],
  ])('%s', (script, usage) => {
    const r = runTool(script, ['--bogus']);
    expect(r.status).toBe(2);
    expect(r.out).toContain('unknown option "--bogus"');
    expect(r.out).toContain(usage);
  });

  it('tools/backup/restore.mjs names its usage', () => {
    const r = runTool('tools/backup/restore.mjs', ['--bogus']);
    expect(r.status).toBe(1);
    expect(r.out).toContain(
      'usage: pnpm backup:restore --to <url> [--name <name>] [--date YYYY-MM-DD | YYYY-MM]',
    );
  });
});

describe('the seams between the steps', () => {
  const scripts = JSON.parse(read('package.json')).scripts as Record<string, string>;

  it('the heartbeat variables of monitors.json are the ones the jobs read', () => {
    const monitors = JSON.parse(read('tools/uptime/monitors.json'));
    const byName = Object.fromEntries(
      monitors.heartbeats.map((h: { name: string; variable: string }) => [h.name, h.variable]),
    );
    expect(byName).toEqual({
      'nightly-copy': 'BACKUP_HEARTBEAT_URL',
      'restore-check': 'BACKUP_VERIFY_HEARTBEAT_URL',
      'standby-lag': 'STANDBY_HEARTBEAT_URL',
    });
    expect(read('tools/backup/run.mjs')).toContain('env.BACKUP_HEARTBEAT_URL');
    expect(read('tools/backup/verify.mjs')).toContain('env.BACKUP_VERIFY_HEARTBEAT_URL');
    // The standby watcher's heartbeat (TS7AS05): read by the standby configuration.
    expect(read('tools/standby/config.mjs')).toContain('env.STANDBY_HEARTBEAT_URL');
  });

  it('.env.example declares the seven variables of the tools, each marked "none"', () => {
    const lines = read('.env.example').split('\n');
    for (const name of [
      'BACKUP_DATABASES',
      'BACKUP_STORE',
      'BACKUP_REGION',
      'BACKUP_SCRATCH_URL',
      'BACKUP_HEARTBEAT_URL',
      'BACKUP_VERIFY_HEARTBEAT_URL',
      'RECOVERY_STEP',
    ]) {
      const at = lines.indexOf(`${name}=`);
      expect(at, name).toBeGreaterThan(0);
      const comments: string[] = [];
      for (let i = at - 1; i >= 0 && lines[i].startsWith('#'); i -= 1) comments.unshift(lines[i]);
      expect(comments[0], name).toMatch(/^# none\b/);
    }
  });

  it('the Dockerfile and the template run scripts that exist', () => {
    const dockerfile = read('tools/backup/Dockerfile');
    const template = read('tools/backup/aws/backup.yml');
    expect(dockerfile).toContain('CMD ["pnpm", "backup:run"]');
    const named = [
      ...dockerfile.matchAll(/"pnpm",\s*"([\w:-]+)"/g),
      ...template.matchAll(/"pnpm",\s*"([\w:-]+)"/g),
      ...template.matchAll(/^\s+- (backup:[\w-]+)$/gm),
    ].map((m) => m[1]);
    expect(new Set(named)).toEqual(new Set(['backup:run', 'backup:verify']));
    for (const name of named) expect(scripts[name], name).toBeDefined();
  });

  it('the seven commands of the track are scripts', () => {
    for (const name of [
      'backup:run',
      'backup:live',
      'backup:verify',
      'backup:restore',
      'rehearse:recovery',
      'rehearse:hosted-restore',
      'seed:platform',
    ]) {
      expect(scripts[name], name).toBeDefined();
    }
  });
});
