// TS6BS11: the command line of `pnpm db:create` and its refusals that need no database. The runs
// against a database are create.slow.test.ts.
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { main, parseCreateArgs, skippedLine } from './create.mjs';

const CREATE = ['--id', 'acme', '--kind', 'dedicated', '--region', 'eu', '--host', 'local'];
const SECRET = 'hunter2secret';

const refusal = (argv: string[]): string => {
  try {
    parseCreateArgs(argv);
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error('expected a refusal');
};

const without = (flag: string): string[] => {
  const at = CREATE.indexOf(flag);
  return [...CREATE.slice(0, at), ...CREATE.slice(at + 2)];
};

const replaced = (flag: string, value: string): string[] =>
  CREATE.map((a, i) => (CREATE[i - 1] === flag ? value : a));

async function cmd(argv: string[], stdin = '', env: Record<string, string> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(
    argv,
    {
      stdin: Readable.from([stdin]),
      stdout: { write: (t: string) => void out.push(t.trimEnd()) },
      stderr: { write: (t: string) => void err.push(t.trimEnd()) },
    },
    env,
  );
  return { code, out, err };
}

describe('the command line', () => {
  it('reads a creation with every option', () => {
    const argv = [
      ...replaced('--host', 'postgres'),
      '--owner-url-stdin',
      '--note=a note',
      '--target',
      'multi',
    ];
    expect(parseCreateArgs(argv)).toEqual({
      id: 'acme',
      kind: 'dedicated',
      region: 'eu',
      host: 'postgres',
      ownerUrlStdin: true,
      note: 'a note',
      target: 'multi',
    });
    expect(parseCreateArgs(replaced('--kind', 'shared'))).toMatchObject({
      kind: 'shared',
      ownerUrlStdin: false,
      target: undefined,
    });
  });

  it('reads a removal', () => {
    expect(parseCreateArgs(['--remove', 'acme', '--confirm', 'acme', '--target=test'])).toEqual({
      remove: 'acme',
      confirm: 'acme',
      target: 'test',
    });
    const gone = ['--remove', 'acme', '--confirm', 'acme', '--project-gone', 'cool-salad-123456'];
    expect(parseCreateArgs(gone)).toMatchObject({ projectGone: 'cool-salad-123456' });
    expect(refusal([...CREATE, '--project-gone', 'x'])).toMatch(
      /^--project-gone belongs to --remove/,
    );
    const odd = refusal([...gone.slice(0, 5), 'Not An Id']);
    expect(odd).toMatch(/^--project-gone must be the id of the project/);
    expect(odd).not.toContain('Not An Id');
  });

  it('refuses a missing option or value with the usage', () => {
    for (const flag of ['--id', '--kind', '--region', '--host']) {
      expect(refusal(without(flag))).toMatch(`${flag} is missing; usage: pnpm db:create`);
    }
    expect(refusal(['--remove', 'acme'])).toMatch(/^--confirm is missing; usage:/);
    expect(refusal(replaced('--id', ''))).toMatch(/usage:/);
    expect(refusal([...without('--id'), '--id='])).toMatch(/^--id needs a value; usage:/);
    expect(refusal([...without('--id'), '--id'])).toMatch(/usage:/);
    expect(refusal([])).toMatch(/^usage: pnpm db:create/);
  });

  it('refuses an unknown option, a positional argument and a value of a flag', () => {
    for (const extra of [['--force'], ['now'], ['--owner-url-stdin=yes'], ['--accept-standby']]) {
      const message = refusal([...CREATE, ...extra]);
      expect(message).toMatch(/^the command line is not valid: ERR_PARSE_ARGS_\w+; usage:/);
      expect(message).not.toContain('accept-standby');
    }
  });

  it('refuses a repeated option instead of taking the last one', () => {
    expect(refusal([...CREATE, '--id', 'other'])).toMatch(/^--id is given twice; usage:/);
    expect(refusal([...CREATE, '--kind=shared'])).toMatch(/^--kind is given twice/);
    expect(refusal(['--remove', 'a', '--confirm', 'a', '--confirm', 'a'])).toMatch(
      /^--confirm is given twice/,
    );
  });

  it('gives --remove no other option but --confirm and --target', () => {
    const base = ['--remove', 'acme', '--confirm', 'acme'];
    for (const extra of [
      ['--id', 'acme'],
      ['--host', 'local'],
      ['--note', 'x'],
      ['--owner-url-stdin'],
    ]) {
      expect(refusal([...base, ...extra])).toMatch(/^--remove does not take --/);
    }
    expect(refusal([...CREATE, '--confirm', 'acme'])).toMatch(/^--confirm belongs to --remove/);
  });

  it('refuses malformed values without repeating them', () => {
    const bad: [string[], RegExp][] = [
      [replaced('--id', 'Acme'), /^--id must be lower-case/],
      [replaced('--id', `a${'b'.repeat(31)}`), /^--id must be/],
      [replaced('--kind', 'restore'), /^--kind must be one of dedicated, shared/],
      [replaced('--region', 'EU West'), /^--region must be/],
      [replaced('--host', 'aws'), /^--host must be one of neon, postgres, local/],
      [['--remove', 'A', '--confirm', 'a'], /^--remove must be/],
      [['--remove', 'a', '--confirm', 'A'], /^--confirm must be/],
    ];
    for (const [argv, message] of bad) expect(refusal(argv)).toMatch(message);
    expect(refusal(replaced('--host', 'aws'))).not.toContain('aws');
  });

  it('takes --owner-url-stdin for the host postgres only', () => {
    for (const host of ['local', 'neon']) {
      expect(refusal([...replaced('--host', host), '--owner-url-stdin'])).toMatch(
        /^--owner-url-stdin belongs to --host postgres only/,
      );
    }
  });

  it('refuses a URL among the arguments with a sentence that does not repeat it', () => {
    for (const url of [
      `postgres://u:${SECRET}@db.example/x`,
      `POSTGRESQL://db.example/${SECRET}`,
      `https://u:${SECRET}@example.com`,
    ]) {
      for (const argv of [
        [...CREATE, url],
        [...CREATE, `--note=${url}`],
      ]) {
        const message = refusal(argv);
        expect(message).toMatch(/^a database URL was given as an argument/);
        expect(message).not.toContain(SECRET);
      }
    }
  });

  it('refuses a --note that holds a user and a password without a scheme, and takes a mail address', () => {
    for (const text of [`u:${SECRET}@db.example/x`, `was u:a"${SECRET}@db.example, now neon`]) {
      expect(refusal([...CREATE, '--note', text])).toBe(
        'a database URL was given as an argument; --owner-url-stdin reads it from standard input',
      );
    }
    const note = 'for acme; contact: anna@example.test, from 10:30 on';
    expect(parseCreateArgs([...CREATE, '--note', note])).toMatchObject({ note });
  });
});

describe('the command without a database', () => {
  it('says why an optional role was not made', () => {
    expect(skippedLine('erp_backup', false)).toBe(
      'role erp_backup was not made: this owner may not grant BYPASSRLS; the nightly copy needs it (docs/RUNBOOK.md)',
    );
    expect(skippedLine('erp_backup', true)).toBe('role erp_backup does not exist here');
  });

  it('prints the usage and exits 1 without options', async () => {
    const ran = await cmd([]);
    expect(ran).toMatchObject({ code: 1, out: [] });
    expect(ran.err).toHaveLength(1);
    expect(ran.err[0]).toMatch(/^db:create: usage: pnpm db:create --id/);
  });

  it('refuses an unknown target, a malformed key ring and an empty standard input', async () => {
    const target = await cmd([...CREATE, '--target', 'prod']);
    expect(target.code).toBe(1);
    expect(target.err[0]).toMatch(/^db:create: unknown target "prod"/);

    const keys = await cmd(CREATE, '', { DATABASE_SECRET_KEYS: SECRET });
    expect(keys.code).toBe(1);
    expect(keys.err[0]).toMatch(/^db:create: .*DATABASE_SECRET_KEYS/);
    expect(keys.err[0]).not.toContain(SECRET);

    const empty = await cmd([...replaced('--host', 'postgres'), '--owner-url-stdin'], '\n');
    expect(empty).toEqual({
      code: 1,
      out: [],
      err: ['db:create: standard input is empty; pipe the URL in'],
    });
  });
});
