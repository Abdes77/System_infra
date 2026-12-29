// `me.shell` of `me.get` and `device.open` (autobuild/steps/TUI01A-DESIGN.md section 3): exactly
// the entries the client's own conditions gave before the server decided them, over the four roles
// of the CRM workspace, each feature on and off, and each grant alone; nothing while the workspace
// is shut for non-payment. The expected keys are written out from `apps/client/src/views/shell.tsx`
// as it was, not computed; `scheduling` came later, with the page of TUI17, which had no entry, as did
// `legal-entities`, `currencies` and `imports` with those of TUI06 and `voice` with that of TAS3,
// and `print.outputs` ("My files") with that of TUI10: one entry of two features.
import type { FeatureKey } from '@erp/config';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPublicPlansForTests } from '../../src/shell/plans.ts';
import {
  GRANT_SETS,
  type GrantSet,
  type GrantWorkspace,
  grantWorkspace,
  overrideFeatures,
} from '../permissions/support.ts';
import { ROLE_NAMES } from '../procedures/support.ts';
import { freshApp, keysOf, meOf, shellAnswer } from './support.ts';

/** The features the entries and the Ask button name, but `core`, which every workspace has. */
const KEYS = [
  'builder',
  'org.units',
  'money.entities',
  'money.currencies',
  'settings.module',
  'design.packs',
  'domains.custom',
  'email.domains',
  'connectors.core',
  'imports.scheduled',
  'schedule.core',
  'assistant.voice',
  'device.copy',
  'ai.chat',
  'print.templates',
  'reports.export',
] as const satisfies readonly FeatureKey[];
type Key = (typeof KEYS)[number];

/** What an admin (`customize` and `manageMembers`) has with these features on. */
type Row = [on: string, features: readonly Key[], user: string, settings: string, ask: boolean];

const without = (key: Key) => KEYS.filter((k) => k !== key);
const ROWS: Row[] = [
  [
    'all',
    KEYS,
    'builder print.outputs',
    'members organisation groups legal-entities currencies navigation design domain email connections imports scheduling voice device',
    true,
  ],
  ['none', [], '', 'members', false],
  ['only builder', ['builder'], 'builder', 'members', false],
  ['only org.units', ['org.units'], '', 'members organisation groups', false],
  ['only money.entities', ['money.entities'], '', 'members legal-entities', false],
  ['only money.currencies', ['money.currencies'], '', 'members currencies', false],
  ['only settings.module', ['settings.module'], '', 'members navigation', false],
  ['only design.packs', ['design.packs'], '', 'members design', false],
  ['only domains.custom', ['domains.custom'], '', 'members domain', false],
  ['only email.domains', ['email.domains'], '', 'members email', false],
  ['only connectors.core', ['connectors.core'], '', 'members connections', false],
  ['only imports.scheduled', ['imports.scheduled'], '', 'members imports', false],
  ['only schedule.core', ['schedule.core'], '', 'members scheduling', false],
  ['only assistant.voice', ['assistant.voice'], '', 'members voice', false],
  ['only device.copy', ['device.copy'], '', 'members device', false],
  ['only ai.chat', ['ai.chat'], '', 'members', true],
  ['only print.templates', ['print.templates'], 'print.outputs', 'members', false],
  ['only reports.export', ['reports.export'], 'print.outputs', 'members', false],
  [
    'all but builder',
    without('builder'),
    'print.outputs',
    'members organisation groups legal-entities currencies navigation design domain email connections imports scheduling voice device',
    true,
  ],
  [
    'all but org.units',
    without('org.units'),
    'builder print.outputs',
    'members legal-entities currencies navigation design domain email connections imports scheduling voice device',
    true,
  ],
  [
    'all but money.entities',
    without('money.entities'),
    'builder print.outputs',
    'members organisation groups currencies navigation design domain email connections imports scheduling voice device',
    true,
  ],
  [
    'all but money.currencies',
    without('money.currencies'),
    'builder print.outputs',
    'members organisation groups legal-entities navigation design domain email connections imports scheduling voice device',
    true,
  ],
  [
    'all but settings.module',
    without('settings.module'),
    'builder print.outputs',
    'members organisation groups legal-entities currencies design domain email connections imports scheduling voice device',
    true,
  ],
  [
    'all but design.packs',
    without('design.packs'),
    'builder print.outputs',
    'members organisation groups legal-entities currencies navigation domain email connections imports scheduling voice device',
    true,
  ],
  [
    'all but domains.custom',
    without('domains.custom'),
    'builder print.outputs',
    'members organisation groups legal-entities currencies navigation design email connections imports scheduling voice device',
    true,
  ],
  [
    'all but email.domains',
    without('email.domains'),
    'builder print.outputs',
    'members organisation groups legal-entities currencies navigation design domain connections imports scheduling voice device',
    true,
  ],
  [
    'all but connectors.core',
    without('connectors.core'),
    'builder print.outputs',
    'members organisation groups legal-entities currencies navigation design domain email imports scheduling voice device',
    true,
  ],
  [
    'all but imports.scheduled',
    without('imports.scheduled'),
    'builder print.outputs',
    'members organisation groups legal-entities currencies navigation design domain email connections scheduling voice device',
    true,
  ],
  [
    'all but schedule.core',
    without('schedule.core'),
    'builder print.outputs',
    'members organisation groups legal-entities currencies navigation design domain email connections imports voice device',
    true,
  ],
  [
    'all but assistant.voice',
    without('assistant.voice'),
    'builder print.outputs',
    'members organisation groups legal-entities currencies navigation design domain email connections imports scheduling device',
    true,
  ],
  [
    'all but device.copy',
    without('device.copy'),
    'builder print.outputs',
    'members organisation groups legal-entities currencies navigation design domain email connections imports scheduling voice',
    true,
  ],
  [
    'all but ai.chat',
    without('ai.chat'),
    'builder print.outputs',
    'members organisation groups legal-entities currencies navigation design domain email connections imports scheduling voice device',
    false,
  ],
  [
    'all but print.templates',
    without('print.templates'),
    'builder print.outputs',
    'members organisation groups legal-entities currencies navigation design domain email connections imports scheduling voice device',
    true,
  ],
  [
    'all but reports.export',
    without('reports.export'),
    'builder print.outputs',
    'members organisation groups legal-entities currencies navigation design domain email connections imports scheduling voice device',
    true,
  ],
  [
    'all but print.templates and reports.export',
    KEYS.filter((k) => k !== 'print.templates' && k !== 'reports.export'),
    'builder',
    'members organisation groups legal-entities currencies navigation design domain email connections imports scheduling voice device',
    true,
  ],
];

