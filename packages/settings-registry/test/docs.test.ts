// Ported from the owner's repository (THIRD_PARTY.md): the cases of docs.test.ts that still apply,
// against the fixture registry (the source compared a generated file with the registry; that
// comparison is the `settings-docs` check of TSETS07).

import { describe, expect, it } from 'vitest';
import {
  createRegistry,
  defineBoundModule,
  defineModule,
  defineSetting,
  describeField,
  f,
  renderSettingsDocs,
} from '../src/index.ts';
import { demoModule, label, registry } from './fixtures.ts';

describe('renderSettingsDocs', () => {
  const rendered = renderSettingsDocs(registry, label);

  it('has a heading per module, sorted, and a table row per setting, sorted by key', () => {
    const headings = rendered.split('\n').filter((line) => line.startsWith('## '));
    expect(headings).toEqual(['## alpha', '## demo']);
    const demoRows = rendered
      .slice(rendered.indexOf('## demo'))
      .split('\n')
      .filter((line) => line.startsWith('| `'))
      .map((line) => line.slice(3, line.indexOf('`', 3)));
    expect(demoRows).toEqual(demoModule.settings.map((s) => s.key).sort());
    expect(demoRows).toHaveLength(demoModule.settings.length);
  });

  it('lists key, label, what it accepts, default, layers and the tenant flag', () => {
    const lines = rendered.split('\n');
    for (const declaration of demoModule.settings) {
      const line = lines.find((candidate) => candidate.startsWith(`| \`${declaration.key}\` |`));
      expect(line, declaration.key).toBeDefined();
      const cells = (line as string).split(/(?<!\\) \| /);
      expect(cells[1], declaration.key).toBe(label(declaration.labelKey));
      expect(cells[2], declaration.key).toBe(
        describeField(declaration.field).replace(/\|/g, '\\|'),
      );
      expect(cells[3], declaration.key).toBe(
        `\`${JSON.stringify(declaration.default).replace(/\|/g, '\\|')}\``,
      );
      expect(cells[4], declaration.key).toBe(declaration.scopes.join(', '));
      expect(cells[5], declaration.key).toBe(declaration.tenantEditable ? 'yes |' : 'no |');
    }
    expect(rendered).toContain('| `reply.delay` | Reply delay |');
    expect(rendered).toContain('| `pricing.max_discount` | Largest discount |');
    expect(rendered).toContain('| preset | no |');
  });

  it('is deterministic whatever the order of modules and settings, ends with one newline', () => {
    expect(renderSettingsDocs(registry, label)).toBe(rendered);
    const shuffled = createRegistry([
      registry.module('alpha') as never,
      defineModule('demo', [...demoModule.settings].reverse()),
    ]);
    expect(renderSettingsDocs(shuffled, label)).toBe(rendered);
    expect(rendered.endsWith('\n')).toBe(true);
    expect(rendered.endsWith('\n\n')).toBe(false);
  });

  it('shows English text only, never a catalog key', () => {
    expect(rendered).not.toContain('demo:settings');
    expect(rendered).not.toMatch(/\bleft\b|\bright\b/);
  });

  it('says so when no module declares settings', () => {
    const empty = renderSettingsDocs(createRegistry([]), label);
    expect(empty).toContain('No module declares settings.');
    expect(empty).not.toContain('| Key |');
    expect(renderSettingsDocs(createRegistry([defineModule('none', [])]), label)).toContain(
      'No module declares settings.',
    );
  });

  it('throws an Error naming the key when a label is missing', () => {
    expect(() => renderSettingsDocs(registry, () => undefined)).toThrow(/alpha:settings\.enabled/);
    expect(() =>
      renderSettingsDocs(registry, (key) => (key === 'demo:settings.reply.tone' ? undefined : 'x')),
    ).toThrow(/demo:settings\.reply\.tone/);
  });

  it('lists the modules that keep their settings themselves below the others, each with its procedures and page', () => {
    const bound = (module: string, retired?: true) =>
      defineBoundModule(
        module,
        {
          page: `/settings/${module}`,
          read: {
            procedure: `${module}.get`,
            pick: () => ({ values: {}, version: null }),
          },
          write: { procedure: `${module}.set`, input: () => null, paths: { mode: 'mode' } },
          ...(retired ? { retired } : {}),
        },
        [
          defineSetting({
            module,
            key: 'mode',
            field: f.boolean(),
            default: true,
            scopes: ['tenant'],
            tenantEditable: true,
            labelKey: 'alpha:settings.enabled',
          }),
        ],
      );
    const out = renderSettingsDocs(registry, label, [bound('zeta'), bound('beta')]);
    expect(out.startsWith(rendered)).toBe(true);
    expect(out.match(/^##+ .*$/gm)).toEqual([
      '## alpha',
      '## demo',
      '## Kept by the module itself',
      '### beta',
      '### zeta',
    ]);
    expect(out.slice(out.indexOf('### zeta'))).toBe(
      [
        '### zeta',
        '',
        'Read with `zeta.get`, written with `zeta.set`. Page: `/settings/zeta`.',
        '',
        '| Key | Label | Accepts | Default | Layers | Tenant-editable |',
        '| --- | --- | --- | --- | --- | --- |',
        '| `mode` | Enabled | yes / no | `true` | tenant | yes |',
        '',
      ].join('\n'),
    );
    expect(renderSettingsDocs(registry, label, [])).toBe(rendered);
    expect(renderSettingsDocs(registry, label, [bound('gone', true)])).toBe(rendered);
    expect(renderSettingsDocs(createRegistry([]), label, [bound('beta')])).not.toContain(
      'No module declares settings.',
    );
  });

  it('escapes pipes and line breaks in cells', () => {
    const out = renderSettingsDocs(registry, (key) =>
      key === 'alpha:settings.enabled' ? 'A | B\nC' : 'x',
    );
    expect(out).toContain('| A \\| B<br>C |');
  });

  it('fences a default with backticks by a run longer than any inside it', () => {
    const quoted = (fallback: string) =>
      renderSettingsDocs(
        createRegistry([
          defineModule('zz', [
            defineSetting({
              module: 'zz',
              key: 'quote',
              field: f.text({ maxLength: 50 }),
              default: fallback,
              labelKey: 'zz:settings.quote',
            }),
          ]),
        ]),
        () => 'Quote',
      );
    expect(quoted('a`b')).toContain('| `` "a`b" `` |');
    expect(quoted('a``b')).toContain('| ``` "a``b" ``` |');
  });
});
