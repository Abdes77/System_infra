// Whose access a restore changes and what of it (QU19.7, QU19.8): people by their names, roles,
// pages and the like by the names of the configuration, and the public links that end. The report
// and the question before the start both draw it. Everything comes by props (QU19.20).
import { useTranslation } from '@erp/i18n';
import type { ReactNode } from 'react';
import { Folded, Section, shortId } from './report-parts';
import {
  changedConfig,
  changedRoles,
  type GiveBack,
  giveBackOf,
  listOf,
  numberOf,
  objectOf,
  type Part,
} from './report-read';

const PEOPLE = [
  'membersRemoved',
  'membersNotRestored',
  // Not the server's word: the start's question, for people whose return is not certain.
  'membersMayReturn',
  'membersGone',
  'membersRestored',
  'rolesLowered',
  'rolesRaised',
  'rolesKeptLive',
  'ownersKept',
  'tenantRolesChanged',
  'invitationsRemoved',
  'sessionsEnded',
] as const;

/** The parts whose ids are not people to name. */
const UNNAMED = new Set<string>(['invitationsRemoved', 'sessionsEnded']);

/** The kinds of configuration objects that have a word. */
const KINDS = new Set(['page', 'nav_item', 'view', 'data_source', 'field', 'role']);

type T = ReturnType<typeof useTranslation<'admin'>>['t'];

/** A role, page and so on in words: its kind and its name, or its short id. */
export const objectWords = (
  kind: string,
  id: string,
  names: Readonly<Record<string, string>>,
  t: T,
): string => {
  const name = names[id] ?? shortId(id);
  return KINDS.has(kind)
    ? t(`restore.report.object.${kind}`, { name })
    : t('restore.report.object.other', { kind, name });
};

export interface AccessProps {
  access: Part | null;
  /** The report's part `links`. */
  links: Part | null;
  members: readonly { userId: string; name: string }[];
  /** The names of configuration objects by id. */
  typeNames: Readonly<Record<string, string>>;
}

/** A member's name today; whoever is none has no name here. */
export const memberNames = (members: AccessProps['members'], t: T) => {
  const names = new Map(members.map((m) => [m.userId.toLowerCase(), m.name]));
  return (id: string) => names.get(id.toLowerCase()) ?? t('restore.report.formerMember');
};

export function AccessReport({ access, links, members, typeNames }: AccessProps) {
  const { t } = useTranslation('admin');
  const nameOf = memberNames(members, t);
  const rows: { key: string; count: number; items: { key: string; node: ReactNode }[] }[] = [];
  const of = access ?? {};
  for (const key of PEOPLE) {
    const ids = listOf(of[key]);
    if (ids === null) continue;
    const items = UNNAMED.has(key) ? [] : ids.map((id) => ({ key: id, node: nameOf(id) }));
    rows.push({ key, count: ids.length, items });
  }
  // What was done says more than what could have been.
  const giveBack = typeof of.appliedAt === 'string' ? null : giveBackOf(of);
  if (giveBack !== null) {
    rows.push({
      key: 'giveBack',
      count: giveBack.length,
      items: giveBack.map((one) => ({
        key: `${one.kind}:${one.userId}`,
        node: giveBackWords(one, nameOf(one.userId), t),
      })),
    });
  }
  if (Array.isArray(of.roleDefinitionsChanged)) {
    const roles = changedRoles(of);
    rows.push({
      key: 'roleDefinitionsChanged',
      count: roles.length,
      items: roles.map((role) => {
        const bound = (['apiKeys', 'portalUsers', 'webhookEndpoints'] as const)
          .filter((key) => (role[key] ?? 0) > 0)
          .map((key) => t(`restore.report.bound.${key}`, { count: role[key] ?? 0 }));
        const words = objectWords('role', role.id, typeNames, t);
        return { key: role.id, node: [words, ...bound].join(', ') };
      }),
    });
  }
  const units = listOf(of.orgUnitsChanged);
  if (units !== null) {
    rows.push({
      key: 'orgUnitsChanged',
      count: units.length,
      // The report has ids alone, and the units are the customer's own data.
      items: units.map((id) => ({
        key: id,
        node: t('restore.report.object.unit', { name: shortId(id) }),
      })),
    });
  }
  if (Array.isArray(of.configAccessChanged)) {
    const objects = changedConfig(of);
    rows.push({
      key: 'configAccessChanged',
      count: objects.length,
      items: objects.map(({ kind, id }) => ({
        key: id,
        node: objectWords(kind, id, typeNames, t),
      })),
    });
  }
  const revoked = numberOf(objectOf(links)?.revoked);
  if (revoked !== null) rows.push({ key: 'linksRevoked', count: revoked, items: [] });
  if (rows.length === 0) return null;
  return (
    <Section title={t('restore.report.accessTitle')}>
      <dl className="m-0 flex flex-col gap-2">
        {rows.map(({ key, count, items }) => (
          <div key={key} data-access={key}>
            <dt className="font-semibold">{t(`restore.report.access.${key}`)}</dt>
            <dd className="m-0">
              <p className="m-0">
                {count === 0 ? t('restore.report.none') : t(`restore.report.${key}`, { count })}
              </p>
              {items.length === 0 ? null : (
                <Folded items={items} label={t(`restore.report.access.${key}`)} />
              )}
            </dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function giveBackWords(one: GiveBack, name: string, t: T): string {
  return one.kind === 'member'
    ? t('restore.report.giveBackMember', { name, role: one.role })
    : t('restore.report.giveBackRaise', { name, from: one.from, to: one.to });
}
