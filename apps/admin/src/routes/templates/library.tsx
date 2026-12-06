// `/templates`: the template library. Every template with its newest published version and whether
// a draft is open; staff who may write also see the button that creates one.
import { useTranslation } from '@erp/i18n';
import { Input, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { meQuery } from '../../api';
import { CreateTemplate } from './create';
import { templatesQuery } from './queries';

export function LibraryPage() {
  const { t } = useTranslation('admin');
  const me = useQuery(meQuery());
  const list = useQuery(templatesQuery());
  const [search, setSearch] = useState('');
  const canCreate = me.data?.permissions.includes('templates.write') === true;
  const needle = search.trim().toLowerCase();
  const shown = (list.data?.templates ?? []).filter(
    (x) =>
      needle === '' ||
      x.key.toLowerCase().includes(needle) ||
      x.name.toLowerCase().includes(needle),
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{t('templates')}</h1>
        {canCreate ? <CreateTemplate /> : null}
      </div>
      <Input
        type="search"
        aria-label={t('templatesPage.search')}
        placeholder={t('templatesPage.search')}
        className="max-w-sm"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('templatesPage.name')}</TableHead>
            <TableHead>{t('templatesPage.key')}</TableHead>
            <TableHead>{t('templatesPage.latest')}</TableHead>
            <TableHead>{t('templatesPage.draft')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((template) => (
            <TableRow key={template.id} data-template={template.key}>
              <TableCell>
                <Link
                  to="/templates/$templateId"
                  params={{ templateId: template.id }}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {template.name}
                </Link>
              </TableCell>
              <TableCell>{template.key}</TableCell>
              <TableCell>
                {template.latestVersion === null
                  ? t('templatesPage.noVersion')
                  : template.latestVersion}
              </TableCell>
              <TableCell>
                {template.draftOpen ? t('templatesPage.draftOpen') : t('templatesPage.draftNone')}
              </TableCell>
            </TableRow>
          ))}
          {list.data && shown.length === 0 ? (
            <TableRow>
              <TableCell colSpan={4} className="text-center text-muted-foreground">
                {t('templatesPage.none')}
              </TableCell>
            </TableRow>
          ) : null}
        </TableBody>
      </Table>
    </div>
  );
}
