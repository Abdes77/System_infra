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
  closesPdf,
  grantName,
  isAboutRecord,
  type RoleExplain,
  roleNameOf,
  totalVerdictOf,
  verdictOf,
  verdictText,
} from './words';

/**
 * The roles that give an action on their own. Where the roles together allow it without a condition
 * (or on the record), those that do so alone: a role that gives less is not why the answer is "Yes".
 */
function givenBy(roles: readonly RoleExplain[], total: ActionExplain, onRecord: boolean) {
  const isYes = verdictOf(total, onRecord) === 'yes';
  return roles.filter((role) => {
    const own = role.actions.find((a) => a.action === total.action);
    return own?.allow === true && (!isYes || verdictOf(own, onRecord) === 'yes');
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

  const read = total.actions.find((a) => a.action === 'read');
  const rowOf = (action: ActionExplain) => {
    const verdict = totalVerdictOf(action, read, onRecord);
    const byWhom = () => {
      if (verdict === 'no' || verdict === 'depends') return '';
      const given = givenBy(roles, action, onRecord);
      if (given.length > 0) {
        return given.map((r) => roleNameOf(t, r.name, i18n.language)).join(', ');
      }
      // One of them may give it alone: the server does not say, so neither does the page.
      const isUnknown =
        isAboutRecord(action.action, onRecord) &&
        roles.some((r) =>
          r.actions.some((a) => a.action === action.action && a.allow && a.holds === null),
        );
      return t(isUnknown ? 'access:explain.roleDepends' : 'access:explain.together');
    };
    return {
      key: action.action,
      name: actionName(t, action.action),
      verdict,
      answer: verdictText(t, verdict),
      by: byWhom(),
      isLessened: verdict !== verdictOf(action, onRecord),
    };
  };
  const rows = total.actions.map(rowOf);
  const needsRead = rows.some((row) => row.isLessened) ? (
    <p className="text-sm text-muted-foreground">{t('access:explain.needsRead')}</p>
  ) : null;
  const exporting = total.actions.find((a) => a.action === 'export');
  const noPdf = closesPdf(read, exporting, roles) ? (
    <p className="text-sm text-muted-foreground">{t('access:explain.noPdf')}</p>
  ) : null;

  const list = () => (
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
  const table = () => (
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
                    {/* Under "depends" a role may well give it. */}
                    <span className="sr-only">
                      {row.verdict === 'no' ? t('access:explain.noRoleGives') : row.answer}
                    </span>
                  </>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
  return (
    <>
      {phone ? list() : table()}
      {needsRead}
      {noPdf}
    </>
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
