// The server's registry of module settings (TSETS04; autobuild/SPEC.md Q37.122): every module of
// MODULE_SETTINGS is registered when registry.ts loads, a module is registered once, a test
// removes its fixture module through the seam of testing.ts, and registry.ts and modules.ts import
// nothing but the registry package, the list of the modules that keep their settings themselves
// (pure as well, TBLK4S01) and the modules' declaration files (TSETS07 loads them alone).
import { readFileSync } from 'node:fs';
import { closeConnections } from '@erp/db/testing';
import { SettingDeclarationError } from '@erp/settings-registry';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import * as server from '../../src/index.ts';
import { MODULE_SETTINGS } from '../../src/settings-module/modules.ts';
import {
  moduleSettingsRegistry,
  registerModuleSettings,
} from '../../src/settings-module/registry.ts';
import { unregisterModuleSettings } from '../../src/testing.ts';
import { fixtureModule, moduleName } from './fixtures.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts). It counts
// the registered modules, and a file before it may have left one (isolation-inputs/settings.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const added: string[] = [];
afterEach(() => {
  for (const name of added.splice(0)) unregisterModuleSettings(name);
});

describe('moduleSettingsRegistry', () => {
  it('holds every module of MODULE_SETTINGS', () => {
    for (const mod of MODULE_SETTINGS) {
      expect(moduleSettingsRegistry().module(mod.module)).toBe(mod);
    }
    expect(moduleSettingsRegistry().modules()).toHaveLength(MODULE_SETTINGS.length);
  });

  it('registers a module once, finds its settings, and refuses it a second time', () => {
    const name = moduleName('reg');
    const mod = fixtureModule(name);
    registerModuleSettings(mod);
    added.push(name);
    expect(moduleSettingsRegistry().module(name)).toBe(mod);
    expect(moduleSettingsRegistry().find(name, 'reply.tone')?.default).toBe('friendly');
    expect(moduleSettingsRegistry().find(name, 'no.such')).toBeUndefined();
    expect(() => registerModuleSettings(fixtureModule(name))).toThrow(SettingDeclarationError);
    expect(moduleSettingsRegistry().module(name)).toBe(mod);
  });

  it('keeps the modules sorted by name, and forgets one the test seam removes', () => {
    const [b, a] = [moduleName('regb'), moduleName('rega')];
    registerModuleSettings(fixtureModule(b));
    registerModuleSettings(fixtureModule(a));
    added.push(a, b);
    const names = moduleSettingsRegistry()
      .modules()
      .map((m) => m.module);
    expect(names.indexOf(a)).toBeLessThan(names.indexOf(b));
    expect(unregisterModuleSettings(a)).toBe(true);
    expect(unregisterModuleSettings(a)).toBe(false);
    expect(moduleSettingsRegistry().module(a)).toBeUndefined();
    expect(moduleSettingsRegistry().module(b)).toBeDefined();
  });

  it('the server entry exports the registry, the reader and the errors, not the test seam', () => {
    for (const name of [
      'registerModuleSettings',
      'moduleSettingsRegistry',
      'moduleSettingsFor',
      'createModuleSettingsReader',
      'SettingNotFoundError',
      'SettingNotEditableError',
      'SettingConflictError',
    ]) {
      expect(typeof (server as Record<string, unknown>)[name], name).toBe('function');
    }
    expect((server as Record<string, unknown>).unregisterModuleSettings).toBeUndefined();
  });

  it('registry.ts and modules.ts import only the registry package, the bound list and declaration files', () => {
    const importsOf = (file: string) =>
      [
        ...readFileSync(new URL(`../../src/settings-module/${file}`, import.meta.url), 'utf8')
          .replace(/\/\/.*$/gm, '')
          .matchAll(/\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]/g),
      ].map((m) => m[1] ?? m[2]);
    expect(importsOf('registry.ts')).toEqual([
      '@erp/module-registry/settings',
      '@erp/settings-registry',
      './modules.ts',
    ]);
    // A module's declaration file (the shell's navigation, the voice, the knowledge, the intake and
    // the websites' settings) imports the registry only; the personal layer's (TUP5S03) also its
    // limits, which are data of @erp/config.
    expect(importsOf('modules.ts')).toEqual([
      '@erp/settings-registry',
      '../intake/settings.ts',
      '../knowledge/settings.ts',
      '../personal/settings.ts',
      '../shell/settings.ts',
      '../sites/settings.ts',
      '../voice/settings.ts',
    ]);
    expect(importsOf('../intake/settings.ts')).toEqual(['@erp/settings-registry']);
    expect(importsOf('../knowledge/settings.ts')).toEqual(['@erp/settings-registry']);
    expect(importsOf('../shell/settings.ts')).toEqual(['@erp/settings-registry']);
    expect(importsOf('../sites/settings.ts')).toEqual(['@erp/settings-registry']);
    expect(importsOf('../voice/settings.ts')).toEqual(['@erp/settings-registry']);
    expect(importsOf('../personal/settings.ts')).toEqual(['@erp/config', '@erp/settings-registry']);
    const text = readFileSync(
      new URL('../../src/settings-module/registry.ts', import.meta.url),
      'utf8',
    );
    expect(text).not.toMatch(/process\.env/);
  });
});
