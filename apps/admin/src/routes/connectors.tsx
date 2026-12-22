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
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('connectors')}</h1>
      {types.isError ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('connectorsPage.failed')}
        </p>
      ) : (
        <Table data-slot="connector-types">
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
                  {type.operations.map((op) => t(op.labelKey)).join(', ')}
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
