// The name of the scratch template names what gives erp_ops its rights too (T12HS02a): an edit of
// ops-reach.ts, or of what it imports, must not leave a template with the old rights in use.
import { appendFileSync, cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { scratchTemplateName, scratchTemplateNameOf } from '../../src/testing.ts';

const PACKAGE = fileURLToPath(new URL('../..', import.meta.url));
let copy = '';
beforeAll(() => {
  copy = mkdtempSync(join(tmpdir(), 'erp-t12h-template-'));
  for (const folder of ['migrations', 'src']) {
    cpSync(join(PACKAGE, folder), join(copy, folder), { recursive: true });
  }
});
afterAll(() => rmSync(copy, { recursive: true, force: true }));

it('an edit of ops-reach.ts, of a file it imports or of the runner names another template', () => {
  let name = scratchTemplateNameOf(copy);
  expect(name).toBe(scratchTemplateName());
  // `contract.ts` is imported by `role-safety.ts` alone.
  for (const file of ['ops-reach.ts', 'role-safety.ts', 'contract.ts', 'migrate.ts']) {
    appendFileSync(join(copy, 'src', file), '\n// edited\n');
    const edited = scratchTemplateNameOf(copy);
    expect(edited, file).toMatch(/^erp_tpl_[0-9a-f]{16}$/);
    expect(edited, file).not.toBe(name);
    name = edited;
  }
  // A file that gives no right leaves the template in use.
  appendFileSync(join(copy, 'src', 'touch.ts'), '\n// edited\n');
  expect(scratchTemplateNameOf(copy)).toBe(name);
});
