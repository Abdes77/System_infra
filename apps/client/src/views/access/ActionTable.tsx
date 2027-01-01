// What the person may do, all roles together (QU02.7): each action with its answer and the roles
// that give it, then the rights in the workspace. A table, on a phone a list.
import { useTranslation } from '@erp/i18n';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useIsMobile,
} from '@erp/ui';
import {
  type ActionExplain,
  actionName,
  grantName,
  type RoleExplain,
  roleNameOf,
  type Verdict,
  verdictOf,
  verdictText,
} from './words';

/** The roles that give an action on their own; none under an answer that is not a yes. */
function givenBy(
  roles: readonly RoleExplain[],
  action: string,
  verdict: Verdict,
  onRecord: boolean,
): RoleExplain[] {
  if (verdict === 'no' || verdict === 'depends') return [];
  return roles.filter((role) => {
    const own = role.actions.find((a) => a.action === action);
    return own?.allow === true && (!onRecord || own.holds === true);
  });
}

export function ActionTable({
  total,
  roles,
  onRecord,
  caption,
}: {
  total: RoleExplain;
  roles: readonly RoleExplain[];
  onRecord: boolean;
  caption: string;
}) {
  const { t, i18n } = useTranslation(['access', 'builder']);
  const phone = useIsMobile();

  const rowOf = (action: ActionExplain) => {
    const verdict = verdictOf(action, onRecord);
    const given = givenBy(roles, action.action, verdict, onRecord);
    const names = given.map((r) => roleNameOf(t, r.name, i18n.language)).join(', ');
    const together = onRecord && verdict === 'yes' && given.length === 0;
    return {
      key: action.action,
      name: actionName(t, action.action),
      verdict,
      answer: verdictText(t, verdict),
      by: together ? t('access:explain.together') : names,
    };
  };
  const rows = total.actions.map(rowOf);

  if (phone) {
    return (
      <ul aria-label={caption} data-slot="access-result" className="flex flex-col gap-2">
        {rows.map((row) => (
          <li
            key={row.key}
            data-action={row.key}
            className="flex flex-col rounded-lg border bg-card p-3 text-sm text-card-foreground wrap-anywhere"
          >
            <span className="font-semibold">{row.name}</span>
            <span data-slot="access-verdict">{row.answer}</span>
            {row.by ? (
              <span className="text-muted-foreground">
                {t('access:explain.named', { name: t('access:explain.givenBy'), what: row.by })}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div data-slot="access-result" className="rounded-lg border bg-card text-card-foreground">
      <Table>
        <TableCaption className="sr-only">{caption}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>{t('access:explain.action')}</TableHead>
            <TableHead>{t('access:explain.answer')}</TableHead>
            <TableHead>{t('access:explain.givenBy')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.key} data-action={row.key}>
              <TableHead scope="row">{row.name}</TableHead>
              <TableCell data-slot="access-verdict" className="whitespace-normal">
                {row.answer}
              </TableCell>
              <TableCell className="whitespace-normal">
                {row.by || (
                  <>
                    <span aria-hidden="true">—</span>
                    <span className="sr-only">{t('access:explain.noRoleGives')}</span>
                  </>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** The rights in the workspace, each with the roles that give it. */
export function Rights({ total, roles }: { total: RoleExplain; roles: readonly RoleExplain[] }) {
  const { t, i18n } = useTranslation(['access', 'builder']);
  if (total.grants.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('access:explain.noRights')}</p>;
  }
  return (
    <ul data-slot="access-rights" className="list-disc ps-6 text-sm">
      {total.grants.map((grant) => (
        <li key={grant}>
          {t('access:explain.named', {
            name: grantName(t, grant),
            what: roles
              .filter((r) => r.grants.includes(grant))
              .map((r) => roleNameOf(t, r.name, i18n.language))
              .join(', '),
          })}
        </li>
      ))}
    </ul>
  );
}
