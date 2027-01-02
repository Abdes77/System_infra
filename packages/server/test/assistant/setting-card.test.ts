// The cards of `settings.module.set` and `settings.module.reset`: the setting by its label, the
// value now and the value after, in the words of the settings screens. A reset says the value that
// then applies, which can let more leave the workspace than the one it takes away.
import { readFileSync } from 'node:fs';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { FieldDescription } from '@erp/settings-registry';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cardOf, statementOf } from '../../src/assistant/card.ts';
import { assistantText } from '../../src/assistant/text.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { MODULE_SETTINGS } from '../../src/settings-module/index.ts';
import { grantFeatures } from '../inbox/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { asMigrator, assignPreset, insertRaw, putPreset, RUN } from '../settings-module/rows.ts';
import { contextOf } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const HIDDEN = { kind: 'hidden' };
const PRESET = `card-${RUN}`;
const SENDS = { module: 'knowledge', key: 'ai.sends' };
const DESKTOP = { module: 'shell', key: 'navigation.desktop' };
const MEMBERS = { module: 'shell', key: 'navigation.members' };
const RECORDINGS = { module: 'assistant', key: 'voice.keep_recordings' };

type Setting = { module: string; key: string };
let t: Workspace;
let admin: TenantContext;

const store = (setting: Setting, value: unknown) =>
  insertRaw(t.tenantId, setting.module, [{ key: setting.key, value }]);
const setCard = (setting: Setting, value: unknown, ctx = admin) =>
  cardOf(ctx, 'settings.module.set', { ...setting, value, expectedVersion: null });
const resetCard = (setting: Setting, ctx = admin) =>
  cardOf(ctx, 'settings.module.reset', { ...setting, expectedVersion: 1 });
/** The rows as a person reads them: the label in English, the value and the value now. */
const read = (card: Awaited<ReturnType<typeof cardOf>>) => {
  if (card.kind !== 'card') return card.kind;
  return card.rows.map(({ labelKey, label, value, old }) => [
    labelKey ? assistantText(labelKey.replace(':', '.')) : label?.en,
    ...(old === undefined ? [value] : [old, value]),
  ]);
};

beforeAll(async () => {
  t = await crmWorkspace();
  await grantFeatures(t.tenantId, ['settings.module']);
  // A name that reads like another part of the line.
  await withConn('migrator', 'platform', (c) =>
    c.query(`update auth."user" set name = 'Ada, Phone: Both' where id = $1::uuid`, [
      t.members.sales.userId,
    ]),
  );
  admin = await contextOf(t.members.admin.session, t.host);
}, 120_000);
beforeEach(async () => {
  await assignPreset(t.tenantId, null);
  await asMigrator(
    t.tenantId,
    'delete from tenant.module_settings where tenant_id = $1::uuid returning 1',
    [t.tenantId],
  );
});
afterAll(() =>
  withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.module_setting_presets where preset = $1', [PRESET]),
  ),
);

