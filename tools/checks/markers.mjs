// Verifies that each staff-only package has src/marker.ts with its marker string, re-exported
// from its entry file, and that apps/workspace/src holds nothing but its three files; builds
// apps/client, apps/portal and apps/workspace, and reads every file of the three. A `STAFF_ONLY::`
// mark may be in none, a `STAFF_WORKSPACE::` mark not in the client nor the portal; the workspace app
// must hold both of its own, else finding none elsewhere would prove nothing. Creates nothing but
// the three builds. Fixtures pass `--no-build` and `--dist=<folder>`, the client's build; the
// workspace app's stands beside it in `workspace-dist`, and the portal's, when it is there, in
// `portal-dist`.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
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
// The marks the workspace app must hold: of its blocks and of the app itself.
const workspaceMarks = ['STAFF_WORKSPACE::blocks-staff::7f3a', 'STAFF_WORKSPACE::workspace::7f3a'];
// All apps/workspace/src may hold: a staff block is written in packages/blocks-staff/src/workspace.
const workspaceFiles = ['index.ts', 'main.tsx', 'marker.ts'];
const errors = [];
for (const dir of staff) {
  const name = dir.split('/')[1];
  const marker = `STAFF_ONLY::${name}::7f3a`;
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

// Every file and link under `dir`, as a path relative to it.
const filesIn = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => !e.isDirectory())
    .map((e) => relative(dir, join(e.parentPath, e.name)).split('\\').join('/'));

const workspaceSrc = join(root, 'apps', 'workspace', 'src');
if (!existsSync(workspaceSrc)) errors.push('apps/workspace/src is missing');
else {
  for (const file of filesIn(workspaceSrc)) {
    if (!workspaceFiles.includes(file)) {
      errors.push(
        `apps/workspace/src/${file}: this app has no code of its own, only ${workspaceFiles.join(', ')}; a staff block belongs in packages/blocks-staff/src/workspace`,
      );
    }
  }
}

// Builds the app, unless a fixture brings the build, and reads it: refuses each mark that begins
// with one of `banned` and returns how many files it read and the marks they hold.
function readBuild(app, dist, banned) {
  if (!noBuild) {
    const r = spawnSync('pnpm', ['--filter', `@erp/${app}`, 'build'], {
      cwd: root,
      encoding: 'utf8',
    });
    if (r.status !== 0) {
      process.stderr.write(`${r.stdout}${r.stderr}`);
      errors.push(`apps/${app} does not build`);
    }
  }
  const held = new Set();
  if (!existsSync(join(root, dist))) {
    errors.push(`${dist} does not exist`);
    return { files: 0, held };
  }
  const files = filesIn(join(root, dist));
  for (const file of files) {
    const text = readFileSync(join(root, dist, file), 'latin1');
    for (const mark of new Set(text.match(/STAFF_(ONLY|WORKSPACE)::[\w:-]*/g))) {
      held.add(mark);
      if (banned.some((b) => mark.startsWith(b))) errors.push(`${dist}/${file} contains ${mark}`);
    }
  }
  return { files: files.length, held };
}

const client = readBuild('client', distArg ?? 'apps/client/dist', [
  'STAFF_ONLY::',
  'STAFF_WORKSPACE::',
]);
// Only a fixture may leave the portal's folder out.
const portalDist = distArg ? 'portal-dist' : 'apps/portal/dist';
const portal =
  distArg && !existsSync(join(root, portalDist))
    ? { files: 0 }
    : readBuild('portal', portalDist, ['STAFF_ONLY::', 'STAFF_WORKSPACE::']);
const workspaceDist = distArg ? 'workspace-dist' : 'apps/workspace/dist';
const workspace = readBuild('workspace', workspaceDist, ['STAFF_ONLY::']);
for (const mark of workspaceMarks) {
  if (!workspace.held.has(mark)) {
    errors.push(
      `${workspaceDist} does not contain ${mark}, so its absence elsewhere proves nothing`,
    );
  }
}
finish(
  'markers',
  errors,
  `${staff.length + workspaceMarks.length} markers, ${client.files} client files, ${portal.files} portal files and ${workspace.files} workspace files clean`,
);
