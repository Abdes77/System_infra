// `/connectors`: the kinds of outside systems the platform has approved, from the code registry.
import { useTranslation } from '@erp/i18n';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';

export function ConnectorsPage() {
  const { t } = useTranslation('admin');
  const types = useQuery({
    queryKey: ['connectorTypes'],
    queryFn: () => api.connectorTypes.list(),
  });
  return (
    // `contain-inline-size`: the page never grows past its place beside the side navigation, so a
    // table wider than that place scrolls in its own container and not with the whole window.
    <div className="flex flex-col gap-4 contain-inline-size">
      <h1 className="text-xl font-semibold">{t('connectors')}</h1>
      {types.isError ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('connectorsPage.failed')}
        </p>
      ) : (
        // The lists of hosts and operations wrap, so a type with many of them makes its row higher and
        // not the table wider. Where the window is too narrow even so, the table scrolls sideways:
        // it holds nothing to focus, so it takes the focus itself and the arrow keys scroll it.
        <Table
          data-slot="connector-types"
          aria-label={t('connectors')}
          tabIndex={0}
          className="focus-visible:-outline-offset-2"
        >
          <TableHeader>
            <TableRow>
              <TableHead>{t('connectorsPage.name')}</TableHead>
              <TableHead>{t('connectorsPage.key')}</TableHead>
              <TableHead>{t('connectorsPage.feature')}</TableHead>
              <TableHead>{t('connectorsPage.hosts')}</TableHead>
              <TableHead>{t('connectorsPage.operations')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(types.data?.types ?? []).map((type) => (
              <TableRow key={type.key} data-connector={type.key}>
                <TableCell>{t(type.nameKey)}</TableCell>
                <TableCell>{type.key}</TableCell>
                <TableCell>{type.feature}</TableCell>
                {/* Hosts and operations are lists: they wrap, so the table does not scroll sideways. */}
                <TableCell className="whitespace-normal">
                  {'fixed' in type.hosts
                    ? type.hosts.fixed.join(', ')
                    : t('connectorsPage.fromBaseUrl')}
                </TableCell>
                <TableCell className="whitespace-normal">
                  <span className="block min-w-64">
                    {type.operations.map((op) => t(op.labelKey)).join(', ')}
                  </span>
                </TableCell>
              </TableRow>
            ))}
            {types.isPending ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground">
                  <span role="status">{t('common:loading')}</span>
                </TableCell>
              </TableRow>
            ) : null}
            {types.data && types.data.types.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground">
                  {t('connectorsPage.empty')}
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