/** With every feature on, what a role with this one grant has (`customize` implies `config.*`). */
const OF_GRANT: Record<GrantSet, [user: string, settings: string]> = {
  none: ['print.outputs', 'voice'],
  customize: [
    'builder print.outputs',
    'legal-entities currencies navigation design domain email connections imports scheduling voice device',
  ],
  manageMembers: ['print.outputs', 'members organisation groups voice'],
  'config.edit.pages': ['builder print.outputs', 'voice'],
  'config.edit.data': ['builder print.outputs', 'voice'],
  'config.edit.workflows': ['builder print.outputs', 'connections imports voice'],
  'config.edit.roles': ['builder print.outputs', 'voice'],
  'config.publish': ['builder print.outputs', 'voice'],
};

const states = (on: readonly Key[]) =>
  Object.fromEntries(KEYS.map((key) => [key, on.includes(key)]));

let g: GrantWorkspace;

beforeAll(async () => {
  // No plan offers a module here, whatever plans other files make: the locks are locks.test.ts.
  setPublicPlansForTests(async () => []);
  g = await grantWorkspace({ features: states(KEYS) });
}, 180_000);

afterAll(() => setPublicPlansForTests(null));

describe('me.get shell', () => {
  it.each(ROWS)(
    'features on: %s',
    async (_name, on, user, settings, ask) => {
      await overrideFeatures(g.ws.tenantId, states(on));
      const app = freshApp();
      for (const role of ROLE_NAMES) {
        const shell = await shellAnswer(g.ws.members[role].session, g.ws.host, app);
        const admin = role === 'admin';
        // The two entries without a right: every member's own recordings and own files.
        const own = on.includes('assistant.voice') ? 'voice' : '';
        const files = on.includes('print.templates') || on.includes('reports.export');
        expect(
          {
            user: keysOf(shell.user),
            settings: keysOf(shell.settings),
            menu: keysOf(shell.menu),
            numbers: shell.numbers,
            ask: shell.ask,
          },
          role,
        ).toEqual({
          user: admin ? user : files ? 'print.outputs' : '',
          settings: admin ? settings : own,
          // No "Settings" for a member who has none.
          menu: admin || own !== '' ? 'settings' : '',
          numbers: [],
          ask,
        });
      }
    },
    60_000,
  );

  it('gives each grant alone the entries it opens', async () => {
    await overrideFeatures(g.ws.tenantId, states(KEYS));
    const app = freshApp();
    for (const set of GRANT_SETS) {
      await g.hold(set);
      const shell = await shellAnswer(g.ws.mover.session, g.ws.host, app);
      const [user, settings] = OF_GRANT[set];
      expect([keysOf(shell.user), keysOf(shell.settings), keysOf(shell.menu)], set).toEqual([
        user,
        settings,
        settings === '' ? '' : 'settings',
      ]);
    }
  }, 60_000);

  it('answers each entry with its label, address and icon', async () => {
    await overrideFeatures(g.ws.tenantId, states(KEYS));
    const shell = await shellAnswer(g.ws.members.admin.session, g.ws.host);
    const to = (route: string, key: string, labelKey: string, icon: string) => ({
      key,
      labelKey,
      to: `/settings/${route}`,
      icon,
    });
    expect(shell).toEqual({
      user: [
        { key: 'builder', labelKey: 'shell:builder', to: '/builder' },
        { key: 'print.outputs', labelKey: 'print:myFiles', to: '/outputs' },
      ],
      settings: [
        to('members', 'members', 'shell:members.menu', 'users'),
        to('organisation', 'organisation', 'shell:organisation.menu', 'network'),
        to('groups', 'groups', 'shell:userGroups.menu', 'users-round'),
        to('legal-entities', 'legal-entities', 'money:entities.menu', 'building-2'),
        to('currencies', 'currencies', 'money:currencies.menu', 'coins'),
        to('navigation', 'navigation', 'shell:navigation.menu', 'panel-left'),
        to('design', 'design', 'shell:design.menu', 'palette'),
        to('domain', 'domain', 'shell:domain.menu', 'globe'),
        to('email', 'email', 'shell:email.menu', 'mail'),
        to('connections', 'connections', 'connectors:menu', 'plug'),
        to('imports', 'imports', 'imports:menu', 'download'),
        to('scheduling', 'scheduling', 'meetings:settings.title', 'calendar-clock'),
        to('voice', 'voice', 'assistant:voice.page.menu', 'message-circle'),
        to('device', 'device', 'device:menu', 'smartphone'),
      ],
      menu: [
        {
          key: 'settings',
          labelKey: 'shell:settings.menu',
          to: '/settings',
          icon: 'settings',
          group: 'admin',
        },
      ],
      numbers: [],
      ask: true,
    });
  });

  it('is the same in device.open', async () => {
    await overrideFeatures(g.ws.tenantId, states(KEYS));
    const app = freshApp();
    for (const role of ['admin', 'viewer'] as const) {
      const { session } = g.ws.members[role];
      const opened = await app
        .as(session, g.ws.host)
        .call('device.open', { storeId: null, index: null });
      expect(opened.status, JSON.stringify(opened.data)).toBe(200);
      const { me } = opened.data as { me: { shell?: unknown } };
      expect(me.shell, role).toEqual(await shellAnswer(session, g.ws.host, app));
    }
  });

  it('is absent while the workspace is shut for non-payment, and there while it is read-only', async () => {
    const overdue = (days: number | null) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
           values ($1::uuid, $2, now())
           on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
          [g.ws.tenantId, days === null ? null : new Date(Date.now() - days * 86_400_000)],
        ),
      );
    const { session } = g.ws.members.admin;
    try {
      await overdue(31);
      const shut = await meOf(session, g.ws.host);
      expect(shut.locked).toBe(true);
      expect(shut).not.toHaveProperty('shell');
      await overdue(15);
      const readOnly = await meOf(session, g.ws.host);
      expect(readOnly.locked).toBe(false);
      expect(keysOf(readOnly.shell?.menu ?? [])).toBe('settings');
    } finally {
      await overdue(null);
    }
  });
});
