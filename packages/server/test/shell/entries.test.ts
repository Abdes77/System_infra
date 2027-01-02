// `me.shell` of `me.get` and `device.open` (autobuild/steps/TUI01A-DESIGN.md section 3): exactly
// the entries the client's own conditions gave before the server decided them, over the four roles
// of the CRM workspace, each feature on and off, and each grant alone; nothing while the workspace
// is shut for non-payment. The expected keys are written out from `apps/client/src/views/shell.tsx`
// as it was, not computed; `scheduling` came later, with the page of TUI17, which had no entry, as did
// `legal-entities`, `currencies` and `imports` with those of TUI06, `voice` with that of TAS3,
// `shared` with that of TAS5, `usage` and `modules` with those of TUI08, `channels`, `ai-replies`
// and `knowledge` with those of TUI18, `sign-in` and `notifications` with part B of TUI01,
// `network` and `audit-log` with those of TUI02, `portal` with that of TUI23, and
// `workflows` with the page of TUI04S12. The menu entry `approvals` (TUI04S11) is every member's with
// `workflows.approvals`, with the number of the approvals that wait for them.
// `personal` came with the page of TUP5; its own cases are personal.test.ts.
// The menu entry `website-visitors` came with the page of TWS3S13: it needs both features of websites.
// `chat` with that of TUI16, and `print.outputs` ("My files") with that of TUI10: one entry of two
// features.
import type { FeatureKey } from '@erp/config';
import type { PublicPlan } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** The features the entries and the Ask button name, but `core`, which every workspace has. */
const KEYS = [
  'builder',
  'signin.policy',
  'org.units',
  'money.entities',
  'money.currencies',
  'settings.module',
  'personal.layout',
  'personal.fields',
  'personal.pages',
  'design.packs',
  'domains.custom',
  'portal',
  'portal.links',
  'portal.domains',
  'email.domains',
  'connectors.core',
  'inbox.core',
  'imports.scheduled',
  'inbox.ai.reply',
  'schedule.core',
  'knowledge.core',
  'assistant.voice',
  'assistant.share',
  'device.copy',
  'ai.chat',
  'notifications.inbox',
  'signin.network',
  'audit.log',
  'print.templates',
  'reports.export',
  'workflows.approvals',
  'workflows.core',
  'sites.core',
  'sites.tracking',
] as const satisfies readonly FeatureKey[];
type Key = (typeof KEYS)[number];

/** What an admin (`customize` and `manageMembers`) has with these features on. */
type Row = [on: string, features: readonly Key[], user: string, settings: string, ask: boolean];

