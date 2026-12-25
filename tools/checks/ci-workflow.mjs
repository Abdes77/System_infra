// The GitHub workflows are exactly the reviewed ones. Every file of .github/workflows is compared
// byte for byte with its copy in tools/checks/ci-workflow/; a missing file, any other entry there
// (a workflow that is not on the list too, with or without a copy), a folder that is a link and the old waiting place
// docs/ci are refused. A release and the check "verify" that pull
// requests wait for hang on these files, and YAML has too many ways to say a thing for a check that
// looks for known lines. So a wanted change is made in both files, and in the literal of
// tools/checks/test/ci-workflow/ci-workflow.test.ts, which holds every key of the copies beside the
// rules that say why they are right. Fixtures pass a folder holding
// workflows as the first argument; the copies are always the repository's.
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { finish, repoRoot } from './lib.mjs';

const root = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? repoRoot;
const live = '.github/workflows';
const copies = 'tools/checks/ci-workflow';
const names = ['ci.yml', 'generated-migrations.yml', 'finder-catalogue.yml'];

const errors = [];
for (const folder of ['.github', live]) {
  if (existsSync(join(root, folder)) && !lstatSync(join(root, folder)).isDirectory()) {
    errors.push(`${folder} must be a plain folder, not a link`);
  }
}
const entries = existsSync(join(root, live))
  ? readdirSync(join(root, live), { withFileTypes: true })
  : [];
for (const name of names) {
  if (!entries.some((e) => e.name === name && e.isFile())) {
    errors.push(`${live}/${name} is missing, or is no plain file`);
    continue;
  }
  const have = readFileSync(join(root, live, name));
  const want = readFileSync(join(repoRoot, copies, name));
  if (have.equals(want)) continue;
  const [a, b] = [have, want].map((x) => x.toString('latin1').split('\n'));
  const at = b.findIndex((l, i) => l !== a[i]);
  errors.push(
    `${live}/${name} differs from ${copies}/${name} at line ${(at < 0 ? b.length : at) + 1}; a wanted change is made in both files`,
  );
}
for (const { name } of entries) {
  if (!names.includes(name)) {
    errors.push(`${live}/${name} is not on the list (${names.join(', ')})`);
  }
}
if (existsSync(join(root, 'docs/ci'))) {
  errors.push(`docs/ci must not exist: the workflows are in ${live} only`);
}

finish('ci-workflow', errors, `${names.join(', ')} are the reviewed copies`);
