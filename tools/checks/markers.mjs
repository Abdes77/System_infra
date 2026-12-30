// Verifies that each staff-only package has src/marker.ts with its marker string, re-exported
// from its entry file; builds apps/client and apps/portal; fails when a marker string is in the
// `dist` folder of one of them. Creates nothing but the two build outputs. Fixtures pass
// `--no-build` and `--dist=<folder>`, the client's; their folder `portal-dist`, when it is there,
// is searched as the portal's.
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

const apps = [
  { name: 'client', dist: distArg ?? 'apps/client/dist', files: 0 },
  { name: 'portal', dist: distArg ? 'portal-dist' : 'apps/portal/dist', files: 0 },
];

if (!noBuild) {
  for (const { name } of apps) {
    const r = spawnSync('pnpm', ['--filter', `@erp/${name}`, 'build'], {
      cwd: root,
      encoding: 'utf8',
    });
    if (r.status !== 0) {
      process.stderr.write(`${r.stdout}${r.stderr}`);
      errors.push(`apps/${name} does not build`);
    }
  }
}

for (const app of apps) {
  const dist = join(root, app.dist);
  if (!existsSync(dist)) {
    // Only a fixture may leave the portal's folder out.
    if (!(distArg && app.name === 'portal')) errors.push(`${app.dist} does not exist`);
    continue;
  }
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else {
        app.files++;
        const text = readFileSync(p, 'latin1');
        for (const m of [...markers, 'STAFF_ONLY::']) {
          if (text.includes(m))
            errors.push(`${app.dist}/${p.slice(dist.length + 1)} contains ${m}`);
        }
      }
    }
  };
  walk(dist);
}
const searched = apps.map((a) => `${a.files} ${a.name} files`).join(' and ');
finish('markers', errors, `${staff.length} markers, ${searched} clean`);
