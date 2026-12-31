// `me.shell` as the server answers it for a test's user: the entries of the settings pages, each
// only with its feature and grant (`null`: every member) (packages/server/src/procedures/*.ts), and the menu entry
// "Settings" while the list is not empty.
interface Who {
  features: readonly string[];
  grants: Readonly<Record<string, boolean>>;
}

const SETTINGS = [
  ['members', 'shell:members.menu', '/settings/members', 'core', 'manageMembers'],
  ['usage', 'billing:links.usage', '/settings/usage', 'core', 'manageMembers'],
  [
    'organisation',
    'shell:organisation.menu',
    '/settings/organisation',
    'org.units',
    'manageMembers',
  ],
  ['groups', 'shell:userGroups.menu', '/settings/groups', 'org.units', 'manageMembers'],
  [
    'legal-entities',
    'money:entities.menu',
    '/settings/legal-entities',
    'money.entities',
    'customize',
  ],
  ['currencies', 'money:currencies.menu', '/settings/currencies', 'money.currencies', 'customize'],
  ['modules', 'billing:links.modules', '/settings/modules', 'settings.module', 'customize'],
  ['domain', 'shell:domain.menu', '/settings/domain', 'domains.custom', 'customize'],
  ['portal', 'portalSettings:menu', '/settings/portal', 'portal', 'manageMembers'],
  ['portal-links', 'portalSettings:links.menu', '/settings/portal/links', 'portal.links', null],
  [
    'portal-domain',
    'portalSettings:domain.menu',
    '/settings/portal/domain',
    'portal.domains',
    'customize',
  ],
  ['email', 'shell:email.menu', '/settings/email', 'email.domains', 'customize'],
  [
    'connections',
    'connectors:menu',
    '/settings/connections',
    'connectors.core',
    'config.edit.workflows',
  ],
  ['channels', 'channels:menu.channels', '/settings/channels', 'inbox.core', 'customize'],
  ['imports', 'imports:menu', '/settings/imports', 'imports.scheduled', 'config.edit.workflows'],
  ['ai-replies', 'channels:menu.ai', '/settings/ai-replies', 'inbox.ai.reply', 'customize'],
  ['scheduling', 'meetings:settings.title', '/settings/scheduling', 'schedule.core', 'customize'],
  ['knowledge', 'channels:menu.knowledge', '/settings/knowledge', 'knowledge.core', 'customize'],
  ['voice', 'assistant:voice.page.menu', '/settings/voice', 'assistant.voice', null],
  ['shared', 'sharing:own.title', '/settings/shared', 'assistant.share', null],
  ['device', 'device:menu', '/settings/device', 'device.copy', 'customize'],
] as const;

/** The one entry that needs `settings.module` and one of three features. */
const personalFor = ({ features, grants }: Who) =>
  features.includes('settings.module') &&
  ['personal.layout', 'personal.fields', 'personal.pages'].some((key) => features.includes(key)) &&
  grants.customize === true
    ? [{ key: 'personal', labelKey: 'shell:personal.menu', to: '/settings/personal' }]
    : [];

export function shellFor({ features, grants }: Who) {
  const settings = SETTINGS.flatMap(([key, labelKey, to, feature, grant]) => [
    // In its place of the order: after the currencies, before the domain.
    ...(key === 'domain' ? personalFor({ features, grants }) : []),
    ...((feature === 'core' || features.includes(feature)) &&
    (grant === null || grants[grant] === true)
      ? [{ key, labelKey, to }]
      : []),
  ]);
  const menu = settings.length
    ? [
        {
          key: 'settings',
          labelKey: 'shell:settings.menu',
          to: '/settings',
          group: 'admin' as const,
        },
      ]
    : [];
  return { user: [], settings, menu, numbers: [], ask: false };
}

/** The `me` with the `shell` the server would answer for it. */
export const withShell = <T extends Who>(me: T) => ({ ...me, shell: shellFor(me) });
