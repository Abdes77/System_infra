// The report of a restore run in plain words (QU19.7): counts and ids as the server sends them,
// with names where the caller has them, first what a person must look at. A part that the server did
// not send is left out, never shown as zero. Everything comes by props (QU19.20); the run page of
// S09 draws it too.
import { useTranslation } from '@erp/i18n';
import { AccessReport } from './access-view';
import { DeletedReport } from './deleted-view';
import { Folded, Ids, Section, shortId } from './report-parts';
import { countsOf, deletedOf, listOf, numberOf, objectOf, type Part } from './report-read';

export interface RestoreReportProps {
  run: { report: unknown; dryRun?: boolean };
  /** The customer's members today. */
  members: readonly { userId: string; name: string }[];
  /**
   * The names of record types, and of roles, pages and other objects of the configuration, by id;
   * one without a name is shown by its short id.
   */
  typeNames: Readonly<Record<string, string>>;
}

export function RestoreReport({ run, members, typeNames }: RestoreReportProps) {
  const { t } = useTranslation('admin');
  const report = objectOf(run.report) ?? {};
  const tables = objectOf(report.tables);
  const records = objectOf(report.records);
  const changed = countsOf(report.changedRecords);
  const keepLive = objectOf(report.keepLive);
  const outbox = objectOf(report.outbox);
  const setAside = numberOf(outbox?.setAside);
  const topics = countsOf(outbox?.byTopic) ?? [];
  const reopened = numberOf(outbox?.reopened) ?? 0;
  const objects = objectOf(report.objects);
  const schema = objectOf(report.schema);

  const count = (key: string, n: number) =>
    n === 0 ? t('restore.report.none') : t(`restore.report.${key}`, { count: n });

  const migrations = listOf(schema?.migrationsSince);
  const steps = listOf(schema?.onlineStepsSince);
  const changes =
    migrations === null && steps === null ? null : (migrations?.length ?? 0) + (steps?.length ?? 0);
  const missing = numberOf(objects?.missing);
  const newer = numberOf(objects?.newerKept);

  return (
    <div data-slot="restore-report" className="flex min-w-0 flex-col gap-4 text-sm">
      <DeletedReport
        deleted={deletedOf(report)}
        report={report}
        preview={run.dryRun === true}
        typeNames={typeNames}
      />
      <AccessReport
        access={objectOf(report.access)}
        links={objectOf(report.links)}
        members={members}
        typeNames={typeNames}
      />
      {objects ? (
        <Section title={t('restore.report.filesTitle')}>
          {objects.checked === false ? (
            <p className="m-0">{t('restore.report.notChecked')}</p>
          ) : missing === null ? null : (
            <p className="m-0" data-slot="files-missing">
              {count('missing', missing)}
            </p>
          )}
          <Ids
            ids={listOf(objects.missingIds) ?? []}
            total={missing}
            label={t('restore.report.missingIds')}
          />
          {newer === null ? null : (
            <p className="m-0" data-slot="files-newer">
              {count('newerKept', newer)}
            </p>
          )}
          <Ids
            ids={listOf(objects.newerIds) ?? []}
            total={newer}
            label={t('restore.report.newerIds')}
          />
        </Section>
      ) : null}
      {report.snapshotLeft === true ? (
        <Section title={t('restore.report.copyTitle')} slot="report-copy">
          <p className="m-0">{t('restore.report.snapshotLeft')}</p>
        </Section>
      ) : null}
      {changed === null ? null : <Changed changed={changed} typeNames={typeNames} />}
      {records ? <Records records={records} typeNames={typeNames} /> : null}
      {setAside === null && reopened === 0 ? null : (
        <Section title={t('restore.report.eventsTitle')} slot="report-events">
          {setAside === null ? null : <p className="m-0">{count('setAside', setAside)}</p>}
          {reopened === 0 ? null : (
            <p className="m-0">{t('restore.report.reopened', { count: reopened })}</p>
          )}
          {topics.length === 0 ? null : (
            <details>
              <summary className="cursor-pointer max-md:min-h-11 max-md:py-3">
                {t('restore.report.topics')}
              </summary>
              <ul className="m-0 list-none p-0 wrap-anywhere">
                {topics.map(([topic, n]) => (
                  <li key={topic}>{t('restore.report.ofType', { name: topic, count: n })}</li>
                ))}
              </ul>
            </details>
          )}
        </Section>
      )}
      {tables ? <Tables tables={tables} /> : null}
      {keepLive ? (
        <Section title={t('restore.report.keptTitle')}>
          <p className="m-0">{count('keepLive', Object.keys(keepLive).length)}</p>
        </Section>
      ) : null}
      {changes === null ? null : (
        <Section title={t('restore.report.schemaTitle')}>
          <p className="m-0">{count('schema', changes)}</p>
        </Section>
      )}
    </div>
  );
}

