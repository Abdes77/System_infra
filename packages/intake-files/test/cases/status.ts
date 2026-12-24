// `node test/cases/status.ts [--count] [groups...]`: runs the cases and prints which pass; without
// names every group but those of a measuring process. The last line is one line of JSON. Exits 0
// whether or not cases fail. `--write <group> <id> <path>` writes the input of one written case.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Case, WrittenCase } from './case.ts';
import { casesOf, type GroupName, groupNames, groupOf, SIDES } from './index.ts';
import { runCase } from './run.ts';

interface SideStatus {
  total: number;
  passed: { id: string; expect: string }[];
  failed: { id: string; why: string }[];
}

const args = process.argv.slice(2);

function known(name: string | undefined): GroupName {
  const found = groupNames.find((g) => g === name);
  if (!found) throw new Error(`no group ${name}; there are ${groupNames.join(', ')}`);
  return found;
}

/** Runs a written case: its input is made by another process, so that this one only reads it. */
async function runWritten(group: GroupName, c: WrittenCase): Promise<string | null> {
  const dir = mkdtempSync(join(tmpdir(), 'intake-case-'));
  try {
    const path = join(dir, 'input.bin');
    const self = fileURLToPath(import.meta.url);
    const made = spawnSync('node', [self, '--write', group, c.id, path], { encoding: 'utf8' });
    if (made.status !== 0)
      return `its input was not written: ${made.stderr.match(/^\w*Error: .*$/m)?.[0]}`;
    const { write: _, ...rest } = c;
    const read: Case = { ...rest, bytes: () => new Uint8Array(readFileSync(path)) };
    return await runCase(read, groupOf(group).reader);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (args[0] === '--write') {
  const [, group, id, path] = args;
  const found = casesOf(known(group), 'hostile').find((c) => c.id === id);
  if (!found || !('write' in found) || !path) throw new Error(`no written case ${id} in ${group}`);
  found.write(path);
} else {
  const named = args.filter((a) => a !== '--count').map(known);
  const groups = named.length ? named : groupNames.filter((g) => !groupOf(g).worker);
  const out: Record<string, Record<string, SideStatus>> = {};
  for (const group of groups) {
    const sides: Record<string, SideStatus> = {};
    for (const side of SIDES) {
      const cases = casesOf(group, side);
      const status: SideStatus = { total: cases.length, passed: [], failed: [] };
      for (const c of args.includes('--count') ? [] : cases) {
        const why =
          'write' in c ? await runWritten(group, c) : await runCase(c, groupOf(group).reader);
        if (why === null)
          status.passed.push({ id: c.id, expect: 'code' in c.expect ? c.expect.code : 'bundle' });
        else status.failed.push({ id: c.id, why });
        console.log(
          `${why === null ? 'pass' : 'FAIL'} ${group} ${side} ${c.id}${why ? `: ${why}` : ''}`,
        );
      }
      sides[side] = status;
    }
    out[group] = sides;
  }
  console.log(JSON.stringify({ groups: out }));
}
