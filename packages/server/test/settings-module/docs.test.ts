// The documentation of module settings (TSETS07; autobuild/SPEC.md Q37.124): the rendering holds
// a row per setting with its English label, and a label key the English catalog lacks makes it
// throw, naming the key (this is how a module is held to "labels are catalog keys"). The test
// builds its own registry: tsImport gives tools/settings/docs.mjs its own module instance, so a
// module registered here would not be seen by renderedSettingsDocs.
import { createRegistry, defineModule, defineSetting, f } from '@erp/settings-registry';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain Node script without declarations
import { enLabel, renderSettingsDocsWith } from '../../../../tools/settings/docs.mjs';

const fixtureRegistry = (labelKey: string) =>
  createRegistry([
    defineModule('docsfixture', [
      defineSetting({
        module: 'docsfixture',
        key: 'reply.greeting',
        field: f.text({ minLength: 1, maxLength: 120 }),
        default: 'Hello',
        tenantEditable: true,
        labelKey,
      }),
      defineSetting({
        module: 'docsfixture',
        key: 'reply.closing',
        field: f.text({ minLength: 1, maxLength: 120 }),
        default: 'Bye',
        tenantEditable: false,
        scopes: ['preset'],
        labelKey: 'common:cancel',
      }),
    ]),
  ]);

describe('enLabel', () => {
  it('reads the English text of a catalog key at a dotted path', () => {
    expect(enLabel('common:save')).toBe('Save');
    expect(typeof enLabel('records:field.name')).toBe('undefined');
    expect(enLabel('nowhere:save')).toBeUndefined();
    expect(enLabel('common:no.such.path')).toBeUndefined();
    expect(enLabel('common')).toBeUndefined();
  });
});

describe('renderSettingsDocsWith', () => {
  it('holds a row per setting with its English label', async () => {
    const text: string = await renderSettingsDocsWith(fixtureRegistry('common:save'));
    expect(text).toContain('## docsfixture');
    expect(text).toMatch(/\| `reply\.greeting` \| Save \|/);
    expect(text).toMatch(/\| `reply\.closing` \| Cancel \|/);
    expect(text.split('\n').filter((line) => line.startsWith('| `reply.'))).toHaveLength(2);
    expect(text.endsWith('\n')).toBe(true);
  });

  it('says so when no module declares settings', async () => {
    const text: string = await renderSettingsDocsWith(createRegistry([]));
    expect(text).toContain('No module declares settings.');
    expect(text).toContain('pnpm settings:docs');
  });

  it('throws, naming the key, when the English catalog lacks a label key', async () => {
    await expect(
      renderSettingsDocsWith(fixtureRegistry('common:noSuchLabelAnywhere')),
    ).rejects.toThrow('common:noSuchLabelAnywhere');
  });
});
