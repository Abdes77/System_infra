// `/templates/<id>`: one template with its published versions (number, date, author, how many
// tenants pin it), the button that opens its draft in the builder and the one that publishes it.
// Publishing writes a new immutable version and changes no tenant.
import { useTranslation } from '@erp/i18n';
import { Button, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { api, issuesOf, meQuery } from '../../api';
import { templateQuery, templateVersionsQuery } from './queries';

export function TemplatePage({ templateId }: { templateId: string }) {
  const { t, i18n } = useTranslation('admin');
  const queryClient = useQueryClient();
  const me = useQuery(meQuery());
  const template = useQuery({
    ...templateQuery(templateId),
    refetchOnMount: false,
    retryOnMount: false,
  });
  const versions = useQuery({
    ...templateVersionsQuery(templateId),
    refetchOnMount: false,
    retryOnMount: false,
  });
  const [notice, setNotice] = useState<{ kind: 'done' | 'failed'; text: string } | null>(null);
  const [issues, setIssues] = useState<{ path: string; code: string }[]>([]);

  const publish = useMutation({
    mutationFn: () => api.templates.publish({ templateId }),
    onSuccess: async (made) => {
      setIssues([]);
      setNotice({ kind: 'done', text: t('templatesPage.published', { version: made.version }) });
      await queryClient.invalidateQueries({ queryKey: ['templates'] });
    },
    onError: (error) => {
      setIssues(issuesOf(error));
      setNotice({ kind: 'failed', text: t('templatesPage.publishFailed') });
    },
  });

  if (template.isError) {
    return (
      <section role="alert" className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold">{t('templatesPage.notFound')}</h1>
        <Link to="/templates" className="underline">
          {t('templatesPage.back')}
        </Link>
      </section>
    );
  }
  const data = template.data;
  if (!data) return null;
  const canWrite = me.data?.permissions.includes('templates.write') === true;
  const next = (data.latestVersion ?? 0) + 1;
  const when = (iso: string | null) =>
    iso
      ? new Intl.DateTimeFormat(i18n.language, {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'UTC',
        }).format(new Date(iso))
      : '';

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Button asChild variant="link" className="px-0">
          <Link to="/templates">{t('templatesPage.back')}</Link>
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="me-auto text-xl font-semibold">{data.name}</h1>
        {canWrite ? (
          <>
            <Button asChild variant="outline">
              <Link to="/templates/$templateId/edit" params={{ templateId }}>
                {t('templatesPage.editDraft')}
              </Link>
            </Button>
            <Button
              type="button"
              disabled={!data.draftOpen || publish.isPending}
              onClick={() => {
                setNotice(null);
                publish.mutate();
              }}
            >
              {t('templatesPage.publish')}
            </Button>
          </>
        ) : null}
      </div>
      <dl className="grid gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-0.5">
          <dt className="text-sm text-muted-foreground">{t('templatesPage.key')}</dt>
          <dd data-slot="template-key">{data.key}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-sm text-muted-foreground">{t('templatesPage.latest')}</dt>
          <dd data-slot="template-latest">
            {data.latestVersion === null ? t('templatesPage.noVersion') : data.latestVersion}
          </dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-sm text-muted-foreground">{t('templatesPage.draft')}</dt>
          <dd data-slot="template-draft">
            {data.draftOpen ? t('templatesPage.draftOpen') : t('templatesPage.draftNone')}
          </dd>
        </div>
      </dl>
      {canWrite ? (
        <p className="m-0 text-sm text-muted-foreground">
          {t('templatesPage.draftHint', { version: next })}
        </p>
      ) : null}
      {notice ? (
        <p
          role={notice.kind === 'failed' ? 'alert' : 'status'}
          data-slot="template-notice"
          className={notice.kind === 'failed' ? 'text-sm text-destructive' : 'text-sm'}
        >
          {notice.text}
        </p>
      ) : null}
      {issues.length > 0 ? (
        <div role="alert" className="text-sm text-destructive">
          <p className="m-0 font-medium">{t('templatesPage.issuesTitle')}</p>
          <ul className="m-0 ps-5">
            {issues.map((i) => (
              <li key={`${i.path}:${i.code}`}>
                {i.path}: {i.code}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <h2 className="m-0 text-lg font-semibold">{t('templatesPage.versions')}</h2>
      {versions.isError ? (
        <p role="alert" data-slot="versions-failed" className="m-0 text-sm text-destructive">
          {t('templatesPage.versionsFailed')}
        </p>
      ) : null}
      {versions.data && versions.data.unread > 0 ? (
        <p role="alert" data-slot="versions-unread" className="m-0 text-sm text-destructive">
          {t('templatesPage.unread', { count: versions.data.unread })}
        </p>
      ) : null}
      <Table data-slot="template-versions">
        <TableHeader>
          <TableRow>
            <TableHead>{t('templatesPage.version')}</TableHead>
            <TableHead>{t('templatesPage.date')}</TableHead>
            <TableHead>{t('templatesPage.author')}</TableHead>
            <TableHead>{t('templatesPage.pinned')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {versions.data?.versions.map((v) => (
            <TableRow key={v.version} data-version={v.version} data-pinned={v.pinnedBy}>
              <TableCell>{v.version}</TableCell>
              <TableCell>{when(v.publishedAt)}</TableCell>
              <TableCell>
                {v.publishedBy ? (v.author ?? t('alerts.who.gone')) : t('templatesPage.noAuthor')}
              </TableCell>
              <TableCell>{v.pinnedBy}</TableCell>
            </TableRow>
          ))}
          {versions.data && versions.data.versions.length === 0 ? (
            <TableRow>
              <TableCell colSpan={4} className="text-center text-muted-foreground">
                {t('templatesPage.noVersions')}
              </TableCell>
            </TableRow>
          ) : null}
        </TableBody>
      </Table>
    </div>
  );
}
