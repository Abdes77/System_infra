// Verifies that each staff-only package has src/marker.ts with its marker string, re-exported
// from its entry file; builds apps/client; fails when a marker string is in apps/client/dist.
// Creates nothing but the client build output. Fixtures pass `--no-build` and `--dist=<folder>`.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { finish, repoRoot } from './lib.mjs';

const args = process.argv.slice(2);
const noBuild = args.includes('--no-build');
const distArg = args.find((a) => a.startsWith('--dist='))?.slice(7);
const root = args.find((a) => !a.startsWith('--')) ?? repoRoot;

const staff = [
  'packages/blocks-staff',
  'packages/api-contract-admin',
  'packages/server-admin',
  'apps/admin',
];
const errors = [];
const markers = [];
for (const dir of staff) {
  const name = dir.split('/')[1];
  const marker = `STAFF_ONLY::${name}::7f3a`;
  markers.push(marker);
  const file = join(root, dir, 'src', 'marker.ts');
  if (!existsSync(file)) {
    errors.push(`${dir}/src/marker.ts is missing`);
    continue;
  }
  if (
    !readFileSync(file, 'utf8').includes(`'${marker}'`) &&
    !readFileSync(file, 'utf8').includes(`"${marker}"`)
  ) {
    errors.push(`${dir}/src/marker.ts does not contain the string ${marker}`);
  }
  const entry = join(root, dir, 'src', 'index.ts');
  // Comments do not count, and a type-only re-export is erased, so the marker would never
  // reach a bundle and a leak could not be seen.
  const text = (existsSync(entry) ? readFileSync(entry, 'utf8') : '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
  if (!/\bexport\s+(?!type\b)[^;]*\bfrom\s*['"]\.\/marker(\.ts)?['"]/.test(text)) {
    errors.push(`${dir}/src/index.ts does not re-export ./marker`);
  }
}

if (!noBuild) {
  const r = spawnSync('pnpm', ['--filter', '@erp/client', 'build'], {
    cwd: root,
    encoding: 'utf8',
  });
  if (r.status !== 0) {
    process.stderr.write(`${r.stdout}${r.stderr}`);
    errors.push('apps/client does not build');
  }
}

const dist = join(root, distArg ?? 'apps/client/dist');
let scanned = 0;
if (existsSync(dist)) {
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else {
        scanned++;
        const text = readFileSync(p, 'latin1');
        for (const m of [...markers, 'STAFF_ONLY::']) {
          if (text.includes(m))
            errors.push(
              `${distArg ?? 'apps/client/dist'}/${p.slice(dist.length + 1)} contains ${m}`,
            );
        }
      }
    }
  };
  walk(dist);
} else errors.push(`${distArg ?? 'apps/client/dist'} does not exist`);
finish('markers', errors, `${staff.length} markers, ${scanned} client files clean`);
