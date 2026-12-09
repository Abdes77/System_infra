// Every package's tests run in exactly one Vitest project: the listed server-side packages in
// `node`, every other package (also one added later) and the apps in `browser`.
import { readdirSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import { describe, expect, it } from 'vitest';
import config from '../../vitest.config.ts';

type Project = { test: { name: string; include: string[]; exclude: string[] } };
const projects = (config as { test: { projects: Project[] } }).test.projects;

function projectsOf(file: string): string[] {
  return projects
    .filter(
      ({ test }) =>
        test.include.some((g) => matchesGlob(file, g)) &&
        !test.exclude.some((g) => matchesGlob(file, g)),
    )
    .map(({ test }) => test.name);
}

const nodeSide = /^(db|jobs|records|permissions|config|api-contract.*|server.*|egress)$/;

describe('vitest projects', () => {
  const names = [
    ...readdirSync('packages', { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name),
    'zz-added-later',
  ];
  for (const name of names) {
    it(`runs packages/${name} tests in one project`, () => {
      expect(projectsOf(`packages/${name}/test/a.test.ts`)).toEqual([
        nodeSide.test(name) ? 'node' : 'browser',
      ]);
    });
  }

  it('runs tools tests in node and app tests in browser', () => {
    expect(projectsOf('tools/test/a.test.ts')).toEqual(['node']);
    expect(projectsOf('apps/client/src/a.test.tsx')).toEqual(['browser']);
  });
});