/** The records that are still there and go back to an earlier content, per type. */
function Changed({
  changed,
  typeNames,
}: {
  changed: [string, number][];
  typeNames: RestoreReportProps['typeNames'];
}) {
  const { t } = useTranslation('admin');
  const title = t('restore.report.changedTitle');
  const total = changed.reduce((sum, [, n]) => sum + n, 0);
  return (
    <Section title={title} slot="report-changed">
      {total === 0 ? (
        <p className="m-0">{t('restore.report.none')}</p>
      ) : (
        <>
          <p className="m-0">{t('restore.report.changedRecords', { count: total })}</p>
          <Folded
            label={title}
            items={changed.map(([id, n]) => ({
              key: id,
              node: t('restore.report.ofType', { name: typeNames[id] ?? shortId(id), count: n }),
            }))}
          />
        </>
      )}
    </Section>
  );
}

/** The three numbers of a table or of a record type; one that was not sent has no line. */
function Numbers({
  removed,
  added,
  kept,
  counter = false,
}: {
  removed: number | null;
  added: number | null;
  kept: number | null;
  /** Numbers already given: a restore takes none back and keeps the larger one. */
  counter?: boolean;
}) {
  const { t } = useTranslation('admin');
  return (
    <dl className="m-0 flex flex-col">
      {(
        [
          ['removed', removed, counter ? 'counterRemoved' : 'removed'],
          ['added', added, 'added'],
          ['kept', kept, counter ? 'counterKept' : 'kept'],
        ] as const
      ).map(([key, n, words]) =>
        n === null ? null : (
          <div key={key} data-rows={key} className="flex flex-wrap gap-x-2">
            <dt className="text-muted-foreground">
              {t(`restore.report.rowsLabel.${words === 'counterRemoved' ? words : key}`)}
            </dt>
            <dd className="m-0">
              {n === 0 ? t('restore.report.none') : t(`restore.report.${words}`, { count: n })}
            </dd>
          </div>
        ),
      )}
    </dl>
  );
}

function Tables({ tables }: { tables: Part }) {
  const { t } = useTranslation('admin');
  const rows = Object.keys(tables)
    .sort()
    .map((name) => {
      const of = objectOf(tables[name]) ?? {};
      const removed = numberOf(of.removed);
      const added = numberOf(of.added);
      const kept = numberOf(of.kept);
      const absent = of.absentAtPoint === true;
      const counter = of.kind === 'counter';
      return {
        name,
        changes: absent || (!counter && (removed ?? 0) > 0) || (added ?? 0) > 0,
        empty: !absent && removed === 0 && added === 0 && kept === 0,
        node: (
          <div data-table={name} className="min-w-0 rounded-xl border bg-card p-3">
            <code className="font-semibold wrap-anywhere" dir="ltr">
              {name}
            </code>
            {absent ? <p className="m-0">{t('restore.report.absent')}</p> : null}
            <Numbers removed={removed} added={added} kept={kept} counter={counter} />
          </div>
        ),
      };
    });
  // Where rows go or come back stands first: only the first tables are open.
  const full = [
    ...rows.filter((row) => row.changes),
    ...rows.filter((row) => !row.changes && !row.empty),
  ];
  const empty = rows.filter((row) => row.empty);
  return (
    <Section title={t('restore.report.tablesTitle')}>
      {full.length === 0 ? (
        <p className="m-0">{t('restore.report.none')}</p>
      ) : (
        <Folded
          items={full.map((row) => ({ key: row.name, node: row.node }))}
          label={t('restore.report.tablesTitle')}
        />
      )}
      {empty.length === 0 ? null : (
        <details data-slot="empty-tables">
          <summary className="cursor-pointer max-md:min-h-11 max-md:py-3">
            {t('restore.report.emptyTables', { count: empty.length })}
          </summary>
          <ul className="m-0 list-none p-0 wrap-anywhere" dir="ltr">
            {empty.map((row) => (
              <li key={row.name}>
                <code>{row.name}</code>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Section>
  );
}

function Records({
  records,
  typeNames,
}: {
  records: Part;
  typeNames: RestoreReportProps['typeNames'];
}) {
  const { t } = useTranslation('admin');
  const items = Object.keys(records)
    .sort()
    .map((id) => {
      const of = objectOf(records[id]) ?? {};
      const live = numberOf(of.live);
      const removed = numberOf(of.removed);
      return {
        key: id,
        node: (
          <div data-type={id} className="min-w-0 rounded-xl border bg-card p-3">
            <span className="font-semibold wrap-anywhere">{typeNames[id] ?? shortId(id)}</span>
            <Numbers
              removed={removed}
              added={numberOf(of.added)}
              // The server sends no `kept` here: every record of today goes or is in both.
              kept={live === null || removed === null ? null : live - removed}
            />
          </div>
        ),
      };
    });
  return (
    <Section title={t('restore.report.recordsTitle')}>
      {items.length === 0 ? (
        <p className="m-0">{t('restore.report.none')}</p>
      ) : (
        <Folded items={items} label={t('restore.report.recordsTitle')} />
      )}
    </Section>
  );
}