describe('the card of a module setting', () => {
  it('says that a reset of "off" lets facts go to the AI again', async () => {
    await store(SENDS, 'off');
    const card = await resetCard(SENDS);
    expect(read(card)).toEqual([
      ['Module', 'Knowledge base'],
      ['What the AI may be sent', 'Off', 'Facts for everyone'],
    ]);
    expect(statementOf(card, 'en')).toBe(
      'To be done: Reset a module setting: Module “Knowledge base”, What the AI may be sent “Facts for everyone”.',
    );
  });

  it('shows the value now and the one asked for, by their words', async () => {
    expect(read(await setCard(SENDS, 'all'))).toEqual([
      ['Module', 'Knowledge base'],
      ['What the AI may be sent', 'Facts for everyone', 'Internal facts too'],
    ]);
    await store(RECORDINGS, true);
    expect(read(await setCard(RECORDINGS, false))).toEqual([
      ['Module', 'Voice'],
      ['Keep voice recordings', true, false],
    ]);
  });

  it('is read again at every call', async () => {
    expect(read(await setCard(SENDS, 'all'))).toContainEqual(
      expect.arrayContaining(['Facts for everyone']),
    );
    await store(SENDS, 'off');
    expect(read(await setCard(SENDS, 'all'))).toContainEqual([
      'What the AI may be sent',
      'Off',
      'Internal facts too',
    ]);
  });

  it('says the value of the preset when that is what applies after a reset', async () => {
    await putPreset(PRESET, 'shell', { 'navigation.desktop': 'both' });
    await assignPreset(t.tenantId, PRESET);
    await store(DESKTOP, 'bottom');
    expect(read(await resetCard(DESKTOP))).toEqual([
      ['Module', 'Navigation'],
      ['Desktop', 'Bottom bar', 'Side menu and bottom bar'],
    ]);
  });

  it('calls a stored value that is not valid not known, never the default', async () => {
    // The knowledge base takes such a row as `off`: "Facts for everyone" would be wrong.
    await store(SENDS, 'everything');
    expect(read(await resetCard(SENDS))).toContainEqual([
      'What the AI may be sent',
      'not known',
      'Facts for everyone',
    ]);
  });

  it('names the members who have a choice of their own', async () => {
    const { userId } = t.members.sales;
    await store(MEMBERS, [{ user: newId(), desktop: 'both', mobile: null }]);
    const rows = read(await setCard(MEMBERS, [{ user: userId, desktop: 'side', mobile: null }]));
    expect(rows).toContainEqual([
      'Members with their own choice',
      ['Member: not known, Desktop: Side menu and bottom bar, Phone: Workspace default'],
      ['Member: "Ada, Phone: Both", Desktop: Side menu, Phone: Workspace default'],
    ]);
    // Nobody of this workspace.
    const nobody = [{ user: newId(), desktop: 'side', mobile: null }];
    expect(await setCard(MEMBERS, nobody)).toEqual(HIDDEN);
  });

  it('names the members the personal layer is off for, and has no card for ids it cannot name', async () => {
    const off = { module: 'personal', key: 'off_for' };
    expect(read(await setCard(off, [t.members.sales.userId]))).toEqual([
      ['Module', 'Personal changes'],
      ['Members this is off for', [], ['"Ada, Phone: Both"']],
    ]);
    // A menu item or a block (docs/DECISIONS.md, TUP5, merge of main 5067f0a71).
    expect(await setCard({ module: 'personal', key: 'keep_visible' }, [newId()])).toEqual(HIDDEN);
  });

  it('is the same for a setting only staff know of as for one that is not there', async () => {
    const unpaid = { module: 'sites', key: 'unpaid.website' };
    await putPreset(PRESET, 'sites', { 'unpaid.website': 'keep' });
    await assignPreset(t.tenantId, PRESET);
    // A row of the workspace's own, written past the store, changes nothing.
    await store(unpaid, 'keep');
    expect(await setCard(unpaid, 'until_shut')).toEqual(HIDDEN);
    expect(await setCard(unpaid, 'never')).toEqual(HIDDEN);
    expect(await resetCard(unpaid)).toEqual(HIDDEN);
    const none = { module: 'nothing', key: 'unpaid.website' };
    for (const setting of [unpaid, none]) {
      expect(JSON.stringify(await setCard(setting, 'keep'))).toBe(JSON.stringify(HIDDEN));
    }
    const direct = { module: 'sites', key: 'visits.own_domains_direct' };
    await putPreset(PRESET, 'sites', { 'visits.own_domains_direct': true });
    await store(direct, true);
    for (const value of [false, true, 'never']) {
      expect(await setCard(direct, value)).toEqual(HIDDEN);
    }
    expect(await resetCard(direct)).toEqual(HIDDEN);
  });

  it('is hidden for what the action refuses and for whoever may not read the settings', async () => {
    expect(await setCard(SENDS, 'everything')).toEqual(HIDDEN);
    expect(await setCard({ module: 'knowledge', key: 'ai.nothing' }, 'off')).toEqual(HIDDEN);
    expect(await setCard({ module: 'nothing', key: 'ai.sends' }, 'off')).toEqual(HIDDEN);
    // Staff decide it, not the workspace.
    expect(await setCard({ module: 'shell', key: 'modules.locked' }, 'hide')).toEqual(HIDDEN);
    const member = await contextOf(t.members.sales.session, t.host);
    expect(await setCard(SENDS, 'off', member)).toEqual(HIDDEN);
    expect(await resetCard(SENDS, member)).toEqual(HIDDEN);
  });
});

describe('every setting a workspace may change', () => {
  const screens = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
  const keysOf = (field: FieldDescription): string[] => {
    if (field.kind === 'choice') return field.options.map((option) => option.labelKey);
    if (field.kind === 'nullable') return [field.nullLabelKey, ...keysOf(field.inner)];
    if (field.kind === 'list') return keysOf(field.item);
    if (field.kind !== 'object') return [];
    return field.properties.flatMap((p) => [p.labelKey, ...keysOf(p.field)]);
  };
  const editable = MODULE_SETTINGS.flatMap((m) => m.settings).filter((s) => s.tenantEditable);

  it('has the words of its screen in the catalog of the server', () => {
    expect(editable.length).toBeGreaterThan(3);
    for (const { module, labelKey, field } of editable) {
      expect(assistantText(`assistant.card.settingModules.${module}`)).toMatch(/^[A-Z]/);
      for (const key of [labelKey, ...keysOf(field.description)]) {
        const path = key.replace(':', '.');
        const screen = path.split('.').reduce((node, part) => node[part], screens);
        expect(assistantText(`assistant.card.settingTexts.${path}`), key).toBe(screen);
      }
    }
  });

  /** A label may hold the word of its key ("Own layout"): such a setting has a case of its own. */
  const labelOf = ({ labelKey }: { labelKey: string }) =>
    assistantText(`assistant.card.settingTexts.${labelKey.replace(':', '.')}`);
  const saysKey = (s: (typeof editable)[number]) => labelOf(s).includes(s.key);

  it('has a card with its label and no key', async () => {
    for (const { module, key, default: value } of editable.filter((s) => !saysKey(s))) {
      const rows = read(await setCard({ module, key }, value));
      expect(rows, key).toHaveLength(2);
      expect(JSON.stringify(rows), key).not.toContain(key);
    }
  });

  it('has a card with the key nowhere beside a label that holds the word of it', async () => {
    const own = editable.filter(saysKey);
    // Every setting of the workspace is in one of the two cases; a new one here is a choice.
    expect(own.map(({ module, key }) => `${module}.${key}`).sort()).toEqual([
      'personal.fields',
      'personal.layout',
      'personal.pages',
    ]);
    for (const setting of own) {
      const { module, key, default: value } = setting;
      const rows = read(await setCard({ module, key }, value));
      expect(rows, key).toHaveLength(2);
      const [first, [label, ...values] = []] = rows as unknown[][];
      expect(label, key).toBe(labelOf(setting));
      expect(JSON.stringify([first, values]), key).not.toContain(key);
    }
  });
});
