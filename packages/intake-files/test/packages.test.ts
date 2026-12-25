// @vitest-environment node
// Every npm package the readers may use loads and does its job; importing the file runs them all.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { trials } from './packages.ts';

it('tries every package of `dependencies`', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  expect(Object.keys(trials).sort()).toEqual(Object.keys(manifest.dependencies).sort());
});
