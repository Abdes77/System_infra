// What was deleted since the moment of a restore and would come back (QU19.7): how much of what, by
// what the server counted. The report and the question before the start both draw it. Everything
// comes by props (QU19.20).
import { useTranslation } from '@erp/i18n';
import { Folded, Ids, Section, shortId } from './report-parts';
import { asksDeleted, asksFiles, type Deleted, numberOf, type Part } from './report-read';

type TypeNames = Readonly<Record<string, string>>;

/** How many records, of which types, how many comments and how many files. */
export function DeletedCounts({ deleted, typeNames }: { deleted: Deleted; typeNames: TypeNames }) {
  const { t } = useTranslation('admin');
  const { records } = deleted;
  if (!asksDeleted(deleted) && !asksFiles(deleted)) {
    return <p className="m-0">{t('restore.report.deletedNone')}</p>;
  }
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {(['records', 'comments', 'files'] as const).map((kind) => {
        const { total } = deleted[kind];
        if (total === 0) return null;
        return (
          <div key={kind} data-deleted={kind}>
            <p className="m-0">
              {total === null
                ? t(`restore.report.deletedUnknown.${kind}`)
                : t(`restore.report.deleted.${kind}`, { count: total })}
            </p>
            {kind === 'records' && records.byType.length > 0 ? (
              <Folded
                label={t('restore.report.deletedByType')}
                items={records.byType.map(([id, count]) => ({
                  key: id,
                  node: t('restore.report.ofType', { name: typeNames[id] ?? shortId(id), count }),
                }))}
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** The part of the report. After the exchange it also says how much stayed deleted. */
export function DeletedReport({
  deleted,
  report,
  preview,
  typeNames,
}: {
  deleted: Deleted | null;
  report: Part;
  preview: boolean;
  typeNames: TypeNames;
}) {
  const { t } = useTranslation('admin');
  const kept = numberOf(report.keptDeleted);
  const along = numberOf(report.keptAlong);
  const comments = numberOf(report.keptComments);
  if (deleted === null && kept === null && comments === null) return null;
  const over = kept !== null || comments !== null;
  return (
    <Section title={t('restore.report.deletedTitle')} slot="report-deleted">
      {deleted === null ? null : <DeletedCounts deleted={deleted} typeNames={typeNames} />}
      {over ? (
        <div data-slot="report-kept">
          {kept === null ? null : (
            <p className="m-0">
              {kept === 0
                ? t('restore.report.keptDeletedNone')
                : t('restore.report.keptDeleted', { count: kept })}
            </p>
          )}
          {along === null || along === 0 ? null : (
            <p className="m-0">{t('restore.report.keptAlong', { count: along })}</p>
          )}
          {comments === null ? null : (
            <p className="m-0">
              {comments === 0
                ? t('restore.report.keptCommentsNone')
                : t('restore.report.keptComments', { count: comments })}
            </p>
          )}
        </div>
      ) : null}
      {/* Before the start only: in a restore that was started the choice is made. */}
      {preview && deleted !== null && asksDeleted(deleted) ? (
        <>
          <p className="m-0">{t('restore.report.deletedChoice')}</p>
          <p className="m-0">{t('restore.report.deletedAsk')}</p>
        </>
      ) : null}
      {preview && deleted !== null && asksFiles(deleted) ? (
        <p className="m-0">{t('restore.report.filesAsk')}</p>
      ) : null}
      {over && deleted !== null && asksFiles(deleted) ? (
        <p className="m-0">{t('restore.report.filesAgain')}</p>
      ) : null}
      {deleted === null
        ? null
        : (['records', 'comments', 'files'] as const).map((kind) => (
            <Ids
              key={kind}
              ids={deleted[kind].ids}
              total={deleted[kind].total}
              label={t(`restore.report.deletedIds.${kind}`)}
            />
          ))}
    </Section>
  );
}
