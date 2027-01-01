// One role of the person, in words (QU02.7): each action with its answer, what limits it (the
// condition and the links), how many the names in a condition stand for, the fields the role hides
// and why, and the rules the engine refused.
import { ConditionWords } from '@erp/builder/condition/words';
import { text, useTranslation } from '@erp/i18n';
import { Alert, AlertDescription } from '@erp/ui';
import { Link } from '@tanstack/react-router';
import { useId } from 'react';
import {
  type ActionExplain,
  actionName,
  fieldName,
  isAboutRecord,
  nodeOf,
  type RecordType,
  type RoleExplain,
  roleNameOf,
  tagName,
  type useConditionNames,
  verdictOf,
  verdictText,
} from './words';

type Names = ReturnType<typeof useConditionNames>;

/** What limits an action: the condition in words, the links, and what neither of them says. */
export function RuleWords({
  action,
  type,
  types,
  names,
  onRecord,
}: {
  action: ActionExplain;
  type: RecordType | undefined;
  types: readonly RecordType[];
  names: Names;
  /** About one record: each link says whether the action is allowed on it through the link. */
  onRecord: boolean;
}) {
  const { t, i18n } = useTranslation(['access', 'builder', 'records']);
  if (action.condition === 'none') return null;
  const node = nodeOf(action);
  const { branches } = action;
  if (node === null && branches.length === 0) {
    return <p data-slot="access-other">{t('access:explain.other')}</p>;
  }
  const linkWords = (branch: ActionExplain['branches'][number]) => {
    if (branch.field === null) return t('access:explain.linkHidden');
    const field = fieldName(t, type, branch.field, i18n.language);
    if (branch.action !== 'update') return t('access:explain.link', { field });
    const targetId = type?.fields.find((f) => f.id === branch.field)?.targetTypeId;
    const target = text(types.find((x) => x.id === targetId)?.name, i18n.language);
    return t('access:explain.linkUpdate', {
      field,
      target: target || t('access:explain.aRecord'),
    });
  };
  return (
    <div data-slot="access-rule" className="flex min-w-0 flex-col gap-1">
      {node === null ? null : (
        <>
          <p className="text-muted-foreground">{t('access:explain.when')}</p>
          <ConditionWords node={node} names={names} />
        </>
      )}
      {branches.length === 0 ? null : (
        <>
          {node === null ? null : <p>{t('access:explain.and')}</p>}
          {/* One link is enough (permissions.md §3.2). */}
          {branches.length > 1 ? <p>{t('access:explain.anyLink')}</p> : null}
          <ul data-slot="access-links" className="list-disc ps-6">
            {branches.map((branch, i) => (
              // A link has no identity but its place.
              <li key={i} className="wrap-anywhere">
                {linkWords(branch)}
                {isAboutRecord(action.action, onRecord) && action.allow ? (
                  <span className="text-muted-foreground">
                    {' '}
                    (
                    {branch.holds === null
                      ? t('access:explain.linkDepends')
                      : branch.holds
                        ? t('access:explain.linkYes')
                        : t('access:explain.linkNo')}
                    )
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
      {action.condition === 'other' ? (
        <p data-slot="access-other">{t('access:explain.andOther')}</p>
      ) : null}
    </div>
  );
}

/** The most ids one condition takes; a larger size is said as "more than" it. */
const SIZE_MAX = 10_000;

const NOUN: Readonly<Record<string, 'units' | 'people' | 'groups' | 'records'>> = {
  'user.orgUnits': 'units',
  'user.orgUnitsBelow': 'units',
  'user.primaryOrgUnit': 'units',
  'user.colleagues': 'people',
  'user.groups': 'groups',
  'user.portalRecord': 'records',
};

/** Hidden fields by name with the reason; one entry stands for those the reader cannot see. */
export function HiddenList({
  hidden,
  type,
}: {
  hidden: RoleExplain['hidden'];
  type: RecordType | undefined;
}) {
  const { t, i18n } = useTranslation(['access', 'builder', 'records']);
  return (
    <ul data-slot="access-hidden" className="list-disc ps-6">
      {hidden.map((entry) => {
        if (entry.field === null) return <li key="">{t('access:explain.unseenFields')}</li>;
        const reason =
          entry.reason === 'explicit'
            ? t('access:explain.reason.explicit')
            : entry.reason === 'tag'
              ? t('access:explain.reason.tag', { tag: tagName(t, entry.tag ?? '') })
              : entry.reason === 'formula'
                ? t('access:explain.reason.formula')
                : '';
        const name = fieldName(t, type, entry.field, i18n.language);
        return (
          <li key={entry.field} className="wrap-anywhere">
            {reason ? t('access:explain.named', { name, what: reason }) : name}
          </li>
        );
      })}
    </ul>
  );
}

/** A rule the engine refused allows nothing: said as a warning, with what to do. */
export function Refusals({
  refusals,
  together = false,
}: {
  refusals: RoleExplain['refusals'];
  /** Refused only for all roles together. */
  together?: boolean;
}) {
  const { t } = useTranslation(['access', 'builder']);
  return refusals.map(({ action, code }) => (
    <Alert key={action} variant="destructive">
      <AlertDescription>
        <p className="font-semibold">
          {t(together ? 'access:explain.refusal.together' : 'access:explain.refusal.nothing', {
            action: actionName(t, action),
          })}
        </p>
        <p>{t(`access:explain.refusal.${code}`)}</p>
      </AlertDescription>
    </Alert>
  ));
}

export function RoleCard({
  role,
  type,
  types,
  names,
  onRecord,
  canBuild,
}: {
  role: RoleExplain;
  type: RecordType | undefined;
  types: readonly RecordType[];
  names: Names;
  onRecord: boolean;
  /** Whether the reader may open the builder. */
  canBuild: boolean;
}) {
  const { t, i18n } = useTranslation(['access', 'builder', 'records']);
  const id = useId();
  const name = roleNameOf(t, role.name, i18n.language);
  const number = new Intl.NumberFormat(i18n.language);
  const sizeOf = (variable: string, size: number) => {
    const noun = NOUN[variable] ?? 'records';
    return size > SIZE_MAX
      ? t(`access:explain.more.${noun}`, { n: number.format(SIZE_MAX) })
      : t(`access:explain.size.${noun}`, { count: size, n: number.format(size) });
  };
  return (
    <section
      aria-labelledby={id}
      data-role={role.roleId ?? undefined}
      className="flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-4 text-sm text-card-foreground"
    >
      <h2 id={id} className="text-base font-bold wrap-anywhere">
        {name}
      </h2>
      <ul className="flex flex-col gap-2">
        {role.actions.map((action) => (
          <li key={action.action} data-action={action.action} className="min-w-0">
            <p>
              <span className="font-semibold">{actionName(t, action.action)}</span>
              {': '}
              <span data-slot="access-verdict">{verdictText(t, verdictOf(action, onRecord))}</span>
            </p>
            <div className="ps-6">
              <RuleWords
                action={action}
                type={type}
                types={types}
                names={names}
                onRecord={onRecord}
              />
            </div>
          </li>
        ))}
      </ul>
      {role.variables.length === 0 ? null : (
        <div data-slot="access-sizes">
          <h3 className="font-semibold">{t('access:explain.sizes')}</h3>
          <ul className="list-disc ps-6">
            {role.variables.map((v) => (
              <li key={v.name}>
                {t('access:explain.named', {
                  name: names.variables[v.name] ?? t('builder:condition.gone.variable'),
                  what: sizeOf(v.name, v.size),
                })}
              </li>
            ))}
          </ul>
        </div>
      )}
      {role.hidden.length === 0 ? null : (
        <div>
          <h3 className="font-semibold">{t('access:explain.hiddenByRole')}</h3>
          <HiddenList hidden={role.hidden} type={type} />
        </div>
      )}
      <Refusals refusals={role.refusals} />
      {canBuild ? (
        <p>
          {/* The builder has no address for one role. */}
          <Link to={'/builder' as string} className="underline">
            {t('access:explain.openRole')}
          </Link>
        </p>
      ) : null}
    </section>
  );
}