const without = (key: Key) => KEYS.filter((k) => k !== key);
const ROWS: Row[] = [
  [
    'all',
    KEYS,
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  ['none', [], '', 'members usage', false],
  ['only builder', ['builder'], 'builder', 'members usage', false],
  ['only signin.policy', ['signin.policy'], '', 'members sign-in usage', false],
  ['only org.units', ['org.units'], '', 'members usage organisation groups', false],
  ['only money.entities', ['money.entities'], '', 'members usage legal-entities', false],
  ['only money.currencies', ['money.currencies'], '', 'members usage currencies', false],
  ['only settings.module', ['settings.module'], '', 'members usage navigation modules', false],
  ['only design.packs', ['design.packs'], '', 'members usage design', false],
  ['only domains.custom', ['domains.custom'], '', 'members usage domain', false],
  ['only portal', ['portal'], '', 'members usage portal', false],
  ['only portal.links', ['portal.links'], '', 'members usage portal-links', false],
  ['only portal.domains', ['portal.domains'], '', 'members usage portal-domain', false],
  ['only email.domains', ['email.domains'], '', 'members usage email', false],
  ['only connectors.core', ['connectors.core'], '', 'members usage connections', false],
  ['only inbox.core', ['inbox.core'], '', 'members usage channels', false],
  ['only imports.scheduled', ['imports.scheduled'], '', 'members usage imports', false],
  ['only inbox.ai.reply', ['inbox.ai.reply'], '', 'members usage ai-replies', false],
  ['only schedule.core', ['schedule.core'], '', 'members usage scheduling', false],
  ['only knowledge.core', ['knowledge.core'], '', 'members usage knowledge', false],
  ['only assistant.voice', ['assistant.voice'], '', 'members usage voice', false],
  ['only assistant.share', ['assistant.share'], '', 'members usage shared', false],
  ['only device.copy', ['device.copy'], '', 'members usage device', false],
  ['only ai.chat', ['ai.chat'], 'chat', 'members usage', true],
  ['only notifications.inbox', ['notifications.inbox'], '', 'members usage', false],
  ['only print.templates', ['print.templates'], 'print.outputs', 'members usage', false],
  ['only reports.export', ['reports.export'], 'print.outputs', 'members usage', false],
  ['only workflows.approvals', ['workflows.approvals'], '', 'members usage', false],
  ['only workflows.core', ['workflows.core'], '', 'members usage workflows', false],
  ['only sites.core', ['sites.core'], '', 'members usage', false],
  ['only sites.tracking', ['sites.tracking'], '', 'members usage', false],
  ['only both of websites', ['sites.core', 'sites.tracking'], '', 'members usage', false],
  [
    'all but workflows.core',
    without('workflows.core'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge voice shared device',
    true,
  ],
  [
    'all but workflows.approvals',
    without('workflows.approvals'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but builder',
    without('builder'),
    'chat print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but signin.policy',
    without('signin.policy'),
    'chat builder print.outputs',
    'members network audit-log usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but org.units',
    without('org.units'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but money.entities',
    without('money.entities'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but money.currencies',
    without('money.currencies'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but settings.module',
    without('settings.module'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but design.packs',
    without('design.packs'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but domains.custom',
    without('domains.custom'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but portal',
    without('portal'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but portal.links',
    without('portal.links'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but portal.domains',
    without('portal.domains'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but email.domains',
    without('email.domains'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but connectors.core',
    without('connectors.core'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but inbox.core',
    without('inbox.core'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but imports.scheduled',
    without('imports.scheduled'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but inbox.ai.reply',
    without('inbox.ai.reply'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but schedule.core',
    without('schedule.core'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies knowledge workflows voice shared device',
    true,
  ],
  [
    'all but knowledge.core',
    without('knowledge.core'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling workflows voice shared device',
    true,
  ],
  [
    'all but assistant.voice',
    without('assistant.voice'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows shared device',
    true,
  ],
  [
    'all but assistant.share',
    without('assistant.share'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice device',
    true,
  ],
  [
    'all but device.copy',
    without('device.copy'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared',
    true,
  ],
  [
    'all but ai.chat',
    without('ai.chat'),
    'builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    false,
  ],
  [
    'all but print.templates',
    without('print.templates'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but reports.export',
    without('reports.export'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but print.templates and reports.export',
    KEYS.filter((k) => k !== 'print.templates' && k !== 'reports.export'),
    'chat builder',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but notifications.inbox',
    without('notifications.inbox'),
    'chat builder print.outputs',
    'members network audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  ['only signin.network', ['signin.network'], '', 'members network usage', false],
  ['only audit.log', ['audit.log'], '', 'members audit-log usage', false],
  [
    'all but audit.log',
    without('audit.log'),
    'chat builder print.outputs',
    'members network sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
  [
    'all but signin.network',
    without('signin.network'),
    'chat builder print.outputs',
    'members audit-log sign-in usage organisation groups legal-entities currencies navigation modules personal design domain portal portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
    true,
  ],
];

/** With every feature on, what a role with this one grant has (`customize` implies `config.*`). */
const OF_GRANT: Record<GrantSet, [user: string, settings: string]> = {
  none: ['chat print.outputs', 'portal-links voice shared'],
  customize: [
    'chat builder print.outputs',
    'legal-entities currencies navigation modules personal design domain portal-links portal-domain email connections channels imports ai-replies scheduling knowledge workflows voice shared device',
  ],
  manageMembers: [
    'chat print.outputs',
    'members network audit-log sign-in usage organisation groups portal portal-links voice shared',
  ],
  'config.edit.pages': ['chat builder print.outputs', 'portal-links voice shared'],
  'config.edit.data': ['chat builder print.outputs', 'portal-links voice shared'],
  'config.edit.workflows': [
    'chat builder print.outputs',
    'portal-links connections imports workflows voice shared',
  ],
  'config.edit.roles': ['chat builder print.outputs', 'portal-links voice shared'],
  'config.publish': ['chat builder print.outputs', 'portal-links voice shared'],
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
        // The entries without a right: the chat, and every member's own files, links, recordings and
        // shares.
        const files = on.includes('print.templates') || on.includes('reports.export');
        const mine = [
          ...(on.includes('ai.chat') ? ['chat'] : []),
          ...(files ? ['print.outputs'] : []),
        ].join(' ');
        const own = [
          ...(on.includes('portal.links') ? ['portal-links'] : []),
          ...(on.includes('assistant.voice') ? ['voice'] : []),
          ...(on.includes('assistant.share') ? ['shared'] : []),
        ].join(' ');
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
          user: admin ? user : mine,
          settings: admin ? settings : own,
          // "Approvals" and the own notifications for every member; no "Settings" for a member who has none.
          menu: [
            ...(on.includes('workflows.approvals') ? ['approvals'] : []),
            ...(admin && on.includes('sites.core') && on.includes('sites.tracking')
              ? ['website-visitors']
              : []),
            ...(on.includes('notifications.inbox') ? ['notifications'] : []),
            ...(admin || own !== '' ? ['settings'] : []),
          ].join(' '),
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
        [
          'approvals',
          ...(set === 'customize' ? ['website-visitors'] : []),
          'notifications',
          ...(settings === '' ? [] : ['settings']),
        ].join(' '),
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
        { key: 'chat', labelKey: 'shell:chat.menu', to: '/chat' },
        { key: 'builder', labelKey: 'shell:builder', to: '/builder' },
        { key: 'print.outputs', labelKey: 'print:myFiles', to: '/outputs' },
      ],
      settings: [
        to('members', 'members', 'shell:members.menu', 'users'),
        to('network', 'network', 'access:network.menu', 'shield'),
        to('audit-log', 'audit-log', 'access:audit.menu', 'clipboard-list'),
        to('sign-in', 'sign-in', 'signin:menu', 'shield'),
        to('usage', 'usage', 'billing:links.usage', 'gauge'),
        to('organisation', 'organisation', 'shell:organisation.menu', 'network'),
        to('groups', 'groups', 'shell:userGroups.menu', 'users-round'),
        to('legal-entities', 'legal-entities', 'money:entities.menu', 'building-2'),
        to('currencies', 'currencies', 'money:currencies.menu', 'coins'),
        to('navigation', 'navigation', 'shell:navigation.menu', 'panel-left'),
        to('modules', 'modules', 'billing:links.modules', 'boxes'),
        to('personal', 'personal', 'shell:personal.menu', 'pen-line'),
        to('design', 'design', 'shell:design.menu', 'palette'),
        to('domain', 'domain', 'shell:domain.menu', 'globe'),
        to('portal', 'portal', 'portalSettings:menu', 'handshake'),
        to('portal/links', 'portal-links', 'portalSettings:links.menu', 'share-2'),
        to('portal/domain', 'portal-domain', 'portalSettings:domain.menu', 'globe'),
        to('email', 'email', 'shell:email.menu', 'mail'),
        to('connections', 'connections', 'connectors:menu', 'plug'),
        to('channels', 'channels', 'channels:menu.channels', 'messages-square'),
        to('imports', 'imports', 'imports:menu', 'download'),
        to('ai-replies', 'ai-replies', 'channels:menu.ai', 'bot'),
        to('scheduling', 'scheduling', 'meetings:settings.title', 'calendar-clock'),
        to('knowledge', 'knowledge', 'channels:menu.knowledge', 'book-open'),
        to('workflows', 'workflows', 'workflows:menu', 'workflow'),
        to('voice', 'voice', 'assistant:voice.page.menu', 'message-circle'),
        to('shared', 'shared', 'sharing:own.title', 'share-2'),
        to('device', 'device', 'device:menu', 'smartphone'),
      ],
      menu: [
        {
          key: 'approvals',
          labelKey: 'workflows:approvals.menu',
          to: '/approvals',
          icon: 'clipboard-list',
        },
        {
          key: 'website-visitors',
          labelKey: 'sites:visitors.menu',
          to: '/websites/visitors',
          icon: 'globe',
          group: 'admin',
        },
        {
          key: 'notifications',
          labelKey: 'notifications:menu',
          to: '/inbox',
          icon: 'bell',
        },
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

  it('counts at "Approvals" what waits for each role, and draws no number without one', async () => {
    await overrideFeatures(g.ws.tenantId, states(KEYS));
    const app = freshApp();
    const asOwner = (sql: string, params: unknown[]) =>
      withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [g.ws.tenantId]);
        await c.query(sql, params);
        await c.query('commit');
      });
    const id = newId();
    for (const role of ROLE_NAMES) {
      const { session, userId } = g.ws.members[role];
      const numbers = async () => (await shellAnswer(session, g.ws.host, app)).numbers;
      expect(await numbers(), role).toEqual([]);
      await asOwner(
        `insert into tenant.workflow_approvals
           (tenant_id, id, run_id, step_run_id, workflow_id, title, mode)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, '{"en":"A"}', 'any')`,
        [g.ws.tenantId, id, newId(), newId(), newId()],
      );
      await asOwner(
        `insert into tenant.workflow_approval_assignees (tenant_id, approval_id, user_id, added_by)
         values ($1::uuid, $2::uuid, $3::uuid, 'step')`,
        [g.ws.tenantId, id, userId],
      );
      try {
        expect(await numbers(), role).toEqual([
          { key: 'approvals', count: 1, textKey: 'workflows:approvals.count' },
        ]);
      } finally {
        await asOwner(
          'delete from tenant.workflow_approval_assignees where tenant_id = $1::uuid and approval_id = $2::uuid',
          [g.ws.tenantId, id],
        );
        await asOwner(
          'delete from tenant.workflow_approvals where tenant_id = $1::uuid and id = $2::uuid',
          [g.ws.tenantId, id],
        );
      }
    }
  }, 60_000);
  it('shows the customer portal locked while a public plan has it, to who could use it', async () => {
    const plan: PublicPlan = {
      key: 'with-portal',
      name: 'With portal',
      description: { en: 'With portal' },
      seatMin: 1,
      seatMax: null,
      sort: 1,
      features: ['core', 'portal'],
      limits: {},
    };
    const lockOf = async (role: (typeof ROLE_NAMES)[number]) =>
      (await shellAnswer(g.ws.members[role].session, g.ws.host)).settings.filter(
        (e) => e.key === 'portal',
      );
    await overrideFeatures(g.ws.tenantId, states(without('portal')));
    try {
      expect(await lockOf('admin')).toEqual([]);
      setPublicPlansForTests(async () => [plan]);
      for (const role of ROLE_NAMES) {
        expect(await lockOf(role), role).toEqual(
          role === 'admin'
            ? [
                {
                  key: 'portal',
                  labelKey: 'portalSettings:menu',
                  to: '/module/portal',
                  icon: 'handshake',
                  locked: 'plan',
                },
              ]
            : [],
        );
      }
      await overrideFeatures(g.ws.tenantId, states(KEYS));
      expect((await lockOf('admin'))[0]).not.toHaveProperty('locked');
    } finally {
      setPublicPlansForTests(async () => []);
    }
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
      expect(keysOf(readOnly.shell?.menu ?? [])).toBe(
        'approvals website-visitors notifications settings',
      );
    } finally {
      await overdue(null);
    }
  });
});
